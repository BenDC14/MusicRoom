/* =====================================================
   scanner.js — Instant Full-Res QR Auto-Scanner & Audit Logger
   - Automatically logs every scan to /api/scans (tbl_scan_logs)
   - Captures full native webcam resolution via getUserMedia
   - Multi-pass jsQR decoder with real-time contrast stretching &
     sharpening tailored for older fixed-focus USB webcams
   - Draws live green lock-on bounding box + subtle beep on detection
   ===================================================== */

'use strict';

window.ScanLogger = {
  logScan(payload, scanType = 'unknown', context = 'general') {
    if (!payload || typeof payload !== 'string' || !payload.trim()) return;
    try {
      const cleanPayload = payload.trim();
      let user = null;
      if (typeof State !== 'undefined' && State.getCurrentUser) {
        user = State.getCurrentUser();
      }

      const doFetch = (typeof window.apiFetch === 'function') ? window.apiFetch : fetch;
      const token = (typeof window.getAuthToken === 'function') ? window.getAuthToken() : '';
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      doFetch('/api/scans', {
        method: 'POST',
        headers,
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
          console.log(`[ScanLogger] Scan recorded in tbl_scan_logs (ID #${data.scan_id}):`, cleanPayload, `(${scanType})`);
        }
      })
      .catch(err => console.warn('[ScanLogger] Failed to log scan:', err));
    } catch (e) {
      console.warn('[ScanLogger] Exception in logScan:', e);
    }
  }
};

window.ScannerModule = {
  mediaStream: null,
  scanTimer: null,
  captureCanvas: null,
  captureCtx: null,
  barcodeDetector: null,
  activeCallback: null,
  activeMode: null, // 'student' or 'instrument'
  isScanning: false,
  _handled: false,
  _frameTick: 0,

  setupManualInput() {
    const input = document.getElementById('scanner-manual-input');
    const btn = document.getElementById('scanner-manual-btn');
    const camSel = document.getElementById('scanner-camera-select');
    const fileBtn = document.getElementById('scanner-file-btn');
    const fileInput = document.getElementById('scanner-file-input');

    if (input && !input._hasScannerListener) {
      input._hasScannerListener = true;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.submitManual();
        }
      });
    }
    if (btn && !btn._hasScannerListener) {
      btn._hasScannerListener = true;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.submitManual();
      });
    }
    if (camSel && !camSel._hasScannerListener) {
      camSel._hasScannerListener = true;
      camSel.addEventListener('change', async (e) => {
        const chosenId = e.target.value;
        if (chosenId) {
          const lbl = camSel.options[camSel.selectedIndex]?.text || 'Selected Camera';
          await this.startCameraStream(chosenId, lbl);
        }
      });
    }
    if (fileBtn && fileInput && !fileBtn._hasScannerListener) {
      fileBtn._hasScannerListener = true;
      fileBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        fileInput.value = '';
        if (file) await this.scanImageFile(file);
      });
    }
  },

  setStatus(text, isError = false) {
    const el = document.getElementById('scanner-status');
    if (el) {
      el.textContent = text;
      el.className = isError
        ? 'text-red-600 font-semibold truncate'
        : 'text-slate-600 font-medium truncate';
    }
  },

  setIdleUI(isIdle, messageHtml = '') {
    const wrap = document.getElementById('scanner-reader-wrap');
    const msgEl = document.getElementById('scanner-message');
    if (wrap) {
      wrap.classList.toggle('scanner-idle', isIdle);
    }
    if (msgEl) {
      msgEl.innerHTML = messageHtml || '';
    }
  },

  clearOverlay() {
    const overlay = document.getElementById('scanner-overlay-canvas');
    if (overlay && overlay.getContext) {
      const ctx = overlay.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
    }
  },

  drawDetectionBox(location, srcWidth, srcHeight, isError = false) {
    if (!location) return;
    const video = document.getElementById('scanner-video');
    const overlay = document.getElementById('scanner-overlay-canvas');
    if (!video || !overlay || !overlay.getContext) return;

    const dispW = video.clientWidth || overlay.clientWidth || srcWidth;
    const dispH = video.clientHeight || overlay.clientHeight || srcHeight;
    if (!dispW || !dispH || !srcWidth || !srcHeight) return;

    overlay.width = dispW;
    overlay.height = dispH;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    // Account for CSS object-fit: cover scaling & centering
    const scale = Math.max(dispW / srcWidth, dispH / srcHeight);
    const offsetX = (dispW - srcWidth * scale) / 2;
    const offsetY = (dispH - srcHeight * scale) / 2;

    const mapPt = (pt) => ({
      x: pt.x * scale + offsetX,
      y: pt.y * scale + offsetY
    });

    const pts = [
      mapPt(location.topLeftCorner),
      mapPt(location.topRightCorner),
      mapPt(location.bottomRightCorner),
      mapPt(location.bottomLeftCorner),
    ];

    ctx.clearRect(0, 0, dispW, dispH);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = isError ? '#ef4444' : '#22c55e';
    ctx.fillStyle = isError ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 197, 94, 0.16)';
    ctx.fill();
    ctx.stroke();
  },

  playBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, ctx.currentTime); // crisp C6 beep
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 250);
    } catch (_) {}
  },

  playErrorBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 300);
    } catch (_) {}
  },

  /**
   * Contrast-stretches luminance across [0..255] and applies a 3x3 sharpening kernel
   * to rescue blurry / low-contrast frames from older fixed-focus webcams.
   */
  enhanceGrayscaleContrastSharpen(srcRgba, width, height) {
    const len = width * height;
    const gray = new Uint8ClampedArray(len);
    let min = 255;
    let max = 0;

    for (let i = 0, p = 0; i < len; i++, p += 4) {
      const lum = (77 * srcRgba[p] + 150 * srcRgba[p + 1] + 29 * srcRgba[p + 2]) >> 8;
      gray[i] = lum;
      if (lum < min) min = lum;
      if (lum > max) max = lum;
    }

    const range = max - min;
    if (range > 8) {
      const scale = 255 / range;
      for (let i = 0; i < len; i++) {
        gray[i] = Math.min(255, Math.max(0, Math.round((gray[i] - min) * scale)));
      }
    }

    const out = new Uint8ClampedArray(srcRgba.length);
    for (let y = 0; y < height; y++) {
      const yUp = y > 0 ? y - 1 : 0;
      const yDn = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x++) {
        const xLt = x > 0 ? x - 1 : 0;
        const xRt = x < width - 1 ? x + 1 : width - 1;
        const idx = y * width + x;

        // 3x3 Unsharp/Sharpen kernel: 5*center - top - bottom - left - right
        let v = 5 * gray[idx]
              - gray[yUp * width + x]
              - gray[yDn * width + x]
              - gray[y * width + xLt]
              - gray[y * width + xRt];
        if (v < 0) v = 0;
        else if (v > 255) v = 255;

        const p = idx * 4;
        out[p] = v;
        out[p + 1] = v;
        out[p + 2] = v;
        out[p + 3] = 255;
      }
    }
    return out;
  },

  /**
   * Decodes an RGBA buffer via jsQR across multiple passes:
   *  1) Raw full frame
   *  2) Contrast-stretched + sharpened full frame
   *  3) Center 65% cropped + sharpened region (every 2nd tick, helps distant small QRs)
   */
  decodeBufferMultiPass(rgba, width, height, frameTick = 0) {
    if (typeof jsQR !== 'function' || !rgba || !width || !height) return null;

    // Pass 1: Raw full resolution
    let hit = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
    if (hit && hit.data) {
      return { data: hit.data, location: hit.location, pass: 'raw' };
    }

    // Pass 2: Contrast-stretched + sharpened grayscale full resolution
    const sharp = this.enhanceGrayscaleContrastSharpen(rgba, width, height);
    hit = jsQR(sharp, width, height, { inversionAttempts: 'attemptBoth' });
    if (hit && hit.data) {
      return { data: hit.data, location: hit.location, pass: 'sharpened' };
    }

    // Pass 3: Center 65% crop on sharpened buffer (maps coordinates back to full frame)
    if (frameTick % 2 === 0 && width >= 160 && height >= 160) {
      const cw = Math.floor(width * 0.65);
      const ch = Math.floor(height * 0.65);
      const ox = Math.floor((width - cw) / 2);
      const oy = Math.floor((height - ch) / 2);
      const crop = new Uint8ClampedArray(cw * ch * 4);
      for (let y = 0; y < ch; y++) {
        const srcOff = ((oy + y) * width + ox) * 4;
        const dstOff = (y * cw) * 4;
        crop.set(sharp.subarray(srcOff, srcOff + cw * 4), dstOff);
      }
      hit = jsQR(crop, cw, ch, { inversionAttempts: 'attemptBoth' });
      if (hit && hit.data) {
        const shift = (pt) => pt ? ({ x: pt.x + ox, y: pt.y + oy }) : pt;
        const loc = hit.location ? {
          topLeftCorner: shift(hit.location.topLeftCorner),
          topRightCorner: shift(hit.location.topRightCorner),
          bottomRightCorner: shift(hit.location.bottomRightCorner),
          bottomLeftCorner: shift(hit.location.bottomLeftCorner),
        } : null;
        return { data: hit.data, location: loc, pass: 'center-crop' };
      }
    }

    return null;
  },

  async stopStream() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    this.isScanning = false;
    if (this.mediaStream) {
      try {
        this.mediaStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      } catch (_) {}
      this.mediaStream = null;
    }
    const video = document.getElementById('scanner-video');
    if (video) {
      try { video.pause(); } catch (_) {}
      video.srcObject = null;
    }
    this.clearOverlay();
    this.setIdleUI(true);
  },

  async handleDecoded(decodedText, detectionMeta = null) {
    if (this._handled) return;
    const clean = (decodedText || '').trim();
    if (!clean) return;

    this._handled = true;
    const cb = this.activeCallback;
    const mode = this.activeMode || 'unknown';
    const scanType = mode === 'student' ? 'student_badge' : 'instrument_tag';
    const context = (typeof App !== 'undefined' && App.activeTab) ? App.activeTab : 'scanner';
    const isManual = Boolean(detectionMeta && detectionMeta.isManual);

    // Manual custodian fallback bypasses optical signature verification
    if (isManual) {
      if (window.ScanLogger) ScanLogger.logScan(clean, scanType, context);
      await this.close();
      if (typeof cb === 'function') cb(clean);
      return;
    }

    // All optical scans (live camera & Scan QR Image) must pass HMAC-SHA256 verification
    let verifiedId = clean;
    if (typeof State !== 'undefined' && typeof State.verifyScannedQr === 'function') {
      const ver = await State.verifyScannedQr(clean, mode, context);
      if (!ver.valid) {
        if (detectionMeta && detectionMeta.location) {
          this.drawDetectionBox(detectionMeta.location, detectionMeta.width, detectionMeta.height, true);
        }
        this.playErrorBeep();
        this.setStatus(ver.error, true);
        if (typeof toast === 'function') toast(ver.error, 'error', 4500);

        if (detectionMeta && detectionMeta.fromCamera) {
          await new Promise(r => setTimeout(r, 1350));
          const modal = document.getElementById('scanner-modal');
          if (!this.isScanning || !modal || modal.style.display === 'none') return;
          this.clearOverlay();
          this._handled = false;
          this.scheduleNextTick();
          return;
        }

        const safeMsg = String(ver.error || 'Unauthorized QR code.').replace(/[<>&]/g, '');
        this.setIdleUI(true, `<div class="p-8 text-center text-red-400 text-xs font-semibold leading-relaxed">${safeMsg}</div>`);
        this._handled = false;
        return;
      }
      verifiedId = ver.id;
    }

    if (detectionMeta && detectionMeta.location) {
      this.drawDetectionBox(detectionMeta.location, detectionMeta.width, detectionMeta.height, false);
    }
    if (detectionMeta && detectionMeta.fromCamera) {
      this.playBeep();
      this.setStatus(`Verified: ${verifiedId}`);
      await new Promise(r => setTimeout(r, 220));
    }

    await this.close();
    if (typeof cb === 'function') {
      cb(verifiedId);
    }
  },

  submitManual() {
    const input = document.getElementById('scanner-manual-input');
    if (!input) return;
    const val = input.value.trim();
    if (!val) {
      if (typeof toast === 'function') toast('Please enter a barcode or ID.', 'warning');
      return;
    }
    this.handleDecoded(val, { isManual: true });
  },

  formatCameraError(err) {
    const msg = (err && (err.message || err.name || String(err))) || '';
    if (!window.isSecureContext) {
      return {
        short: 'Insecure URL — camera blocked',
        detail: 'Camera access requires <strong>http://localhost:3000</strong> or HTTPS. Open on localhost or enter the code manually below.'
      };
    }
    if (/NotAllowedError|PermissionDenied|permission/i.test(msg)) {
      return {
        short: 'Camera permission denied',
        detail: 'Click the camera/lock icon in your browser address bar to allow camera access, or type the code manually below.'
      };
    }
    if (/NotReadableError|TrackStartError|in use|busy|Could not start video source/i.test(msg)) {
      return {
        short: 'Camera in use by another app',
        detail: 'Close Zoom, Teams, Discord, OBS, or Windows Camera app and reopen the scanner, or use <strong>Scan QR Image</strong> / manual input.'
      };
    }
    if (/NotFoundError|Requested device not found|no camera/i.test(msg)) {
      return {
        short: 'No webcam detected',
        detail: 'No camera was detected. Use <strong>Scan QR Image</strong> or type the code manually below.'
      };
    }
    return {
      short: 'Camera unavailable',
      detail: `Camera could not start (${msg || 'unknown error'}). Use <strong>Scan QR Image</strong> or type the code manually below.`
    };
  },

  pickPreferredCamera(cameras) {
    if (!cameras || !cameras.length) return null;
    const isVirtual = (label) => /obs|virtual|snap|manycam|droidcam|ndi/i.test(label || '');
    const physical = cameras.find(c => !isVirtual(c.label));
    return physical || cameras[0];
  },

  async acquireMediaStream(deviceId) {
    const candidates = deviceId ? [
      { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { deviceId: { exact: deviceId } }, audio: false },
    ] : [
      { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: true, audio: false },
    ];

    let lastErr = null;
    for (const constraints of candidates) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
        if (/NotAllowedError|PermissionDenied/i.test(err && (err.name || err.message || ''))) {
          throw err;
        }
      }
    }
    throw lastErr || new Error('Unable to acquire camera stream.');
  },

  scheduleNextTick() {
    if (!this.isScanning || this._handled) return;
    this.scanTimer = setTimeout(() => this.processVideoFrame(), 80); // ~12.5 fps
  },

  async processVideoFrame() {
    if (!this.isScanning || this._handled) return;
    const video = document.getElementById('scanner-video');
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      this.scheduleNextTick();
      return;
    }

    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!this.captureCanvas) {
      this.captureCanvas = document.createElement('canvas');
      this.captureCtx = this.captureCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (this.captureCanvas.width !== w || this.captureCanvas.height !== h) {
      this.captureCanvas.width = w;
      this.captureCanvas.height = h;
    }

    try {
      this.captureCtx.drawImage(video, 0, 0, w, h);

      // Optional native BarcodeDetector pass when supported by browser
      if (this.barcodeDetector) {
        try {
          const codes = await this.barcodeDetector.detect(this.captureCanvas);
          if (codes && codes.length > 0 && codes[0].rawValue) {
            const pts = codes[0].cornerPoints;
            const loc = (pts && pts.length >= 4) ? {
              topLeftCorner: pts[0], topRightCorner: pts[1],
              bottomRightCorner: pts[2], bottomLeftCorner: pts[3],
            } : null;
            await this.handleDecoded(codes[0].rawValue, { location: loc, width: w, height: h, fromCamera: true });
            return;
          }
        } catch (_) {}
      }

      const imgData = this.captureCtx.getImageData(0, 0, w, h);
      const match = this.decodeBufferMultiPass(imgData.data, w, h, this._frameTick++);
      if (match && match.data) {
        await this.handleDecoded(match.data, { location: match.location, width: w, height: h, fromCamera: true });
        return;
      }
    } catch (err) {
      console.warn('[ScannerModule] Frame decode warning:', err);
    }

    this.scheduleNextTick();
  },

  async startCameraStream(deviceId = null, labelHint = 'USB Camera') {
    await this.stopStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const formatted = this.formatCameraError(new Error(!window.isSecureContext ? 'Insecure' : 'No mediaDevices'));
      this.setStatus(formatted.short, true);
      this.setIdleUI(true, `<div class="p-8 text-center text-slate-300 text-xs leading-relaxed">${formatted.detail}</div>`);
      return false;
    }

    this.setStatus(`Starting ${labelHint}...`);
    try {
      const stream = await this.acquireMediaStream(deviceId);
      if (this._handled) {
        stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        return false;
      }

      this.mediaStream = stream;
      const track = stream.getVideoTracks()[0];
      if (track && track.applyConstraints) {
        try {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        } catch (_) {}
      }

      const video = document.getElementById('scanner-video');
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }

      if (!this.barcodeDetector && typeof window.BarcodeDetector === 'function') {
        try {
          this.barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (_) {
          this.barcodeDetector = null;
        }
      }

      this.isScanning = true;
      this._frameTick = 0;
      this.setIdleUI(false);

      const activeLabel = (track && track.label) ? track.label : labelHint;
      const updateRes = () => {
        if (!this.isScanning) return;
        const vw = video && video.videoWidth;
        const vh = video && video.videoHeight;
        if (vw && vh) {
          this.setStatus(`Live: ${activeLabel} (${vw}x${vh}) — Auto-scanning`);
        } else {
          this.setStatus(`Live: ${activeLabel} — Auto-scanning`);
        }
      };
      setTimeout(updateRes, 250);
      setTimeout(updateRes, 1000);

      this.scheduleNextTick();
      return true;
    } catch (err) {
      await this.stopStream();
      const formatted = this.formatCameraError(err);
      this.setStatus(formatted.short, true);
      this.setIdleUI(true, `<div class="p-8 text-center text-slate-300 text-xs leading-relaxed">${formatted.detail}</div>`);
      return false;
    }
  },

  async scanImageFile(file) {
    this.setStatus(`Scanning image: ${file.name}...`);
    await this.stopStream();

    // Try sharpened jsQR image pipeline first
    try {
      const url = URL.createObjectURL(file);
      const decoded = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth || img.width;
            c.height = img.naturalHeight || img.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, c.width, c.height);
            const hit = this.decodeBufferMultiPass(data.data, c.width, c.height, 0);
            resolve(hit ? hit.data : null);
          } catch (_) {
            resolve(null);
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
      if (decoded) {
        await this.handleDecoded(decoded, { fromFile: true });
        return;
      }
    } catch (_) {}

    // Fallback to Html5Qrcode.scanFile if loaded
    if (typeof Html5Qrcode !== 'undefined') {
      try {
        const qr = new Html5Qrcode('scanner-reader', { verbose: false });
        const result = await qr.scanFile(file, false);
        try { qr.clear(); } catch (_) {}
        if (result) {
          await this.handleDecoded(result, { fromFile: true });
          return;
        }
      } catch (_) {}
    }

    this.setStatus('No QR code found in image', true);
    this.setIdleUI(true, '<div class="p-8 text-center text-slate-300 text-xs leading-relaxed">Could not detect a QR code in that image. Try a clearer image or type the code below.</div>');
    if (typeof toast === 'function') toast('No QR code detected in selected image.', 'warning');
  },

  async populateCameraSelector(selectedDeviceId = null) {
    const camSel = document.getElementById('scanner-camera-select');
    if (!camSel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const cameras = devices.filter(d => d.kind === 'videoinput');
    if (cameras.length > 0 && cameras.some(c => c.label)) {
      camSel.innerHTML = cameras.map((c, idx) => {
        const lbl = c.label || `Camera ${idx + 1}`;
        const sel = (selectedDeviceId && c.deviceId === selectedDeviceId) ? 'selected' : '';
        return `<option value="${c.deviceId}" ${sel}>${lbl}</option>`;
      }).join('');
      camSel.classList.remove('hidden');
    }
    return cameras;
  },

  async open(mode = 'instrument', callback = null) {
    this._handled = false;
    this.activeMode = mode;
    this.activeCallback = callback;

    const modal = document.getElementById('scanner-modal');
    if (!modal) return;
    modal.style.display = 'flex';

    const titleEl = document.getElementById('scanner-modal-title');
    const descEl = document.getElementById('scanner-modal-desc');
    const inputEl = document.getElementById('scanner-manual-input');
    const camSel = document.getElementById('scanner-camera-select');

    if (titleEl) {
      titleEl.textContent = mode === 'student' ? 'Scan Borrower QR Pass' : 'Scan Instrument Asset Tag';
    }
    if (descEl) {
      descEl.textContent = mode === 'student'
        ? 'Point camera at the borrower QR pass or enter ID.'
        : 'Point camera at the instrument QR label or enter asset tag.';
    }
    if (inputEl) {
      inputEl.value = '';
      inputEl.placeholder = mode === 'student' ? 'e.g. 2024-0001' : 'e.g. FLUTE-001';
      setTimeout(() => inputEl.focus(), 150);
    }
    if (camSel) {
      camSel.innerHTML = '';
      camSel.classList.add('hidden');
    }

    this.setupManualInput();
    this.setIdleUI(true);
    this.setStatus('Checking cameras...');

    if (typeof jsQR !== 'function') {
      this.setStatus('QR decoder missing', true);
      this.setIdleUI(true, '<div class="p-8 text-center text-slate-300 text-xs">QR decoder library failed to load. Please type the code manually below.</div>');
      return;
    }

    const cameras = (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices)
      ? (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput')
      : [];

    const hasLabels = cameras.some(c => c.label);
    if (cameras.length > 0 && hasLabels) {
      const preferred = this.pickPreferredCamera(cameras);
      await this.populateCameraSelector(preferred.deviceId);
      await this.startCameraStream(preferred.deviceId, preferred.label || 'USB Camera');
    } else {
      // Request stream first to unlock camera labels & permissions
      const ok = await this.startCameraStream(null, 'Webcam');
      if (ok && this.mediaStream) {
        const track = this.mediaStream.getVideoTracks()[0];
        const activeId = track && track.getSettings ? track.getSettings().deviceId : null;
        const refreshed = await this.populateCameraSelector(activeId);
        // If browser defaulted to a virtual camera when a physical USB camera exists, switch to physical automatically
        const preferred = this.pickPreferredCamera(refreshed);
        if (preferred && activeId && preferred.deviceId !== activeId && !this._handled) {
          await this.populateCameraSelector(preferred.deviceId);
          await this.startCameraStream(preferred.deviceId, preferred.label || 'USB Camera');
        }
      }
    }
  },

  async close() {
    this._handled = true;
    const modal = document.getElementById('scanner-modal');
    if (modal) {
      modal.style.display = 'none';
    }
    await this.stopStream();
    this.activeCallback = null;
  }
};
