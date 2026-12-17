# 🛡️ ShopeePay Partner API Gateway (Clean & Open Source)

API Gateway mandiri (*self-hosted*), ringan, cepat, dan **100% transparan tanpa *obfuscation* / *backdoor*** untuk otomatisasi pembayaran QRIS dan verifikasi mutasi transaksi ShopeePay Partner.

---

## 🌟 Keunggulan Proyek Ini

* **100% Bersih & Open Source**: Semua file kode sumber (`server.js`, `src/qris.js`, `src/shopeeService.js`) ditulis rapi, terstruktur, dan bisa dibaca/diaudit langsung. Tidak ada kode yang diacak (*obfuscated*) atau panggilan ke server luar yang mencurigakan.
* **Dynamic QRIS EMVCo Generator**: Mengubah QRIS statis merchant menjadi dinamis dengan nominal otomatis dan perhitungan checksum **CRC16-CCITT** asli standar Bank Indonesia / ASPI.
* **Halaman Checkout Web UI Siap Pakai (`/qr/:id`)**: Halaman pembayaran modern dengan timer hitung mundur 15 menit, tombol cek status instan, dan toggle auto-polling (8 detik).
* **Anti Double-Claim**: Setiap QRIS memiliki identifier unik (`trx_id`), sehingga jika ada 2 pembeli membayar nominal yang sama pada waktu bersamaan, bukti transfer tidak akan saling tertukar atau diklaim ganda.
* **Proteksi API Key**: Endpoint administratif dan penarikan mutasi dilindungi dengan header `X-API-Key`.
* **Zero Database**: Sistem berjalan *stateless* menggunakan memori RAM yang efisien, sehingga sangat mudah di-deploy di VPS, Docker, cPanel, atau container Node.js.

---

## 📁 Struktur Direktori

```
shopeepay-gateway/
├── .env.example            # Template konfigurasi
├── .gitignore              # Mengabaikan node_modules & .env
├── package.json            # Daftar dependensi resmi (Express, Axios, Cors, Dotenv)
├── README.md               # Dokumentasi lengkap
├── server.js               # Entry point Express API Server & Routes
├── src/
│   ├── qris.js             # Parser EMVCo TLV & Injector Nominal Dinamis
│   ├── shopeeService.js    # Modul komunikasi resmi ke ShopeePay Partner Portal
│   └── checkoutView.js     # Template HTML/CSS Halaman Pembayaran Web UI
└── test/
    ├── test-qris.js        # Unit test EMVCo & CRC16 checksum
    └── test-server.js      # Integration test end-to-end API server
```

---

## 📋 Cara Mendapatkan Credential ShopeePay

### 1. Mengambil `SHOPEE_TOKEN`:
1. Buka browser (Chrome / Edge / Firefox) dan masuk ke **[ShopeePay Partner Portal](https://partner.shopee.co.id/)**.
2. Login menggunakan akun merchant toko Anda.
3. Buka **Developer Tools** (tekan `F12` atau `Ctrl+Shift+I`) dan klik tab **Network**.
4. Di bagian filter, pilih **Fetch/XHR**.
5. Buka menu **Riwayat Transaksi** / **Transaction History** pada portal.
6. Cari request bernama `get-transaction-list`.
7. Klik request tersebut, buka tab **Payload**, lalu temukan `data` -> `metadata` -> `token`.
8. Salin nilai token tersebut (biasanya berawalan huruf `B:`).

### 2. Mengambil `QRIS_STATIC` (ShopeePay / GoPay):
* Buka profil merchant toko Anda di portal atau aplikasi Shopee Partner / GoBiz.
* Unduh gambar QRIS toko Anda.
* Scan gambar tersebut menggunakan aplikasi QR Scanner di HP Anda untuk mendapatkan string teksnya (diawali `000201010211...`).

### 3. Login OTP GoPay / GoBiz Merchant (Cukup 1 Kali Saja)
Untuk mengaktifkan provider **GoPay / GoBiz**:
1. Isi `GOPAY_QRIS_STATIC` di berkas `.env` dengan string QRIS statis GoBiz Anda.
2. Jalankan perintah login interaktif di terminal:
   ```bash
   node login-gopay.js
   ```
   *(atau `npm run login:gopay`)*
3. Masukkan nomor HP GoBiz terdaftar (contoh `081234567890`) dan kode OTP 4-digit dari SMS/WhatsApp.
4. Sesi akan tersimpan aman di `.gopay-session.json` dan **otomatis di-refresh oleh server setiap 6 jam** di background.

> **Multi-Provider Usage:** Tambahkan parameter `provider` (`"shopeepay"` atau `"gopay"`) pada endpoint `/create-qris`, `/check-payment`, `/transactions`, atau `/token-status` (contoh: `POST /create-qris` dengan body `{"amount": 25000, "provider": "gopay"}`, atau `GET /token-status?provider=all`). Jika tidak diisi, otomatis memakai `DEFAULT_PROVIDER` dari `.env`.

---

## 🚀 Panduan Instalasi & Menjalankan

### 1. Masuk ke Folder Proyek & Pasang Dependensi
```bash
cd shopeepay-gateway
npm install
```

### 2. Buat File Konfigurasi `.env`
Salin template `.env.example`:
```bash
cp .env.example .env
```
Buka file `.env` dan sesuaikan nilainya:
```env
PORT=3001
API_KEY=kunci-rahasia-anda-2026
SHOPEE_TOKEN=B:MASUKKAN_TOKEN_SHOPEE_ANDA
QRIS_STATIC=00020101021126610016ID.CO.SHOPEE.WWW...
```

### 3. Uji Coba (Testing)
Pastikan kalkulasi QRIS dan rute berjalan normal:
```bash
npm test
```

### 4. Menjalankan Server Menggunakan PM2 (Production 24/7)

**PM2** adalah process manager standar untuk Node.js di server/VPS agar aplikasi otomatis hidup kembali jika terjadi crash atau server dinyalakan ulang (*reboot*).

#### A. Install PM2 Secara Global:
```bash
sudo npm install -g pm2
```

#### B. Menjalankan Aplikasi:
Anda bisa memilih salah satu cara di bawah:
* **Cara 1 (Langsung):**
  ```bash
  pm2 start server.js --name "qris-api"
  ```
* **Cara 2 (Menggunakan ecosystem file):**
  ```bash
  pm2 start ecosystem.config.js
  ```

#### C. Simpan Konfigurasi & Setup Auto-Start Saat VPS Reboot:
```bash
# 1. Daftarkan startup script sistem (systemd)
pm2 startup

# 2. Simpan daftar proses yang sedang aktif
pm2 save
```
*(Catatan: Setelah menjalankan `pm2 startup`, salin dan jalankan baris perintah `sudo env PATH=...` yang dimunculkan oleh PM2 di terminal Anda untuk menyelesaikan pendaftaran).*

#### D. Perintah Manajemen PM2 yang Berguna:
```bash
# Melihat status server
pm2 status

# Melihat log aktivitas real-time
pm2 logs qris-api

# Melihat monitor resource CPU & RAM
pm2 monit

# Restart server (misal setelah edit .env)
pm2 restart qris-api

# Hentikan server
pm2 stop qris-api
```

---

## 📡 Dokumentasi Endpoint API

Semua endpoint sensitif mewajibkan pengiriman API Key melalui header `X-API-Key: <API_KEY>` atau query `?api_key=<API_KEY>`.

### 1. Buat Dynamic QRIS
* **Method**: `POST` atau `GET`
* **Endpoint**: `/create-qris`
* **Header**:
  ```http
  Content-Type: application/json
  X-API-Key: kunci-rahasia-anda-2026
  ```
* **Request Body**:
  ```json
  {
    "amount": 25000
  }
  ```
* **Response**:
  ```json
  {
    "success": true,
    "data": {
      "qris_id": "16949807",
      "trx_id": "SPAY-CB1BB54E",
      "qris_url": "http://your-server:3001/qr/16949807",
      "amount": 25000,
      "expires_at": "2026-11-23T07:12:55.005Z",
      "expires_in": "15 menit"
    }
  }
  ```

### 2. Halaman Checkout Pembayaran Web UI
* **Method**: `GET`
* **Endpoint**: `/qr/:id` (Akses Publik untuk Pembeli)
* Menampilkan antarmuka pembayaran interaktif lengkap dengan hitung mundur dan status lunas otomatis.
* *Tips*: Jika hanya ingin mendapatkan format gambar QR mentah, tambahkan query `?format=raw`.

### 3. Cek Status Pembayaran (Backend-to-Backend)
* **Method**: `POST` atau `GET`
* **Endpoint**: `/check-payment`
* **Request Body**:
  ```json
  {
    "amount": 25000,
    "startTime": 1784050000,
    "trx_id": "SPAY-CB1BB54E"
  }
  ```
* **Response (Lunas)**:
  ```json
  {
    "success": true,
    "paid": true,
    "transaction": {
      "transactionId": "264693445089687719",
      "orderSn": "264693445089687719",
      "amount": 25000,
      "status": "success",
      "time": "2026-11-23T07:05:12.000Z",
      "issuer": "Seabank"
    }
  }
  ```

### 4. Perbarui Token Live (Tanpa Restart)
* **Method**: `POST`
* **Endpoint**: `/update-token`
* **Request Body**:
  ```json
  {
    "token": "B:TOKEN_BARU_DARI_PORTAL"
  }
  ```

### 5. Cek Mutasi Terbaru
* **Method**: `GET`
* **Endpoint**: `/transactions?pageSize=10`

---

## 💻 Contoh Integrasi (PHP / Laravel / cURL)

```php
<?php
$gatewayUrl = "http://localhost:3001";
$apiKey     = "kunci-rahasia-anda-2026";

// 1. Buat Tagihan QRIS Rp 50.000
$ch = curl_init("$gatewayUrl/create-qris");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "Content-Type: application/json",
    "X-API-Key: $apiKey"
]);
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode(["amount" => 50000]));
$response = json_decode(curl_exec($ch), true);
curl_close($ch);

$checkoutUrl = $response['data']['qris_url'];
$trxId       = $response['data']['trx_id'];

// Arahkan pembeli ke $checkoutUrl
echo "Silakan bayar di: " . $checkoutUrl;
```

---

## 🔒 Lisensi & Keamanan
Kode sumber ini bebas digunakan, dimodifikasi, dan dikembangkan secara mandiri (*MIT License*). Dibuat tanpa *obfuscation* untuk memastikan transparansi dan keamanan data transaksi Anda.
