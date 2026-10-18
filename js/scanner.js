/* =====================================================
   scanner.js — QR Code Optical Scan Logging Helper
   Automatically logs every optical QR code capture to /api/scans (tbl_scan_logs)
   ===================================================== */
window.ScanLogger = {
  logScan(payload, scanType = 'unknown', context = 'general') {
    if (!payload || typeof payload !== 'string' || !payload.trim()) return;
    try {
      const cleanPayload = payload.trim();
      let user = null;
      if (typeof State !== 'undefined' && State.getCurrentUser) {
        user = State.getCurrentUser();
      }

      fetch('/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanned_payload: cleanPayload,
          scan_type: scanType,
          action_context: context,
          user_id: user ? user.id : null
        })
      })
      .then(r => r.json())
      .then(data => {
        if (data && data.success) {
          console.log(`[ScanLogger] ✅ Scan recorded in tbl_scan_logs (ID #${data.scan_id}):`, cleanPayload, `(${scanType})`);
        }
      })
      .catch(err => console.warn('[ScanLogger] Failed to log scan:', err));
    } catch (e) {
      console.warn('[ScanLogger] Exception in logScan:', e);
    }
  }
};
