const { calculateCRC16, parseTLV, generateDynamicQRIS } = require('../src/qris');

console.log('--- TEST 1: CRC16-CCITT Checksum Verification ---');
const sampleQris = '00020101021126610016ID.CO.SHOPEE.WWW01189360091800227615670208227615670303UMI51440014ID.CO.QRIS.WWW0215ID10264876014560303UMI5204572253033605802ID5911NUXYS STORE6009TANGERANG61051511262070703A016304';
const expectedCRC = '7034';
const calculatedCRC = calculateCRC16(sampleQris);
console.log(`Calculated: ${calculatedCRC} | Expected: ${expectedCRC}`);
if (calculatedCRC !== expectedCRC) {
    console.error('❌ Test 1 GAGAL: CRC16 tidak cocok!');
    process.exit(1);
}
console.log('✅ Test 1 BERHASIL: CRC16 sesuai standar EMVCo.\n');

console.log('--- TEST 2: Parsing TLV QRIS Statis ---');
const tags = parseTLV(sampleQris + expectedCRC);
console.log(`Berhasil mengurai ${tags.length} tags TLV.`);
const tag00 = tags.find(t => t.tag === '00');
const tag01 = tags.find(t => t.tag === '01');
const tag58 = tags.find(t => t.tag === '58');
const tag59 = tags.find(t => t.tag === '59');
console.log(`Merchant Name (Tag 59): ${tag59 ? tag59.val : 'N/A'}`);
console.log(`Country (Tag 58): ${tag58 ? tag58.val : 'N/A'}`);
console.log(`Point of Initiation (Tag 01): ${tag01 ? tag01.val : 'N/A'}`);
if (!tag59 || tag59.val !== 'NUXYS STORE') {
    console.error('❌ Test 2 GAGAL: Merchant name tidak sesuai!');
    process.exit(1);
}
console.log('✅ Test 2 BERHASIL: Parsing TLV akurat.\n');

console.log('--- TEST 3: Generate Dynamic QRIS (Rp 15.000) ---');
const dynamicQris = generateDynamicQRIS(sampleQris + expectedCRC, 15000);
console.log('Dynamic QRIS String:', dynamicQris);
const dynTags = parseTLV(dynamicQris);
const dynTag01 = dynTags.find(t => t.tag === '01');
const dynTag54 = dynTags.find(t => t.tag === '54');
console.log(`Dynamic Tag 01: ${dynTag01.val} (Harus 12)`);
console.log(`Dynamic Tag 54 (Amount): ${dynTag54.val} (Harus 15000)`);

if (dynTag01.val !== '12' || dynTag54.val !== '15000') {
    console.error('❌ Test 3 GAGAL: Tag 01 atau Tag 54 tidak tepat!');
    process.exit(1);
}

// Cek CRC dari dynamic QRIS
const dynPayloadWithoutCrc = dynamicQris.substring(0, dynamicQris.length - 4);
const dynCrcInString = dynamicQris.substring(dynamicQris.length - 4);
const dynRecalculatedCrc = calculateCRC16(dynPayloadWithoutCrc);
console.log(`Dynamic CRC di string: ${dynCrcInString} | Dihitung ulang: ${dynRecalculatedCrc}`);
if (dynCrcInString !== dynRecalculatedCrc) {
    console.error('❌ Test 3 GAGAL: CRC Dynamic QRIS tidak valid!');
    process.exit(1);
}
console.log('✅ Test 3 BERHASIL: Dynamic QRIS valid & siap di-scan aplikasi e-wallet / mobile banking!\n');
console.log('🎉 SEMUA TEST QRIS BERHASIL 100%!');
