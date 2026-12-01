/* =========================================================
   app.js — Main Application Controller
   ========================================================= */

'use strict';

// ── Global State ───────────────────────────────────────────
const App = {
  activeTab: 'dashboard',

  init() {
    // Route guard: if no session, send to the dedicated login page
    const user = State.getCurrentUser();
    if (!user) {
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
      if (typeof ScannerModule !== "undefined" && ScannerModule.setupManualInput) {
        ScannerModule.setupManualInput();
      }
    } catch (err) {
      console.warn('ScannerModule.setupManualInput warning:', err);
    }

    this.setupNav();
    this.applyRBAC();
    this.renderTopbarProfile();
    this.renderStats();

    await this.showTab('dashboard');
    CheckoutView.init();
    ReturnView.init();

    // Close scanner modal on backdrop click
    document.getElementById('scanner-modal')?.addEventListener('click', (e) => {
      if (e.target === document.getElementById('scanner-modal') && typeof ScannerModule !== "undefined") {
        ScannerModule.close();
      }
    });
    document.getElementById('scanner-close-btn')?.addEventListener('click', () => {
      if (typeof ScannerModule !== "undefined") ScannerModule.close();
    });

    // Mobile hamburger
    document.getElementById('hamburger-btn')?.addEventListener('click', toggleSidebar);
    document.getElementById('sidebar-overlay')?.addEventListener('click', closeSidebar);

    // Signal to inline scripts that app is fully ready
    document.dispatchEvent(new CustomEvent('appready'));
  },

  setupNav() {
    const allTabs = ['dashboard','checkout','return','loans','inventory','students','staff'];
    // Sidebar nav
    document.querySelectorAll('.nav-item[data-tab]').forEach(btn => {
      btn.addEventListener('click', async () => { await this.showTab(btn.dataset.tab); closeSidebar(); });
    });
    // Mobile bottom nav
    document.querySelectorAll('.mob-nav-btn[data-tab]').forEach(btn => {
      btn.addEventListener('click', async () => await this.showTab(btn.dataset.tab));
    });
  },

  // Apply role-based access control — show/hide nav items and tab sections
  applyRBAC() {
    const user = State.getCurrentUser();
    const isAdmin = user && user.role === 'admin';
    // Tabs accessible only to admins
    const adminOnlyTabs = ['inventory', 'students', 'staff'];
    adminOnlyTabs.forEach(tab => {
      // Sidebar buttons
      const navBtn = document.querySelector(`.nav-item[data-tab="${tab}"]`);
      if (navBtn) navBtn.style.display = isAdmin ? '' : 'none';
      // Parent section labels (hide Management label too if staff)
      const parentLabel = navBtn?.closest('nav')?.querySelector('[data-section="management"]');
      if (parentLabel) parentLabel.style.display = isAdmin ? '' : 'none';
      // Mobile bottom nav buttons
      const mobBtn = document.querySelector(`.mob-nav-btn[data-tab="${tab}"]`);
      if (mobBtn) mobBtn.style.display = isAdmin ? '' : 'none';
    });
    // Management section heading in sidebar
    const mgmtHeader = document.getElementById('sidebar-mgmt-header');
    if (mgmtHeader) mgmtHeader.style.display = isAdmin ? '' : 'none';

    // Dashboard quick action buttons for admin
    const dashAddInv = document.getElementById('dash-btn-add-inv');
    if (dashAddInv) dashAddInv.style.display = isAdmin ? '' : 'none';
    const dashRegStu = document.getElementById('dash-btn-reg-stu');
    if (dashRegStu) dashRegStu.style.display = isAdmin ? '' : 'none';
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
        <button type="button" class="group flex items-center gap-2.5 hover:bg-slate-100/90 active:bg-slate-200/90 px-2.5 py-1.5 rounded-lg transition-all text-left border border-transparent hover:border-slate-200 cursor-pointer" onclick="App.openProfileModal()" title="Click to edit your personal profile and password">
          <div class="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-sm group-hover:scale-105 transition-transform">${initials(user.full_name)}</div>
          <div class="hidden sm:block">
            <div class="text-xs font-semibold text-slate-800 leading-none flex items-center gap-1">
              <span>${user.full_name}</span>
              
            </div>
            <div class="text-[11px] text-slate-400 leading-none mt-1">@${user.username}</div>
          </div>
        </button>
        <span class="${pillCls}">${isAdmin ? 'Administrator' : 'Staff'}</span>
        <button id="logout-btn" class="btn btn-ghost text-xs text-slate-600 hover:text-red-600 font-semibold px-2 py-1 rounded border border-slate-200 hover:border-red-300 ml-1.5" title="Logout">Logout</button>
      </div>`;
    document.getElementById('logout-btn')?.addEventListener('click', () => {
      if (typeof AuthModule !== 'undefined' && typeof AuthModule.logout === 'function') {
        AuthModule.logout();
      } else {
        State.logout();
        window.location.replace('login.html');
      }
    });
  },

  renderProfile() {
    return this.renderTopbarProfile();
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

    const errEl = document.getElementById('profile-error');
    if (errEl) errEl.classList.add('hidden');
    const succEl = document.getElementById('profile-success');
    if (succEl) succEl.classList.add('hidden');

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
    const modal = document.getElementById('modal-user-profile');
    if (modal) modal.classList.add('hidden');
  },

  async saveProfile() {
    const errEl = document.getElementById('profile-error');
    const succEl = document.getElementById('profile-success');
    if (errEl) errEl.classList.add('hidden');
    if (succEl) succEl.classList.add('hidden');

    const full_name = (document.getElementById('profile-fullname').value || '').trim();
    const username = (document.getElementById('profile-username').value || '').trim();
    const current_password = (document.getElementById('profile-current-password').value || '').trim();
    const new_password = (document.getElementById('profile-new-password').value || '').trim();
    const confirm_password = (document.getElementById('profile-confirm-password').value || '').trim();

    if (!full_name || !username) {
      if (errEl) {
        errEl.textContent = 'Full Name and Username are required.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    if (!current_password) {
      if (errEl) {
        errEl.textContent = 'Please enter your current password to verify changes.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    if (new_password) {
      if (new_password.length < 4) {
        if (errEl) {
          errEl.textContent = 'New password must be at least 4 characters long.';
          errEl.classList.remove('hidden');
        }
        return;
      }
      if (new_password !== confirm_password) {
        if (errEl) {
          errEl.textContent = 'New passwords do not match. Please verify.';
          errEl.classList.remove('hidden');
        }
        return;
      }
    }

    const saveBtn = document.getElementById('btn-save-profile');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Updating...'; }

    try {
      const updatedUser = await State.updateProfile({
        full_name,
        username,
        current_password,
        new_password: new_password || undefined,
      });

      // Instantly update topbar header without page reload
      this.renderTopbarProfile();

      // If staff table view is visible, refresh table too
      if (typeof StaffView !== 'undefined' && typeof StaffView.renderTable === 'function') {
        StaffView.renderTable();
      }

      if (succEl) {
        succEl.textContent = 'Profile successfully updated!';
        succEl.classList.remove('hidden');
      }

      toast('Profile updated successfully!', 'success');
      setTimeout(() => {
        this.closeProfileModal();
      }, 600);
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message || 'Failed to update profile.';
        errEl.classList.remove('hidden');
      }
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Update Profile'; }
    }
  },

  async showTab(tab) {
    const user = State.getCurrentUser();
    const isAdmin = user && user.role === 'admin';
    const adminOnlyTabs = ['inventory', 'students', 'staff'];
    // Redirect staff attempting to access admin-only tabs
    if (!isAdmin && adminOnlyTabs.includes(tab)) {
      tab = 'dashboard';
      toast('Access restricted to administrators.', 'warning');
    }

    this.activeTab = tab;

    // Update sidebar
    document.querySelectorAll('.nav-item[data-tab]').forEach(btn =>
      btn.classList.toggle('active', btn.dataset.tab === tab));

    // Update mobile nav
    document.querySelectorAll('.mob-nav-btn[data-tab]').forEach(btn =>
      btn.classList.toggle('active', btn.dataset.tab === tab));

    // Show section
    document.querySelectorAll('.tab-section').forEach(sec =>
      sec.classList.toggle('hidden', sec.id !== `tab-${tab}`));

    // Load tab
    if (tab === 'dashboard') await DashboardView.load();
    if (tab === 'loans')     await LoansView.load();
    if (tab === 'inventory') await InventoryView.load();
    if (tab === 'students')  await StudentsView.load();
    if (tab === 'staff')     await StaffView.load();
    this.renderStats();

    // Update topbar title
    const tabNames = {
      dashboard: 'MusicRoom Dashboard',
      checkout: 'Checkout Desk',
      return: 'Return Desk',
      loans: 'Active Loans',
      inventory: 'Inventory',
      students: 'Student Directory',
      staff: 'Staff Accounts'
    };
    const titleEl = document.getElementById('topbar-title');
    if (titleEl) titleEl.textContent = tabNames[tab] || 'MusicRoom';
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

// ── Auth Module ──────────────────────────────────────────
const AuthModule = {
  /** Called by the Logout button in the topbar */
  logout() {
    if (!confirm('Log out of MusicRoom?')) return;
    // Stop camera hardware immediately before navigating away
    try { ScannerModule.close(); } catch (_) {}
    // Clear session
    State.logout();
    // Hard-navigate to the dedicated login page
    window.location.replace('login.html');
  },
};

// ── Sidebar toggle (mobile) ────────────────────────────────
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebar-overlay').classList.toggle('open');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('open');
}

// ── Toast ──────────────────────────────────────────────────
function toast(msg, type = 'info', duration = 3500) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${msg}</span>`;
  document.getElementById('toast-stack').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s'; el.style.opacity = '0';
    setTimeout(() => el.remove(), 350);
  }, duration);
}

// ── Utility helpers ────────────────────────────────────────
function fmtDateTime(dt) {
  if (!dt) return '—';
  return new Date(dt).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtDate(dt) {
  if (!dt) return '—';
  return new Date(dt).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}
function isOverdue(dt) { return dt && new Date(dt) < new Date(); }
function defaultDueEnd() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59`;
}
function escJs(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}
function initials(name) {
  return (name||'').split(' ').map(w=>w[0]||'').slice(0,2).join('').toUpperCase();
}

function badge(status) {
  const map = {
    available: 'badge-available',
    borrowed:  'badge-borrowed',
    maintenance:'badge-maintenance',
    missing:   'badge-missing',
    active:    'badge-active',
    returned:  'badge-returned',
    overdue:   'badge-overdue',
    good:      'badge-good',
    fair:      'badge-fair',
    damaged:   'badge-damaged',
    suspended: 'badge-suspended',
  };
  const cls = map[status] || 'badge';
  return `<span class="badge ${cls}">${status}</span>`;
}


/* ═══════════════════════════════════════════════════
   EXECUTIVE DASHBOARD VIEW
   ═══════════════════════════════════════════════════ */
const DashboardView = {
  async load() {
    try {
      await Promise.all([
        State.loadInstruments(),
        State.loadStudents(),
        State.loadLoans(),
        State.loadHistory()
      ]);
    } catch (err) {
      console.warn('DashboardView.load error:', err);
    }

    this.renderClock();
    this.renderKPIs();
    this.renderOverdueList();
    this.renderCategories();
    this.renderRecentActivity();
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
    const students = State.students || [];

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt('dash-stat-total', stats.total);
    setTxt('dash-stat-available', stats.available);
    setTxt('dash-stat-borrowed', stats.borrowed);
    setTxt('dash-stat-overdue', overdueLoans.length);
    setTxt('dash-stat-students', students.length);
  },

  renderOverdueList() {
    const area = document.getElementById('dash-overdue-list');
    if (!area) return;
    const activeLoans = State.loans || [];
    const overdueLoans = activeLoans.filter(l => isOverdue(l.due_date));

    const overdueItems = [];
    for (const loan of overdueLoans) {
      const student = State.students.find(s => s.id === loan.student_id);
      const studentName = loan.student_name || student?.full_name || 'Student';
      const studentNumber = loan.student_number || student?.student_number || '—';
      const days = Math.max(1, Math.floor((Date.now() - new Date(loan.due_date)) / 86400000));
      const unreturned = (loan.items || []).filter(it => !it.returned_at);
      for (const item of unreturned) {
        overdueItems.push({
          studentName,
          studentNumber,
          days,
          due_date: loan.due_date,
          instrument_name: item.instrument_name || 'Instrument',
          asset_tag: item.asset_tag || '',
        });
      }
    }

    if (!overdueItems.length) {
      area.innerHTML = `
        <div class="p-5 text-center bg-emerald-50/50 border border-emerald-200/70 rounded-xl text-slate-600">
          <div class="text-sm font-bold text-emerald-800">All borrowings are on schedule</div>
          <p class="text-xs text-emerald-600/90 mt-0.5">There are zero overdue instruments across the department.</p>
        </div>`;
      return;
    }

    area.innerHTML = overdueItems.map(item => `
      <div class="p-3 bg-red-50/70 border border-red-200 rounded-xl flex items-center justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="font-bold text-slate-900 text-sm truncate">${item.studentName}</span>
            <span class="text-xs font-mono text-slate-500">(${item.studentNumber})</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-100 text-red-800">
              ${item.days}d Overdue
            </span>
          </div>
          <div class="text-xs text-slate-600 mt-1 flex items-center gap-3 flex-wrap">
            <span>Item: <strong class="text-slate-900">${item.instrument_name}</strong></span>
            <span class="font-mono text-indigo-600 font-semibold">${item.asset_tag}</span>
            <span class="text-slate-400">Due: ${fmtDateTime(item.due_date)}</span>
          </div>
        </div>
        <button class="btn btn-secondary btn-sm flex-shrink-0" onclick="App.showTab('return').then(() => { const inp = document.getElementById('ret-manual-input'); if (inp) inp.value = '${escJs(item.asset_tag)}'; ReturnView.lookupReturn('${escJs(item.asset_tag)}'); })">
          Check-In
        </button>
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
      const sorted = Object.entries(cats).sort((a,b) => b[1] - a[1]);
      catArea.innerHTML = sorted.map(([cat, count]) => `
        <div class="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-none">
          <span class="text-slate-700 font-medium">${cat}</span>
          <span class="font-bold text-slate-900 px-2 py-0.5 rounded bg-slate-100">${count}</span>
        </div>`).join('') || '<div class="text-xs text-slate-400">No instruments cataloged</div>';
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
          <div class="p-2 rounded bg-emerald-50 border border-emerald-200">
            <div class="font-bold text-emerald-800 text-sm">${conds.good}</div>
            <div class="text-[11px] text-emerald-600">Good</div>
          </div>
          <div class="p-2 rounded bg-amber-50 border border-amber-200">
            <div class="font-bold text-amber-800 text-sm">${conds.fair}</div>
            <div class="text-[11px] text-amber-600">Fair</div>
          </div>
          <div class="p-2 rounded bg-red-50 border border-red-200">
            <div class="font-bold text-red-800 text-sm">${conds.repair}</div>
            <div class="text-[11px] text-red-600">Repair / Maint</div>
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
        const activityDate = item.returned_at || l.borrowed_at;
        rows.push({
          studentName,
          studentNumber,
          instrumentName: item.instrument_name || '—',
          assetTag: item.asset_tag || '—',
          activityDate,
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
          <td class="whitespace-nowrap font-medium text-slate-900">${r.studentName}</td>
          <td class="font-mono text-xs text-slate-500">${r.studentNumber}</td>
          <td><span class="font-semibold text-slate-800">${r.instrumentName}</span></td>
          <td><span class="font-mono text-xs text-indigo-600 font-semibold">${r.assetTag}</span></td>
          <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.activityDate)}</td>
          <td class="whitespace-nowrap">${statusBadge}</td>
        </tr>`;
    }).join('');
  }
};

/* ═══════════════════════════════════════════════════
   CHECKOUT VIEW
   ═══════════════════════════════════════════════════ */
const CheckoutView = {
  currentStudent: null,
  cart: [], // array of instrument objects

  init() {
    document.getElementById('co-due-date').value = defaultDueEnd();

    document.getElementById('co-scan-student-btn').addEventListener('click', () => {
      ScannerModule.open('student', (text) => this.lookupStudent(text));
    });

    document.getElementById('co-scan-instrument-btn').addEventListener('click', () => {
      if (!this.currentStudent) { toast('Scan a student ID first.', 'warning'); return; }
      ScannerModule.open('instrument', (text) => this.addToCart(text));
    });

    // Manual instrument input (for keyboard/USB scanners)
    document.getElementById('co-manual-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.addToCartManual(); }
    });
    document.getElementById('co-manual-add-btn').addEventListener('click', () => this.addToCartManual());

    document.getElementById('co-confirm-btn').addEventListener('click', () => this.confirmCheckout());
    document.getElementById('co-clear-btn').addEventListener('click', () => this.clear());
  },

  async lookupStudent(num) {
    if (!num || !num.trim()) { toast('Enter a student number.', 'warning'); return; }
    num = num.trim();
    let student = null;
    let overdueLoans = [];

    // Attempt live server lookup
    const lookup = await State.fetchStudentByNumber(num);
    if (lookup && lookup.student) {
      student = lookup.student;
      overdueLoans = (lookup.active_loans || []).filter(l => l.is_overdue);
    } else {
      student = State.getStudentByNumber(num);
      if (student) {
        overdueLoans = State.getStudentActiveLoans(student.id).filter(l => isOverdue(l.due_date));
      }
    }

    if (!student) {
      // Show quick-register prompt
      this.showQuickRegister(num);
      return;
    }

    if (student.status === 'suspended') {
      this.currentStudent = null;
      document.getElementById('co-student-area').innerHTML = `
        <div class="flex items-center gap-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700">
          <span class="px-2 py-0.5 rounded text-xs font-bold uppercase bg-red-100 text-red-800">Suspended</span>
          <div>
            <div class="font-bold">${student.full_name}</div>
            <div class="text-sm">SUSPENDED — Cannot borrow instruments.</div>
          </div>
        </div>`;
      toast(`${student.full_name} is suspended.`, 'error', 5000);
      return;
    }

    this.currentStudent = student;

    document.getElementById('co-student-area').innerHTML = `
      <div class="student-verified-card">
        <div class="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
          ${initials(student.full_name)}
        </div>
        <div class="flex-1 min-w-0">
          <div class="font-bold text-slate-900 truncate">${student.full_name}
            ${overdueLoans.length ? `<span class="badge badge-overdue ml-2">${overdueLoans.length} overdue</span>` : ''}
          </div>
          <div class="text-sm text-slate-500 font-mono">${student.student_number}</div>
          <div class="text-xs text-indigo-600 font-semibold">${student.department_or_org || '—'}</div>
        </div>
        <button onclick="CheckoutView.clearStudent()" class="btn btn-ghost btn-icon text-slate-400" title="Clear">✕</button>
      </div>`;

    if (overdueLoans.length) {
      toast(`${student.full_name} has ${overdueLoans.length} overdue loan(s).`, 'warning', 5000);
    } else {
      toast(`Student verified: ${student.full_name}`, 'success');
    }
  },

  showQuickRegister(num) {
    document.getElementById('qr-stu-number').value = num;
    document.getElementById('qr-stu-name').value = '';
    document.getElementById('qr-stu-org').value = '';
    document.getElementById('qr-stu-contact').value = '';
    document.getElementById('modal-quick-register').classList.remove('hidden');
  },

  clearStudent() {
    this.currentStudent = null;
    document.getElementById('co-student-area').innerHTML = `
      <div class="text-center py-6 border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
        <div class="text-xs font-semibold text-slate-400 mb-1">[ No Student Selected ]</div>
        <p class="text-sm">No student scanned yet.</p>
        <p class="text-xs">Click "Scan QR" or type below.</p>
      </div>`;
  },

  addToCartManual() {
    const val = document.getElementById('co-manual-input').value.trim();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    if (!this.currentStudent) { toast('Scan a student first.', 'warning'); return; }
    this.addToCart(val.toUpperCase());
    document.getElementById('co-manual-input').value = '';
  },

  async addToCart(assetTag) {
    if (this.cart.find(i => i.asset_tag === assetTag)) {
      toast(`${assetTag} already in cart.`, 'warning'); return;
    }
    const lookup = await State.fetchInstrumentByTag(assetTag);
    const inst = lookup ? lookup.instrument : State.getInstrumentByTag(assetTag);

    if (!inst) { toast(`Instrument not found: ${assetTag}`, 'error'); return; }
    if (inst.status !== 'available') {
      toast(`${assetTag} is ${inst.status} — cannot borrow.`, 'error'); return;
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
          <div class="text-xs font-semibold text-slate-400 mb-1">[ Cart Empty ]</div>
          <p class="text-sm">No instruments added yet.</p>
          <p class="text-xs">Scan an asset tag or type one above.</p>
        </div>`;
      confirmBtn.disabled = true;
      return;
    }

    confirmBtn.disabled = false;
    area.innerHTML = `
      <div class="text-xs text-slate-500 font-semibold mb-2 uppercase tracking-wide">${this.cart.length} item(s) in cart</div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="data-table">
          <thead><tr><th>Asset Tag</th><th>Name</th><th>Category</th><th>Condition</th><th></th></tr></thead>
          <tbody>
            ${this.cart.map(item => `
              <tr class="cart-item-row">
                <td><span class="font-mono text-indigo-600 font-semibold">${item.asset_tag}</span></td>
                <td class="font-medium text-slate-800">${item.name}</td>
                <td><span class="text-sm text-slate-500">${item.category}</span></td>
                <td>${badge(item.condition)}</td>
                <td>
                  <button class="btn btn-danger btn-icon text-xs" onclick="CheckoutView.removeFromCart('${item.asset_tag}')" title="Remove">✕</button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  },

  async confirmCheckout() {
    if (!this.currentStudent) { toast('No student selected.', 'error'); return; }
    if (!this.cart.length) { toast('Cart is empty.', 'error'); return; }
    const dueDate = document.getElementById('co-due-date').value;
    if (!dueDate) { toast('Select a due date.', 'warning'); return; }

    const confirmBtn = document.getElementById('co-confirm-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Processing Checkout...';

    try {
      const loan = await State.checkout({
        student_id: this.currentStudent.id,
        borrow_purpose: document.getElementById('co-purpose').value.trim(),
        due_date: new Date(dueDate).toISOString(),
        instrument_ids: this.cart.map(i => i.id),
      });
      const itemCount = loan && loan.items ? loan.items.length : this.cart.length;
      toast(`Checkout complete! Loan #${loan ? loan.id : ''} — ${itemCount} item(s)`, 'success', 5000);
      this.clear();
      App.renderStats();
    } catch (err) {
      toast('Checkout failed: ' + err.message, 'error');
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Checkout';
    }
  },

  clear() {
    this.currentStudent = null;
    this.cart = [];
    this.clearStudent();
    document.getElementById('co-purpose').value = '';
    document.getElementById('co-due-date').value = defaultDueEnd();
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

    // Condition buttons
    ['good','damaged','missing'].forEach(c => {
      document.getElementById(`cond-${c}`).addEventListener('click', () => this.selectCondition(c));
    });
  },

  lookupManual() {
    const val = document.getElementById('ret-manual-input').value.trim().toUpperCase();
    if (!val) { toast('Enter an asset tag.', 'warning'); return; }
    this.lookupReturn(val);
    document.getElementById('ret-manual-input').value = '';
  },

  async lookupReturn(assetTag) {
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
          <span class="px-2 py-0.5 rounded text-xs font-bold uppercase bg-emerald-100 text-emerald-800">Available</span>
          <div>
            <div class="font-bold text-emerald-800">${inst.name}</div>
            <div class="font-mono text-sm text-emerald-600">${inst.asset_tag}</div>
            <div class="text-sm text-emerald-700 mt-1">Not currently on loan — already available.</div>
          </div>
        </div>`;
      document.getElementById('ret-condition-area').classList.add('hidden');
      toast(`${assetTag} has no active loan.`, 'warning');
      return;
    }

    const { loan, item } = loanData;
    const student = loanData.student || State.students.find(s => s.id === loan.student_id);
    const overdue = isOverdue(loan.due_date);
    const daysOverdue = overdue ? Math.floor((Date.now() - new Date(loan.due_date)) / 86400000) : 0;

    this.activeReturn = { loan, item, inst };
    this.selectedCondition = null;
    ['good','damaged','missing'].forEach(c => {
      document.getElementById(`cond-${c}`).className = `condition-btn cond-${c}`;
    });
    document.getElementById('ret-confirm-btn').disabled = true;
    document.getElementById('ret-remarks').value = '';

    document.getElementById('ret-info-area').innerHTML = `
      <div class="space-y-3">
        ${overdue ? `
          <div class="flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm font-semibold">
            OVERDUE by ${daysOverdue} day(s) &nbsp;·&nbsp; Due: ${fmtDateTime(loan.due_date)}
          </div>` : ''}
        <div class="grid grid-cols-2 gap-3">
          <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Instrument</div>
            <div class="font-bold text-slate-900">${inst.name}</div>
            <div class="font-mono text-sm text-indigo-600">${inst.asset_tag}</div>
            <div class="text-xs text-slate-500">${inst.category}</div>
          </div>
          <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Borrower</div>
            <div class="font-bold text-slate-900">${student?.full_name || '—'}</div>
            <div class="font-mono text-sm text-slate-500">${student?.student_number || '—'}</div>
            <div class="text-xs text-slate-500">${student?.department_or_org || ''}</div>
          </div>
        </div>
        <div class="flex gap-6 text-sm px-1">
          <div><span class="text-slate-500">Borrowed: </span>${fmtDateTime(loan.borrowed_at)}</div>
          <div><span class="text-slate-500">Due: </span><span class="${overdue ? 'text-red-600 font-bold' : ''}">${fmtDateTime(loan.due_date)}</span></div>
        </div>
        ${loan.borrow_purpose ? `<div class="text-sm text-slate-500 px-1">Purpose: ${loan.borrow_purpose}</div>` : ''}
      </div>`;

    document.getElementById('ret-condition-area').classList.remove('hidden');
    toast(`Loan found: ${student?.full_name} — ${inst.asset_tag}`, 'info');
  },

  selectCondition(c) {
    this.selectedCondition = c;
    ['good','damaged','missing'].forEach(id => {
      const btn = document.getElementById(`cond-${id}`);
      btn.className = `condition-btn cond-${id}${id === c ? ' selected' : ''}`;
    });
    document.getElementById('ret-confirm-btn').disabled = false;
  },

  async confirmReturn() {
    if (!this.activeReturn || !this.selectedCondition) {
      toast('Select a condition.', 'warning'); return;
    }

    const confirmBtn = document.getElementById('ret-confirm-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Recording return...';

    try {
      await State.returnItem({
        loan_item_id: this.activeReturn.item.loan_item_id,
        instrument_id: this.activeReturn.inst.id,
        return_condition: this.selectedCondition,
        remarks: document.getElementById('ret-remarks').value.trim(),
      });
      const statusMsg = this.selectedCondition === 'good' ? 'available' : this.selectedCondition === 'damaged' ? 'sent for maintenance' : 'marked missing';
      toast(`Return recorded — ${this.activeReturn.inst.asset_tag} ${statusMsg}.`, 'success', 5000);
      this.reset();
      App.renderStats();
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
        <div class="text-xs font-semibold text-slate-400 mb-2">[ No Return Pending ]</div>
        <p class="text-sm">Scan or type an instrument asset tag to begin a return.</p>
      </div>`;
    document.getElementById('ret-condition-area').classList.add('hidden');
    document.getElementById('ret-manual-input').value = '';
  },
};

/* ═══════════════════════════════════════════════════
   LOANS VIEW
   ═══════════════════════════════════════════════════ */
const LoansView = {
  historyOpen: false,

  async load() {
    await Promise.all([State.loadLoans(), State.loadStudents()]);
    this.renderActive();
  },

  renderActive() {
    const search = (document.getElementById('loans-search')?.value || '').toLowerCase();
    const activeLoans = State.loans.filter(l => l.status === 'active');

    const filtered = activeLoans.filter(l => {
      const s = State.students.find(s => s.id === l.student_id);
      return !search
        || (s?.full_name || '').toLowerCase().includes(search)
        || (s?.student_number || '').toLowerCase().includes(search)
        || (l.borrow_purpose || '').toLowerCase().includes(search);
    });

    const tbody = document.getElementById('loans-tbody');
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-400">No active loans.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(loan => {
      const student = State.students.find(s => s.id === loan.student_id);
      const overdue = isOverdue(loan.due_date);
      const unreturned = loan.items.filter(i => !i.returned_at).length;
      return `
        <tr class="${overdue ? 'overdue-row' : ''}">
          <td class="font-mono text-indigo-600 font-bold">#${loan.id}</td>
          <td class="font-semibold">${student?.full_name || '—'}</td>
          <td class="font-mono text-xs text-slate-500">${student?.student_number || '—'}</td>
          <td class="text-sm text-slate-500">${student?.department_or_org || '—'}</td>
          <td><span class="font-bold">${unreturned}</span><span class="text-xs text-slate-400"> / ${loan.items.length}</span></td>
          <td class="text-sm">${fmtDate(loan.borrowed_at)}</td>
          <td class="text-sm ${overdue ? 'text-red-600 font-bold' : ''}">${fmtDateTime(loan.due_date)}</td>
          <td>${badge(overdue ? 'overdue' : 'active')}</td>
          <td class="whitespace-nowrap">
            <button class="btn btn-secondary btn-sm" onclick="LoansView.viewDetail(${loan.id})" title="View items">View</button>
          </td>
        </tr>`;
    }).join('');
  },

  viewDetail(loanId) {
    const loan = State.loans.find(l => l.id === loanId);
    if (!loan) return;
    const student = State.students.find(s => s.id === loan.student_id);
    const overdue = isOverdue(loan.due_date);

    document.getElementById('modal-loan-body').innerHTML = `
      <div class="grid grid-cols-2 gap-3 mb-4">
        <div class="p-3 bg-slate-50 rounded-lg">
          <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Borrower</div>
          <div class="font-bold">${student?.full_name}</div>
          <div class="font-mono text-xs text-indigo-600">${student?.student_number}</div>
          <div class="text-xs text-slate-500">${student?.department_or_org || '—'}</div>
        </div>
        <div class="p-3 bg-slate-50 rounded-lg">
          <div class="text-xs text-slate-500 uppercase font-semibold tracking-wide mb-1">Loan Info</div>
          <div class="text-sm">Borrowed: ${fmtDate(loan.borrowed_at)}</div>
          <div class="text-sm ${overdue ? 'text-red-600 font-bold' : ''}">Due: ${fmtDateTime(loan.due_date)}${overdue ? ' (Overdue)' : ''}</div>
          ${loan.borrow_purpose ? `<div class="text-xs text-slate-500 mt-1">Purpose: ${loan.borrow_purpose}</div>` : ''}
        </div>
      </div>
      <div class="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Items (${loan.items.length})</div>
      <div class="overflow-x-auto rounded-lg border border-slate-200">
        <table class="data-table">
          <thead><tr><th>Asset Tag</th><th>Name</th><th>Category</th><th>Status</th></tr></thead>
          <tbody>
            ${loan.items.map(item => `
              <tr>
                <td class="font-mono text-indigo-600">${item.asset_tag}</td>
                <td>${item.instrument_name}</td>
                <td>${item.category}</td>
                <td>${item.returned_at
                  ? `<span class="badge badge-returned">Returned</span>`
                  : '<span class="badge badge-borrowed">Out</span>'}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    document.getElementById('modal-loan-detail').classList.remove('hidden');
  },

  async toggleHistory() {
    this.historyOpen = !this.historyOpen;
    const section = document.getElementById('history-body');
    const icon    = document.getElementById('history-toggle-icon');
    section.classList.toggle('hidden', !this.historyOpen);
    icon.textContent = this.historyOpen ? '▲' : '▼';
    if (this.historyOpen) await this.renderHistory();
  },

  async renderHistory() {
    await State.loadHistory();
    const returned = (State.loanHistory && State.loanHistory.length) 
      ? State.loanHistory 
      : State.loans.filter(l => l.status === 'returned');
    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;
    if (!returned.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-slate-400">No completed loans yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = returned.map(loan => {
      const student = loan.student_name ? { full_name: loan.student_name, student_number: loan.student_number } : State.students.find(s => s.id === loan.student_id);
      return `
        <tr>
          <td class="font-mono text-indigo-600 font-bold">#${loan.id}</td>
          <td class="font-semibold">${student?.full_name || '—'}</td>
          <td class="font-mono text-xs text-slate-500">${student?.student_number || '—'}</td>
          <td>${loan.items ? loan.items.length : 0} item(s)</td>
          <td class="text-sm">${fmtDate(loan.borrowed_at)}</td>
          <td>${badge('returned')}</td>
        </tr>`;
    }).join('');
  },
};

/* ═══════════════════════════════════════════════════
   INVENTORY VIEW
   ═══════════════════════════════════════════════════ */
const InventoryView = {
  editingId: null,
  labelSelected: new Set(),
  allQRs: {},

  async load() {
    await State.loadInstruments();
    this.renderTable();
    this.loadCategories();
  },

  loadCategories() {
    const cats = [...new Set(State.instruments.map(i => i.category))].sort();
    const sel = document.getElementById('inv-filter-category');
    const cur = sel.value;
    sel.innerHTML = '<option value="">All Categories</option>' +
      cats.map(c => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c}</option>`).join('');
  },

  renderTable() {
    const search   = (document.getElementById('inv-search')?.value || '').toLowerCase();
    const status   = document.getElementById('inv-filter-status')?.value || '';
    const category = document.getElementById('inv-filter-category')?.value || '';

    let instruments = State.instruments;
    if (status)   instruments = instruments.filter(i => i.status === status);
    if (category) instruments = instruments.filter(i => i.category === category);
    if (search)   instruments = instruments.filter(i =>
      i.asset_tag.toLowerCase().includes(search) ||
      i.name.toLowerCase().includes(search) ||
      (i.serial_number || '').toLowerCase().includes(search));

    const tbody = document.getElementById('inv-tbody');
    if (!instruments.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-slate-400">No instruments found.</td></tr>`;
      return;
    }

    tbody.innerHTML = instruments.map(i => `
      <tr>
        <td><span class="font-mono text-indigo-600 font-semibold">${i.asset_tag}</span></td>
        <td class="font-medium">${i.name}</td>
        <td class="text-sm text-slate-500">${i.category}</td>
        <td><span class="font-mono text-xs text-slate-400">${i.serial_number || '—'}</span></td>
        <td>${badge(i.condition)}</td>
        <td>${badge(i.status)}</td>
        <td class="text-xs text-slate-400 max-w-[120px] truncate">${i.notes || '—'}</td>
        <td class="whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <button class="btn btn-secondary btn-sm" onclick="InventoryView.openEdit(${i.id})" title="Edit instrument details">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="InventoryView.deleteInstrument(${i.id},'${escJs(i.asset_tag)}','${escJs(i.status)}')" title="Delete instrument">Delete</button>
          </div>
        </td>
      </tr>`).join('');
  },

  openAdd() {
    ['inv-new-tag','inv-new-name','inv-new-serial','inv-new-notes'].forEach(id => document.getElementById(id).value='');
    document.getElementById('inv-new-category').value = '';
    document.getElementById('inv-new-condition').value = 'good';
    document.getElementById('modal-add-instrument').classList.remove('hidden');
  },
  closeAdd() { document.getElementById('modal-add-instrument').classList.add('hidden'); },

  async saveInstrument() {
    const tag = document.getElementById('inv-new-tag').value.trim();
    const name = document.getElementById('inv-new-name').value.trim();
    if (!tag || !name) { toast('Asset tag and name are required.', 'warning'); return; }

    const saveBtn = document.querySelector('#modal-add-instrument .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
      const inst = await State.addInstrument({
        asset_tag:     tag,
        name,
        category:      document.getElementById('inv-new-category').value,
        serial_number: document.getElementById('inv-new-serial').value.trim(),
        condition:     document.getElementById('inv-new-condition').value,
        notes:         document.getElementById('inv-new-notes').value.trim(),
      });
      toast(`${inst.asset_tag} added to inventory.`, 'success');
      this.closeAdd();
      this.renderTable();
      this.loadCategories();
      App.renderStats();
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
    this.editingId = id;
    document.getElementById('inv-edit-tag').value       = inst.asset_tag;
    document.getElementById('inv-edit-name').value      = inst.name;
    document.getElementById('inv-edit-category').value  = inst.category;
    document.getElementById('inv-edit-condition').value = inst.condition;
    document.getElementById('inv-edit-status').value    = inst.status;
    document.getElementById('inv-edit-notes').value     = inst.notes || '';
    document.getElementById('modal-edit-instrument').classList.remove('hidden');
  },
  closeEdit() { document.getElementById('modal-edit-instrument').classList.add('hidden'); this.editingId = null; },

  async updateInstrument() {
    if (!this.editingId) return;
    const saveBtn = document.querySelector('#modal-edit-instrument .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Updating...'; }

    try {
      await State.updateInstrument(this.editingId, {
        name:      document.getElementById('inv-edit-name').value.trim(),
        category:  document.getElementById('inv-edit-category').value,
        condition: document.getElementById('inv-edit-condition').value,
        status:    document.getElementById('inv-edit-status').value,
        notes:     document.getElementById('inv-edit-notes').value.trim(),
      });
      toast('Instrument updated.', 'success');
      this.closeEdit();
      this.renderTable();
      App.renderStats();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; }
    }
  },

  async deleteInstrument(id, tag, status) {
    if (status === 'borrowed') { toast('Cannot delete a borrowed instrument.', 'error'); return; }
    if (!confirm(`Delete ${tag}? This cannot be undone.`)) return;
    try {
      await State.deleteInstrument(id);
      toast(`${tag} deleted.`, 'success');
      this.renderTable();
      App.renderStats();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async openPrintModal() {
    this.labelSelected = new Set();
    document.getElementById('modal-print-labels').classList.remove('hidden');
    const grid = document.getElementById('print-label-grid');
    grid.innerHTML = `<div class="col-span-full flex items-center justify-center gap-2 py-8 text-slate-400"><div class="spinner"></div><span>Generating QR codes...</span></div>`;

    // Pre-generate and cache framed QR codes
    const promises = State.instruments.map(async (inst) => {
      if (!this.allQRs[inst.asset_tag]) {
        this.allQRs[inst.asset_tag] = await generateQRDataURL(inst.asset_tag, { variant: 'instrument' });
      }
    });
    await Promise.all(promises);

    grid.innerHTML = State.instruments.map(inst => `
      <div class="label-card ${this.labelSelected.has(inst.asset_tag) ? 'selected' : ''}" id="lc-${inst.asset_tag}" onclick="InventoryView.toggleLabel('${inst.asset_tag}')">
        <div class="label-check-box">${this.labelSelected.has(inst.asset_tag) ? '✓' : ''}</div>
        <div class="label-qr-wrap">
          <img src="${this.allQRs[inst.asset_tag] || ''}" alt="${inst.asset_tag}" />
        </div>
        <div class="label-info">
          <div class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Music Dept</div>
          <div class="font-mono font-bold text-sm text-slate-900">${inst.asset_tag}</div>
          <div class="text-xs text-slate-600 font-medium truncate">${inst.name}</div>
          <div class="mt-1">${badge(inst.status)}</div>
        </div>
      </div>`).join('');

    this.updateLabelCount();
  },

  closePrintModal() {
    document.getElementById('modal-print-labels').classList.add('hidden');
  },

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
    if (!tags.length) {
      sheet.innerHTML = '';
      return;
    }

    sheet.innerHTML = tags.map(tag => {
      const inst = State.instruments.find(i => i.asset_tag === tag);
      const qrUrl = this.allQRs[tag] || '';
      return `
        <div class="print-label-sticker">
          <div class="sticker-qr">
            <img src="${qrUrl}" alt="${tag}" />
          </div>
          <div class="sticker-info">
            <div class="sticker-dept">Music Dept • Room 204</div>
            <div class="sticker-tag">${tag}</div>
            <div class="sticker-name">${inst?.name || ''}</div>
            <div class="sticker-meta">${inst?.category || ''}${inst?.serial_number ? ` • S/N: ${inst.serial_number}` : ''}</div>
          </div>
        </div>`;
    }).join('');
  },

  async printLabels() {
    const tags = [...this.labelSelected];
    if (!tags.length) {
      toast('Please select at least one instrument to print.', 'warning');
      return;
    }

    // Ensure all selected tags have QR codes generated
    for (const tag of tags) {
      if (!this.allQRs[tag]) {
        this.allQRs[tag] = await generateQRDataURL(tag, { variant: 'instrument' });
      }
    }

    this.renderPrintSheet();

    const sheet = document.getElementById('print-sheet');
    sheet.style.display = 'grid';

    // Brief timeout to ensure image rendering before browser print dialog triggers
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        sheet.style.display = 'none';
      }, 1000);
    }, 150);
  },
};

/* ═══════════════════════════════════════════════════
   STUDENTS VIEW
   ═══════════════════════════════════════════════════ */
const StudentsView = {
  csvFile: null,

  async load() {
    await State.loadStudents();
    this.renderTable();
  },

  renderTable() {
    const search = (document.getElementById('stu-search')?.value || '').toLowerCase();
    let students = State.students;
    if (search) students = students.filter(s =>
      s.full_name.toLowerCase().includes(search) ||
      s.student_number.toLowerCase().includes(search) ||
      (s.department_or_org || '').toLowerCase().includes(search));

    const tbody = document.getElementById('stu-tbody');
    if (!students.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-slate-400">No students found.</td></tr>`;
      return;
    }

    tbody.innerHTML = students.map(s => `
      <tr>
        <td class="font-mono text-indigo-600 font-semibold">${s.student_number}</td>
        <td class="font-semibold">${s.full_name}</td>
        <td class="text-sm text-slate-500">${s.department_or_org || '—'}</td>
        <td class="font-mono text-xs">${s.contact_number || '—'}</td>
        <td>${badge(s.status)}</td>
        <td class="text-xs text-slate-400">${fmtDate(s.created_at)}</td>
        <td class="whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <button class="btn btn-secondary btn-sm" onclick="StudentsView.openBadgeModal(${s.id})" title="View & Print QR Borrower Pass">Badge</button>
            <button class="btn ${s.status === 'active' ? 'btn-secondary' : 'btn-success'} btn-sm" onclick="StudentsView.toggleStatus(${s.id})" title="${s.status === 'active' ? 'Suspend student borrowing' : 'Activate student'}">${s.status === 'active' ? 'Suspend' : 'Activate'}</button>
            <button class="btn btn-danger btn-sm" onclick="StudentsView.deleteStudent(${s.id},'${escJs(s.full_name)}')" title="Delete student profile">Delete</button>
          </div>
        </td>
      </tr>`).join('');
  },

  currentBadgeStudent: null,
  allStudentQRs: {},

  async openBadgeModal(studentId) {
    const s = State.students.find(st => st.id === studentId);
    if (!s) return;
    this.currentBadgeStudent = s;

    const previewEl = document.getElementById('student-badge-preview');
    previewEl.innerHTML = `<div class="text-center py-8 text-slate-400"><div class="spinner mx-auto mb-2"></div><span class="text-xs">Generating QR Badge...</span></div>`;
    document.getElementById('modal-student-badge').classList.remove('hidden');

    const qrUrl = await generateQRDataURL(s.student_number, { variant: 'student' });
    this.allStudentQRs[s.student_number] = qrUrl;

    previewEl.innerHTML = `
      <div class="student-badge-card">
        <div class="badge-card-header">
          <span class="title">Music Dept • Student Pass</span>
          <span class="ay">AY 2024-2025</span>
        </div>
        <div class="badge-card-body">
          <div class="badge-card-info">
            <div class="name">${s.full_name}</div>
            <div class="id-num">${s.student_number}</div>
            <div class="dept">${s.department_or_org || 'General Student'}</div>
            <div class="role">${s.status === 'active' ? 'Authorized Borrower' : 'Suspended'}</div>
          </div>
          <div class="badge-card-qr">
            <img src="${qrUrl}" alt="${s.student_number}" />
          </div>
        </div>
        <div class="badge-card-footer">
          Non-transferable • Present at Checkout Desk to borrow instruments
        </div>
      </div>`;
  },

  closeBadgeModal() {
    document.getElementById('modal-student-badge').classList.add('hidden');
    this.currentBadgeStudent = null;
  },

  async printCurrentBadge() {
    if (!this.currentBadgeStudent) return;
    const s = this.currentBadgeStudent;
    const qrUrl = this.allStudentQRs[s.student_number] || await generateQRDataURL(s.student_number, { variant: 'student' });

    const sheet = document.getElementById('badge-print-sheet');
    sheet.innerHTML = `
      <div class="student-badge-card">
        <div class="badge-card-header">
          <span class="title">Music Dept • Student Pass</span>
          <span class="ay">AY 2024-2025</span>
        </div>
        <div class="badge-card-body">
          <div class="badge-card-info">
            <div class="name">${s.full_name}</div>
            <div class="id-num">${s.student_number}</div>
            <div class="dept">${s.department_or_org || 'General Student'}</div>
            <div class="role">${s.status === 'active' ? 'Authorized Borrower' : 'Suspended'}</div>
          </div>
          <div class="badge-card-qr">
            <img src="${qrUrl}" alt="${s.student_number}" />
          </div>
        </div>
        <div class="badge-card-footer">
          Non-transferable • Present at Checkout Desk to borrow instruments
        </div>
      </div>`;

    sheet.style.display = 'grid';
    setTimeout(() => {
      window.print();
      setTimeout(() => { sheet.style.display = 'none'; }, 1000);
    }, 150);
  },

  async printAllBadges() {
    const students = State.students.filter(s => s.status === 'active');
    if (!students.length) {
      toast('No active students to print.', 'warning');
      return;
    }

    toast('Generating badges for all active students...', 'info');

    const cardsHtml = await Promise.all(students.map(async (s) => {
      if (!this.allStudentQRs[s.student_number]) {
        this.allStudentQRs[s.student_number] = await generateQRDataURL(s.student_number, { variant: 'student' });
      }
      const qrUrl = this.allStudentQRs[s.student_number];
      return `
        <div class="student-badge-card">
          <div class="badge-card-header">
            <span class="title">Music Dept • Student Pass</span>
            <span class="ay">AY 2024-2025</span>
          </div>
          <div class="badge-card-body">
            <div class="badge-card-info">
              <div class="name">${s.full_name}</div>
              <div class="id-num">${s.student_number}</div>
              <div class="dept">${s.department_or_org || 'General Student'}</div>
              <div class="role">Authorized Borrower</div>
            </div>
            <div class="badge-card-qr">
              <img src="${qrUrl}" alt="${s.student_number}" />
            </div>
          </div>
          <div class="badge-card-footer">
            Non-transferable • Present at Checkout Desk to borrow instruments
          </div>
        </div>`;
    }));

    const sheet = document.getElementById('badge-print-sheet');
    sheet.innerHTML = cardsHtml.join('');
    sheet.style.display = 'grid';

    setTimeout(() => {
      window.print();
      setTimeout(() => { sheet.style.display = 'none'; }, 1000);
    }, 200);
  },

  async downloadCurrentBadgeQR() {
    if (!this.currentBadgeStudent) return;
    const s = this.currentBadgeStudent;
    const qrUrl = this.allStudentQRs[s.student_number] || await generateQRDataURL(s.student_number, { variant: 'student' });
    if (!qrUrl) { toast('QR code not ready yet.', 'warning'); return; }
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `QR-${s.student_number}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloaded QR-${s.student_number}.png`, 'success');
  },

  openAdd() {
    ['stu-new-number','stu-new-name','stu-new-org','stu-new-contact'].forEach(id => document.getElementById(id).value='');
    document.getElementById('modal-add-student').classList.remove('hidden');
  },
  closeAdd() { document.getElementById('modal-add-student').classList.add('hidden'); },

  async saveStudent() {
    const sNum = document.getElementById('stu-new-number').value.trim();
    const fname = document.getElementById('stu-new-name').value.trim();
    if (!sNum || !fname) { toast('Student number and name are required.', 'warning'); return; }

    const saveBtn = document.querySelector('#modal-add-student .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
      const s = await State.addStudent({
        student_number: sNum,
        full_name: fname,
        department_or_org: document.getElementById('stu-new-org').value.trim(),
        contact_number: document.getElementById('stu-new-contact').value.trim(),
      });
      toast(`${s.full_name} added.`, 'success');
      this.closeAdd();
      this.renderTable();
      if (App.activeTab === 'dashboard') DashboardView.load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Student'; }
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
    if (!confirm(`Delete ${name}? This cannot be undone.`)) return;
    try {
      await State.deleteStudent(id);
      toast(`${name} deleted.`, 'success');
      this.renderTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  openCsvModal() {
    this.csvFile = null;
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
      if (f?.name.endsWith('.csv')) { this.setCsvFile(f); }
      else { toast('Please drop a .csv file.', 'warning'); }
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
    uploadBtn.textContent = 'Importing to Server...';

    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target.result || '';
      try {
        const result = await State.importCsv(text);
        const inserted = result.inserted || 0;
        const skipped = result.skipped || 0;

        document.getElementById('csv-result-area').innerHTML = `
          <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm mt-3">
            <div class="font-bold text-emerald-700 flex items-center gap-1.5">
              Import Summary
            </div>
            <div class="mt-1 text-slate-700">
              <span class="text-emerald-600 font-semibold">${inserted} imported</span> &nbsp;·&nbsp;
              <span class="text-slate-500">${skipped} skipped</span>
            </div>
            ${result.errors && result.errors.length ? `
              <div class="mt-2 text-xs text-amber-800 max-h-32 overflow-y-auto bg-amber-50 p-2.5 rounded border border-amber-200 font-mono space-y-0.5">
                ${result.errors.map(er => `<div>• ${er}</div>`).join('')}
              </div>` : ''}
          </div>`;

        toast(`CSV Import: ${inserted} added, ${skipped} skipped.`, inserted > 0 ? 'success' : 'warning');
        this.renderTable();
      } catch (err) {
        toast('CSV import failed: ' + err.message, 'error');
      } finally {
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Import Roster';
      }
    };

    reader.onerror = () => {
      toast('Failed to read CSV file.', 'error');
      uploadBtn.disabled = false;
      uploadBtn.textContent = 'Import Roster';
    };

    reader.readAsText(this.csvFile);
  },
};

/* ═══════════════════════════════════════════════════
   QUICK-REGISTER (from Checkout)
   ═══════════════════════════════════════════════════ */
function closeQuickRegister() {
  document.getElementById('modal-quick-register').classList.add('hidden');
}
async function saveQuickStudent() {
  const sNum = document.getElementById('qr-stu-number').value.trim();
  const fname = document.getElementById('qr-stu-name').value.trim();
  if (!sNum || !fname) { toast('Number and name required.', 'warning'); return; }

  const saveBtn = document.querySelector('#modal-quick-register .btn-primary');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    const s = await State.addStudent({
      student_number:    sNum,
      full_name:         fname,
      department_or_org: document.getElementById('qr-stu-org').value.trim(),
      contact_number:    document.getElementById('qr-stu-contact').value.trim(),
    });
    closeQuickRegister();
    await CheckoutView.lookupStudent(s.student_number);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save & Select'; }
  }
}

/* ═══════════════════════════════════════════════════
   STAFF ACCOUNTS VIEW (Admin only)
   ═══════════════════════════════════════════════════ */
const StaffView = {

  async load() {
    await State.loadUsers();
    this.renderTable();
  },

  renderTable() {
    const users = State.getUsers();
    const currentUser = State.getCurrentUser();
    const tbody = document.getElementById('staff-tbody');
    if (!tbody) return;

    if (!users.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-8 text-slate-400">No accounts found.</td></tr>`;
      return;
    }

    const roleBadge = (role) => role === 'admin'
      ? `<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">Admin</span>`
      : `<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">Staff</span>`;

        tbody.innerHTML = users.map(u => {
      const isSelf    = currentUser && currentUser.id === u.id;
      const isLastAdmin = u.role === 'admin' && users.filter(x => x.role === 'admin').length === 1;
      const canDelete = !isSelf && !isLastAdmin;
      return `
        <tr class="${isSelf ? 'bg-indigo-50/40' : ''}">
          <td class="font-semibold">${u.full_name}${isSelf ? ' <span class="text-xs text-indigo-500 font-semibold">(you)</span>' : ''}</td>
          <td class="font-mono text-sm text-slate-600">@${u.username}</td>
          <td>${roleBadge(u.role)}</td>
          <td class="font-mono text-xs text-slate-400">••••••••</td>
          <td class="whitespace-nowrap">
            <div class="flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm" onclick="StaffView.openEdit(${u.id})" title="Edit user account">Edit</button>
              ${canDelete
                ? `<button class="btn btn-danger btn-sm" onclick="StaffView.deleteUser(${u.id}, '${escJs(u.full_name)}')" title="Delete account">Delete</button>`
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
    const roleEl = document.getElementById('reg-role');
    if (roleEl) roleEl.value = 'staff';
    const errEl = document.getElementById('reg-error');
    if (errEl) errEl.classList.add('hidden');
    document.getElementById('modal-register-user').classList.remove('hidden');
  },

  closeRegister() {
    document.getElementById('modal-register-user').classList.add('hidden');
  },

  async saveUser() {
    const errEl = document.getElementById('reg-error');
    const saveBtn = document.querySelector('#modal-register-user .btn-primary');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Creating...'; }

    try {
      const user = await State.addUser({
        full_name: document.getElementById('reg-fullname').value,
        username:  document.getElementById('reg-username').value,
        password:  document.getElementById('reg-password').value,
        role:      document.getElementById('reg-role').value,
      });
      this.closeRegister();
      this.renderTable();
      toast(`Account "@${user.username}" created successfully.`, 'success');
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Create Account'; }
    }
  },

  openEdit(id) {
    const users = State.getUsers();
    const user = users.find(u => u.id === id);
    if (!user) {
      toast('User account not found.', 'error');
      return;
    }

    document.getElementById('edit-user-id').value = user.id;
    document.getElementById('edit-user-fullname').value = user.full_name;
    document.getElementById('edit-user-username').value = user.username;
    document.getElementById('edit-user-role').value = user.role || 'staff';
    document.getElementById('edit-user-password').value = '';

    const errEl = document.getElementById('edit-user-error');
    if (errEl) errEl.classList.add('hidden');

    document.getElementById('modal-edit-user').classList.remove('hidden');
  },

  closeEdit() {
    document.getElementById('modal-edit-user').classList.add('hidden');
  },

  async saveEdit() {
    const errEl = document.getElementById('edit-user-error');
    if (errEl) errEl.classList.add('hidden');

    const id = parseInt(document.getElementById('edit-user-id').value, 10);
    const full_name = (document.getElementById('edit-user-fullname').value || '').trim();
    const username = (document.getElementById('edit-user-username').value || '').trim();
    const role = document.getElementById('edit-user-role').value;
    const password = (document.getElementById('edit-user-password').value || '').trim();

    if (!full_name || !username) {
      if (errEl) {
        errEl.textContent = 'Full Name and Username are required.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    const saveBtn = document.getElementById('btn-save-edit-user');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

    try {
      const updated = await State.updateUser(id, {
        full_name,
        username,
        role,
        password: password || undefined,
      });

      this.closeEdit();
      this.renderTable();

      // If user modified their own user account, refresh topbar profile
      const current = State.getCurrentUser();
      if (current && current.id === id) {
        App.renderTopbarProfile();
      }

      toast('Account for "' + updated.full_name + '" updated successfully.', 'success');
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message || 'Failed to update user account.';
        errEl.classList.remove('hidden');
      }
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; }
    }
  },

  async deleteUser(id, name) {
    if (!confirm(`Delete the account for "${name}"? This cannot be undone.`)) return;
    try {
      await State.deleteUser(id);
      this.renderTable();
      toast(`Account "${name}" deleted.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

/* ─── Boot ─────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => App.init());
