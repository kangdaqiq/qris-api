/**
 * ================================================================
 * QRIS EMVCo TLV Parser & Dynamic Amount Injector
 * Standar Resmi EMVCo QR Code Specification for Payment Systems
 * 100% Bersih, Transparan & Bebas Obfuscation
 * ================================================================
 */

/**
 * Menghitung checksum CRC16-CCITT (Polinomial: 0x1021, Nilai awal: 0xFFFF)
 * Standar yang digunakan pada Tag 63 QRIS EMVCo
 * @param {string} data - Payload QRIS hingga tag '6304'
 * @returns {string} 4 karakter heksadesimal huruf kapital (e.g. '7034')
 */
function calculateCRC16(data) {
    let crc = 0xFFFF;
    for (let i = 0; i < data.length; i++) {
        crc ^= data.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            if ((crc & 0x8000) !== 0) {
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
            } else {
                crc = (crc << 1) & 0xFFFF;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Mengurai string QRIS menjadi deretan Tag-Length-Value (TLV)
 * @param {string} qrisString - String QRIS EMVCo lengkap
 * @returns {Array<{tag: string, length: number, val: string}>}
 */
function parseTLV(qrisString) {
    if (!qrisString || typeof qrisString !== 'string') {
        throw new Error('QRIS string tidak valid atau kosong');
    }

    const payload = qrisString.trim();
    const tags = [];
    let i = 0;

    while (i < payload.length) {
        if (i + 4 > payload.length) break;

        const tag = payload.substring(i, i + 2);
        const length = parseInt(payload.substring(i + 2, i + 4), 10);

        if (isNaN(length)) break;
        i += 4;

        if (i + length > payload.length) break;
        const val = payload.substring(i, i + length);
        i += length;

        tags.push({ tag, length, val });
    }

    return tags;
}

/**
 * Menyusun kembali array TLV menjadi string QRIS
 * @param {Array<{tag: string, val: string}>} tags
 * @returns {string}
 */
function buildTLV(tags) {
    let result = '';
    for (const item of tags) {
        const lenStr = item.val.length.toString().padStart(2, '0');
        result += `${item.tag}${lenStr}${item.val}`;
    }
    return result;
}

/**
 * Menghasilkan QRIS Dinamis dari QRIS Statis dengan menyuntikkan nominal (Tag 54)
 * @param {string} staticQris - String QRIS statis dari merchant
 * @param {number|string} amount - Nominal tagihan (angka positif, e.g. 15000)
 * @returns {string} String QRIS dinamis lengkap dengan checksum CRC16 baru
 */
function generateDynamicQRIS(staticQris, amount) {
    if (!staticQris) {
        throw new Error('Template QRIS_STATIC belum ditentukan');
    }

    const numAmount = parseInt(amount, 10);
    if (isNaN(numAmount) || numAmount <= 0) {
        throw new Error('Nominal transaksi harus berupa angka positif');
    }

    const amountStr = numAmount.toString();
    const parsedTags = parseTLV(staticQris);

    if (parsedTags.length === 0) {
        throw new Error('Gagal mengurai string QRIS statis (format TLV tidak sesuai standar EMVCo)');
    }

    const newTags = [];
    let hasTag54 = false;

    for (const item of parsedTags) {
        // Abaikan tag CRC16 lama (Tag 63) karena akan dihitung ulang
        if (item.tag === '63') {
            continue;
        }

        // Tag 01: Point of Initiation Method -> Ubah '11' (Statis) menjadi '12' (Dinamis)
        if (item.tag === '01') {
            newTags.push({ tag: '01', val: '12' });
            continue;
        }

        // Tag 54: Transaction Amount -> Ganti dengan nominal baru jika sudah ada
        if (item.tag === '54') {
            newTags.push({ tag: '54', val: amountStr });
            hasTag54 = true;
            continue;
        }

        // Jika sampai ke Tag 58 (Country Code) dan Tag 54 belum ada, sisipkan Tag 54 tepat sebelum Tag 58
        if (item.tag === '58' && !hasTag54) {
            newTags.push({ tag: '54', val: amountStr });
            hasTag54 = true;
        }

        newTags.push(item);
    }

    // Jika Tag 54 belum dimasukkan sama sekali, masukkan di akhir
    if (!hasTag54) {
        newTags.push({ tag: '54', val: amountStr });
    }

    // Bangun string TLV tanpa tag 63
    let rawPayload = buildTLV(newTags);

    // Tambahkan Tag 63 dengan panjang 04
    rawPayload += '6304';

    // Hitung CRC16-CCITT dan gabungkan
    const checksum = calculateCRC16(rawPayload);
    return rawPayload + checksum;
}

module.exports = {
    calculateCRC16,
    parseTLV,
    buildTLV,
    generateDynamicQRIS
};
