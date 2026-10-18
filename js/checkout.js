/* =====================================================
   checkout.js — Dual-Scan Checkout Workflow
   ===================================================== */

'use strict';

const CheckoutModule = (() => {

  let studentScanner = null;
  let instrumentScanner = null;
  let currentStudent = null;
  let cart = []; // Array of { id, asset_tag, name, category, condition }

  // ── Student Scanner ─────────────────────────────────

  function startStudentScanner() {
    document.getElementById('student-scanner-inactive').classList.add('hidden');
    document.getElementById('student-scanner-active').classList.remove('hidden');
    document.getElementById('stop-student-scanner').classList.remove('hidden');

    if (studentScanner) return;
    studentScanner = new Html5Qrcode('reader-student');
    Html5Qrcode.getCameras().then(cameras => {
      if (!cameras.length) { toast('No camera found.', 'error'); stopStudentScanner(); return; }
      studentScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        (decodedText) => {
          const txt = decodedText.trim();
          if (window.ScanLogger) ScanLogger.logScan(txt, 'student_badge', 'checkout');
          stopStudentScanner();
          lookupStudent(txt);
        },
        () => {}
      ).catch(err => { toast('Camera error: ' + err, 'error'); stopStudentScanner(); });
    });
  }

  function stopStudentScanner() {
    if (studentScanner) {
      studentScanner.stop().catch(() => {}).finally(() => { studentScanner = null; });
    }
    document.getElementById('student-scanner-inactive').classList.remove('hidden');
    document.getElementById('student-scanner-active').classList.add('hidden');
    document.getElementById('stop-student-scanner').classList.add('hidden');
  }

  function lookupStudentManual() {
    const val = document.getElementById('student-manual-input').value.trim();
    if (!val) { toast('Enter a student number.', 'warning'); return; }
    lookupStudent(val);
    document.getElementById('student-manual-input').value = '';
  }

  // USB scanner support for student field (Enter key)
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('student-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); lookupStudentManual(); }
    });
    document.getElementById('instrument-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); lookupInstrumentManual(); }
    });

    // Set default due date
    document.getElementById('checkout-duedate').value = defaultDueDate();
  });

  async function lookupStudent(studentNumber) {
    try {
      const data = await apiFetch(`/api/students/${encodeURIComponent(studentNumber)}`);

      if (data.status === 'suspended') {
        toast(`⛔ ${data.full_name} is SUSPENDED. Cannot checkout.`, 'error', 5000);
        renderStudentCard(data, true);
        return;
      }

      currentStudent = data;
      renderStudentCard(data, false);

      // Warn if student has overdue items
      const overdueLoans = (data.active_loans || []).filter(l => isOverdue(l.due_date));
      if (overdueLoans.length > 0) {
        toast(`⚠️ ${data.full_name} has ${overdueLoans.length} overdue loan(s).`, 'warning', 5000);
      } else {
        toast(`Student verified: ${data.full_name}`, 'success');
      }
    } catch (err) {
      if (err.message.includes('not found') || err.message.includes('404')) {
        promptQuickRegister(studentNumber);
      } else {
        toast('Lookup error: ' + err.message, 'error');
      }
    }
  }

  function renderStudentCard(student, suspended) {
    const initials = student.full_name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const overdueCount = (student.active_loans || []).filter(l => isOverdue(l.due_date)).length;
    document.getElementById('student-info-area').innerHTML = `
      <div class="student-card ${suspended ? 'suspended' : ''}">
        <div class="student-avatar">${initials}</div>
        <div>
          <div class="name">${student.full_name}
            ${suspended ? '<span class="badge badge-suspended" style="margin-left:0.4rem;">🚫 Suspended</span>' : ''}
            ${overdueCount > 0 ? `<span class="badge badge-overdue" style="margin-left:0.4rem;">🚨 ${overdueCount} Overdue</span>` : ''}
          </div>
          <div class="meta">ID: <span class="font-mono">${student.student_number}</span></div>
          <div class="org">${student.department_or_org || 'No org listed'}</div>
        </div>
        ${!suspended ? '<button class="btn btn-ghost btn-icon" style="margin-left:auto;" onclick="CheckoutModule.clearStudent()" title="Change student">✕</button>' : ''}
      </div>
    `;
  }

  function clearStudent() {
    currentStudent = null;
    document.getElementById('student-info-area').innerHTML = '';
  }

  // ── Quick Register ───────────────────────────────────

  function promptQuickRegister(studentNumber) {
    document.getElementById('qr-stu-number').value = studentNumber;
    document.getElementById('qr-stu-name').value = '';
    document.getElementById('qr-stu-org').value = '';
    document.getElementById('qr-stu-contact').value = '';
    document.getElementById('modal-quick-student').classList.remove('hidden');
  }

  function closeQuickRegister() {
    document.getElementById('modal-quick-student').classList.add('hidden');
  }

  async function saveQuickStudent() {
    const sn = document.getElementById('qr-stu-number').value.trim();
    const fn = document.getElementById('qr-stu-name').value.trim();
    if (!fn) { toast('Full name is required.', 'warning'); return; }
    try {
      const student = await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify({
          student_number: sn,
          full_name: fn,
          department_or_org: document.getElementById('qr-stu-org').value.trim(),
          contact_number: document.getElementById('qr-stu-contact').value.trim(),
        }),
      });
      closeQuickRegister();
      currentStudent = student;
      currentStudent.active_loans = [];
      renderStudentCard(student, false);
      toast(`Student registered: ${student.full_name}`, 'success');
    } catch (err) {
      toast('Registration failed: ' + err.message, 'error');
    }
  }

  // ── Instrument Scanner ───────────────────────────────

  function startInstrumentScanner() {
    if (!currentStudent) { toast('Scan a student ID first.', 'warning'); return; }
    document.getElementById('instrument-scanner-inactive').classList.add('hidden');
    document.getElementById('instrument-scanner-active').classList.remove('hidden');
    document.getElementById('stop-instrument-scanner').classList.remove('hidden');

    if (instrumentScanner) return;
    instrumentScanner = new Html5Qrcode('reader-instrument');
    Html5Qrcode.getCameras().then(cameras => {
      if (!cameras.length) { toast('No camera found.', 'error'); stopInstrumentScanner(); return; }
      instrumentScanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        (decodedText) => {
          const txt = decodedText.trim();
          if (window.ScanLogger) ScanLogger.logScan(txt, 'instrument_tag', 'checkout');
          addInstrumentToCart(txt);
        },
        () => {}
      ).catch(err => { toast('Camera error: ' + err, 'error'); stopInstrumentScanner(); });
    });
  }

  function stopInstrumentScanner() {
    if (instrumentScanner) {
      instrumentScanner.stop().catch(() => {}).finally(() => { instrumentScanner = null; });
    }
    document.getElementById('instrument-scanner-inactive').classList.remove('hidden');
    document.getElementById('instrument-scanner-active').classList.add('hidden');
    document.getElementById('stop-instrument-scanner').classList.add('hidden');
  }

  function lookupInstrumentManual() {
    const val = document.getElementById('instrument-manual-input').value.trim().toUpperCase();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    if (!currentStudent) { toast('Scan a student ID first.', 'warning'); return; }
    addInstrumentToCart(val);
    document.getElementById('instrument-manual-input').value = '';
  }

  async function addInstrumentToCart(assetTag) {
    // Prevent duplicates
    if (cart.find(i => i.asset_tag === assetTag)) {
      toast(`${assetTag} already in cart.`, 'warning'); return;
    }
    try {
      const data = await apiFetch(`/api/instruments/${encodeURIComponent(assetTag)}`);
      if (data.status !== 'available') {
        toast(`${assetTag} is not available (${data.status}).`, 'error'); return;
      }
      cart.push(data);
      renderCart();
      toast(`Added: ${data.asset_tag} — ${data.name}`, 'success');
    } catch (err) {
      toast('Instrument not found: ' + assetTag, 'error');
    }
  }

  function removeFromCart(assetTag) {
    cart = cart.filter(i => i.asset_tag !== assetTag);
    renderCart();
  }

  function renderCart() {
    const area = document.getElementById('cart-area');
    const formArea = document.getElementById('checkout-form-area');

    if (!cart.length) {
      area.innerHTML = '<div class="cart-empty">No instruments added yet.<br/>Scan or type an asset tag above.</div>';
      formArea.classList.add('hidden');
      return;
    }

    formArea.classList.remove('hidden');
    area.innerHTML = `
      <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:0.5rem;">${cart.length} item(s) in cart</div>
      <div class="cart-table-wrapper">
        <table class="data-table">
          <thead><tr><th>Asset Tag</th><th>Name</th><th>Category</th><th>Condition</th><th></th></tr></thead>
          <tbody>
            ${cart.map(item => `
              <tr>
                <td class="font-mono text-cyan">${item.asset_tag}</td>
                <td>${item.name}</td>
                <td>${item.category}</td>
                <td>${statusBadge(item.condition)}</td>
                <td><button class="btn btn-danger btn-icon" onclick="CheckoutModule.removeFromCart('${item.asset_tag}')" title="Remove">✕</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // ── Confirm Checkout ─────────────────────────────────

  async function confirmCheckout() {
    if (!currentStudent) { toast('No student selected.', 'error'); return; }
    if (!cart.length) { toast('Cart is empty.', 'error'); return; }

    const dueDate = document.getElementById('checkout-duedate').value;
    if (!dueDate) { toast('Select a due date.', 'warning'); return; }

    const btn = document.getElementById('confirm-checkout-btn');
    btn.disabled = true; btn.textContent = '⏳ Processing...';

    try {
      const result = await apiFetch('/api/loans/checkout', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentStudent.id,
          borrow_purpose: document.getElementById('checkout-purpose').value.trim(),
          due_date: new Date(dueDate).toISOString(),
          instrument_ids: cart.map(i => i.id),
        }),
      });

      toast(`✅ Checkout successful! Loan #${result.id} — ${result.items.length} item(s)`, 'success', 5000);
      clearAll();
      App.loadStats();
    } catch (err) {
      toast('Checkout failed: ' + err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = '✅ Confirm Checkout';
    }
  }

  function clearAll() {
    currentStudent = null;
    cart = [];
    document.getElementById('student-info-area').innerHTML = '';
    document.getElementById('cart-area').innerHTML = '<div class="cart-empty">No instruments added yet.<br/>Scan or type an asset tag above.</div>';
    document.getElementById('checkout-form-area').classList.add('hidden');
    document.getElementById('checkout-purpose').value = '';
    document.getElementById('checkout-duedate').value = defaultDueDate();
    stopStudentScanner();
    stopInstrumentScanner();
  }

  // ── Public API ───────────────────────────────────────
  return {
    startStudentScanner, stopStudentScanner, lookupStudentManual,
    startInstrumentScanner, stopInstrumentScanner, lookupInstrumentManual,
    removeFromCart, confirmCheckout, clearAll, clearStudent,
    promptQuickRegister, closeQuickRegister, saveQuickStudent,
  };
})();
