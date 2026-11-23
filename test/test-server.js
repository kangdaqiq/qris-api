const http = require('http');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

// We can require the server or start it on an ephemeral port
process.env.PORT = '3099';
const app = require('../server');

// Wait 500ms for server to bind
setTimeout(async () => {
    try {
        console.log('--- TEST 1: Health Endpoint ---');
        const health = await fetch('http://localhost:3099/api/health').then(r => r.json());
        console.log('Health response:', health);
        if (!health.success) throw new Error('Health check failed');
        console.log('✅ TEST 1 Passed\n');

        console.log('--- TEST 2: API Key Auth Protection ---');
        const unauth = await fetch('http://localhost:3099/create-qris', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: 10000 })
        });
        console.log('Unauthenticated status:', unauth.status);
        if (unauth.status !== 401) throw new Error('Auth protection failed');
        console.log('✅ TEST 2 Passed (Correctly rejected with 401)\n');

        console.log('--- TEST 3: Create Dynamic QRIS (Rp 25.000) ---');
        const authKey = process.env.API_KEY || 'kunci-rahasia-anda-2026';
        const createRes = await fetch('http://localhost:3099/create-qris', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-API-Key': authKey
            },
            body: JSON.stringify({ amount: 25000 })
        }).then(r => r.json());

        console.log('Create QRIS response:', createRes);
        if (!createRes.success || !createRes.data.qris_url) {
            throw new Error('Create QRIS failed');
        }
        const qrisId = createRes.data.qris_id;
        console.log('✅ TEST 3 Passed (Generated QRIS ID:', qrisId, ')\n');

        console.log('--- TEST 4: Fetch Web Checkout Page (/qr/:id) ---');
        const pageRes = await fetch(`http://localhost:3099/qr/${qrisId}`);
        const html = await pageRes.text();
        console.log('Page response status:', pageRes.status, '| HTML length:', html.length);
        if (!html.includes('Pembayaran QRIS ShopeePay') || !html.includes('25.000')) {
            throw new Error('Checkout HTML rendering failed');
        }
        console.log('✅ TEST 4 Passed (Checkout UI rendered properly)\n');

        console.log('--- TEST 5: Public Status Endpoint (/api/qr-status/:id) ---');
        const pubStatus = await fetch(`http://localhost:3099/api/qr-status/${qrisId}`).then(r => r.json());
        console.log('Public status response:', pubStatus);
        if (pubStatus.status !== 'PENDING' && !pubStatus.success) {
            throw new Error('Public status endpoint failed');
        }
        console.log('✅ TEST 5 Passed\n');

        console.log('--- TEST 6: Logs Endpoint (/api/logs) ---');
        const logsRes = await fetch('http://localhost:3099/api/logs', {
            headers: { 'X-API-Key': authKey }
        }).then(r => r.json());
        console.log('Logs count:', logsRes.logs.length);
        if (!logsRes.success || logsRes.logs.length === 0) {
            throw new Error('Logs endpoint failed');
        }
        console.log('✅ TEST 6 Passed\n');

        console.log('🎉 SEMUA INTEGRATION TEST BERHASIL 100%!');
        process.exit(0);
    } catch (err) {
        console.error('❌ TEST ERROR:', err);
        process.exit(1);
    }
}, 800);
