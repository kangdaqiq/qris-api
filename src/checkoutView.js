/**
 * ================================================================
 * Halaman Checkout Web UI QRIS Interaktif
 * Responsive, Modern, Bebas Tracker / Backdoor
 * ================================================================
 */

function renderCheckoutHtml(qris) {
    const formattedAmount = new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0
    }).format(qris.amount);

    const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(qris.data)}`;
    const expiresTimestamp = qris.expiresAt.getTime();
    const qrisId = qris.id;
    const isGopay = qris.provider === 'gopay';
    const providerTitle = isGopay ? 'GoPay' : 'ShopeePay';
    const accentHex = isGopay ? '#00aed9' : '#ee4d2d';
    const accentHover = isGopay ? '#0284c7' : '#d73a1e';
    const accentRgbaBg = isGopay ? 'rgba(0, 174, 217, 0.15)' : 'rgba(238, 77, 45, 0.15)';
    const accentRgbaBorder = isGopay ? 'rgba(0, 174, 217, 0.3)' : 'rgba(238, 77, 45, 0.3)';

    return `<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Pembayaran QRIS ${providerTitle} - ${formattedAmount}</title>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Plus Jakarta Sans', sans-serif; }
        body {
            background: #0b1120;
            color: #f8fafc;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            padding: 16px;
        }
        .card {
            background: #1e293b;
            border: 1px solid #334155;
            border-radius: 24px;
            width: 100%;
            max-width: 440px;
            padding: 32px 24px;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.6);
            text-align: center;
        }
        .badge-qris {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            background: ${accentRgbaBg};
            color: ${accentHex};
            font-weight: 700;
            font-size: 13px;
            padding: 6px 16px;
            border-radius: 20px;
            border: 1px solid ${accentRgbaBorder};
            margin-bottom: 18px;
        }
        .amount-title { font-size: 14px; color: #94a3b8; margin-bottom: 4px; }
        .amount-value {
            font-size: 30px;
            font-weight: 800;
            color: #f8fafc;
            letter-spacing: -0.5px;
            margin-bottom: 20px;
        }
        .qr-wrapper {
            background: #ffffff;
            padding: 18px;
            border-radius: 20px;
            display: inline-block;
            box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
            margin-bottom: 20px;
        }
        .qr-wrapper img {
            display: block;
            width: 250px;
            height: 250px;
            border-radius: 8px;
        }
        .timer-box {
            font-size: 14px;
            color: #cbd5e1;
            background: #0f172a;
            padding: 12px 18px;
            border-radius: 14px;
            border: 1px solid #334155;
            margin-bottom: 18px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .timer-val {
            font-weight: 700;
            color: #f59e0b;
            font-family: monospace;
            font-size: 17px;
        }
        .status-badge {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            font-weight: 600;
            font-size: 14px;
            padding: 12px;
            border-radius: 12px;
            margin-bottom: 20px;
            transition: all 0.3s ease;
        }
        .status-pending { background: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); }
        .status-paid { background: rgba(34, 197, 94, 0.15); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.3); }
        .status-expired { background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3); }

        .btn-check {
            width: 100%;
            background: ${accentHex};
            color: #ffffff;
            border: none;
            font-weight: 700;
            font-size: 15px;
            padding: 14px;
            border-radius: 14px;
            cursor: pointer;
            transition: all 0.2s ease;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            box-shadow: 0 4px 12px ${accentRgbaBorder};
        }
        .btn-check:hover { background: ${accentHover}; transform: translateY(-1px); }
        .btn-check:disabled { background: #475569; cursor: not-allowed; opacity: 0.7; transform: none; box-shadow: none; }

        .toggle-box {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            font-size: 13px;
            color: #94a3b8;
            margin-top: 16px;
        }
        .toggle-box input[type="checkbox"] { width: 16px; height: 16px; accent-color: ${accentHex}; cursor: pointer; }

        .spinner {
            width: 18px;
            height: 18px;
            border: 2px solid rgba(255,255,255,0.3);
            border-top-color: #fff;
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
            display: none;
        }
        @keyframes spin { to { transform: rotate(360deg); } }

        .success-box {
            display: none;
            background: rgba(34, 197, 94, 0.1);
            border: 1px solid rgba(34, 197, 94, 0.3);
            border-radius: 14px;
            padding: 18px;
            text-align: left;
            font-size: 13px;
            color: #cbd5e1;
            margin-top: 16px;
        }
        .success-box strong { color: #4ade80; display: block; font-size: 16px; margin-bottom: 8px; }
        .success-row { display: flex; justify-content: space-between; margin-bottom: 6px; }
        .success-row span:first-child { color: #94a3b8; }
        .success-row span:last-child { font-weight: 600; color: #f8fafc; }
    </style>
</head>
<body>
    <div class="card">
        <div class="badge-qris">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
            ${providerTitle} / QRIS Dinamis
        </div>

        <div class="amount-title">Total Pembayaran</div>
        <div class="amount-value">${formattedAmount}</div>

        <div class="qr-wrapper" id="qr-container">
            <img src="${qrImageUrl}" alt="QRIS Code">
        </div>

        <div class="timer-box">
            <span>Batas Waktu Bayar</span>
            <span class="timer-val" id="countdown-timer">--:--</span>
        </div>

        <div class="status-badge status-pending" id="status-badge">
            <span id="status-icon">⏳</span>
            <span id="status-text">Menunggu Pembayaran</span>
        </div>

        <button class="btn-check" id="btn-check" onclick="checkPaymentStatus()">
            <span class="spinner" id="btn-spinner"></span>
            <span id="btn-label">🔄 Cek Status Pembayaran</span>
        </button>

        <div class="toggle-box">
            <input type="checkbox" id="chk-auto" onchange="toggleAutoPoll(this)">
            <label for="chk-auto">Auto-cek tiap 8 detik</label>
        </div>

        <div class="success-box" id="success-box">
            <strong>✅ Pembayaran Berhasil!</strong>
            <div class="success-row">
                <span>Resi / ID Transaksi:</span>
                <span id="tx-id">-</span>
            </div>
            <div class="success-row">
                <span>Penerbit / Sumber:</span>
                <span id="tx-issuer">-</span>
            </div>
            <div class="success-row">
                <span>Waktu Pembayaran:</span>
                <span id="tx-time">-</span>
            </div>
        </div>
    </div>

    <script>
        const expiresAt = ${expiresTimestamp};
        const qrisId = "${qrisId}";
        let isPaid = false;
        let isExpired = false;
        let isChecking = false;
        let pollInterval = null;

        function updateCountdown() {
            if (isPaid) return;
            const now = Date.now();
            const diff = expiresAt - now;

            if (diff <= 0) {
                isExpired = true;
                document.getElementById('countdown-timer').innerText = "00:00";
                document.getElementById('status-badge').className = "status-badge status-expired";
                document.getElementById('status-icon').innerText = "❌";
                document.getElementById('status-text').innerText = "QRIS Kedaluwarsa";
                document.getElementById('btn-check').disabled = true;
                stopAutoPoll();
                return;
            }

            const minutes = Math.floor(diff / 60000);
            const seconds = Math.floor((diff % 60000) / 1000);
            document.getElementById('countdown-timer').innerText = 
                String(minutes).padStart(2, '0') + ":" + String(seconds).padStart(2, '0');
        }

        const countdownInterval = setInterval(updateCountdown, 1000);
        updateCountdown();

        async function checkPaymentStatus() {
            if (isChecking || isPaid || isExpired) return;
            isChecking = true;

            const btn = document.getElementById('btn-check');
            const spinner = document.getElementById('btn-spinner');
            const label = document.getElementById('btn-label');

            btn.disabled = true;
            spinner.style.display = 'inline-block';
            label.innerText = 'Memeriksa mutasi...';

            try {
                const response = await fetch('/api/qr-status/' + qrisId);
                const data = await response.json();

                if (data.success && data.paid) {
                    onPaymentSuccess(data.transaction);
                } else if (data.status === 'EXPIRED') {
                    isExpired = true;
                    updateCountdown();
                } else {
                    document.getElementById('status-text').innerText = "Belum terdeteksi (Coba lagi sesaat lagi)";
                    setTimeout(() => {
                        if (!isPaid && !isExpired) {
                            document.getElementById('status-text').innerText = "Menunggu Pembayaran";
                        }
                    }, 2500);
                }
            } catch (err) {
                console.error('Error cek status:', err);
            } finally {
                isChecking = false;
                if (!isPaid && !isExpired) {
                    btn.disabled = false;
                }
                spinner.style.display = 'none';
                label.innerText = '🔄 Cek Status Pembayaran';
            }
        }

        function onPaymentSuccess(tx) {
            isPaid = true;
            stopAutoPoll();
            clearInterval(countdownInterval);

            document.getElementById('status-badge').className = "status-badge status-paid";
            document.getElementById('status-icon').innerText = "🟢";
            document.getElementById('status-text').innerText = "Pembayaran Lunas";

            const btn = document.getElementById('btn-check');
            btn.style.display = 'none';

            if (tx) {
                document.getElementById('tx-id').innerText = tx.transactionId || tx.orderSn || '-';
                document.getElementById('tx-issuer').innerText = tx.issuer || 'ShopeePay / Bank';
                document.getElementById('tx-time').innerText = tx.time ? new Date(tx.time).toLocaleString('id-ID') : '-';
                document.getElementById('success-box').style.display = 'block';
            }
        }

        function startAutoPoll() {
            stopAutoPoll();
            pollInterval = setInterval(() => {
                if (!isChecking && !isPaid && !isExpired) {
                    checkPaymentStatus();
                }
            }, 8000);
        }

        function stopAutoPoll() {
            if (pollInterval) {
                clearInterval(pollInterval);
                pollInterval = null;
            }
        }

        function toggleAutoPoll(chk) {
            if (chk.checked) {
                startAutoPoll();
            } else {
                stopAutoPoll();
            }
        }
    </script>
</body>
</html>`;
}

module.exports = { renderCheckoutHtml };
