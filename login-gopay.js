#!/usr/bin/env node
/**
 * ================================================================
 * CLI Login OTP GoPay / GoBiz Merchant (Interaktif Terminal)
 * 100% Bersih & Transparan - Cukup Login 1 Kali Saja!
 * Token akan otomatis di-refresh oleh server di background.
 * ================================================================
 */

require('dotenv').config();
const readline = require('readline');
const gopaySession = require('./src/gopaySession');
const gopayService = require('./src/gopayService');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function ask(question) {
    return new Promise((resolve) => rl.question(question, (ans) => resolve(ans.trim())));
}

async function main() {
    console.log('\n========================================================');
    console.log('   🔐 LOGIN OTP GOPAY / GOBIZ MERCHANT (CLEAN CLI)');
    console.log('========================================================');
    console.log('Sesi akan disimpan secara lokal ke .gopay-session.json');
    console.log('dan di-refresh otomatis oleh server tanpa login ulang.\n');

    try {
        const phone = await ask('1. Masukkan Nomor HP GoBiz (contoh: 081234567890): ');
        if (!phone) {
            console.error('❌ Nomor HP tidak boleh kosong.');
            process.exit(1);
        }

        console.log('\n⏳ Mengirim permintaan OTP ke GoBiz...');
        const otpReq = await gopaySession.requestOtp(phone);
        console.log(`✅ Kode OTP (${otpReq.otp_length} digit) telah dikirim via SMS/WhatsApp ke +62${otpReq.phone_number}.`);

        const otpCode = await ask('\n2. Masukkan Kode OTP yang diterima: ');
        if (!otpCode) {
            console.error('❌ Kode OTP tidak boleh kosong.');
            process.exit(1);
        }

        console.log('\n⏳ Memverifikasi OTP & mengambil token sesi...');
        const session = await gopaySession.verifyOtp(
            otpReq.otp_token,
            otpCode,
            otpReq.unique_id,
            `+62${otpReq.phone_number}`
        );

        console.log('\n🎉 LOGIN BERHASIL!');
        console.log('--------------------------------------------------------');
        console.log(`📁 File Sesi    : ${gopaySession.SESSION_FILE}`);
        if (session.merchant_name) console.log(`🏪 Nama Merchant: ${session.merchant_name}`);
        if (session.merchant_id) console.log(`🆔 Merchant ID  : ${session.merchant_id}`);
        console.log(`🔄 Refresh Token: ${session.refresh_token ? 'Tersimpan (Auto-Refresh Aktif)' : 'Tidak tersedia'}`);
        console.log(`⏰ Expired At   : ${new Date(session.expires_at).toLocaleString('id-ID')}`);
        console.log('--------------------------------------------------------');

        console.log('\n⏳ Menguji koneksi ke endpoint mutasi GoPay...');
        const check = await gopayService.validateSession();
        if (check.valid) {
            console.log(`✅ Verifikasi API Sukses: ${check.message}`);
        } else {
            console.log(`⚠️ Sesi tersimpan, namun verifikasi mutasi mengembalikan: ${check.message}`);
            console.log('   Pastikan GOPAY_MERCHANT_ID di .env diisi jika akun memiliki lebih dari 1 outlet.');
        }

        console.log('\n🚀 Selesai! Sekarang Anda bisa menjalankan server dengan `npm start` atau PM2.\n');
    } catch (err) {
        const detail = err.response
            ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`
            : err.message;
        console.error(`\n❌ LOGIN GAGAL: ${detail}\n`);
        process.exit(1);
    } finally {
        rl.close();
    }
}

main();
