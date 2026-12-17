/**
 * ================================================================
 * GoPay / GoBiz Merchant API Service (Clean & Open Source)
 * Menarik Riwayat Mutasi QRIS & GoPay dari Server Resmi Gojek
 * (https://api.gojekapi.com/merchant-analytics/v2/merchants/transactions)
 * 100% Transparan, Tanpa Obfuscation, Tanpa Backdoor
 * ================================================================
 */

const axios = require('axios');
const gopaySession = require('./gopaySession');

const GOJEK_TRANSACTIONS_URL = 'https://api.gojekapi.com/merchant-analytics/v2/merchants/transactions';

/**
 * Mengambil merchant ID aktif dari override header, .env, atau file sesi
 */
function resolveMerchantId(overrideMerchantId = null) {
    if (overrideMerchantId) return overrideMerchantId;
    if (process.env.GOPAY_MERCHANT_ID) return process.env.GOPAY_MERCHANT_ID;
    const session = gopaySession.loadSession();
    return session?.merchant_id || '';
}

/**
 * Mengambil daftar mutasi transaksi dari GoBiz / GoPay Merchant API
 * Dilengkapi auto-retry jika server merespons 401 (otomatis refresh token 1x)
 */
async function fetchTransactionList(options = {}) {
    const userAgent = options.userAgent || null;
    let headers = await gopaySession.getValidHeaders(userAgent);

    if (!headers) {
        throw new Error('Sesi GoPay belum dikonfigurasi. Jalankan `node login-gopay.js` di terminal.');
    }

    const merchantId = resolveMerchantId(options.merchantId);
    const now = new Date();
    const startTimeISO = options.startTime
        ? new Date(
            typeof options.startTime === 'number' && options.startTime < 10000000000
                ? options.startTime * 1000
                : options.startTime
        ).toISOString()
        : new Date(now.getTime() - 24 * 3600 * 1000).toISOString();

    const endTimeISO = options.endTime
        ? new Date(
            typeof options.endTime === 'number' && options.endTime < 10000000000
                ? options.endTime * 1000
                : options.endTime
        ).toISOString()
        : now.toISOString();

    const params = {
        from: 0,
        size: options.pageSize || 20,
        statuses: 'SETTLEMENT,CAPTURE,REFUND,PARTIAL_REFUND',
        payment_types: 'QRIS,GOPAY,OFFLINE_CREDIT_CARD,OFFLINE_DEBIT_CARD,CREDIT_CARD',
        start_time: startTimeISO,
        end_time: endTimeISO
    };

    if (merchantId) {
        params.merchant_ids = merchantId;
    }

    const doRequest = (activeHeaders) => axios.get(GOJEK_TRANSACTIONS_URL, {
        headers: activeHeaders,
        params,
        timeout: 15000
    });

    let response;
    try {
        response = await doRequest(headers);
    } catch (err) {
        if (err.response && err.response.status === 401) {
            await gopaySession.refreshSession();
            const freshHeaders = await gopaySession.getValidHeaders(userAgent);
            if (!freshHeaders) {
                throw new Error('Sesi GoPay kedaluwarsa dan gagal di-refresh. Jalankan `node login-gopay.js`.');
            }
            response = await doRequest(freshHeaders);
        } else {
            throw err;
        }
    }

    const rawTransactions = response.data?.transactions
        || response.data?.data?.transactions
        || response.data?.data
        || [];

    return Array.isArray(rawTransactions) ? rawTransactions : [];
}

/**
 * Normalisasi 1 objek transaksi GoBiz menjadi format standar gateway
 * Catatan: API merchant-analytics v2 Gojek mengembalikan nominal IDR dalam satuan sen (Rupiah x 100),
 * misal Rp 512 dikembalikan sebagai 51200.
 */
function formatTransaction(tx) {
    const rawAmount = parseInt(tx.gross_amount || tx.real_gross_amount || tx.amount?.value || tx.amount || 0, 10);
    const amount = isNaN(rawAmount) ? 0 : Math.round(rawAmount / 100);
    const rawStatus = String(tx.transaction_status || '').toUpperCase();
    const isSuccess = rawStatus === 'SETTLEMENT' || rawStatus === 'CAPTURE' || rawStatus === 'SUCCESS';

    return {
        transactionId: String(tx.id || tx.order_id || tx.wallstreet_transaction_id || ''),
        orderSn: String(tx.order_id || tx.id || ''),
        amount,
        status: isSuccess ? 'success' : (rawStatus.toLowerCase() || 'unknown'),
        paymentMethod: tx.payment_type || tx.transaction_source || 'QRIS',
        issuer: tx.qris_provider_aspi_issuer || 'GoPay / Bank',
        time: tx.transaction_time || tx.settlement_time || tx.created_at || new Date().toISOString()
    };
}

/**
 * Menguji apakah sesi GoPay Merchant saat ini aktif dan valid
 */
async function validateSession() {
    const session = gopaySession.loadSession();
    if (!session) {
        return {
            valid: false,
            message: 'Sesi GoPay belum ada. Jalankan `node login-gopay.js` di terminal.'
        };
    }

    try {
        const now = new Date();
        await fetchTransactionList({
            startTime: new Date(now.getTime() - 3600 * 1000),
            endTime: now,
            pageSize: 1
        });
        return {
            valid: true,
            message: 'Sesi GoPay Merchant aktif dan berfungsi',
            merchant_name: session.merchant_name || '',
            merchant_id: resolveMerchantId(),
            expires_at: session.expires_at ? new Date(session.expires_at).toISOString() : null
        };
    } catch (err) {
        const msg = err.response
            ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`
            : err.message;
        return { valid: false, message: msg };
    }
}

module.exports = {
    fetchTransactionList,
    formatTransaction,
    validateSession,
    resolveMerchantId
};
