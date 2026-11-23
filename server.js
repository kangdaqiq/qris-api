/**
 * ================================================================
 * ShopeePay Partner API Gateway (Clean & Open Source Edition)
 * 100% Transparan, Tanpa Obfuscation, Tanpa Backdoor
 * ================================================================
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { generateDynamicQRIS } = require('./src/qris');
const {
    fetchTransactionList,
    fetchTransactionDetail,
    validateToken,
    sendTelegramAlert,
    parseAmount,
    STATUS_MAP
} = require('./src/shopeeService');
const { renderCheckoutHtml } = require('./src/checkoutView');

const app = express();
const PORT = process.env.PORT || 3001;
const API_KEY = process.env.API_KEY || 'shopee-secret-key';
let shopeeToken = process.env.SHOPEE_TOKEN || '';

const QRIS_EXPIRY_MS = 15 * 60 * 1000; // 15 menit
const CLAIM_TTL_MS = 24 * 60 * 60 * 1000; // 24 jam anti double-claim
const MAX_LOGS = 100;

// Penyimpanan In-Memory (Stateless)
const qrisStore = new Map();
const claimedTransactions = new Map();
const activityLogs = [];

let tokenValid = true;
let tokenAlertSent = false;

// Helper Logging
function logEvent(level, message, details = null) {
    const timestamp = new Date().toISOString();
    const logObj = { id: Date.now(), timestamp, level, message, details };
    activityLogs.unshift(logObj);
    if (activityLogs.length > MAX_LOGS) {
        activityLogs.pop();
    }
    console.log(`[${timestamp}] [${level}] ${message}`);
}

// Bersihkan transaksi yang sudah kadaluwarsa dari RAM setiap 1 jam
setInterval(() => {
    const now = Date.now();
    for (const [txId, claim] of claimedTransactions.entries()) {
        if (now - claim.claimedAt > CLAIM_TTL_MS) {
            claimedTransactions.delete(txId);
        }
    }
    for (const [id, qris] of qrisStore.entries()) {
        if (now > qris.expiresAt.getTime() + 60000) {
            qrisStore.delete(id);
        }
    }
}, 60 * 60 * 1000);

// Middleware
app.use(cors({ origin: '*', credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Middleware Autentikasi API Key
function apiKeyAuth(req, res, next) {
    const clientKey = req.headers['x-api-key'] || req.query.api_key || req.query.apikey;
    if (!clientKey || clientKey !== API_KEY) {
        return res.status(401).json({
            success: false,
            error: 'Akses Ditolak: API Key tidak valid atau kosong'
        });
    }
    next();
}

// Mengambil token aktif (bisa dioverride via header X-Shopee-Token per-request)
function getActiveToken(req) {
    return req.headers['x-shopee-token'] || shopeeToken;
}

/**
 * Logika Inti: Verifikasi Transaksi Masuk
 * @param {number} targetAmount - Nominal yang dicari
 * @param {number|string|Date} startTime - Waktu awal pencarian
 * @param {string} token - Shopee token
 * @param {string} scopeId - trx_id pembeli untuk mengunci transaksi agar tidak direbut transaksi lain
 */
async function verifyPaymentInternal(targetAmount, startTime, token, scopeId = null) {
    const tokenToUse = token || shopeeToken;
    if (!tokenToUse) {
        throw new Error('SHOPEE_TOKEN belum diatur');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    let startSeconds = nowSeconds - 24 * 3600;

    if (startTime) {
        if (typeof startTime === 'number') {
            startSeconds = startTime > 10000000000 ? Math.floor(startTime / 1000) : startTime;
        } else if (startTime instanceof Date) {
            startSeconds = Math.floor(startTime.getTime() / 1000);
        } else {
            const parsed = new Date(startTime).getTime();
            if (!isNaN(parsed)) {
                startSeconds = Math.floor(parsed / 1000);
            }
        }
    }

    const res = await fetchTransactionList(tokenToUse, {
        startTime: startSeconds,
        endTime: nowSeconds,
        pageSize: 20
    });

    if (!res || res.code !== 0) {
        const errorMsg = res ? (res.msg || `Shopee error code: ${res.code}`) : 'Response kosong dari Shopee';
        throw new Error(errorMsg);
    }

    const transactions = (res.data && (res.data.list || res.data.transactions)) ? (res.data.list || res.data.transactions) : [];

    for (const tx of transactions) {
        const txAmount = parseAmount(tx.amount || tx.real_amount || tx.realAmount);
        const txStatus = STATUS_MAP[tx.status] || `status_${tx.status}`;
        const txId = String(tx.transactionId || tx.transaction_id || tx.order_sn || tx.reference_id || '');
        const txTimeSeconds = tx.createTime || tx.create_time || tx.updateTime || tx.update_time || 0;

        // Hanya proses transaksi sukses
        if (txStatus !== 'success') {
            continue;
        }

        // Cocokkan nominal dan waktu (transaksi harus terjadi setelah startTime)
        if (txAmount === targetAmount && txTimeSeconds >= startSeconds) {
            const existingClaim = claimedTransactions.get(txId);

            if (!existingClaim) {
                // Transaksi belum pernah diklaim siapapun -> Klaim sekarang
                claimedTransactions.set(txId, {
                    scopeId: scopeId || 'backend-check',
                    claimedAt: Date.now()
                });

                // Ambil detail pengirim (jika ada order_sn)
                let issuer = 'ShopeePay / QRIS';
                const orderSn = tx.order_sn || tx.transaction_id;
                if (orderSn) {
                    const detail = await fetchTransactionDetail(tokenToUse, orderSn);
                    if (detail && detail.data && detail.data.payee_bank_name) {
                        issuer = detail.data.payee_bank_name;
                    } else if (detail && detail.data && detail.data.payment_channel_name) {
                        issuer = detail.data.payment_channel_name;
                    }
                }

                const transactionResult = {
                    transactionId: txId,
                    orderSn: tx.order_sn || txId,
                    amount: txAmount,
                    status: 'success',
                    time: new Date(txTimeSeconds * 1000).toISOString(),
                    issuer: issuer
                };

                logEvent('SUCCESS', `Transaksi ${txId} senilai Rp ${txAmount} terverifikasi lunas (Klaim: ${scopeId || 'manual'})`);
                return transactionResult;

            } else if (scopeId && existingClaim.scopeId === scopeId) {
                // Pengecekan ulang dari invoice yang sama -> Kembalikan hasil sukses yang sudah diklaim
                return {
                    transactionId: txId,
                    orderSn: tx.order_sn || txId,
                    amount: txAmount,
                    status: 'success',
                    time: new Date(txTimeSeconds * 1000).toISOString(),
                    issuer: 'ShopeePay / QRIS'
                };
            } else {
                // Transaksi ini sudah pernah diklaim oleh invoice lain -> Skip agar tidak terjadi klaim ganda
                logEvent('WARN', `Transaksi ${txId} nominal Rp ${txAmount} sudah diklaim oleh invoice lain (${existingClaim.scopeId}). Mengabaikan...`);
                continue;
            }
        }
    }

    return null;
}

// ================================================================
// ROUTE ENDPOINTS
// ================================================================

// Beranda & Info Gateway
app.get('/', (req, res) => {
    res.json({
        success: true,
        service: 'ShopeePay Partner API Gateway (Clean & Transparent)',
        version: '1.0.0',
        documentation: 'Lihat README.md untuk panduan lengkap',
        timestamp: new Date().toISOString()
    });
});

// Status Kesehatan Server (Publik)
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'ShopeePay Partner API Gateway is running healthy',
        timestamp: new Date().toISOString()
    });
});

// Cek Validitas Token Saat Ini
app.get('/token-status', apiKeyAuth, async (req, res) => {
    const token = getActiveToken(req);
    const result = await validateToken(token);
    res.json({
        success: result.valid,
        data: {
            token_status: result.valid ? 'valid' : 'invalid',
            message: result.message
        }
    });
});

// Update Token Secara Dinamis di RAM tanpa restart
app.post('/update-token', apiKeyAuth, (req, res) => {
    const { token } = req.body;
    if (!token) {
        return res.status(400).json({ success: false, error: 'Parameter token diperlukan' });
    }
    shopeeToken = token;
    tokenValid = true;
    tokenAlertSent = false;
    logEvent('INFO', 'Token ShopeePay berhasil diperbarui via endpoint /update-token');
    res.json({
        success: true,
        data: { message: 'Token ShopeePay berhasil diperbarui' }
    });
});

// Buat Dynamic QRIS (Mendukung POST Body & GET Query)
app.all('/create-qris', apiKeyAuth, (req, res) => {
    const amount = req.body?.amount || req.query?.amount;
    const numAmount = parseInt(amount, 10);

    if (isNaN(numAmount) || numAmount <= 0) {
        return res.status(400).json({
            success: false,
            error: 'Parameter amount tidak valid (harus angka positif integer)'
        });
    }

    const staticTemplate = process.env.QRIS_STATIC;
    if (!staticTemplate) {
        return res.status(500).json({
            success: false,
            error: 'QRIS_STATIC belum dikonfigurasi di berkas .env'
        });
    }

    try {
        const dynamicCode = generateDynamicQRIS(staticTemplate, numAmount);
        const qrisId = crypto.randomBytes(4).toString('hex');
        const trxId = 'SPAY-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const expiresAt = new Date(Date.now() + QRIS_EXPIRY_MS);

        const qrisData = {
            id: qrisId,
            trxId: trxId,
            data: dynamicCode,
            amount: numAmount,
            createdAt: new Date(),
            expiresAt: expiresAt,
            status: 'PENDING',
            transaction: null
        };

        qrisStore.set(qrisId, qrisData);

        const host = req.get('host');
        const protocol = req.protocol;
        const qrisUrl = `${protocol}://${host}/qr/${qrisId}`;

        logEvent('INFO', `QRIS Dinamis dibuat: ${trxId} | Nominal: Rp ${numAmount}`);

        res.json({
            success: true,
            data: {
                qris_id: qrisId,
                trx_id: trxId,
                qris_url: qrisUrl,
                amount: numAmount,
                expires_at: expiresAt.toISOString(),
                expires_in: '15 menit'
            }
        });
    } catch (err) {
        logEvent('ERROR', `Gagal membuat QRIS dinamis: ${err.message}`);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Tampilkan Halaman Checkout Web UI / Raw Image
app.get('/qr/:id', (req, res) => {
    const qris = qrisStore.get(req.params.id);
    if (!qris) {
        return res.status(404).send('<h3>Halaman QRIS tidak ditemukan atau telah kedaluwarsa.</h3>');
    }

    // Jika parameter format=raw / raw=1, redirect ke gambar QR mentah
    if (req.query.format === 'raw' || req.query.raw === '1') {
        if (Date.now() > qris.expiresAt.getTime()) {
            qrisStore.delete(req.params.id);
            return res.status(410).send('QRIS Kedaluwarsa');
        }
        const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(qris.data)}`;
        return res.redirect(302, qrImageUrl);
    }

    res.setHeader('Content-Type', 'text/html');
    res.send(renderCheckoutHtml(qris));
});

// Endpoint Public Check Status (Dipanggil oleh Halaman Checkout Web UI tanpa API Key)
app.get('/api/qr-status/:id', async (req, res) => {
    const qrisId = req.params.id;
    const qris = qrisStore.get(qrisId);

    if (!qris) {
        return res.json({ success: false, status: 'NOT_FOUND', message: 'QRIS tidak ditemukan' });
    }

    if (qris.status === 'PAID') {
        return res.json({ success: true, paid: true, status: 'PAID', transaction: qris.transaction });
    }

    if (Date.now() > qris.expiresAt.getTime()) {
        qrisStore.delete(qrisId);
        return res.json({ success: false, paid: false, status: 'EXPIRED', message: 'QRIS sudah kedaluwarsa' });
    }

    try {
        const matched = await verifyPaymentInternal(qris.amount, qris.createdAt, shopeeToken, qris.trxId);
        if (matched) {
            qris.status = 'PAID';
            qris.transaction = matched;
            qrisStore.set(qrisId, qris);
            return res.json({ success: true, paid: true, status: 'PAID', transaction: matched });
        }
        return res.json({ success: true, paid: false, status: 'PENDING', message: 'Belum ada pembayaran masuk' });
    } catch (err) {
        return res.json({ success: false, paid: false, status: 'PENDING', message: err.message });
    }
});

// Cek Pembayaran Masuk (Backend-to-Backend, Terproteksi API Key)
app.all('/check-payment', apiKeyAuth, async (req, res) => {
    const amount = req.body?.amount || req.query?.amount;
    const startTime = req.body?.startTime || req.query?.startTime || req.query?.start_time;
    const scopeId = req.body?.trx_id || req.query?.trx_id || null;
    const token = getActiveToken(req);

    const numAmount = parseInt(amount, 10);
    if (isNaN(numAmount) || numAmount <= 0) {
        return res.status(400).json({ success: false, error: 'Nominal amount tidak valid' });
    }

    try {
        const matched = await verifyPaymentInternal(numAmount, startTime, token, scopeId);
        if (matched) {
            return res.json({
                success: true,
                paid: true,
                transaction: matched
            });
        } else {
            return res.json({
                success: true,
                paid: false,
                message: 'Transaksi belum ditemukan atau sudah pernah diklaim'
            });
        }
    } catch (err) {
        logEvent('ERROR', `Gagal cek pembayaran: ${err.message}`);
        return res.status(500).json({ success: false, error: err.message });
    }
});

// Mutasi Transaksi Terbaru
app.get('/transactions', apiKeyAuth, async (req, res) => {
    const token = getActiveToken(req);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const startTime = parseInt(req.query.startTime, 10) || (nowSeconds - 3 * 24 * 3600);
    const endTime = parseInt(req.query.endTime, 10) || nowSeconds;
    const pageSize = parseInt(req.query.pageSize, 10) || 20;

    try {
        const result = await fetchTransactionList(token, { startTime, endTime, pageSize });
        if (!result || result.code !== 0) {
            return res.status(500).json({ success: false, error: result?.msg || 'Gagal mengambil mutasi Shopee' });
        }

        const rawList = result.data?.list || result.data?.transactions || [];
        const formatted = rawList.map(tx => ({
            transactionId: tx.transactionId || tx.transaction_id || tx.order_sn,
            amount: parseAmount(tx.amount || tx.real_amount || tx.realAmount),
            status: STATUS_MAP[tx.status] || `status_${tx.status}`,
            paymentMethod: tx.paymentMethodName || 'QRIS',
            storeName: tx.storeName || '',
            time: new Date((tx.createTime || tx.create_time || tx.updateTime || tx.update_time || nowSeconds) * 1000).toISOString()
        }));

        res.json({
            success: true,
            total_amount: formatted.reduce((acc, t) => acc + t.amount, 0),
            data: { transactions: formatted }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Mutasi Sebulan Penuh
app.get('/transactions/all', apiKeyAuth, async (req, res) => {
    const now = new Date();
    const startOfMonth = Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000);
    req.query.startTime = startOfMonth;
    req.query.pageSize = 100;
    return app._router.handle({ ...req, url: '/transactions', method: 'GET' }, res);
});

// Log Gateway In-Memory
app.get('/api/logs', apiKeyAuth, (req, res) => {
    res.json({ success: true, logs: activityLogs });
});

// Server Listen
app.listen(PORT, () => {
    logEvent('SYSTEM', `ShopeePay Partner Gateway berjalan di port ${PORT}`);
});
