/* =========================================================
   app.js — ChoraleVault Main Application Controller
   ========================================================= */

'use strict';

// ── Global Utility Helpers ─────────────────────────────────
function escHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escJs(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function initials(name) {
  return (name || '').split(' ').filter(Boolean).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '--';
}

function fmtDateTime(dt) {
  if (!dt) return '—';
  return new Date(dt).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtDate(dt) {
  if (!dt) return '—';
  return new Date(dt).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function isOverdue(dt) {
  return Boolean(dt && new Date(dt) < new Date());
}

function defaultDueDateTime(hours) {
  const hrs = Number(hours || (State.settings && State.settings.default_loan_hours) || 24);
  const d = new Date(Date.now() + hrs * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function borrowerTypeLabel(type) {
  if (type === 'instructor') return 'Instructor';
  if (type === 'staff') return 'Chorale Staff';
  return 'Student';
}

function badge(status) {
  const map = {
    available: 'badge-available',
    borrowed: 'badge-borrowed',
    maintenance: 'badge-maintenance',
    missing: 'badge-missing',
    active: 'badge-active',
    returned: 'badge-returned',
    overdue: 'badge-overdue',
    good: 'badge-good',
    fair: 'badge-fair',
    damaged: 'badge-damaged',
    suspended: 'badge-suspended',
    student: 'badge-student',
    instructor: 'badge-instructor',
    staff: 'badge-staff',
  };
  const cls = map[status] || 'badge';
  return `<span class="badge ${cls}">${escHtml(status)}</span>`;
}

function togglePasswordInput(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (btn) {
    btn.querySelector('.eye-open')?.classList.toggle('hidden', show);
    btn.querySelector('.eye-closed')?.classList.toggle('hidden', !show);
  }
}

async function copyText(text, label = 'Copied to clipboard') {
  if (!text) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(`${label}: ${text}`, 'success', 2200);
  } catch (_) {
    toast(`Copy manually: ${text}`, 'info', 3000);
  }
}

function toast(msg, type = 'info', duration = 3500) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${escHtml(msg)}</span>`;
  document.getElementById('toast-stack')?.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 350);
  }, duration);
}

function toggleSidebar() {
  document.getElementById('sidebar')?.classList.toggle('open');
  document.getElementById('sidebar-overlay')?.classList.toggle('open');
}
function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-overlay')?.classList.remove('open');
}

function applyDynamicPrintPageRule(modeClass, paperSize = 'auto', isSingleItem = false) {
  let styleEl = document.getElementById('dynamic-print-page-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'dynamic-print-page-style';
    document.head.appendChild(styleEl);
  }

  let pageCss = 'size: A4; margin: 10mm;';
  if (modeClass === 'print-mode-receipt') {
    if (paperSize === 'auto') pageCss = 'size: 115mm 145mm; margin: 5mm;';
    else if (paperSize === 'thermal80') pageCss = 'size: 80mm 160mm; margin: 2mm;';
    else if (paperSize === 'a6') pageCss = 'size: A6 portrait; margin: 6mm;';
    else if (paperSize === 'a5') pageCss = 'size: A5 portrait; margin: 8mm;';
    else if (paperSize === 'a4') pageCss = 'size: A4 portrait; margin: 12mm;';
  } else if (modeClass === 'print-mode-badges') {
    if (paperSize === 'auto' && isSingleItem) pageCss = 'size: 96mm 62mm; margin: 4mm;';
    else if (paperSize === 'a6') pageCss = 'size: A6 portrait; margin: 6mm;';
    else if (paperSize === 'letter') pageCss = 'size: letter portrait; margin: 10mm;';
    else pageCss = 'size: A4 portrait; margin: 10mm;';
  } else if (modeClass === 'print-mode-labels') {
    if (paperSize === 'auto' && isSingleItem) pageCss = 'size: 96mm 38mm; margin: 3mm;';
    else if (paperSize === 'a6') pageCss = 'size: A6 portrait; margin: 6mm;';
    else if (paperSize === 'letter') pageCss = 'size: letter portrait; margin: 10mm;';
    else pageCss = 'size: A4 portrait; margin: 10mm;';
  }

  styleEl.textContent = `@media print { @page { ${pageCss} } }`;
}

function triggerPrintMode(modeClass, sheetEl, options = {}) {
  if (!sheetEl) return;
  const paperSize = options.paperSize || 'auto';
  const isSingleItem = Boolean(options.singleItem);
  applyDynamicPrintPageRule(modeClass, paperSize, isSingleItem);

  document.body.classList.remove(
    'print-mode-labels',
    'print-mode-badges',
    'print-mode-receipt',
    'print-single-item',
    'receipt-thermal-80'
  );
  document.body.classList.add(modeClass);
  if (isSingleItem) document.body.classList.add('print-single-item');
  if (modeClass === 'print-mode-receipt' && paperSize === 'thermal80') {
    document.body.classList.add('receipt-thermal-80');
  }

  sheetEl.style.display = (modeClass === 'print-mode-receipt' || isSingleItem) ? 'block' : 'grid';
  setTimeout(() => {
    window.print();
    setTimeout(() => {
      sheetEl.style.display = 'none';
      document.body.classList.remove(
        modeClass,
        'print-single-item',
        'receipt-thermal-80'
      );
    }, 800);
  }, 150);
}

// ── Main Application Controller ────────────────────────────
const App = {
  activeTab: 'dashboard',
  clockTimer: null,
  _confirmResolver: null,
  _lastReceiptHtml: '',

  init() {
    const user = State.getCurrentUser();
    const token = typeof getAuthToken === 'function' ? getAuthToken() : '';
    if (!user || !token) {
      window.location.replace('login.html');
      return;
    }
    this.postLoginInit();
  },

  async postLoginInit() {
    try {
      await State.loadAll();
    } catch (err) {
      console.warn('Initial State.loadAll warning:', err);
    }

    try {
      if (typeof ScannerModule !== 'undefined' && ScannerModule.setupManualInput) {
        ScannerModule.setupManualInput();
      }
    } catch (_) {}

    this.applyBranding();
    this.populateCategorySelects();
    this.setupNav();
    this.applyRBAC();
    this.renderTopbarProfile();
    this.renderStats();
    this.updateSidebarBadges();

    await this.showTab('dashboard');
    CheckoutView.init();
    ReturnView.init();

    if (this.clockTimer) clearInterval(this.clockTimer);
    this.clockTimer = setInterval(() => DashboardView.renderClock(), 15000);

    document.getElementById('scanner-modal')?.addEventListener('click', (e) => {
      if (e.target === document.getElementById('scanner-modal') && typeof ScannerModule !== 'undefined') {
        ScannerModule.close();
      }
    });
    document.getElementById('scanner-close-btn')?.addEventListener('click', () => {
      if (typeof ScannerModule !== 'undefined') ScannerModule.close();
    });
    document.getElementById('hamburger-btn')?.addEventListener('click', toggleSidebar);
    document.getElementById('sidebar-overlay')?.addEventListener('click', closeSidebar);
    document.getElementById('modal-confirm')?.addEventListener('click', (e) => {
      if (e.target === document.getElementById('modal-confirm')) this.resolveConfirm(false);
    });

    document.dispatchEvent(new CustomEvent('appready'));
  },

  applyBranding() {
    const s = State.settings || {};
    const sysName = s.system_name || 'ChoraleVault';
    const sysBadge = s.system_badge || 'CV';
    const org = s.organization_name || 'University Chorale';

    document.title = `${sysName} — ${s.system_subtitle || 'Instrument Inventory & Borrowing System'}`;
    const bEl = document.getElementById('brand-badge');
    const nEl = document.getElementById('brand-name');
    const oEl = document.getElementById('brand-org');
    if (bEl) bEl.textContent = sysBadge;
    if (nEl) nEl.textContent = sysName;
    if (oEl) oEl.textContent = org;

    const dhEl = document.getElementById('dash-heading');
    if (dhEl) dhEl.textContent = `${org} Instrument Overview`;

    const titleEl = document.getElementById('topbar-title');
    if (titleEl && this.activeTab === 'dashboard') titleEl.textContent = `${sysName} Dashboard`;
  },

  populateCategorySelects() {
    const cats = (State.settings && Array.isArray(State.settings.categories) && State.settings.categories.length)
      ? State.settings.categories
      : ['Woodwind', 'Brass', 'Strings', 'Percussion', 'Keyboard', 'Other'];

    const newSel = document.getElementById('inv-new-category');
    if (newSel) {
      newSel.innerHTML = '<option value="">Select...</option>' + cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    }
    const editSel = document.getElementById('inv-edit-category');
    if (editSel) {
      editSel.innerHTML = cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    }
  },

  updateSidebarBadges() {
    const maintCount = (State.instruments || []).filter(i => i.status === 'maintenance' || i.condition === 'damaged').length;
    const maintEl = document.getElementById('nav-maint-count');
    if (maintEl) {
      maintEl.textContent = maintCount;
      maintEl.classList.toggle('hidden', maintCount === 0);
    }

    const resetCount = (State.resetRequests || []).length;
    const resetEl = document.getElementById('nav-reset-count');
    if (resetEl) {
      resetEl.textContent = resetCount;
      resetEl.classList.toggle('hidden', resetCount === 0);
    }
  },

  setupNav() {
    document.querySelectorAll('.nav-item[data-tab]').forEach(btn => {
      btn.addEventListener('click', async () => { await this.showTab(btn.dataset.tab); closeSidebar(); });
    });
    document.querySelectorAll('.mob-nav-btn[data-tab]').forEach(btn => {
      btn.addEventListener('click', async () => await this.showTab(btn.dataset.tab));
    });
  },

  applyRBAC() {
    const user = State.getCurrentUser();
    const isAdmin = user && user.role === 'admin';
    const adminOnlyTabs = ['inventory', 'maintenance', 'students', 'reports', 'staff', 'logs', 'settings'];

    adminOnlyTabs.forEach(tab => {
      const navBtn = document.querySelector(`.nav-item[data-tab="${tab}"]`);
      if (navBtn) navBtn.style.display = isAdmin ? '' : 'none';
      const mobBtn = document.querySelector(`.mob-nav-btn[data-tab="${tab}"]`);
      if (mobBtn) mobBtn.style.display = isAdmin ? '' : 'none';
    });

    const mgmtHeader = document.getElementById('sidebar-mgmt-header');
    if (mgmtHeader) mgmtHeader.style.display = isAdmin ? '' : 'none';
    const adminHeader = document.getElementById('sidebar-admin-header');
    if (adminHeader) adminHeader.style.display = isAdmin ? '' : 'none';

    const dashAddInv = document.getElementById('dash-btn-add-inv');
    if (dashAddInv) dashAddInv.style.display = isAdmin ? '' : 'none';
    const dashRegStu = document.getElementById('dash-btn-reg-stu');
    if (dashRegStu) dashRegStu.style.display = isAdmin ? '' : 'none';
  },

  confirmDialog(title, message, okLabel = 'Confirm', isDanger = false) {
    return new Promise((resolve) => {
      this._confirmResolver = resolve;
      const modal = document.getElementById('modal-confirm');
      const titleEl = document.getElementById('confirm-title');
      const msgEl = document.getElementById('confirm-message');
      const okBtn = document.getElementById('confirm-ok-btn');
      if (!modal || !okBtn) {
        resolve(window.confirm(message));
        return;
      }
      titleEl.textContent = title || 'Confirm Action';
      msgEl.textContent = message || '';
      okBtn.textContent = okLabel;
      okBtn.className = isDanger ? 'btn btn-danger' : 'btn btn-primary';
      modal.classList.remove('hidden');
    });
  },

  resolveConfirm(val) {
    const modal = document.getElementById('modal-confirm');
    if (modal) modal.classList.add('hidden');
    if (this._confirmResolver) {
      const fn = this._confirmResolver;
      this._confirmResolver = null;
      fn(Boolean(val));
    }
  },

  openReceiptModal(title, receiptHtml) {
    document.getElementById('modal-loan-detail')?.classList.add('hidden');
    this._lastReceiptHtml = receiptHtml;
    const tEl = document.getElementById('receipt-modal-title');
    const bEl = document.getElementById('receipt-modal-body');
    if (tEl) tEl.textContent = title || 'Transaction Receipt';
    if (bEl) bEl.innerHTML = receiptHtml;
    document.getElementById('modal-receipt')?.classList.remove('hidden');
  },

  closeReceiptModal() {
    document.getElementById('modal-receipt')?.classList.add('hidden');
  },

  printReceipt() {
    const sheet = document.getElementById('receipt-print-sheet');
    if (!sheet || !this._lastReceiptHtml) return;
    const paperSize = document.getElementById('receipt-paper-size')?.value || 'auto';
    sheet.innerHTML = this._lastReceiptHtml;
    triggerPrintMode('print-mode-receipt', sheet, { paperSize, singleItem: true });
  },

  renderTopbarProfile() {
    const user = State.getCurrentUser();
    if (!user) return;
    const el = document.getElementById('topbar-profile');
    if (!el) return;
    const isAdmin = user.role === 'admin';
    const pillCls = isAdmin
      ? 'px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200'
      : 'px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200';
    el.innerHTML = `
      <div class="flex items-center gap-2">
        <button type="button" class="group flex items-center gap-2.5 hover:bg-slate-100/90 active:bg-slate-200/90 px-2.5 py-1.5 rounded-lg transition-all text-left border border-transparent hover:border-slate-200 cursor-pointer" onclick="App.openProfileModal()" title="Account settings">
          <div class="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-sm group-hover:scale-105 transition-transform">${escHtml(initials(user.full_name))}</div>
          <div class="hidden sm:block">
            <div class="text-xs font-semibold text-slate-800 leading-none">${escHtml(user.full_name)}</div>
            <div class="text-[11px] text-slate-400 leading-none mt-1">@${escHtml(user.username)}</div>
          </div>
        </button>
        <span class="${pillCls}">${isAdmin ? 'Administrator' : 'Staff'}</span>
        <button id="logout-btn" class="btn btn-ghost text-xs text-slate-600 hover:text-red-600 font-semibold px-2 py-1 rounded border border-slate-200 hover:border-red-300 ml-1" title="Sign Out">Logout</button>
      </div>`;
    document.getElementById('logout-btn')?.addEventListener('click', () => AuthModule.logout());
  },

  openProfileModal() {
    const user = State.getCurrentUser();
    if (!user) return;
    const modal = document.getElementById('modal-user-profile');
    if (!modal) return;

    document.getElementById('profile-fullname').value = user.full_name || '';
    document.getElementById('profile-username').value = user.username || '';
    document.getElementById('profile-new-password').value = '';
    document.getElementById('profile-confirm-password').value = '';
    document.getElementById('profile-current-password').value = '';

    document.getElementById('profile-error')?.classList.add('hidden');
    document.getElementById('profile-success')?.classList.add('hidden');

    const avatarEl = document.getElementById('profile-modal-avatar');
    if (avatarEl) avatarEl.textContent = initials(user.full_name);
    const nameDisplay = document.getElementById('profile-modal-name-display');
    if (nameDisplay) nameDisplay.textContent = user.full_name;
    const userDisplay = document.getElementById('profile-modal-username-display');
    if (userDisplay) userDisplay.textContent = '@' + user.username;
    const badgeEl = document.getElementById('profile-modal-role-badge');
    if (badgeEl) {
      const isAdmin = user.role === 'admin';
      badgeEl.className = isAdmin
        ? 'px-2.5 py-1 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200'
        : 'px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200';
      badgeEl.textContent = isAdmin ? 'Administrator' : 'Staff / Custodian';
    }
    modal.classList.remove('hidden');
  },

  closeProfileModal() {
    document.getElementById('modal-user-profile')?.classList.add('hidden');
  },

  async saveProfile() {
    const errEl = document.getElementById('profile-error');
    const succEl = document.getElementById('profile-success');
    errEl?.classList.add('hidden');
    succEl?.classList.add('hidden');

    const full_name = (document.getElementById('profile-fullname').value || '').trim();
    const username = (document.getElementById('profile-username').value || '').trim();
    const current_password = (document.getElementById('profile-current-password').value || '').trim();
    const new_password = (document.getElementById('profile-new-password').value || '').trim();
    const confirm_password = (document.getElementById('profile-confirm-password').value || '').trim();

    if (!full_name || !username) {
      errEl.textContent = 'Full Name and Username are required.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!current_password) {
      errEl.textContent = 'Please enter your current password to verify changes.';
      errEl.classList.remove('hidden');
      return;
    }
    if (new_password) {
      if (new_password.length < 6) {
        errEl.textContent = 'New password must be at least 6 characters long.';
        errEl.classList.remove('hidden');
        return;
      }
      if (new_password !== confirm_password) {
        errEl.textContent = 'New passwords do not match.';
        errEl.classList.remove('hidden');
        return;
      }
    }

    const saveBtn = document.getElementById('btn-save-profile');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Updating...'; }

    try {
      await State.updateProfile({
        full_name,
        username,
        current_password,
        new_password: new_password || undefined,
      });
      this.renderTopbarProfile();
      if (typeof StaffView !== 'undefined') StaffView.renderTable();
      succEl.textContent = 'Profile successfully updated!';
      succEl.classList.remove('hidden');
      toast('Profile updated successfully!', 'success');
      setTimeout(() => this.closeProfileModal(), 600);
    } catch (err) {
      errEl.textContent = err.message || 'Failed to update profile.';
      errEl.classList.remove('hidden');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Update Profile'; }
    }
  },

  async showTab(tab) {
    const user = State.getCurrentUser();
    const isAdmin = user && user.role === 'admin';
    const adminOnlyTabs = ['inventory', 'maintenance', 'students', 'reports', 'staff', 'logs', 'settings'];

    if (!isAdmin && adminOnlyTabs.includes(tab)) {
      tab = 'dashboard';
      toast('Access restricted to administrators.', 'warning');
    }

    this.activeTab = tab;

    document.querySelectorAll('.nav-item[data-tab]').forEach(btn =>
      btn.classList.toggle('active', btn.dataset.tab === tab));
    document.querySelectorAll('.mob-nav-btn[data-tab]').forEach(btn =>
      btn.classList.toggle('active', btn.dataset.tab === tab));
    document.querySelectorAll('.tab-section').forEach(sec =>
      sec.classList.toggle('hidden', sec.id !== `tab-${tab}`));

    if (tab === 'dashboard')   await DashboardView.load();
    if (tab === 'checkout')    CheckoutView.refreshPolicyHint();
    if (tab === 'loans')       await LoansView.load();
    if (tab === 'inventory')   await InventoryView.load();
    if (tab === 'maintenance') await MaintenanceView.load();
    if (tab === 'students')    await StudentsView.load();
    if (tab === 'staff')       await StaffView.load();
    if (tab === 'logs')        await LogsView.load();
    if (tab === 'settings')    await SettingsView.load();

    this.renderStats();
    this.updateSidebarBadges();

    const sysName = (State.settings && State.settings.system_name) || 'ChoraleVault';
    const tabNames = {
      dashboard: `${sysName} Dashboard`,
      checkout: 'Checkout Desk',
      return: 'Return Desk',
      loans: 'Active Loans',
      inventory: 'Inventory',
      maintenance: 'Maintenance Queue',
      students: 'Borrowers Directory',
      reports: 'Reports & Exports',
      staff: 'Staff Accounts',
      logs: 'Audit & Scan Logs',
      settings: 'System Settings',
    };
    const titleEl = document.getElementById('topbar-title');
    if (titleEl) titleEl.textContent = tabNames[tab] || sysName;
  },

  renderStats() {
    const s = State.getStats();
    document.getElementById('stat-total').textContent       = s.total;
    document.getElementById('stat-available').textContent   = s.available;
    document.getElementById('stat-borrowed').textContent    = s.borrowed;
    document.getElementById('stat-maintenance').textContent = s.maintenance;
    document.getElementById('stat-missing').textContent     = s.missing;
  },
};

// ── Auth Module ────────────────────────────────────────────
const AuthModule = {
  async logout() {
    const sysName = (State.settings && State.settings.system_name) || 'ChoraleVault';
    const ok = await App.confirmDialog('Sign Out', `Log out of ${sysName}?`, 'Sign Out', false);
    if (!ok) return;
    try { ScannerModule.close(); } catch (_) {}
    await State.logout();
    window.location.replace('login.html');
  },
};

/* ═══════════════════════════════════════════════════
   EXECUTIVE DASHBOARD VIEW
   ═══════════════════════════════════════════════════ */
const DashboardView = {
  async load() {
    try {
      const tasks = [
        State.loadInstruments(),
        State.loadStudents(),
        State.loadLoans(),
        State.loadHistory(),
      ];
      const u = State.getCurrentUser();
      if (u && u.role === 'admin') tasks.push(State.loadResetRequests());
      await Promise.all(tasks);
    } catch (err) {
      console.warn('DashboardView.load error:', err);
    }

    this.renderClock();
    this.renderKPIs();
    this.renderOverdueList();
    this.renderCategories();
    this.renderRecentActivity();
    App.updateSidebarBadges();
  },

  renderClock() {
    const clockEl = document.getElementById('dash-clock');
    if (clockEl) {
      const now = new Date();
      clockEl.textContent = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  },

  renderKPIs() {
    const stats = State.getStats();
    const activeLoans = State.loans || [];
    const overdueLoans = activeLoans.filter(l => isOverdue(l.due_date));
    const borrowers = State.students || [];

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt('dash-stat-total', stats.total);
    setTxt('dash-stat-available', stats.available);
    setTxt('dash-stat-borrowed', stats.borrowed);
    setTxt('dash-stat-overdue', overdueLoans.length);
    setTxt('dash-stat-students', borrowers.length);
  },

  renderOverdueList() {
    const area = document.getElementById('dash-overdue-list');
    if (!area) return;
    const overdueLoans = (State.loans || []).filter(l => isOverdue(l.due_date));

    const overdueItems = [];
    for (const loan of overdueLoans) {
      const borrower = State.students.find(s => s.id === loan.student_id);
      const borrowerName = loan.student_name || borrower?.full_name || 'Borrower';
      const borrowerId = loan.student_number || borrower?.student_number || '—';
      const contact = loan.contact_number || borrower?.contact_number || 'No contact on file';
      const org = loan.department_or_org || borrower?.department_or_org || 'Chorale';
      const bType = loan.borrower_type || borrower?.borrower_type || 'student';
      const days = Math.max(1, Math.floor((Date.now() - new Date(loan.due_date)) / 86400000));
      const unreturned = (loan.items || []).filter(it => !it.returned_at);

      for (const item of unreturned) {
        overdueItems.push({
          loanId: loan.id,
          borrowerName,
          borrowerId,
          contact,
          org,
          bType,
          days,
          due_date: loan.due_date,
          followup_note: loan.followup_note || '',
          followup_at: loan.followup_at || '',
          instrument_name: item.instrument_name || 'Instrument',
          asset_tag: item.asset_tag || '',
        });
      }
    }

    if (!overdueItems.length) {
      area.innerHTML = `
        <div class="p-5 text-center bg-emerald-50/50 border border-emerald-200/70 rounded-xl text-slate-600">
          <div class="text-sm font-bold text-emerald-800">All borrowings are on schedule</div>
          <p class="text-xs text-emerald-600/90 mt-0.5">There are zero overdue instruments across the chorale.</p>
        </div>`;
      return;
    }

    area.innerHTML = overdueItems.map(item => `
      <div class="p-3.5 bg-red-50/70 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-bold text-slate-900 text-sm">${escHtml(item.borrowerName)}</span>
            <span class="text-xs font-mono text-slate-500">(${escHtml(item.borrowerId)})</span>
            ${badge(item.bType)}
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-100 text-red-800">${item.days}d Overdue</span>
          </div>
          <div class="text-xs text-slate-700 flex items-center gap-3 flex-wrap">
            <span>Item: <strong>${escHtml(item.instrument_name)}</strong> <span class="font-mono text-indigo-600 font-semibold">(${escHtml(item.asset_tag)})</span></span>
            <span class="text-slate-500">Group: <strong>${escHtml(item.org)}</strong></span>
          </div>
          <div class="text-xs text-slate-700 flex items-center gap-2 flex-wrap">
            <span>Contact: <strong class="font-mono text-slate-900">${escHtml(item.contact)}</strong></span>
            ${item.contact !== 'No contact on file' ? `<button type="button" class="btn btn-secondary btn-sm" style="height:22px;min-height:22px;padding:0 7px;font-size:11px;" onclick="copyText('${escJs(item.contact)}', 'Contact copied')">Copy</button>` : ''}
            <span class="text-slate-400">Due: ${fmtDateTime(item.due_date)}</span>
          </div>
          ${item.followup_note ? `<div class="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-block">Follow-up: ${escHtml(item.followup_note)}</div>` : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-shrink-0">
          <button type="button" class="btn btn-secondary btn-sm" onclick="LoansView.openFollowupModal(${item.loanId}, '${escJs(item.borrowerName)}')">Follow-Up</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="App.showTab('return').then(() => { const inp = document.getElementById('ret-manual-input'); if (inp) inp.value = '${escJs(item.asset_tag)}'; ReturnView.lookupReturn('${escJs(item.asset_tag)}'); })">Check-In</button>
        </div>
      </div>`).join('');
  },

  renderCategories() {
    const catArea = document.getElementById('dash-categories');
    const condArea = document.getElementById('dash-conditions');
    const instruments = State.instruments || [];

    if (catArea) {
      const cats = {};
      instruments.forEach(i => {
        const c = i.category || 'General';
        cats[c] = (cats[c] || 0) + 1;
      });
      const sorted = Object.entries(cats).sort((a, b) => b[1] - a[1]);
      const maxVal = sorted.length ? sorted[0][1] : 1;
      catArea.innerHTML = sorted.map(([cat, count]) => {
        const pct = Math.max(8, Math.round((count / maxVal) * 100));
        return `
          <div>
            <div class="flex items-center justify-between text-xs">
              <span class="text-slate-700 font-semibold">${escHtml(cat)}</span>
              <span class="font-bold text-slate-900">${count}</span>
            </div>
            <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%;"></div></div>
          </div>`;
      }).join('') || '<div class="text-xs text-slate-400">No instruments cataloged</div>';
    }

    if (condArea) {
      const conds = { good: 0, fair: 0, repair: 0 };
      instruments.forEach(i => {
        const c = (i.condition || 'good').toLowerCase();
        const s = (i.status || '').toLowerCase();
        if (s === 'maintenance' || c === 'damaged') conds.repair++;
        else if (c === 'fair') conds.fair++;
        else conds.good++;
      });
      condArea.innerHTML = `
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
            <div class="font-bold text-emerald-800 text-sm">${conds.good}</div>
            <div class="text-[11px] text-emerald-700">Good</div>
          </div>
          <div class="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
            <div class="font-bold text-amber-800 text-sm">${conds.fair}</div>
            <div class="text-[11px] text-amber-700">Fair</div>
          </div>
          <div class="p-2.5 rounded-lg bg-red-50 border border-red-200">
            <div class="font-bold text-red-800 text-sm">${conds.repair}</div>
            <div class="text-[11px] text-red-700">Maint / Repair</div>
          </div>
        </div>`;
    }
  },

  renderRecentActivity() {
    const tbody = document.getElementById('dash-recent-tbody');
    if (!tbody) return;

    const rows = [];
    for (const l of (State.loans || [])) {
      const student = State.students.find(s => s.id === l.student_id);
      const studentName = l.student_name || student?.full_name || '—';
      const studentNumber = l.student_number || student?.student_number || '—';
      const loanOverdue = isOverdue(l.due_date);
      for (const item of (l.items || [])) {
        const isItemReturned = Boolean(item.returned_at);
        rows.push({
          studentName,
          studentNumber,
          instrumentName: item.instrument_name || '—',
          assetTag: item.asset_tag || '—',
          activityDate: item.returned_at || l.borrowed_at,
          status: isItemReturned ? 'returned' : (loanOverdue ? 'overdue' : 'borrowed'),
        });
      }
    }
    for (const l of (State.loanHistory || [])) {
      const student = State.students.find(s => s.id === l.student_id);
      const studentName = l.student_name || student?.full_name || '—';
      const studentNumber = l.student_number || student?.student_number || '—';
      for (const item of (l.items || [])) {
        rows.push({
          studentName,
          studentNumber,
          instrumentName: item.instrument_name || '—',
          assetTag: item.asset_tag || '—',
          activityDate: item.returned_at || l.returned_at || l.borrowed_at,
          status: 'returned',
        });
      }
    }

    const recent = rows.sort((a, b) => new Date(b.activityDate || 0).getTime() - new Date(a.activityDate || 0).getTime()).slice(0, 6);
    if (!recent.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center py-6 text-slate-400 text-xs">No recent transaction logs found</td></tr>';
      return;
    }

    tbody.innerHTML = recent.map(r => {
      const statusBadge = r.status === 'returned'
        ? '<span class="badge badge-returned">Returned</span>'
        : (r.status === 'overdue' ? '<span class="badge badge-overdue">Overdue</span>' : '<span class="badge badge-borrowed">Borrowed</span>');
      return `
        <tr>
          <td class="whitespace-nowrap font-medium text-slate-900">${escHtml(r.studentName)}</td>
          <td class="font-mono text-xs text-slate-500">${escHtml(r.studentNumber)}</td>
          <td><span class="font-semibold text-slate-800">${escHtml(r.instrumentName)}</span></td>
          <td><span class="font-mono text-xs text-indigo-600 font-semibold">${escHtml(r.assetTag)}</span></td>
          <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.activityDate)}</td>
          <td class="whitespace-nowrap">${statusBadge}</td>
        </tr>`;
    }).join('');
  },
};

/* ═══════════════════════════════════════════════════
   CHECKOUT VIEW (24h Due Policy, Cross-Type QR Guard, Receipts)
   ═══════════════════════════════════════════════════ */
const CheckoutView = {
  currentStudent: null,
  cart: [],

  init() {
    document.getElementById('co-due-date').value = defaultDueDateTime();
    this.refreshPolicyHint();

    document.getElementById('co-scan-student-btn').addEventListener('click', () => {
      ScannerModule.open('student', (text) => this.lookupStudent(text));
    });
    document.getElementById('co-scan-instrument-btn').addEventListener('click', () => {
      if (!this.currentStudent) { toast('Scan a borrower pass first.', 'warning'); return; }
      ScannerModule.open('instrument', (text) => this.addToCart(text));
    });
    document.getElementById('co-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.addToCartManual(); }
    });
    document.getElementById('co-manual-add-btn').addEventListener('click', () => this.addToCartManual());
    document.getElementById('co-confirm-btn').addEventListener('click', () => this.confirmCheckout());
    document.getElementById('co-clear-btn').addEventListener('click', () => this.clear());
  },

  refreshPolicyHint() {
    const el = document.getElementById('co-policy-hint');
    if (!el) return;
    const s = State.settings || {};
    const u = State.getCurrentUser();
    const isAdmin = u && u.role === 'admin';
    const hrs = Number(s.default_loan_hours) || 24;
    const maxDays = Number(s.max_loan_days_staff) || 1;
    const isInst = this.currentStudent && this.currentStudent.borrower_type === 'instructor';

    if (isAdmin && s.allow_admin_multiday) {
      el.textContent = `Default: ${hrs}h from checkout · Admin multi-day override enabled`;
    } else if (isInst && s.allow_instructor_multiday) {
      el.textContent = `Default: ${hrs}h · Instructor multi-day borrowing permitted`;
    } else {
      el.textContent = `Default: ${hrs}h from checkout · Standard max limit: ${maxDays} day(s)`;
    }
  },

  async lookupStudent(num) {
    if (!num || !num.trim()) { toast('Enter a borrower ID.', 'warning'); return; }
    const clean = num.trim().toUpperCase();

    // Cross-type QR Guard: check if scanned code belongs to an instrument first
    const localInst = State.getInstrumentByTag(clean);
    const remoteInstLookup = localInst ? { found: true, instrument: localInst } : await State.fetchInstrumentByTag(clean);
    const looksLikeAssetTag = /^(FLUTE|VIOLIN|TRUMPET|CLARINET|DRUM|KEYBOARD|SAXOPHONE|GUITAR|CELLO|BASS|MIC|AMP|STAND|MR)-/i.test(clean);

    let student = null;
    let overdueLoans = [];
    const lookup = await State.fetchStudentByNumber(clean);
    if (lookup && lookup.student) {
      student = lookup.student;
      overdueLoans = (lookup.active_loans || []).filter(l => l.is_overdue);
    } else {
      student = State.getStudentByNumber(clean);
      if (student) {
        overdueLoans = State.getStudentActiveLoans(student.id).filter(l => isOverdue(l.due_date));
      }
    }

    if (!student && ((remoteInstLookup && remoteInstLookup.found) || looksLikeAssetTag)) {
      toast(`That is an Instrument Asset Tag (${clean}), not a Borrower QR pass.`, 'error', 4500);
      return;
    }

    if (!student) {
      this.showQuickRegister(clean);
      return;
    }

    if (student.status === 'suspended') {
      this.currentStudent = null;
      document.getElementById('co-student-area').innerHTML = `
        <div class="flex items-center gap-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700">
          <span class="badge badge-suspended">Suspended</span>
          <div>
            <div class="font-bold">${escHtml(student.full_name)}</div>
            <div class="text-xs">SUSPENDED — Cannot borrow instruments.</div>
          </div>
        </div>`;
      toast(`${student.full_name} is suspended.`, 'error', 5000);
      return;
    }

    this.currentStudent = student;
    this.refreshPolicyHint();
    const bType = student.borrower_type || 'student';

    document.getElementById('co-student-area').innerHTML = `
      <div class="student-verified-card">
        <div class="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 flex items-center justify-center text-white font-bold text-base flex-shrink-0">
          ${escHtml(initials(student.full_name))}
        </div>
        <div class="flex-1 min-w-0">
          <div class="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
            <span class="truncate">${escHtml(student.full_name)}</span>
            ${badge(bType)}
            ${overdueLoans.length ? `<span class="badge badge-overdue">${overdueLoans.length} overdue</span>` : ''}
          </div>
          <div class="text-xs text-slate-600 font-mono mt-0.5">${escHtml(student.student_number)}${student.contact_number ? ` · ${escHtml(student.contact_number)}` : ''}</div>
          <div class="text-xs text-indigo-700 font-semibold">${escHtml(student.department_or_org || 'Chorale')}</div>
        </div>
        <button onclick="CheckoutView.clearStudent()" class="btn btn-ghost btn-icon text-slate-400" title="Clear">✕</button>
      </div>`;

    if (overdueLoans.length) {
      toast(`${student.full_name} has ${overdueLoans.length} overdue loan(s).`, 'warning', 5000);
    } else {
      toast(`Borrower verified: ${student.full_name}`, 'success');
    }
  },

  showQuickRegister(num) {
    document.getElementById('qr-stu-number').value = num;
    document.getElementById('qr-stu-type').value = /^(INST|FAC|PROF)-/i.test(num) ? 'instructor' : 'student';
    document.getElementById('qr-stu-name').value = '';
    document.getElementById('qr-stu-org').value = (State.settings && State.settings.organization_name) || '';
    document.getElementById('qr-stu-contact').value = '';
    document.getElementById('modal-quick-register').classList.remove('hidden');
  },

  clearStudent() {
    this.currentStudent = null;
    this.refreshPolicyHint();
    document.getElementById('co-student-area').innerHTML = `
      <div class="text-center py-6 border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
        <div class="text-xs font-semibold text-slate-500 mb-1">No Borrower Selected</div>
        <p class="text-sm">Scan a Student or Instructor QR pass, or enter their ID below.</p>
      </div>`;
  },

  addToCartManual() {
    const val = document.getElementById('co-manual-input').value.trim();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    if (!this.currentStudent) { toast('Scan a borrower first.', 'warning'); return; }
    this.addToCart(val.toUpperCase());
    document.getElementById('co-manual-input').value = '';
  },

  async addToCart(rawTag) {
    const assetTag = (rawTag || '').trim().toUpperCase();
    if (!assetTag) return;

    // Cross-type QR Guard: check if scanned code is actually a borrower pass
    const localBorrower = State.getStudentByNumber(assetTag);
    const remoteBorrower = localBorrower ? { found: true } : await State.fetchStudentByNumber(assetTag);
    if (localBorrower || (remoteBorrower && remoteBorrower.found) || /^\d{4}-\d{4}$/.test(assetTag) || /^(STU|INST|FAC)-/i.test(assetTag)) {
      toast(`That is a Borrower QR Pass (${assetTag}), not an Instrument Asset Tag.`, 'error', 4500);
      return;
    }

    if (this.cart.find(i => i.asset_tag.toUpperCase() === assetTag)) {
      toast(`${assetTag} already in cart.`, 'warning');
      return;
    }

    const lookup = await State.fetchInstrumentByTag(assetTag);
    const inst = lookup ? lookup.instrument : State.getInstrumentByTag(assetTag);

    if (!inst) { toast(`Instrument not found: ${assetTag}`, 'error'); return; }
    if (inst.status !== 'available') {
      toast(`${assetTag} is ${inst.status} — cannot borrow.`, 'error');
      return;
    }
    this.cart.push({ ...inst });
    this.renderCart();
    toast(`Added: ${inst.asset_tag} — ${inst.name}`, 'success');
  },

  removeFromCart(assetTag) {
    this.cart = this.cart.filter(i => i.asset_tag !== assetTag);
    this.renderCart();
  },

  renderCart() {
    const area = document.getElementById('co-cart-area');
    const confirmBtn = document.getElementById('co-confirm-btn');

    if (!this.cart.length) {
      area.innerHTML = `
        <div class="text-center py-6 border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
          <div class="text-xs font-semibold text-slate-500 mb-1">Cart Empty</div>
          <p class="text-sm">No instruments added yet.</p>
        </div>`;
      confirmBtn.disabled = true;
      return;
    }

    confirmBtn.disabled = false;
    area.innerHTML = `
      <div class="text-xs text-slate-500 font-semibold mb-2 uppercase tracking-wide">${this.cart.length} item(s) selected</div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="data-table">
          <thead><tr><th>Asset Tag</th><th>Name</th><th>Category</th><th>Condition</th><th></th></tr></thead>
          <tbody>
            ${this.cart.map(item => `
              <tr class="cart-item-row">
                <td><span class="font-mono text-indigo-600 font-semibold">${escHtml(item.asset_tag)}</span></td>
                <td class="font-medium text-slate-800">${escHtml(item.name)}</td>
                <td><span class="text-xs text-slate-500">${escHtml(item.category)}</span></td>
                <td>${badge(item.condition)}</td>
                <td><button class="btn btn-danger btn-icon text-xs" onclick="CheckoutView.removeFromCart('${escJs(item.asset_tag)}')" title="Remove">✕</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  },

  buildCheckoutReceiptHtml(loan) {
    const s = State.settings || {};
    const b = loan.student || this.currentStudent || {};
    return `
      <div class="receipt-slip">
        <div class="receipt-slip-header">
          <div style="font-weight:800;font-size:15px;">${escHtml(s.system_name || 'ChoraleVault')}</div>
          <div style="font-size:11px;color:#475569;">${escHtml(s.organization_name || 'University Chorale')} · ${escHtml(s.room_location || 'Music Room')}</div>
          <div style="font-size:12px;font-weight:700;margin-top:6px;letter-spacing:0.06em;">BORROWING RECEIPT · LOAN #${escHtml(loan.id)}</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;font-size:11px;">
          <div><strong>Borrower:</strong> ${escHtml(b.full_name || '—')}</div>
          <div><strong>ID No.:</strong> ${escHtml(b.student_number || '—')}</div>
          <div><strong>Group:</strong> ${escHtml(b.department_or_org || '—')}</div>
          <div><strong>Contact:</strong> ${escHtml(b.contact_number || '—')}</div>
          <div><strong>Borrowed:</strong> ${fmtDateTime(loan.borrowed_at)}</div>
          <div><strong>Due Back:</strong> ${fmtDateTime(loan.due_date)}</div>
          <div><strong>Purpose:</strong> ${escHtml(loan.borrow_purpose || 'Chorale Use')}</div>
          <div><strong>Custodian:</strong> ${escHtml(loan.custodian_name || '—')}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:12px;">
          <thead>
            <tr style="border-bottom:1px solid #cbd5e1;text-align:left;">
              <th style="padding:4px 0;">Asset Tag</th>
              <th style="padding:4px 0;">Instrument</th>
            </tr>
          </thead>
          <tbody>
            ${(loan.items || []).map(it => `
              <tr style="border-bottom:1px solid #f1f5f9;">
                <td style="padding:4px 0;font-family:monospace;font-weight:700;">${escHtml(it.asset_tag)}</td>
                <td style="padding:4px 0;">${escHtml(it.instrument_name)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
        <div style="border-top:1px dashed #cbd5e1;padding-top:8px;font-size:10px;color:#64748b;text-align:center;">
          Issued via ${escHtml(s.system_name || 'ChoraleVault')}. Return instrument(s) on or before the due time.
        </div>
      </div>`;
  },

  async confirmCheckout() {
    if (!this.currentStudent) { toast('No borrower selected.', 'error'); return; }
    if (!this.cart.length) { toast('Cart is empty.', 'error'); return; }
    const dueDate = document.getElementById('co-due-date').value;
    if (!dueDate) { toast('Select a due date & time.', 'warning'); return; }

    const confirmBtn = document.getElementById('co-confirm-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Processing...';

    try {
      const loan = await State.checkout({
        student_id: this.currentStudent.id,
        borrow_purpose: document.getElementById('co-purpose').value.trim(),
        due_date: new Date(dueDate).toISOString(),
        instrument_ids: this.cart.map(i => i.id),
      });
      const itemCount = loan && loan.items ? loan.items.length : this.cart.length;
      const receiptHtml = this.buildCheckoutReceiptHtml(loan);
      toast(`Checkout complete! Loan #${loan ? loan.id : ''} (${itemCount} item/s)`, 'success', 5000);
      this.clear();
      App.renderStats();
      App.openReceiptModal(`Checkout Receipt — Loan #${loan.id}`, receiptHtml);
    } catch (err) {
      toast('Checkout failed: ' + err.message, 'error', 5000);
    } finally {
      confirmBtn.disabled = !this.cart.length;
      confirmBtn.textContent = 'Confirm Checkout';
    }
  },

  clear() {
    this.currentStudent = null;
    this.cart = [];
    this.clearStudent();
    document.getElementById('co-purpose').value = '';
    document.getElementById('co-due-date').value = defaultDueDateTime();
    this.renderCart();
  },
};

/* ═══════════════════════════════════════════════════
   RETURN VIEW
   ═══════════════════════════════════════════════════ */
const ReturnView = {
  activeReturn: null,
  selectedCondition: null,

  init() {
    document.getElementById('ret-scan-btn').addEventListener('click', () => {
      ScannerModule.open('instrument', (text) => this.lookupReturn(text));
    });
    document.getElementById('ret-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.lookupManual(); }
    });
    document.getElementById('ret-manual-search-btn').addEventListener('click', () => this.lookupManual());
    document.getElementById('ret-confirm-btn').addEventListener('click', () => this.confirmReturn());
    document.getElementById('ret-clear-btn').addEventListener('click', () => this.reset());

    ['good', 'damaged', 'missing'].forEach(c => {
      document.getElementById(`cond-${c}`).addEventListener('click', () => this.selectCondition(c));
    });
  },

  lookupManual() {
    const val = document.getElementById('ret-manual-input').value.trim().toUpperCase();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    this.lookupReturn(val);
    document.getElementById('ret-manual-input').value = '';
  },

  async lookupReturn(rawTag) {
    const assetTag = (rawTag || '').trim().toUpperCase();
    if (!assetTag) return;

    // Cross-type QR Guard
    const localBorrower = State.getStudentByNumber(assetTag);
    const remoteBorrower = localBorrower ? { found: true } : await State.fetchStudentByNumber(assetTag);
    if (localBorrower || (remoteBorrower && remoteBorrower.found) || /^\d{4}-\d{4}$/.test(assetTag) || /^(STU|INST|FAC)-/i.test(assetTag)) {
      toast(`That is a Borrower QR Pass (${assetTag}), not an Instrument Asset Tag.`, 'error', 4500);
      return;
    }

    const lookup = await State.fetchInstrumentByTag(assetTag);
    const inst = lookup ? lookup.instrument : State.getInstrumentByTag(assetTag);

    if (!inst) { toast(`Instrument not found: ${assetTag}`, 'error'); return; }

    let loanData = null;
    if (lookup && lookup.active_loan) {
      const al = lookup.active_loan;
      loanData = {
        loan: {
          id: al.loan_id,
          student_id: al.borrower?.id,
          custodian_name: al.custodian_name,
          borrow_purpose: al.borrow_purpose,
          borrowed_at: al.borrowed_at,
          due_date: al.due_date,
        },
        item: {
          loan_item_id: al.loan_item_id,
          instrument_id: inst.id,
        },
        student: al.borrower,
      };
    } else {
      loanData = State.getActiveLoanForInstrument(inst.id);
    }

    if (!loanData) {
      document.getElementById('ret-info-area').innerHTML = `
        <div class="flex items-center gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
          ${badge(inst.status)}
          <div>
            <div class="font-bold text-slate-900">${escHtml(inst.name)}</div>
            <div class="font-mono text-sm text-indigo-600">${escHtml(inst.asset_tag)}</div>
            <div class="text-xs text-slate-600 mt-1">Not currently on active loan (status: ${escHtml(inst.status)}).</div>
          </div>
        </div>`;
      document.getElementById('ret-condition-area').classList.add('hidden');
      toast(`${assetTag} has no active loan.`, 'warning');
      return;
    }

    const { loan, item } = loanData;
    const student = loanData.student || State.students.find(s => s.id === loan.student_id);
    const overdue = isOverdue(loan.due_date);
    const daysOverdue = overdue ? Math.max(1, Math.floor((Date.now() - new Date(loan.due_date)) / 86400000)) : 0;

    this.activeReturn = { loan, item, inst, student };
    this.selectedCondition = null;
    ['good', 'damaged', 'missing'].forEach(c => {
      document.getElementById(`cond-${c}`).className = `condition-btn cond-${c}`;
    });
    document.getElementById('ret-confirm-btn').disabled = true;
    document.getElementById('ret-remarks').value = '';

    document.getElementById('ret-info-area').innerHTML = `
      <div class="space-y-3">
        ${overdue ? `
          <div class="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-bold">
            OVERDUE by ${daysOverdue} day(s) &middot; Due: ${fmtDateTime(loan.due_date)}
          </div>` : ''}
        <div class="grid grid-cols-2 gap-3">
          <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Instrument</div>
            <div class="font-bold text-slate-900">${escHtml(inst.name)}</div>
            <div class="font-mono text-sm text-indigo-600">${escHtml(inst.asset_tag)}</div>
            <div class="text-xs text-slate-500">${escHtml(inst.category)}</div>
          </div>
          <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Borrower</div>
            <div class="font-bold text-slate-900">${escHtml(student?.full_name || '—')}</div>
            <div class="font-mono text-xs text-slate-600">${escHtml(student?.student_number || '—')}</div>
            <div class="text-xs text-slate-600">${escHtml(student?.department_or_org || '')}${student?.contact_number ? ` · ${escHtml(student.contact_number)}` : ''}</div>
          </div>
        </div>
        <div class="flex gap-6 text-xs px-1 flex-wrap">
          <div><span class="text-slate-500">Borrowed: </span>${fmtDateTime(loan.borrowed_at)}</div>
          <div><span class="text-slate-500">Due: </span><span class="${overdue ? 'text-red-600 font-bold' : ''}">${fmtDateTime(loan.due_date)}</span></div>
        </div>
        ${loan.borrow_purpose ? `<div class="text-xs text-slate-500 px-1">Purpose: ${escHtml(loan.borrow_purpose)}</div>` : ''}
      </div>`;

    document.getElementById('ret-condition-area').classList.remove('hidden');
    toast(`Loan found: ${student?.full_name} — ${inst.asset_tag}`, 'info');
  },

  selectCondition(c) {
    this.selectedCondition = c;
    ['good', 'damaged', 'missing'].forEach(id => {
      const btn = document.getElementById(`cond-${id}`);
      btn.className = `condition-btn cond-${id}${id === c ? ' selected' : ''}`;
    });
    document.getElementById('ret-confirm-btn').disabled = false;
  },

  buildReturnReceiptHtml(result, instSnapshot, studentSnapshot) {
    const s = State.settings || {};
    const ri = result.returned_item || {};
    const loan = result.loan || {};
    const b = loan.student || studentSnapshot || {};
    return `
      <div class="receipt-slip">
        <div class="receipt-slip-header">
          <div style="font-weight:800;font-size:15px;">${escHtml(s.system_name || 'ChoraleVault')}</div>
          <div style="font-size:11px;color:#475569;">${escHtml(s.organization_name || 'University Chorale')} · ${escHtml(s.room_location || 'Music Room')}</div>
          <div style="font-size:12px;font-weight:700;margin-top:6px;letter-spacing:0.06em;">RETURN RECEIPT · LOAN #${escHtml(loan.id || ri.loan_id)}</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;font-size:11px;">
          <div><strong>Borrower:</strong> ${escHtml(b.full_name || '—')}</div>
          <div><strong>ID No.:</strong> ${escHtml(b.student_number || '—')}</div>
          <div><strong>Instrument:</strong> ${escHtml(instSnapshot.name)}</div>
          <div><strong>Asset Tag:</strong> ${escHtml(ri.asset_tag || instSnapshot.asset_tag)}</div>
          <div><strong>Condition:</strong> ${(ri.return_condition || 'good').toUpperCase()}</div>
          <div><strong>Returned:</strong> ${fmtDateTime(ri.returned_at || new Date().toISOString())}</div>
          <div><strong>Received By:</strong> ${escHtml(result.custodian_name || 'Custodian')}</div>
          <div><strong>Loan Status:</strong> ${result.is_loan_fully_returned ? 'Fully Returned' : 'Partial Return'}</div>
        </div>
        ${ri.remarks ? `<div style="font-size:11px;padding:6px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;margin-bottom:8px;"><strong>Remarks:</strong> ${escHtml(ri.remarks)}</div>` : ''}
        <div style="border-top:1px dashed #cbd5e1;padding-top:8px;font-size:10px;color:#64748b;text-align:center;">
          Recorded via ${escHtml(s.system_name || 'ChoraleVault')}.
        </div>
      </div>`;
  },

  async confirmReturn() {
    if (!this.activeReturn || !this.selectedCondition) {
      toast('Select a condition.', 'warning');
      return;
    }

    const confirmBtn = document.getElementById('ret-confirm-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Recording return...';

    const instSnapshot = { ...this.activeReturn.inst };
    const studentSnapshot = this.activeReturn.student ? { ...this.activeReturn.student } : {};

    try {
      const result = await State.returnItem({
        loan_item_id: this.activeReturn.item.loan_item_id,
        instrument_id: instSnapshot.id,
        return_condition: this.selectedCondition,
        remarks: document.getElementById('ret-remarks').value.trim(),
      });
      const statusMsg = this.selectedCondition === 'good'
        ? 'available'
        : (this.selectedCondition === 'damaged' ? 'sent for maintenance' : 'marked missing');
      toast(`Return recorded — ${instSnapshot.asset_tag} ${statusMsg}.`, 'success', 5000);
      const receiptHtml = this.buildReturnReceiptHtml(result, instSnapshot, studentSnapshot);
      this.reset();
      App.renderStats();
      App.updateSidebarBadges();
      App.openReceiptModal(`Return Receipt — ${instSnapshot.asset_tag}`, receiptHtml);
    } catch (err) {
      toast('Return failed: ' + err.message, 'error');
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Return';
    }
  },

  reset() {
    this.activeReturn = null;
    this.selectedCondition = null;
    document.getElementById('ret-info-area').innerHTML = `
      <div class="text-center py-8 text-slate-400">
        <div class="text-xs font-semibold text-slate-500 mb-1">No Return Pending</div>
        <p class="text-sm">Scan or enter an instrument asset tag to inspect loan details.</p>
      </div>`;
    document.getElementById('ret-condition-area').classList.add('hidden');
    document.getElementById('ret-manual-input').value = '';
  },
};

/* ═══════════════════════════════════════════════════
   LOANS VIEW (Active + Follow-Ups + History Search/View)
   ═══════════════════════════════════════════════════ */
const LoansView = {
  historyOpen: false,

  async load() {
    await Promise.all([State.loadLoans(), State.loadStudents(), State.loadHistory()]);
    this.renderActive();
    if (this.historyOpen) this.filterHistory();
  },

  renderActive() {
    const search = (document.getElementById('loans-search')?.value || '').toLowerCase();
    const activeLoans = (State.loans || []).filter(l => l.status === 'active');

    const filtered = activeLoans.filter(l => {
      const s = State.students.find(st => st.id === l.student_id);
      const name = l.student_name || s?.full_name || '';
      const num = l.student_number || s?.student_number || '';
      const org = l.department_or_org || s?.department_or_org || '';
      return !search
        || name.toLowerCase().includes(search)
        || num.toLowerCase().includes(search)
        || org.toLowerCase().includes(search)
        || (l.borrow_purpose || '').toLowerCase().includes(search);
    });

    const tbody = document.getElementById('loans-tbody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="text-center py-8 text-slate-400">No active loans.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(loan => {
      const student = State.students.find(s => s.id === loan.student_id);
      const name = loan.student_name || student?.full_name || '—';
      const num = loan.student_number || student?.student_number || '—';
      const contact = loan.contact_number || student?.contact_number || '';
      const org = loan.department_or_org || student?.department_or_org || '—';
      const bType = loan.borrower_type || student?.borrower_type || 'student';
      const overdue = isOverdue(loan.due_date);
      const unreturned = (loan.items || []).filter(i => !i.returned_at).length;

      return `
        <tr class="${overdue ? 'overdue-row' : ''}">
          <td class="font-mono text-indigo-600 font-bold">#${loan.id}</td>
          <td>
            <div class="font-semibold text-slate-900">${escHtml(name)}</div>
            <div class="font-mono text-xs text-slate-500">${escHtml(num)}</div>
          </td>
          <td class="whitespace-nowrap">
            ${contact ? `
              <div class="flex items-center gap-1.5">
                <span class="font-mono text-xs text-slate-800">${escHtml(contact)}</span>
                <button type="button" class="btn btn-secondary btn-sm" style="height:22px;min-height:22px;padding:0 6px;font-size:11px;" onclick="copyText('${escJs(contact)}', 'Contact copied')">Copy</button>
              </div>` : '<span class="text-xs text-slate-400">—</span>'}
          </td>
          <td>
            <div class="text-xs text-slate-700">${escHtml(org)}</div>
            <div class="mt-0.5">${badge(bType)}</div>
          </td>
          <td><span class="font-bold">${unreturned}</span><span class="text-xs text-slate-400"> / ${(loan.items || []).length}</span></td>
          <td class="text-xs ${overdue ? 'text-red-600 font-bold' : 'text-slate-600'} whitespace-nowrap">${fmtDateTime(loan.due_date)}</td>
          <td class="max-w-[160px] text-xs">
            ${loan.followup_note ? `<div class="text-slate-700 truncate" title="${escHtml(loan.followup_note)}">${escHtml(loan.followup_note)}</div>` : '<span class="text-slate-400">None</span>'}
          </td>
          <td>${badge(overdue ? 'overdue' : 'active')}</td>
          <td class="whitespace-nowrap">
            <div class="flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm" onclick="LoansView.viewDetail(${loan.id}, false)">View</button>
              <button class="btn btn-secondary btn-sm" onclick="LoansView.openFollowupModal(${loan.id}, '${escJs(name)}')">Follow-Up</button>
            </div>
          </td>
        </tr>`;
    }).join('');
  },

  viewDetail(loanId, isHistory = false) {
    const sourceList = isHistory ? (State.loanHistory || []) : (State.loans || []);
    const loan = sourceList.find(l => l.id === loanId) || State.loans.find(l => l.id === loanId) || State.loanHistory.find(l => l.id === loanId);
    if (!loan) return;

    const student = State.students.find(s => s.id === loan.student_id);
    const name = loan.student_name || student?.full_name || '—';
    const num = loan.student_number || student?.student_number || '—';
    const org = loan.department_or_org || student?.department_or_org || '—';
    const contact = loan.contact_number || student?.contact_number || '—';
    const overdue = loan.status === 'active' && isOverdue(loan.due_date);

    document.getElementById('modal-loan-body').innerHTML = `
      <div class="grid grid-cols-2 gap-3 mb-4">
        <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Borrower</div>
          <div class="font-bold text-slate-900">${escHtml(name)}</div>
          <div class="font-mono text-xs text-indigo-600">${escHtml(num)}</div>
          <div class="text-xs text-slate-600 mt-1">${escHtml(org)} · ${escHtml(contact)}</div>
        </div>
        <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Loan Info (#${loan.id})</div>
          <div class="text-xs text-slate-700">Borrowed: ${fmtDateTime(loan.borrowed_at)}</div>
          <div class="text-xs ${overdue ? 'text-red-600 font-bold' : 'text-slate-700'}">Due: ${fmtDateTime(loan.due_date)}${overdue ? ' (Overdue)' : ''}</div>
          ${loan.returned_at ? `<div class="text-xs text-emerald-700 font-semibold">Returned: ${fmtDateTime(loan.returned_at)}</div>` : ''}
          <div class="text-xs text-slate-500 mt-1">Purpose: ${escHtml(loan.borrow_purpose || '—')} · Custodian: ${escHtml(loan.custodian_name || '—')}</div>
        </div>
      </div>
      ${loan.followup_note ? `<div class="mb-3 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800"><strong>Follow-up:</strong> ${escHtml(loan.followup_note)}</div>` : ''}
      <div class="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Items (${(loan.items || []).length})</div>
      <div class="overflow-x-auto rounded-lg border border-slate-200">
        <table class="data-table">
          <thead><tr><th>Asset Tag</th><th>Name</th><th>Status / Condition</th><th>Remarks</th></tr></thead>
          <tbody>
            ${(loan.items || []).map(item => `
              <tr>
                <td class="font-mono text-indigo-600 font-semibold">${escHtml(item.asset_tag)}</td>
                <td>${escHtml(item.instrument_name)}</td>
                <td>${item.returned_at
                  ? `<span class="badge badge-returned">Returned</span> ${item.return_condition ? badge(item.return_condition) : ''}`
                  : '<span class="badge badge-borrowed">Checked Out</span>'}</td>
                <td class="text-xs text-slate-600">${escHtml(item.remarks || '—')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="flex justify-end gap-2 mt-4">
        <button class="btn btn-secondary btn-sm" onclick="LoansView.printSlipFromDetail(${loan.id}, ${Boolean(isHistory)})">Print Slip</button>
      </div>`;
    document.getElementById('modal-loan-detail').classList.remove('hidden');
  },

  printSlipFromDetail(loanId, isHistory) {
    const sourceList = isHistory ? (State.loanHistory || []) : (State.loans || []);
    const loan = sourceList.find(l => l.id === loanId);
    if (!loan) return;
    document.getElementById('modal-loan-detail')?.classList.add('hidden');
    const student = State.students.find(s => s.id === loan.student_id) || {
      full_name: loan.student_name,
      student_number: loan.student_number,
      department_or_org: loan.department_or_org,
      contact_number: loan.contact_number,
    };
    const html = CheckoutView.buildCheckoutReceiptHtml({ ...loan, student });
    App.openReceiptModal(`Loan Slip — #${loan.id}`, html);
  },

  openFollowupModal(loanId, borrowerName) {
    const loan = (State.loans || []).find(l => l.id === loanId);
    document.getElementById('followup-loan-id').value = loanId;
    document.getElementById('followup-sub').textContent = `Loan #${loanId} · ${borrowerName || ''}`;
    document.getElementById('followup-note-input').value = (loan && loan.followup_note) ? loan.followup_note : '';
    document.getElementById('modal-followup').classList.remove('hidden');
  },

  closeFollowupModal() {
    document.getElementById('modal-followup').classList.add('hidden');
  },

  setFollowupPreset(txt) {
    const inp = document.getElementById('followup-note-input');
    if (inp) inp.value = txt;
  },

  async saveFollowup() {
    const loanId = parseInt(document.getElementById('followup-loan-id').value, 10);
    const note = (document.getElementById('followup-note-input').value || '').trim();
    if (!note) { toast('Enter a follow-up note.', 'warning'); return; }

    const btn = document.getElementById('btn-save-followup');
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      await State.logLoanFollowup(loanId, note);
      toast('Follow-up note saved.', 'success');
      this.closeFollowupModal();
      this.renderActive();
      if (App.activeTab === 'dashboard') DashboardView.renderOverdueList();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Save Note';
    }
  },

  async toggleHistory() {
    this.historyOpen = !this.historyOpen;
    const section = document.getElementById('history-body');
    const icon = document.getElementById('history-toggle-icon');
    section.classList.toggle('hidden', !this.historyOpen);
    icon.textContent = this.historyOpen ? 'Hide' : 'Show';
    if (this.historyOpen) await this.renderHistory();
  },

  async renderHistory() {
    await State.loadHistory();
    this.filterHistory();
  },

  filterHistory() {
    const search = (document.getElementById('history-search')?.value || '').toLowerCase().trim();
    const returned = State.loanHistory || [];
    const filtered = !search ? returned : returned.filter(l =>
      (l.student_name || '').toLowerCase().includes(search) ||
      (l.student_number || '').toLowerCase().includes(search) ||
      (l.borrow_purpose || '').toLowerCase().includes(search) ||
      (l.custodian_name || '').toLowerCase().includes(search)
    );

    const lbl = document.getElementById('history-count-label');
    if (lbl) lbl.textContent = `${filtered.length} completed loan(s)`;

    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center py-6 text-slate-400">No matching completed loans.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(loan => `
      <tr>
        <td class="font-mono text-indigo-600 font-bold">#${loan.id}</td>
        <td class="font-semibold text-slate-900">${escHtml(loan.student_name || '—')}</td>
        <td class="font-mono text-xs text-slate-500">${escHtml(loan.student_number || '—')}</td>
        <td>${(loan.items || []).length} item(s)</td>
        <td class="text-xs text-slate-600">${fmtDate(loan.borrowed_at)}</td>
        <td class="text-xs text-slate-600">${fmtDate(loan.returned_at)}</td>
        <td>${badge('returned')}</td>
        <td><button class="btn btn-secondary btn-sm" onclick="LoansView.viewDetail(${loan.id}, true)">View</button></td>
      </tr>`).join('');
  },
};

/* ═══════════════════════════════════════════════════
   INVENTORY VIEW (Serial No. Edit + Single QR Modal)
   ═══════════════════════════════════════════════════ */
const InventoryView = {
  editingId: null,
  singleQrInst: null,
  labelSelected: new Set(),
  allQRs: {},

  async load() {
    await State.loadInstruments();
    App.populateCategorySelects();
    this.renderTable();
    this.loadCategories();
  },

  loadCategories() {
    const cats = [...new Set(State.instruments.map(i => i.category))].sort();
    const sel = document.getElementById('inv-filter-category');
    const cur = sel.value;
    sel.innerHTML = '<option value="">All Categories</option>' +
      cats.map(c => `<option value="${escHtml(c)}" ${c === cur ? 'selected' : ''}>${escHtml(c)}</option>`).join('');
  },

  renderTable() {
    const search = (document.getElementById('inv-search')?.value || '').toLowerCase();
    const status = document.getElementById('inv-filter-status')?.value || '';
    const category = document.getElementById('inv-filter-category')?.value || '';

    let instruments = State.instruments || [];
    if (status) instruments = instruments.filter(i => i.status === status);
    if (category) instruments = instruments.filter(i => i.category === category);
    if (search) instruments = instruments.filter(i =>
      i.asset_tag.toLowerCase().includes(search) ||
      i.name.toLowerCase().includes(search) ||
      (i.serial_number || '').toLowerCase().includes(search));

    const tbody = document.getElementById('inv-tbody');
    if (!instruments.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center py-8 text-slate-400">No instruments found.</td></tr>';
      return;
    }

    tbody.innerHTML = instruments.map(i => `
      <tr>
        <td><span class="font-mono text-indigo-600 font-semibold">${escHtml(i.asset_tag)}</span></td>
        <td class="font-medium text-slate-900">${escHtml(i.name)}</td>
        <td class="text-xs text-slate-500">${escHtml(i.category)}</td>
        <td><span class="font-mono text-xs text-slate-500">${escHtml(i.serial_number || '—')}</span></td>
        <td>${badge(i.condition)}</td>
        <td>${badge(i.status)}</td>
        <td class="text-xs text-slate-400 max-w-[120px] truncate" title="${escHtml(i.notes || '')}">${escHtml(i.notes || '—')}</td>
        <td class="whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <button class="btn btn-secondary btn-sm" onclick="InventoryView.openSingleQR(${i.id})">QR</button>
            <button class="btn btn-secondary btn-sm" onclick="InventoryView.openEdit(${i.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="InventoryView.deleteInstrument(${i.id},'${escJs(i.asset_tag)}','${escJs(i.status)}')">Delete</button>
          </div>
        </td>
      </tr>`).join('');
  },

  openAdd() {
    App.populateCategorySelects();
    ['inv-new-tag', 'inv-new-name', 'inv-new-serial', 'inv-new-notes'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('inv-new-category').value = '';
    document.getElementById('inv-new-condition').value = 'good';
    document.getElementById('modal-add-instrument').classList.remove('hidden');
  },
  closeAdd() { document.getElementById('modal-add-instrument').classList.add('hidden'); },

  async saveInstrument() {
    const tag = document.getElementById('inv-new-tag').value.trim();
    const name = document.getElementById('inv-new-name').value.trim();
    const category = document.getElementById('inv-new-category').value;
    if (!tag || !name || !category) { toast('Asset tag, name, and category are required.', 'warning'); return; }

    const saveBtn = document.querySelector('#modal-add-instrument .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
      const inst = await State.addInstrument({
        asset_tag: tag,
        name,
        category,
        serial_number: document.getElementById('inv-new-serial').value.trim(),
        condition: document.getElementById('inv-new-condition').value,
        notes: document.getElementById('inv-new-notes').value.trim(),
      });
      toast(`${inst.asset_tag} added to inventory.`, 'success');
      this.closeAdd();
      this.renderTable();
      this.loadCategories();
      App.renderStats();
      App.updateSidebarBadges();
      if (App.activeTab === 'dashboard') DashboardView.load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Instrument'; }
    }
  },

  openEdit(id) {
    const inst = State.instruments.find(i => i.id === id);
    if (!inst) return;
    App.populateCategorySelects();
    this.editingId = id;
    document.getElementById('inv-edit-tag').value = inst.asset_tag;
    document.getElementById('inv-edit-serial').value = inst.serial_number || '';
    document.getElementById('inv-edit-name').value = inst.name;
    document.getElementById('inv-edit-category').value = inst.category;
    document.getElementById('inv-edit-condition').value = inst.condition;
    document.getElementById('inv-edit-status').value = inst.status;
    document.getElementById('inv-edit-notes').value = inst.notes || '';
    document.getElementById('modal-edit-instrument').classList.remove('hidden');
  },
  closeEdit() { document.getElementById('modal-edit-instrument').classList.add('hidden'); this.editingId = null; },

  async updateInstrument() {
    if (!this.editingId) return;
    const saveBtn = document.querySelector('#modal-edit-instrument .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Updating...'; }

    try {
      await State.updateInstrument(this.editingId, {
        name: document.getElementById('inv-edit-name').value.trim(),
        category: document.getElementById('inv-edit-category').value,
        serial_number: document.getElementById('inv-edit-serial').value.trim(),
        condition: document.getElementById('inv-edit-condition').value,
        status: document.getElementById('inv-edit-status').value,
        notes: document.getElementById('inv-edit-notes').value.trim(),
      });
      toast('Instrument updated.', 'success');
      this.closeEdit();
      this.renderTable();
      App.renderStats();
      App.updateSidebarBadges();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; }
    }
  },

  async deleteInstrument(id, tag, status) {
    if (status === 'borrowed') { toast('Cannot delete a borrowed instrument.', 'error'); return; }
    const ok = await App.confirmDialog('Delete Instrument', `Delete ${tag}? This cannot be undone.`, 'Delete', true);
    if (!ok) return;
    try {
      await State.deleteInstrument(id);
      toast(`${tag} deleted.`, 'success');
      this.renderTable();
      App.renderStats();
      App.updateSidebarBadges();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async openSingleQR(id) {
    const inst = State.instruments.find(i => i.id === id);
    if (!inst) return;
    this.singleQrInst = inst;
    const url = await generateQRDataURL(inst.asset_tag, { variant: 'instrument' });
    this.allQRs[inst.asset_tag] = url;
    document.getElementById('inst-qr-img').src = url;
    document.getElementById('inst-qr-tag').textContent = inst.asset_tag;
    document.getElementById('inst-qr-name').textContent = inst.name;
    document.getElementById('inst-qr-sub').textContent = `${inst.category}${inst.serial_number ? ` · S/N: ${inst.serial_number}` : ''}`;
    document.getElementById('modal-instrument-qr').classList.remove('hidden');
  },

  closeSingleQR() {
    document.getElementById('modal-instrument-qr').classList.add('hidden');
    this.singleQrInst = null;
  },

  downloadSingleQR() {
    if (!this.singleQrInst) return;
    const url = this.allQRs[this.singleQrInst.asset_tag];
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR-${this.singleQrInst.asset_tag}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloaded QR-${this.singleQrInst.asset_tag}.png`, 'success');
  },

  printSingleQR() {
    if (!this.singleQrInst) return;
    const paperSize = document.getElementById('inst-qr-paper-size')?.value || 'auto';
    this.labelSelected = new Set([this.singleQrInst.asset_tag]);
    this.renderPrintSheet();
    triggerPrintMode('print-mode-labels', document.getElementById('print-sheet'), {
      paperSize,
      singleItem: paperSize === 'auto',
    });
  },

  async openPrintModal() {
    this.labelSelected = new Set();
    this.allQRs = {};
    document.getElementById('modal-print-labels').classList.remove('hidden');
    const grid = document.getElementById('print-label-grid');
    grid.innerHTML = '<div class="col-span-full flex items-center justify-center gap-2 py-8 text-slate-400"><div class="spinner"></div><span>Generating QR labels...</span></div>';

    const batchItems = State.instruments.map(inst => ({ type: 'instrument', id: inst.asset_tag }));
    const signedMap = await State.signQrBatch(batchItems);
    await Promise.all(State.instruments.map(async (inst) => {
      const signed = signedMap[inst.asset_tag] || '';
      this.allQRs[inst.asset_tag] = await generateQRDataURL(inst.asset_tag, { variant: 'instrument', signedPayload: signed });
    }));

    const s = State.settings || {};
    grid.innerHTML = State.instruments.map(inst => `
      <div class="label-card ${this.labelSelected.has(inst.asset_tag) ? 'selected' : ''}" id="lc-${escHtml(inst.asset_tag)}" onclick="InventoryView.toggleLabel('${escJs(inst.asset_tag)}')">
        <div class="label-check-box">${this.labelSelected.has(inst.asset_tag) ? '✓' : ''}</div>
        <div class="label-qr-wrap">
          <img src="${this.allQRs[inst.asset_tag] || ''}" alt="${escHtml(inst.asset_tag)}" />
        </div>
        <div class="label-info">
          <div class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">${escHtml(s.organization_name || 'Chorale')}</div>
          <div class="font-mono font-bold text-sm text-slate-900">${escHtml(inst.asset_tag)}</div>
          <div class="text-xs text-slate-600 font-medium truncate">${escHtml(inst.name)}</div>
          <div class="mt-1">${badge(inst.status)}</div>
        </div>
      </div>`).join('');

    this.updateLabelCount();
  },

  closePrintModal() { document.getElementById('modal-print-labels').classList.add('hidden'); },

  toggleLabel(tag) {
    const card = document.getElementById(`lc-${tag}`);
    const check = card?.querySelector('.label-check-box');
    if (this.labelSelected.has(tag)) {
      this.labelSelected.delete(tag);
      card?.classList.remove('selected');
      if (check) check.textContent = '';
    } else {
      this.labelSelected.add(tag);
      card?.classList.add('selected');
      if (check) check.textContent = '✓';
    }
    this.updateLabelCount();
  },

  selectAllLabels() {
    State.instruments.forEach(i => {
      this.labelSelected.add(i.asset_tag);
      const card = document.getElementById(`lc-${i.asset_tag}`);
      card?.classList.add('selected');
      const check = card?.querySelector('.label-check-box');
      if (check) check.textContent = '✓';
    });
    this.updateLabelCount();
  },

  deselectAllLabels() {
    this.labelSelected = new Set();
    document.querySelectorAll('.label-card').forEach(el => {
      el.classList.remove('selected');
      const check = el.querySelector('.label-check-box');
      if (check) check.textContent = '';
    });
    this.updateLabelCount();
  },

  updateLabelCount() {
    const count = this.labelSelected.size;
    document.getElementById('label-count').textContent = `${count} selected`;
    document.getElementById('do-print-btn').disabled = count === 0;
    this.renderPrintSheet();
  },

  renderPrintSheet() {
    const sheet = document.getElementById('print-sheet');
    if (!sheet) return;
    const tags = [...this.labelSelected];
    if (!tags.length) { sheet.innerHTML = ''; return; }

    const s = State.settings || {};
    const deptHeader = `${s.organization_name || 'Chorale'} · ${s.room_location || 'Music Room'}`;

    sheet.innerHTML = tags.map(tag => {
      const inst = State.instruments.find(i => i.asset_tag === tag);
      const qrUrl = this.allQRs[tag] || '';
      return `
        <div class="print-label-sticker">
          <div class="sticker-qr"><img src="${qrUrl}" alt="${escHtml(tag)}" /></div>
          <div class="sticker-info">
            <div class="sticker-dept">${escHtml(deptHeader)}</div>
            <div class="sticker-tag">${escHtml(tag)}</div>
            <div class="sticker-name">${escHtml(inst?.name || '')}</div>
            <div class="sticker-meta">${escHtml(inst?.category || '')}${inst?.serial_number ? ` · S/N: ${escHtml(inst.serial_number)}` : ''}</div>
          </div>
        </div>`;
    }).join('');
  },

  async printLabels() {
    const tags = [...this.labelSelected];
    if (!tags.length) { toast('Select at least one instrument.', 'warning'); return; }
    for (const tag of tags) {
      if (!this.allQRs[tag]) {
        this.allQRs[tag] = await generateQRDataURL(tag, { variant: 'instrument' });
      }
    }
    const paperSize = document.getElementById('labels-paper-size')?.value || 'a4';
    this.renderPrintSheet();
    triggerPrintMode('print-mode-labels', document.getElementById('print-sheet'), {
      paperSize,
      singleItem: false,
    });
  },
};

/* ═══════════════════════════════════════════════════
   MAINTENANCE & REPAIR QUEUE VIEW
   ═══════════════════════════════════════════════════ */
const MaintenanceView = {
  async load() {
    await State.loadInstruments();
    this.renderTable();
  },

  renderTable() {
    const items = (State.instruments || []).filter(i => i.status === 'maintenance' || i.condition === 'damaged');
    const tbody = document.getElementById('maint-tbody');
    if (!tbody) return;

    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center py-8 text-slate-400">No instruments currently require maintenance or repair.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map(i => `
      <tr>
        <td><span class="font-mono text-indigo-600 font-semibold">${escHtml(i.asset_tag)}</span></td>
        <td class="font-semibold text-slate-900">${escHtml(i.name)}</td>
        <td class="text-xs text-slate-500">${escHtml(i.category)}</td>
        <td>${badge(i.condition)}</td>
        <td>${badge(i.status)}</td>
        <td class="text-xs text-slate-600">${escHtml(i.notes || i.last_damage_remark || '—')}</td>
        <td>
          <button class="btn btn-success btn-sm" onclick="MaintenanceView.openRepair(${i.id})">Mark Repaired</button>
        </td>
      </tr>`).join('');
  },

  openRepair(id) {
    const inst = State.instruments.find(i => i.id === id);
    if (!inst) return;
    document.getElementById('repair-inst-id').value = id;
    document.getElementById('repair-inst-label').textContent = `${inst.asset_tag} — ${inst.name}`;
    document.getElementById('repair-condition').value = 'good';
    document.getElementById('repair-note').value = '';
    document.getElementById('modal-repair').classList.remove('hidden');
  },

  closeRepair() {
    document.getElementById('modal-repair').classList.add('hidden');
  },

  async saveRepair() {
    const id = parseInt(document.getElementById('repair-inst-id').value, 10);
    const condition = document.getElementById('repair-condition').value;
    const repair_note = document.getElementById('repair-note').value.trim();

    const btn = document.getElementById('btn-save-repair');
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      await State.repairInstrument(id, { condition, repair_note });
      toast('Instrument marked repaired and returned to Available!', 'success');
      this.closeRepair();
      this.renderTable();
      App.renderStats();
      App.updateSidebarBadges();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Restore to Available';
    }
  },
};

/* ═══════════════════════════════════════════════════
   BORROWERS DIRECTORY VIEW (Students & Instructors)
   ═══════════════════════════════════════════════════ */
const StudentsView = {
  csvFile: null,
  lastImportedIds: [],
  currentBadgeStudent: null,
  allStudentQRs: {},

  async load() {
    await State.loadStudents();
    this.renderTable();
  },

  renderTable() {
    const search = (document.getElementById('stu-search')?.value || '').toLowerCase();
    const typeFilter = document.getElementById('stu-filter-type')?.value || '';

    let borrowers = State.students || [];
    if (typeFilter) {
      borrowers = borrowers.filter(s => (s.borrower_type || 'student') === typeFilter);
    }
    if (search) {
      borrowers = borrowers.filter(s =>
        s.full_name.toLowerCase().includes(search) ||
        s.student_number.toLowerCase().includes(search) ||
        (s.department_or_org || '').toLowerCase().includes(search) ||
        (s.contact_number || '').toLowerCase().includes(search));
    }

    const tbody = document.getElementById('stu-tbody');
    if (!borrowers.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center py-8 text-slate-400">No borrowers found.</td></tr>';
      return;
    }

    tbody.innerHTML = borrowers.map(s => {
      const bType = s.borrower_type || 'student';
      return `
        <tr>
          <td class="font-mono text-indigo-600 font-semibold">${escHtml(s.student_number)}</td>
          <td class="font-semibold text-slate-900">${escHtml(s.full_name)}</td>
          <td>${badge(bType)}</td>
          <td class="text-xs text-slate-600">${escHtml(s.department_or_org || '—')}</td>
          <td class="font-mono text-xs">${escHtml(s.contact_number || '—')}</td>
          <td>${badge(s.status)}</td>
          <td class="whitespace-nowrap">
            <div class="flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm" onclick="StudentsView.openBadgeModal(${s.id})">Badge</button>
              <button class="btn btn-secondary btn-sm" onclick="StudentsView.openEdit(${s.id})">Edit</button>
              <button class="btn ${s.status === 'active' ? 'btn-secondary' : 'btn-success'} btn-sm" onclick="StudentsView.toggleStatus(${s.id})">${s.status === 'active' ? 'Suspend' : 'Activate'}</button>
              <button class="btn btn-danger btn-sm" onclick="StudentsView.deleteStudent(${s.id},'${escJs(s.full_name)}')">Delete</button>
            </div>
          </td>
        </tr>`;
    }).join('');
  },

  buildBadgeCardHtml(s, qrUrl) {
    const set = State.settings || {};
    const orgName = set.organization_name || 'University Chorale';
    const ay = set.academic_year || 'AY 2025-2026';
    const footer = set.badge_footer || 'Non-transferable • Present at Checkout Desk to borrow instruments';
    const bType = s.borrower_type || 'student';
    const passType = bType === 'instructor' ? 'Instructor Pass' : (bType === 'staff' ? 'Staff Pass' : 'Student Pass');

    return `
      <div class="student-badge-card">
        <div class="badge-card-header">
          <span class="title">${escHtml(orgName)} · ${escHtml(passType)}</span>
          <span class="ay">${escHtml(ay)}</span>
        </div>
        <div class="badge-card-body">
          <div class="badge-card-info">
            <div class="name">${escHtml(s.full_name)}</div>
            <div class="id-num">${escHtml(s.student_number)}</div>
            <div class="dept">${escHtml(s.department_or_org || orgName)}</div>
            <div class="role">${s.status === 'active' ? `Authorized ${borrowerTypeLabel(bType)}` : 'Suspended'}</div>
          </div>
          <div class="badge-card-qr"><img src="${qrUrl}" alt="${escHtml(s.student_number)}" /></div>
        </div>
        <div class="badge-card-footer">${escHtml(footer)}</div>
      </div>`;
  },

  async openBadgeModal(studentId) {
    const s = State.students.find(st => st.id === studentId);
    if (!s) return;
    this.currentBadgeStudent = s;

    const previewEl = document.getElementById('student-badge-preview');
    previewEl.innerHTML = '<div class="text-center py-8 text-slate-400"><div class="spinner mx-auto mb-2"></div><span class="text-xs">Generating QR Badge...</span></div>';
    document.getElementById('modal-student-badge').classList.remove('hidden');

    const qrUrl = await generateQRDataURL(s.student_number, { variant: 'borrower' });
    this.allStudentQRs[s.student_number] = qrUrl;
    previewEl.innerHTML = this.buildBadgeCardHtml(s, qrUrl);
  },

  closeBadgeModal() {
    document.getElementById('modal-student-badge').classList.add('hidden');
    this.currentBadgeStudent = null;
  },

  async printCurrentBadge() {
    if (!this.currentBadgeStudent) return;
    const s = this.currentBadgeStudent;
    const qrUrl = await generateQRDataURL(s.student_number, { variant: 'borrower' });
    const paperSize = document.getElementById('badge-paper-size')?.value || 'auto';
    const sheet = document.getElementById('badge-print-sheet');
    sheet.innerHTML = this.buildBadgeCardHtml(s, qrUrl);
    triggerPrintMode('print-mode-badges', sheet, {
      paperSize,
      singleItem: paperSize === 'auto',
    });
  },

  async printAllBadges(filterIds = null) {
    let borrowers = State.students.filter(s => s.status === 'active');
    if (Array.isArray(filterIds) && filterIds.length) {
      const idSet = new Set(filterIds.map(Number));
      borrowers = borrowers.filter(s => idSet.has(Number(s.id)));
    }
    if (!borrowers.length) { toast('No active borrowers to print.', 'warning'); return; }

    toast(`Generating ${borrowers.length} QR pass(es)...`, 'info');
    const signedMap = await State.signQrBatch(borrowers.map(s => ({ type: 'borrower', id: s.student_number })));
    const cardsHtml = await Promise.all(borrowers.map(async (s) => {
      const signed = signedMap[s.student_number] || '';
      const qrUrl = await generateQRDataURL(s.student_number, { variant: 'borrower', signedPayload: signed });
      this.allStudentQRs[s.student_number] = qrUrl;
      return this.buildBadgeCardHtml(s, qrUrl);
    }));

    const sheet = document.getElementById('badge-print-sheet');
    sheet.innerHTML = cardsHtml.join('');
    triggerPrintMode('print-mode-badges', sheet, { paperSize: 'a4', singleItem: false });
  },

  async downloadCurrentBadgeQR() {
    if (!this.currentBadgeStudent) return;
    const s = this.currentBadgeStudent;
    const qrUrl = this.allStudentQRs[s.student_number] || await generateQRDataURL(s.student_number, { variant: 'borrower' });
    if (!qrUrl) { toast('QR code not ready.', 'warning'); return; }
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `QR-${s.student_number}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloaded QR-${s.student_number}.png`, 'success');
  },

  openAdd() {
    ['stu-new-number', 'stu-new-name', 'stu-new-org', 'stu-new-contact'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('stu-new-type').value = 'student';
    document.getElementById('stu-new-org').value = (State.settings && State.settings.organization_name) || '';
    document.getElementById('modal-add-student').classList.remove('hidden');
  },
  closeAdd() { document.getElementById('modal-add-student').classList.add('hidden'); },

  async saveStudent() {
    const sNum = document.getElementById('stu-new-number').value.trim();
    const fname = document.getElementById('stu-new-name').value.trim();
    if (!sNum || !fname) { toast('Borrower ID number and name are required.', 'warning'); return; }

    const saveBtn = document.querySelector('#modal-add-student .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
      const s = await State.addStudent({
        student_number: sNum,
        full_name: fname,
        borrower_type: document.getElementById('stu-new-type').value,
        department_or_org: document.getElementById('stu-new-org').value.trim(),
        contact_number: document.getElementById('stu-new-contact').value.trim(),
      });
      toast(`${s.full_name} registered.`, 'success');
      this.closeAdd();
      this.renderTable();
      if (App.activeTab === 'dashboard') DashboardView.load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Borrower'; }
    }
  },

  openEdit(id) {
    const s = State.students.find(st => st.id === id);
    if (!s) return;
    document.getElementById('stu-edit-id').value = s.id;
    document.getElementById('stu-edit-number').value = s.student_number;
    document.getElementById('stu-edit-type').value = s.borrower_type || 'student';
    document.getElementById('stu-edit-name').value = s.full_name;
    document.getElementById('stu-edit-org').value = s.department_or_org || '';
    document.getElementById('stu-edit-contact').value = s.contact_number || '';
    document.getElementById('stu-edit-status').value = s.status || 'active';
    document.getElementById('modal-edit-student').classList.remove('hidden');
  },

  closeEdit() { document.getElementById('modal-edit-student').classList.add('hidden'); },

  async updateStudent() {
    const id = parseInt(document.getElementById('stu-edit-id').value, 10);
    const full_name = document.getElementById('stu-edit-name').value.trim();
    if (!full_name) { toast('Full name is required.', 'warning'); return; }

    const btn = document.getElementById('btn-save-edit-student');
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      await State.updateBorrower(id, {
        full_name,
        borrower_type: document.getElementById('stu-edit-type').value,
        department_or_org: document.getElementById('stu-edit-org').value.trim(),
        contact_number: document.getElementById('stu-edit-contact').value.trim(),
        status: document.getElementById('stu-edit-status').value,
      });
      toast('Borrower profile updated.', 'success');
      this.closeEdit();
      this.renderTable();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Save Changes';
    }
  },

  async toggleStatus(id) {
    try {
      const s = await State.toggleStudentStatus(id);
      toast(`${s.full_name} ${s.status === 'active' ? 'activated' : 'suspended'}.`, 'success');
      this.renderTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async deleteStudent(id, name) {
    const ok = await App.confirmDialog('Delete Borrower', `Delete ${name}? This cannot be undone.`, 'Delete', true);
    if (!ok) return;
    try {
      await State.deleteStudent(id);
      toast(`${name} deleted.`, 'success');
      this.renderTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  downloadSampleCsv() {
    const sample = [
      'student_number,full_name,department_or_org,contact_number,borrower_type',
      '2025-0101,Clarisse Villanueva,University Chorale - Soprano,09171234501,student',
      '2025-0102,Marco Pangilinan,University Chorale - Tenor,09181234502,student',
      'INST-002,Prof. Gabriel Bautista,Chorale Conductor,09191234503,instructor',
    ].join('\r\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ChoraleVault_Borrowers_Template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Downloaded sample CSV template.', 'success');
  },

  openCsvModal() {
    this.csvFile = null;
    this.lastImportedIds = [];
    document.getElementById('csv-filename').textContent = '';
    document.getElementById('csv-result-area').innerHTML = '';
    document.getElementById('csv-upload-btn').disabled = true;
    document.getElementById('modal-csv').classList.remove('hidden');
    this.setupDropZone();
  },
  closeCsvModal() { document.getElementById('modal-csv').classList.add('hidden'); },

  setupDropZone() {
    const zone = document.getElementById('csv-drop-zone');
    zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag-over'); };
    zone.ondragleave = () => zone.classList.remove('drag-over');
    zone.ondrop = (e) => {
      e.preventDefault(); zone.classList.remove('drag-over');
      const f = e.dataTransfer.files[0];
      if (f?.name.endsWith('.csv')) this.setCsvFile(f);
      else toast('Please drop a .csv file.', 'warning');
    };
  },

  onCsvFileSelect(e) {
    const f = e.target.files[0];
    if (f) this.setCsvFile(f);
  },

  setCsvFile(f) {
    this.csvFile = f;
    document.getElementById('csv-filename').textContent = f.name;
    document.getElementById('csv-upload-btn').disabled = false;
  },

  uploadCsv() {
    if (!this.csvFile) return;
    const uploadBtn = document.getElementById('csv-upload-btn');
    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Importing...';

    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target.result || '';
      try {
        const result = await State.importCsv(text);
        const inserted = result.inserted || 0;
        const skipped = result.skipped || 0;
        this.lastImportedIds = Array.isArray(result.inserted_ids) ? result.inserted_ids : [];

        document.getElementById('csv-result-area').innerHTML = `
          <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm mt-3 space-y-2">
            <div class="font-bold text-emerald-700">Import Summary</div>
            <div class="text-slate-700 text-xs">
              <span class="text-emerald-600 font-semibold">${inserted} imported</span> &nbsp;·&nbsp;
              <span class="text-slate-500">${skipped} skipped</span>
            </div>
            ${this.lastImportedIds.length ? `
              <div>
                <button type="button" class="btn btn-primary btn-sm" onclick="StudentsView.printAllBadges(StudentsView.lastImportedIds)">
                  Print Imported QR Badges (${this.lastImportedIds.length})
                </button>
              </div>` : ''}
            ${result.errors && result.errors.length ? `
              <div class="text-xs text-amber-800 max-h-32 overflow-y-auto bg-amber-50 p-2.5 rounded border border-amber-200 font-mono space-y-0.5">
                ${result.errors.map(er => `<div>• ${escHtml(er)}</div>`).join('')}
              </div>` : ''}
          </div>`;

        toast(`CSV Import: ${inserted} added, ${skipped} skipped.`, inserted > 0 ? 'success' : 'warning');
        this.renderTable();
      } catch (err) {
        toast('CSV import failed: ' + err.message, 'error');
      } finally {
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Upload & Import';
      }
    };
    reader.onerror = () => {
      toast('Failed to read CSV file.', 'error');
      uploadBtn.disabled = false;
      uploadBtn.textContent = 'Upload & Import';
    };
    reader.readAsText(this.csvFile);
  },
};

/* ═══════════════════════════════════════════════════
   QUICK-REGISTER BORROWER (from Checkout)
   ═══════════════════════════════════════════════════ */
function closeQuickRegister() {
  document.getElementById('modal-quick-register').classList.add('hidden');
}

async function saveQuickStudent() {
  const sNum = document.getElementById('qr-stu-number').value.trim();
  const fname = document.getElementById('qr-stu-name').value.trim();
  if (!sNum || !fname) { toast('ID number and name required.', 'warning'); return; }

  const saveBtn = document.querySelector('#modal-quick-register .btn-primary');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    const s = await State.addStudent({
      student_number: sNum,
      full_name: fname,
      borrower_type: document.getElementById('qr-stu-type').value,
      department_or_org: document.getElementById('qr-stu-org').value.trim(),
      contact_number: document.getElementById('qr-stu-contact').value.trim(),
    });
    closeQuickRegister();
    await CheckoutView.lookupStudent(s.student_number);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Register & Continue'; }
  }
}

/* ═══════════════════════════════════════════════════
   STAFF ACCOUNTS & RESET REQUESTS VIEW (Admin only)
   ═══════════════════════════════════════════════════ */
const StaffView = {
  async load() {
    await Promise.all([State.loadUsers(), State.loadResetRequests()]);
    this.renderResetRequests();
    this.renderTable();
    App.updateSidebarBadges();
  },

  renderResetRequests() {
    const panel = document.getElementById('reset-requests-panel');
    const list = document.getElementById('reset-requests-list');
    if (!panel || !list) return;

    const reqs = State.resetRequests || [];
    if (!reqs.length) {
      panel.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    panel.classList.remove('hidden');
    list.innerHTML = reqs.map(r => `
      <div class="p-2.5 bg-white border border-amber-200 rounded-lg flex items-center justify-between gap-3 flex-wrap">
        <div class="text-xs">
          <span class="font-bold text-slate-900">${escHtml(r.full_name || r.username)}</span>
          <span class="font-mono text-slate-500">(@${escHtml(r.username)})</span>
          ${r.note ? `<div class="text-slate-600 mt-0.5">Note: "${escHtml(r.note)}"</div>` : ''}
          <div class="text-[11px] text-slate-400">Requested: ${fmtDateTime(r.created_at)}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button class="btn btn-primary btn-sm" onclick="StaffView.openResolveReset(${r.id}, '${escJs(r.username)}')">Set Password</button>
          <button class="btn btn-ghost btn-sm" onclick="StaffView.dismissReset(${r.id})">Dismiss</button>
        </div>
      </div>`).join('');
  },

  openResolveReset(id, username) {
    document.getElementById('resolve-req-id').value = id;
    document.getElementById('resolve-req-label').textContent = `Set temporary password for @${username}`;
    document.getElementById('resolve-new-password').value = '';
    document.getElementById('modal-resolve-reset').classList.remove('hidden');
  },

  closeResolveReset() {
    document.getElementById('modal-resolve-reset').classList.add('hidden');
  },

  async confirmResolveReset() {
    const id = parseInt(document.getElementById('resolve-req-id').value, 10);
    const newPass = document.getElementById('resolve-new-password').value.trim();
    if (newPass.length < 6) { toast('Password must be at least 6 characters.', 'warning'); return; }

    const btn = document.getElementById('btn-save-resolve-reset');
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      const res = await State.resolveResetRequest(id, newPass);
      toast(res.message || 'Password updated.', 'success');
      this.closeResolveReset();
      this.renderResetRequests();
      App.updateSidebarBadges();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Set New Password';
    }
  },

  async dismissReset(id) {
    try {
      await State.dismissResetRequest(id);
      toast('Reset request dismissed.', 'info');
      this.renderResetRequests();
      App.updateSidebarBadges();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  renderTable() {
    const users = State.getUsers();
    const currentUser = State.getCurrentUser();
    const tbody = document.getElementById('staff-tbody');
    if (!tbody) return;

    if (!users.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-slate-400">No accounts found.</td></tr>';
      return;
    }

    const roleBadge = (role) => role === 'admin'
      ? '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">Admin</span>'
      : '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">Staff</span>';

    tbody.innerHTML = users.map(u => {
      const isSelf = currentUser && currentUser.id === u.id;
      const isLastAdmin = u.role === 'admin' && users.filter(x => x.role === 'admin').length === 1;
      const canDelete = !isSelf && !isLastAdmin;
      return `
        <tr class="${isSelf ? 'bg-indigo-50/40' : ''}">
          <td class="font-semibold">${escHtml(u.full_name)}${isSelf ? ' <span class="text-xs text-indigo-500 font-semibold">(you)</span>' : ''}</td>
          <td class="font-mono text-sm text-slate-600">@${escHtml(u.username)}</td>
          <td>${roleBadge(u.role)}</td>
          <td class="font-mono text-xs text-slate-400">Encrypted</td>
          <td class="whitespace-nowrap">
            <div class="flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm" onclick="StaffView.openEdit(${u.id})">Edit</button>
              ${canDelete
                ? `<button class="btn btn-danger btn-sm" onclick="StaffView.deleteUser(${u.id}, '${escJs(u.full_name)}')">Delete</button>`
                : `<span class="text-xs text-slate-400 italic px-1">${isSelf ? '(you)' : 'Protected'}</span>`}
            </div>
          </td>
        </tr>`;
    }).join('');
  },

  openRegister() {
    ['reg-fullname', 'reg-username', 'reg-password'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('reg-role').value = 'staff';
    document.getElementById('reg-error').classList.add('hidden');
    document.getElementById('modal-register-user').classList.remove('hidden');
  },
  closeRegister() { document.getElementById('modal-register-user').classList.add('hidden'); },

  async saveUser() {
    const errEl = document.getElementById('reg-error');
    const saveBtn = document.querySelector('#modal-register-user .btn-primary');
    saveBtn.disabled = true; saveBtn.textContent = 'Creating...';

    try {
      const user = await State.addUser({
        full_name: document.getElementById('reg-fullname').value,
        username: document.getElementById('reg-username').value,
        password: document.getElementById('reg-password').value,
        role: document.getElementById('reg-role').value,
      });
      this.closeRegister();
      this.renderTable();
      toast(`Account "@${user.username}" created successfully.`, 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false; saveBtn.textContent = 'Create Account';
    }
  },

  openEdit(id) {
    const user = State.getUsers().find(u => u.id === id);
    if (!user) { toast('User account not found.', 'error'); return; }
    document.getElementById('edit-user-id').value = user.id;
    document.getElementById('edit-user-fullname').value = user.full_name;
    document.getElementById('edit-user-username').value = user.username;
    document.getElementById('edit-user-role').value = user.role || 'staff';
    document.getElementById('edit-user-password').value = '';
    document.getElementById('edit-user-error').classList.add('hidden');
    document.getElementById('modal-edit-user').classList.remove('hidden');
  },
  closeEdit() { document.getElementById('modal-edit-user').classList.add('hidden'); },

  async saveEdit() {
    const errEl = document.getElementById('edit-user-error');
    errEl.classList.add('hidden');

    const id = parseInt(document.getElementById('edit-user-id').value, 10);
    const full_name = document.getElementById('edit-user-fullname').value.trim();
    const username = document.getElementById('edit-user-username').value.trim();
    const role = document.getElementById('edit-user-role').value;
    const password = document.getElementById('edit-user-password').value.trim();

    if (!full_name || !username) {
      errEl.textContent = 'Full Name and Username are required.';
      errEl.classList.remove('hidden');
      return;
    }

    const saveBtn = document.getElementById('btn-save-edit-user');
    saveBtn.disabled = true; saveBtn.textContent = 'Saving...';

    try {
      const updated = await State.updateUser(id, {
        full_name,
        username,
        role,
        password: password || undefined,
      });
      this.closeEdit();
      this.renderTable();
      const current = State.getCurrentUser();
      if (current && current.id === id) App.renderTopbarProfile();
      toast(`Account for "${updated.full_name}" updated.`, 'success');
    } catch (err) {
      errEl.textContent = err.message || 'Failed to update user account.';
      errEl.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false; saveBtn.textContent = 'Save Changes';
    }
  },

  async deleteUser(id, name) {
    const ok = await App.confirmDialog('Delete Account', `Delete the account for "${name}"? This cannot be undone.`, 'Delete', true);
    if (!ok) return;
    try {
      await State.deleteUser(id);
      this.renderTable();
      toast(`Account "${name}" deleted.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

/* ═══════════════════════════════════════════════════
   AUDIT & OPTICAL SCAN LOGS VIEW (Admin only)
   ═══════════════════════════════════════════════════ */
const LogsView = {
  mode: 'activity',

  async switchType(mode) {
    this.mode = mode;
    document.getElementById('logs-tab-activity').className = mode === 'activity' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    document.getElementById('logs-tab-scans').className = mode === 'scans' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    await this.load();
  },

  async load() {
    const thead = document.getElementById('logs-thead');
    const tbody = document.getElementById('logs-tbody');
    if (!thead || !tbody) return;

    if (this.mode === 'activity') {
      const logs = await State.loadActivityLogs(120);
      thead.innerHTML = '<tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr>';
      if (!logs.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-slate-400">No activity records yet.</td></tr>';
        return;
      }
      tbody.innerHTML = logs.map(l => `
        <tr>
          <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDateTime(l.created_at)}</td>
          <td class="font-semibold text-slate-800">${escHtml(l.actor_name || l.actor_username || 'System')}</td>
          <td><span class="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">${escHtml(l.action)}</span></td>
          <td class="font-mono text-xs text-indigo-600">${escHtml(l.entity_type ? `${l.entity_type}:${l.entity_id}` : '—')}</td>
          <td class="text-xs text-slate-600">${escHtml(l.details || '—')}</td>
        </tr>`).join('');
    } else {
      const logs = await State.loadScanLogs(120);
      thead.innerHTML = '<tr><th>Time</th><th>Payload</th><th>Scan Type</th><th>Context</th><th>Operator</th></tr>';
      if (!logs.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-slate-400">No optical QR scan logs yet.</td></tr>';
        return;
      }
      tbody.innerHTML = logs.map(l => `
        <tr>
          <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDateTime(l.scanned_at)}</td>
          <td class="font-mono font-semibold text-indigo-600">${escHtml(l.scanned_payload)}</td>
          <td><span class="badge badge-returned">${escHtml(l.scan_type)}</span></td>
          <td class="text-xs text-slate-600">${escHtml(l.action_context)}</td>
          <td class="text-xs text-slate-700">${escHtml(l.operator_name || l.operator_username || '—')}</td>
        </tr>`).join('');
    }
  },
};

/* ═══════════════════════════════════════════════════
   SYSTEM SETTINGS VIEW (Admin only)
   ═══════════════════════════════════════════════════ */
const SettingsView = {
  async load() {
    const s = await State.loadSettings();
    document.getElementById('set-system-name').value = s.system_name || 'ChoraleVault';
    document.getElementById('set-system-badge').value = s.system_badge || 'CV';
    document.getElementById('set-system-subtitle').value = s.system_subtitle || '';
    document.getElementById('set-org-name').value = s.organization_name || '';
    document.getElementById('set-room-loc').value = s.room_location || '';
    document.getElementById('set-academic-year').value = s.academic_year || '';
    document.getElementById('set-categories').value = Array.isArray(s.categories) ? s.categories.join(', ') : '';
    document.getElementById('set-badge-footer').value = s.badge_footer || '';
    document.getElementById('set-qr-inst-color').value = s.qr_color_instrument || '#4f46e5';
    document.getElementById('set-qr-bor-color').value = s.qr_color_borrower || '#1e293b';
    document.getElementById('set-default-hours').value = s.default_loan_hours || 24;
    document.getElementById('set-max-days').value = s.max_loan_days_staff || 1;
    document.getElementById('set-max-items').value = s.max_items_per_loan || 5;
    document.getElementById('set-allow-admin-multiday').checked = Boolean(s.allow_admin_multiday);
    document.getElementById('set-allow-instructor-multiday').checked = Boolean(s.allow_instructor_multiday);
    document.getElementById('set-block-overdue').checked = Boolean(s.block_overdue_borrowers);
    document.getElementById('set-recovery-pin').value = '';
  },

  async save() {
    const btn = document.getElementById('btn-save-settings');
    btn.disabled = true; btn.textContent = 'Saving...';

    try {
      const payload = {
        system_name: document.getElementById('set-system-name').value.trim(),
        system_badge: document.getElementById('set-system-badge').value.trim(),
        system_subtitle: document.getElementById('set-system-subtitle').value.trim(),
        organization_name: document.getElementById('set-org-name').value.trim(),
        room_location: document.getElementById('set-room-loc').value.trim(),
        academic_year: document.getElementById('set-academic-year').value.trim(),
        categories: document.getElementById('set-categories').value,
        badge_footer: document.getElementById('set-badge-footer').value.trim(),
        qr_color_instrument: document.getElementById('set-qr-inst-color').value,
        qr_color_borrower: document.getElementById('set-qr-bor-color').value,
        default_loan_hours: parseInt(document.getElementById('set-default-hours').value, 10) || 24,
        max_loan_days_staff: parseInt(document.getElementById('set-max-days').value, 10) || 1,
        max_items_per_loan: parseInt(document.getElementById('set-max-items').value, 10) || 5,
        allow_admin_multiday: document.getElementById('set-allow-admin-multiday').checked,
        allow_instructor_multiday: document.getElementById('set-allow-instructor-multiday').checked,
        block_overdue_borrowers: document.getElementById('set-block-overdue').checked,
      };
      const newPin = document.getElementById('set-recovery-pin').value.trim();
      if (newPin) payload.admin_recovery_pin = newPin;

      await State.saveSettings(payload);
      document.getElementById('set-recovery-pin').value = '';
      App.applyBranding();
      App.populateCategorySelects();
      CheckoutView.refreshPolicyHint();
      // Clear cached QRs so updated frame colors regenerate on next view
      InventoryView.allQRs = {};
      StudentsView.allStudentQRs = {};
      toast('System settings saved!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Save All Settings';
    }
  },

  async rotateQrKey() {
    const ok = await App.confirmDialog(
      'Rotate QR Signing Key',
      'All previously printed Borrower Badges and Instrument QR Labels will immediately stop scanning until reprinted. Continue?',
      'Rotate Key',
      true
    );
    if (!ok) return;
    try {
      const res = await State.rotateQrKey();
      InventoryView.allQRs = {};
      StudentsView.allStudentQRs = {};
      toast(res.message || 'QR signing key rotated.', 'warning', 5000);
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

/* ─── Boot ─────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => App.init());
