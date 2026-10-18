/* =====================================================
   returns.js — One-Scan Return Workflow
   ===================================================== */

'use strict';

const ReturnModule = (() => {

  let returnScanner = null;
  let activeReturn = null; // { loan_item_id, instrument_id, ... }
  let selectedCondition = null;

  // ── Scanner ──────────────────────────────────────────

  function startScanner() {
    document.getElementById('return-scanner-inactive').classList.add('hidden');
    document.getElementById('return-scanner-active').classList.remove('hidden');
    document.getElementById('stop-return-scanner').classList.remove('hidden');

    if (returnScanner) return;
    returnScanner = new Html5Qrcode('reader-return');
    Html5Qrcode.getCameras().then(cameras => {
      if (!cameras.length) { toast('No camera found.', 'error'); stopScanner(); return; }
      returnScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        (decodedText) => {
          const txt = decodedText.trim();
          if (window.ScanLogger) ScanLogger.logScan(txt, 'instrument_tag', 'return');
          stopScanner();
          lookupReturn(txt);
        },
        () => {}
      ).catch(err => { toast('Camera error: ' + err, 'error'); stopScanner(); });
    });
  }

  function stopScanner() {
    if (returnScanner) {
      returnScanner.stop().catch(() => {}).finally(() => { returnScanner = null; });
    }
    document.getElementById('return-scanner-inactive').classList.remove('hidden');
    document.getElementById('return-scanner-active').classList.add('hidden');
    document.getElementById('stop-return-scanner').classList.add('hidden');
  }

  function lookupManual() {
    const val = document.getElementById('return-manual-input').value.trim().toUpperCase();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    lookupReturn(val);
    document.getElementById('return-manual-input').value = '';
  }

  // USB scanner Enter-key support
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('return-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); lookupManual(); }
    });
  });

  // ── Lookup ───────────────────────────────────────────

  async function lookupReturn(assetTag) {
    try {
      const data = await apiFetch(`/api/loans/scan/${encodeURIComponent(assetTag)}`);

      if (!data.active_loan) {
        toast(`${assetTag} has no active loan — already returned or not borrowed.`, 'warning');
        renderNoLoan(data.instrument);
        return;
      }

      activeReturn = data.active_loan;
      selectedCondition = null;
      renderReturnInfo(data.active_loan);
      toast(`Found loan for: ${data.active_loan.borrower_name}`, 'info');
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  function renderReturnInfo(loan) {
    const overdue = loan.is_overdue;
    const daysOverdue = overdue
      ? Math.floor((Date.now() - new Date(loan.due_date)) / 86400000)
      : 0;

    document.getElementById('return-info-area').innerHTML = `
      <div class="return-info-card">
        ${overdue ? `
          <div class="overdue-banner">
            🚨 OVERDUE by ${daysOverdue} day(s) — Due: ${fmtDate(loan.due_date)}
          </div>
        ` : ''}
        <div style="display:flex;gap:1rem;align-items:flex-start;">
          <div style="flex:1;">
            <div style="font-size:0.75rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;">Instrument</div>
            <div style="font-weight:700;font-size:1rem;">${loan.instrument_name}</div>
            <div class="font-mono" style="font-size:0.8rem;color:var(--accent-cyan);">${loan.asset_tag}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);margin-top:0.25rem;">${loan.category}</div>
          </div>
          <div style="flex:1;">
            <div style="font-size:0.75rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;">Borrower</div>
            <div style="font-weight:700;">${loan.borrower_name}</div>
            <div class="font-mono" style="font-size:0.8rem;color:var(--text-secondary);">${loan.student_number}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${loan.department_or_org || ''}</div>
          </div>
        </div>
        <hr class="divider" />
        <div style="display:flex;gap:2rem;font-size:0.8rem;">
          <div>
            <span class="text-muted">Borrowed: </span>
            <span>${fmtDate(loan.borrowed_at)}</span>
          </div>
          <div>
            <span class="text-muted">Due: </span>
            <span style="color:${overdue ? 'var(--accent-rose)' : 'inherit'}">${fmtDate(loan.due_date)}</span>
          </div>
        </div>
        ${loan.borrow_purpose ? `<div style="font-size:0.8rem;color:var(--text-muted);">Purpose: ${loan.borrow_purpose}</div>` : ''}
      </div>
    `;

    document.getElementById('return-condition-area').classList.remove('hidden');
    document.getElementById('return-remarks').value = '';
    document.getElementById('confirm-return-btn').disabled = true;

    // Reset condition buttons
    ['good', 'damaged', 'missing'].forEach(c => {
      document.getElementById(`cond-${c}`).className = 'condition-btn';
    });
  }

  function renderNoLoan(instrument) {
    document.getElementById('return-info-area').innerHTML = `
      <div class="return-info-card">
        <div style="color:var(--accent-emerald);font-weight:600;">✅ Already Available</div>
        <div style="font-weight:700;">${instrument?.name || 'Unknown'}</div>
        <div class="font-mono text-cyan">${instrument?.asset_tag || ''}</div>
        <div style="font-size:0.8rem;color:var(--text-muted);">This instrument is not currently on loan.</div>
      </div>
    `;
    document.getElementById('return-condition-area').classList.add('hidden');
  }

  // ── Condition Selection ──────────────────────────────

  function selectCondition(condition) {
    selectedCondition = condition;
    ['good', 'damaged', 'missing'].forEach(c => {
      const btn = document.getElementById(`cond-${c}`);
      btn.className = c === condition ? `condition-btn selected-${c}` : 'condition-btn';
    });
    document.getElementById('confirm-return-btn').disabled = false;
  }

  // ── Confirm Return ───────────────────────────────────

  async function confirmReturn() {
    if (!activeReturn || !selectedCondition) {
      toast('Select a condition first.', 'warning'); return;
    }

    const btn = document.getElementById('confirm-return-btn');
    btn.disabled = true; btn.textContent = '⏳ Processing...';

    try {
      await apiFetch('/api/loans/return', {
        method: 'POST',
        body: JSON.stringify({
          loan_item_id: activeReturn.loan_item_id,
          instrument_id: activeReturn.instrument_id,
          return_condition: selectedCondition,
          remarks: document.getElementById('return-remarks').value.trim(),
        }),
      });

      toast(`✅ Return recorded — ${activeReturn.asset_tag} is now ${selectedCondition === 'good' ? 'available' : selectedCondition}.`, 'success', 5000);
      reset();
      App.loadStats();
    } catch (err) {
      toast('Return failed: ' + err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = '📥 Confirm Return';
    }
  }

  function reset() {
    activeReturn = null;
    selectedCondition = null;
    document.getElementById('return-info-area').innerHTML =
      '<div class="cart-empty">Scan an instrument to see active loan details.</div>';
    document.getElementById('return-condition-area').classList.add('hidden');
    document.getElementById('return-manual-input').value = '';
    stopScanner();
  }

  // ── Public API ───────────────────────────────────────
  return { startScanner, stopScanner, lookupManual, selectCondition, confirmReturn, reset };
})();
