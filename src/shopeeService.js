/**
 * ================================================================
 * ShopeePay Partner API Service
 * Komunikasi Langsung dengan Portal Resmi ShopeePay Partner
 * (https://partner.shopee.co.id)
 * 100% Bersih, Tanpa Obfuscation & Tanpa Backdoor
 * ================================================================
 */

const axios = require('axios');

const SHOPEE_API_BASE = 'https://shopeepay.shopee.co.id/merchant/v1/partner-web';
const SHOPEE_ORIGIN = 'https://partner.shopee.co.id';

const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
];

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

const STATUS_MAP = {
    1: 'pending',
    2: 'failed',
    3: 'success',
    4: 'refunded',
    5: 'expired'
};

/**
 * Format tanggal dari timestamp UNIX (detik) ke string ISO / WIB lokal
 */
function formatUnixTimestamp(unixSeconds) {
    if (!unixSeconds) return new Date().toISOString();
    return new Date(unixSeconds * 1000).toISOString();
}

/**
 * Normalisasi nominal dari API Shopee (string/number) menjadi integer Rupiah
 */
function parseAmount(val) {
    if (!val) return 0;
    if (typeof val === 'number') return Math.floor(val);
    const cleaned = String(val).replace(/\./g, '').replace(/,/g, '');
    return parseInt(cleaned, 10) || 0;
}

/**
 * Mengambil daftar mutasi transaksi dari ShopeePay Partner Portal
 * @param {string} token - Shopee token merchant (diawali 'B:')
 * @param {object} options - Parameter filter { startTime, endTime, pageSize, nextPosition }
 */
async function fetchTransactionList(token, options = {}) {
    if (!token) {
        throw new Error('Token ShopeePay kosong');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const startTime = options.startTime || (nowSeconds - 24 * 3600); // default: 24 jam terakhir
    const endTime = options.endTime || nowSeconds;
    const pageSize = options.pageSize || 20;

    const payload = {
        data: {
            metadata: {
                token: token,
                language: 'id',
                timezone: 'Asia/Jakarta'
            },
            pageSize: pageSize,
            filter: {
                startTime: startTime,
                endTime: endTime,
                serviceList: [1, 2, 3] // Layanan QRIS & ShopeePay
            },
            sorter: {
                field: 'createTime',
                order: 'descend'
            },
            next_position: options.nextPosition || ''
        }
    };

    const headers = {
        'Content-Type': 'application/json',
        'Origin': SHOPEE_ORIGIN,
        'Referer': `${SHOPEE_ORIGIN}/`,
        'User-Agent': getRandomUserAgent(),
        'X-Timestamp-Ms': String(Date.now())
    };

    const response = await axios.post(`${SHOPEE_API_BASE}/get-transaction-list`, payload, {
        headers,
        timeout: 15000
    });

    return response.data;
}

/**
 * Mengambil detail pembayaran untuk mengetahui nama pengirim / penerbit e-wallet (BCA, OVO, DANA, Seabank, dll)
 * @param {string} token
 * @param {string} orderSn
 */
async function fetchTransactionDetail(token, orderSn) {
    if (!token || !orderSn) return null;

    const payload = {
        data: {
            metadata: {
                token: token,
                language: 'id',
                timezone: 'Asia/Jakarta'
            },
            order_sn: orderSn
        }
    };

    const headers = {
        'Content-Type': 'application/json',
        'Origin': SHOPEE_ORIGIN,
        'Referer': `${SHOPEE_ORIGIN}/`,
        'User-Agent': getRandomUserAgent(),
        'X-Timestamp-Ms': String(Date.now())
    };

    try {
        const response = await axios.post(`${SHOPEE_API_BASE}/get-transaction-detail`, payload, {
            headers,
            timeout: 15000
        });
        return response.data;
    } catch (err) {
        return null;
    }
}

/**
 * Menguji apakah token ShopeePay saat ini masih valid atau sudah kedaluwarsa
 * @param {string} token
 */
async function validateToken(token) {
    if (!token) {
        return { valid: false, message: 'SHOPEE_TOKEN belum diatur' };
    }

    try {
        const now = Math.floor(Date.now() / 1000);
        const res = await fetchTransactionList(token, {
            startTime: now - 3600,
            endTime: now,
            pageSize: 1
        });

        if (res && res.code === 0) {
            return { valid: true, message: 'Token ShopeePay aktif dan berfungsi' };
        } else {
            const errorMsg = res ? (res.msg || `Error code: ${res.code}`) : 'Response kosong dari Shopee';
            return { valid: false, message: errorMsg, code: res ? res.code : null };
        }
    } catch (err) {
        const msg = err.response ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}` : err.message;
        return { valid: false, message: msg };
    }
}

/**
 * Mengirim notifikasi peringatan ke Bot Telegram pemilik jika token mati / expired
 */
async function sendTelegramAlert(message) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;

    if (!botToken || !chatId) {
        return false;
    }

    try {
        const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
        await axios.post(url, {
            chat_id: chatId,
            text: message,
            parse_mode: 'HTML'
        }, { timeout: 10000 });
        return true;
    } catch (err) {
        console.error('[TELEGRAM] Gagal mengirim notifikasi:', err.message);
        return false;
    }
}

module.exports = {
    fetchTransactionList,
    fetchTransactionDetail,
    validateToken,
    sendTelegramAlert,
    parseAmount,
    formatUnixTimestamp,
    STATUS_MAP
};
