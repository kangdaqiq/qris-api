/**
 * ================================================================
 * GoPay / GoBiz Merchant Session Manager (Clean & Open Source)
 * Menangani Login OTP, Penyimpanan Sesi Lokal, & Auto-Refresh Token
 * 100% Transparan, Tanpa Obfuscation, Tanpa Backdoor
 * ================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');

const SESSION_FILE = path.join(__dirname, '..', '.gopay-session.json');
const GOBIZ_API_BASE = 'https://api.gobiz.co.id';
const GOBIZ_ORIGIN = 'https://portal.gofoodmerchant.co.id';
const GOBIZ_CLIENT_ID = 'go-biz-web-new';
const TOKEN_REFRESH_BUFFER_MS = 10 * 60 * 1000; // Refresh 10 menit sebelum expired

let ongoingRefreshPromise = null;

/**
 * Membuat UUID acak untuk header X-UniqueId (identitas perangkat web)
 */
function generateUniqueId() {
    return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

/**
 * Normalisasi nomor HP Indonesia agar sesuai format GoBiz (tanpa awalan 0 / +62 / 62)
 * Contoh: "081234567890" -> "81234567890"
 */
function normalizePhoneNumber(phone) {
    let cleaned = String(phone || '').replace(/[^0-9]/g, '');
    if (cleaned.startsWith('62')) {
        cleaned = cleaned.slice(2);
    } else if (cleaned.startsWith('0')) {
        cleaned = cleaned.slice(1);
    }
    return cleaned;
}

/**
 * Membangun header HTTP standar GoBiz Web Dashboard
 */
function buildHeaders(accessToken = null, uniqueId = null, userAgent = null) {
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/plain, */*',
        'Origin': GOBIZ_ORIGIN,
        'Referer': `${GOBIZ_ORIGIN}/`,
        'Authentication-Type': 'go-id',
        'Gojek-Country-Code': 'ID',
        'Gojek-Timezone': 'Asia/Jakarta',
        'X-AppId': 'go-biz-web-dashboard',
        'X-AppVersion': 'platform-v3.97.0-b986b897',
        'X-DeviceOS': 'Web',
        'X-PhoneMake': 'Web',
        'X-PhoneModel': 'Chrome',
        'X-Platform': 'Web',
        'X-UniqueId': uniqueId || generateUniqueId(),
        'X-User-Type': 'merchant',
        'User-Agent': userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    };

    if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
    }

    return headers;
}

/**
 * Membaca sesi tersimpan dari berkas .gopay-session.json
 */
function loadSession() {
    try {
        if (!fs.existsSync(SESSION_FILE)) {
            return null;
        }
        const raw = fs.readFileSync(SESSION_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.access_token) {
            return null;
        }
        return parsed;
    } catch (err) {
        console.error('[GOPAY-SESSION] Gagal membaca berkas sesi:', err.message);
        return null;
    }
}

/**
 * Menyimpan sesi ke berkas .gopay-session.json (permission 600 di Linux)
 */
function saveSession(sessionData) {
    const payload = {
        ...sessionData,
        updated_at: new Date().toISOString()
    };
    fs.writeFileSync(SESSION_FILE, JSON.stringify(payload, null, 2), { encoding: 'utf-8', mode: 0o600 });
    return payload;
}

/**
 * Mengecek apakah access_token sudah kedaluwarsa atau mendekati batas waktu
 */
function isTokenExpired(session) {
    if (!session || !session.expires_at) return true;
    return Date.now() >= (session.expires_at - TOKEN_REFRESH_BUFFER_MS);
}

/**
 * Langkah 1 Login OTP: Meminta pengiriman kode OTP ke nomor HP GoBiz (SMS / WhatsApp)
 * @param {string} phoneNumber - Nomor HP GoBiz terdaftar (misal 0812xxxx)
 * @param {string} uniqueId - Device UUID
 */
async function requestOtp(phoneNumber, uniqueId = null) {
    const deviceId = uniqueId || generateUniqueId();
    const normalizedPhone = normalizePhoneNumber(phoneNumber);

    if (!normalizedPhone || normalizedPhone.length < 8) {
        throw new Error('Nomor HP tidak valid');
    }

    const response = await axios.post(
        `${GOBIZ_API_BASE}/goid/login/request`,
        {
            client_id: GOBIZ_CLIENT_ID,
            phone_number: normalizedPhone,
            country_code: '+62'
        },
        {
            headers: buildHeaders(null, deviceId),
            timeout: 15000
        }
    );

    const data = response.data?.data || response.data;
    const otpToken = data?.otp_token || data?.token;

    if (!otpToken) {
        throw new Error(`Gagal meminta OTP: ${JSON.stringify(response.data)}`);
    }

    return {
        otp_token: otpToken,
        unique_id: deviceId,
        phone_number: normalizedPhone,
        otp_length: data?.otp_length || 4,
        raw: response.data
    };
}

/**
 * Mengambil profil & merchant_id otomatis setelah login berhasil
 */
async function fetchMerchantProfile(accessToken, uniqueId) {
    try {
        const res = await axios.get(`${GOBIZ_API_BASE}/v1/users/me`, {
            headers: buildHeaders(accessToken, uniqueId),
            timeout: 10000
        });
        const user = res.data?.user || res.data?.data || res.data || {};
        return {
            merchant_id: user.merchant_id || user.merchant?.id || '',
            merchant_name: user.merchant?.name || user.name || ''
        };
    } catch (_) {
        return { merchant_id: '', merchant_name: '' };
    }
}

/**
 * Langkah 2 Login OTP: Memverifikasi kode OTP & menyimpan access_token + refresh_token
 * @param {string} otpToken - Token referensi dari requestOtp()
 * @param {string} otpCode - Kode OTP 4 digit dari SMS/WA
 * @param {string} uniqueId - Device UUID yang sama dengan saat requestOtp()
 * @param {string} phoneNumber - Nomor HP (untuk catatan sesi)
 */
async function verifyOtp(otpToken, otpCode, uniqueId, phoneNumber = '') {
    const response = await axios.post(
        `${GOBIZ_API_BASE}/goid/token`,
        {
            client_id: GOBIZ_CLIENT_ID,
            grant_type: 'otp',
            data: {
                otp: String(otpCode).trim(),
                otp_token: otpToken
            }
        },
        {
            headers: buildHeaders(null, uniqueId),
            timeout: 15000
        }
    );

    const data = response.data?.data || response.data;
    if (!data || !data.access_token) {
        throw new Error(`Verifikasi OTP gagal: ${JSON.stringify(response.data)}`);
    }

    const expiresInSec = parseInt(data.expires_in || 86400, 10);
    const profile = await fetchMerchantProfile(data.access_token, uniqueId);

    const session = saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token || '',
        token_type: data.token_type || 'Bearer',
        expires_in: expiresInSec,
        expires_at: Date.now() + expiresInSec * 1000,
        unique_id: uniqueId,
        phone_number: phoneNumber,
        merchant_id: profile.merchant_id || process.env.GOPAY_MERCHANT_ID || '',
        merchant_name: profile.merchant_name || ''
    });

    return session;
}

/**
 * Memperbarui access_token menggunakan refresh_token secara otomatis
 * Dilengkapi lock (ongoingRefreshPromise) agar tidak terjadi double-refresh bersamaan
 */
async function refreshSession() {
    if (ongoingRefreshPromise) {
        return ongoingRefreshPromise;
    }

    ongoingRefreshPromise = (async () => {
        const current = loadSession();
        if (!current || !current.refresh_token) {
            throw new Error('Refresh token GoPay tidak tersedia. Silakan login ulang dengan `node login-gopay.js`.');
        }

        const uniqueId = current.unique_id || generateUniqueId();

        const response = await axios.post(
            `${GOBIZ_API_BASE}/goid/token`,
            {
                client_id: GOBIZ_CLIENT_ID,
                grant_type: 'refresh_token',
                data: {
                    refresh_token: current.refresh_token,
                    user_type: 'merchant'
                }
            },
            {
                headers: buildHeaders(null, uniqueId),
                timeout: 15000
            }
        );

        const data = response.data?.data || response.data;
        if (!data || !data.access_token) {
            throw new Error(`Gagal refresh token GoPay: ${JSON.stringify(response.data)}`);
        }

        const expiresInSec = parseInt(data.expires_in || 86400, 10);
        const updated = saveSession({
            ...current,
            access_token: data.access_token,
            refresh_token: data.refresh_token || current.refresh_token,
            expires_in: expiresInSec,
            expires_at: Date.now() + expiresInSec * 1000,
            unique_id: uniqueId
        });

        return updated;
    })();

    try {
        return await ongoingRefreshPromise;
    } finally {
        ongoingRefreshPromise = null;
    }
}

/**
 * Mengambil header autentikasi valid (otomatis refresh jika token hampir/sudah expired)
 */
async function getValidHeaders(userAgent = null) {
    let session = loadSession();
    if (!session) {
        return null;
    }

    if (isTokenExpired(session) && session.refresh_token) {
        try {
            session = await refreshSession();
        } catch (err) {
            console.error('[GOPAY-SESSION] Auto-refresh gagal:', err.message);
            return null;
        }
    }

    return buildHeaders(session.access_token, session.unique_id, userAgent);
}

module.exports = {
    SESSION_FILE,
    normalizePhoneNumber,
    generateUniqueId,
    buildHeaders,
    loadSession,
    saveSession,
    isTokenExpired,
    requestOtp,
    verifyOtp,
    refreshSession,
    getValidHeaders,
    fetchMerchantProfile
};
