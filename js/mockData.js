/* =========================================================
   mockData.js — Live State & Authenticated Backend API Client
   ========================================================= */

'use strict';

const STORAGE_KEYS = {
  CURRENT_USER: 'mr_current_user',
  AUTH_TOKEN: 'cv_auth_token',
  PUBLIC_SETTINGS: 'cv_public_settings',
};

const DEFAULT_PUBLIC_SETTINGS = {
  system_name: 'ChoraleVault',
  system_subtitle: 'Chorale Instrument Inventory & Borrowing System',
  system_badge: 'CV',
  organization_name: 'University Chorale',
  room_location: 'Music Room',
  academic_year: 'AY 2025-2026',
  badge_footer: 'Non-transferable • Present at Checkout Desk to borrow instruments',
  qr_color_instrument: '#4f46e5',
  qr_color_borrower: '#1e293b',
  default_loan_hours: 24,
  max_loan_days_staff: 1,
  allow_admin_multiday: true,
  allow_instructor_multiday: true,
  block_overdue_borrowers: true,
  max_items_per_loan: 5,
  categories: ['Woodwind', 'Brass', 'Strings', 'Percussion', 'Keyboard', 'Other'],
};

function getAuthToken() {
  try {
    return localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) || '';
  } catch (_) {
    return '';
  }
}

async function apiFetch(url, options = {}) {
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.endsWith('login.html')) {
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    } catch (_) {}
    window.location.replace('login.html');
    throw new Error('Session expired. Redirecting to sign in...');
  }
  return res;
}

// ── Branded Framed QR Code Generator ────────────────────────
function frameQRDataURL(rawUrl, frameColor = '#4f46e5', totalSize = 288, padding = 24) {
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined' || typeof Image === 'undefined') {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = totalSize;
          canvas.height = totalSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) { resolve(rawUrl); return; }

          ctx.fillStyle = frameColor;
          ctx.fillRect(0, 0, totalSize, totalSize);
          const innerSize = totalSize - padding * 2;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(padding, padding, innerSize, innerSize);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, padding, padding, innerSize, innerSize);
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    } catch (_) {
      resolve(rawUrl);
    }
  });
}

async function generateQRDataURL(text, options = {}) {
  if (!text) return '';
  const variant = options.variant || 'instrument';
  const s = (typeof State !== 'undefined' && State.settings) ? State.settings : DEFAULT_PUBLIC_SETTINGS;
  const fallbackColor = (variant === 'student' || variant === 'borrower')
    ? (s.qr_color_borrower || '#1e293b')
    : (s.qr_color_instrument || '#4f46e5');
  const frameColor = options.frameColor || fallbackColor;

  let payloadToEncode = options.signedPayload || '';
  if (!payloadToEncode && typeof State !== 'undefined' && typeof State.signQr === 'function') {
    const qrType = (variant === 'student' || variant === 'borrower') ? 'borrower' : 'instrument';
    payloadToEncode = await State.signQr(qrType, text);
  }
  if (!payloadToEncode) return '';

  const qrOpts = {
    width: 240,
    margin: 3,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  };

  return new Promise((resolve) => {
    const finish = (rawUrl) => {
      if (!rawUrl) { resolve(''); return; }
      frameQRDataURL(rawUrl, frameColor, 288, 24).then(resolve);
    };
    try {
      if (typeof QRCode !== 'undefined' && typeof QRCode.toDataURL === 'function') {
        QRCode.toDataURL(payloadToEncode, qrOpts, (err, url) => {
          if (!err && url) finish(url);
          else QRCode.toDataURL(payloadToEncode, qrOpts).then(finish).catch(() => resolve(''));
        });
      } else {
        resolve('');
      }
    } catch (_) {
      resolve('');
    }
  });
}

// ── Live Application State & API Client ─────────────────────
const State = {
  students: [],
  instruments: [],
  loans: [],
  loanHistory: [],
  users: [],
  resetRequests: [],
  scanLogs: [],
  activityLogs: [],
  settings: { ...DEFAULT_PUBLIC_SETTINGS },
  stats: { total: 0, available: 0, borrowed: 0, maintenance: 0, missing: 0 },
  isLoaded: false,

  getCurrentUser() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  },

  async login(username, password) {
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user || !data.token) {
        return { error: data.error || 'Invalid username or password.' };
      }
      try {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(data.user));
        localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, data.token);
      } catch (_) {}
      return { user: data.user };
    } catch (_) {
      return { error: 'Network error connecting to backend server.' };
    }
  },

  async logout() {
    const token = getAuthToken();
    if (token) {
      try {
        await fetch('/api/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch (_) {}
    }
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    } catch (_) {}
  },

  async loadAll() {
    const user = this.getCurrentUser();
    const isAdmin = user && user.role === 'admin';
    try {
      const tasks = [
        this.loadSettings(),
        this.loadInstruments(),
        this.loadStudents(),
        this.loadLoans(),
        this.loadHistory(),
      ];
      if (isAdmin) {
        tasks.push(this.loadUsers());
        tasks.push(this.loadResetRequests());
      }
      await Promise.all(tasks);
      this.isLoaded = true;
      return true;
    } catch (err) {
      console.warn('State.loadAll encountered an error:', err);
      return false;
    }
  },

  async loadSettings() {
    try {
      const res = await apiFetch('/api/settings');
      const data = await res.json();
      if (res.ok && data.settings) {
        this.settings = { ...DEFAULT_PUBLIC_SETTINGS, ...data.settings };
        try { localStorage.setItem(STORAGE_KEYS.PUBLIC_SETTINGS, JSON.stringify(this.settings)); } catch (_) {}
      }
      return this.settings;
    } catch (_) {
      try {
        const cached = localStorage.getItem(STORAGE_KEYS.PUBLIC_SETTINGS);
        if (cached) this.settings = { ...DEFAULT_PUBLIC_SETTINGS, ...JSON.parse(cached) };
      } catch (_) {}
      return this.settings;
    }
  },

  async saveSettings(payload) {
    const res = await apiFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to save system settings.');
    this.settings = { ...DEFAULT_PUBLIC_SETTINGS, ...data.settings };
    try { localStorage.setItem(STORAGE_KEYS.PUBLIC_SETTINGS, JSON.stringify(this.settings)); } catch (_) {}
    return this.settings;
  },

  async loadInstruments(params = {}) {
    try {
      const query = new URLSearchParams(params).toString();
      const res = await apiFetch(`/api/instruments${query ? `?${query}` : ''}`);
      const data = await res.json();
      if (res.ok && data.instruments) {
        this.instruments = data.instruments;
        if (data.stats) this.stats = data.stats;
      }
      return this.instruments;
    } catch (err) {
      console.error('Failed to load instruments:', err);
      return this.instruments;
    }
  },

  async loadStudents(params = {}) {
    try {
      const query = new URLSearchParams(params).toString();
      const res = await apiFetch(`/api/students${query ? `?${query}` : ''}`);
      const data = await res.json();
      if (res.ok && data.students) {
        this.students = data.students;
      }
      return this.students;
    } catch (err) {
      console.error('Failed to load borrowers:', err);
      return this.students;
    }
  },

  async loadLoans() {
    try {
      const res = await apiFetch('/api/loans/active');
      const data = await res.json();
      if (res.ok && data.loans) {
        this.loans = data.loans;
      }
      return this.loans;
    } catch (err) {
      console.error('Failed to load active loans:', err);
      return this.loans;
    }
  },

  async loadHistory(search = '') {
    try {
      const q = search ? `?search=${encodeURIComponent(search)}` : '';
      const res = await apiFetch(`/api/loans/history${q}`);
      const data = await res.json();
      if (res.ok && data.loans) {
        this.loanHistory = data.loans;
      }
      return this.loanHistory;
    } catch (err) {
      console.error('Failed to load loan history:', err);
      return this.loanHistory;
    }
  },

  async loadUsers() {
    try {
      const res = await apiFetch('/api/users');
      const data = await res.json();
      if (res.ok && data.users) {
        this.users = data.users;
      }
      return this.users;
    } catch (err) {
      return this.users;
    }
  },

  async loadResetRequests() {
    try {
      const res = await apiFetch('/api/reset-requests');
      const data = await res.json();
      if (res.ok && data.requests) {
        this.resetRequests = data.requests;
      }
      return this.resetRequests;
    } catch (_) {
      return this.resetRequests;
    }
  },

  async resolveResetRequest(id, new_password) {
    const res = await apiFetch(`/api/reset-requests/${id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to resolve reset request.');
    await this.loadResetRequests();
    return data;
  },

  async dismissResetRequest(id) {
    const res = await apiFetch(`/api/reset-requests/${id}/dismiss`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to dismiss reset request.');
    await this.loadResetRequests();
    return data;
  },

  async loadScanLogs(limit = 100) {
    const res = await apiFetch(`/api/scans?limit=${limit}`);
    const data = await res.json();
    if (res.ok && data.logs) this.scanLogs = data.logs;
    return this.scanLogs;
  },

  async loadActivityLogs(limit = 100) {
    const res = await apiFetch(`/api/reports/activity?limit=${limit}`);
    const data = await res.json();
    if (res.ok && data.logs) this.activityLogs = data.logs;
    return this.activityLogs;
  },

  // ── Lookup Helpers ────────────────────────────────────────
  getStudentByNumber(num) {
    if (!num) return null;
    return this.students.find(s => s.student_number.trim().toUpperCase() === num.trim().toUpperCase()) || null;
  },

  async fetchStudentByNumber(num) {
    if (!num) return null;
    try {
      const res = await apiFetch(`/api/students/${encodeURIComponent(num.trim())}`);
      const data = await res.json();
      if (res.ok && data.found) return data;
      return null;
    } catch (_) {
      return null;
    }
  },

  async loadBorrowerLoans(studentId) {
    const res = await apiFetch(`/api/students/${studentId}/loans`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load borrower loans.');
    return data.loans || [];
  },

  getInstrumentByTag(tag) {
    if (!tag) return null;
    return this.instruments.find(i => i.asset_tag.trim().toUpperCase() === tag.trim().toUpperCase()) || null;
  },

  async fetchInstrumentByTag(tag) {
    if (!tag) return null;
    try {
      const res = await apiFetch(`/api/instruments/${encodeURIComponent(tag.trim())}`);
      const data = await res.json();
      if (res.ok && data.found) return data;
      return null;
    } catch (_) {
      return null;
    }
  },

  getActiveLoanForInstrument(instrumentId) {
    for (const loan of this.loans) {
      if (loan.status !== 'active') continue;
      const item = loan.items?.find(li => li.instrument_id === instrumentId && !li.returned_at);
      if (item) return { loan, item };
    }
    return null;
  },

  getStudentActiveLoans(studentId) {
    return this.loans.filter(l => l.student_id === studentId && l.status === 'active');
  },

  getStats() {
    if (this.stats && this.stats.total !== undefined && this.stats.total > 0) {
      return this.stats;
    }
    const instruments = this.instruments;
    return {
      total: instruments.length,
      available: instruments.filter(i => i.status === 'available').length,
      borrowed: instruments.filter(i => i.status === 'borrowed').length,
      maintenance: instruments.filter(i => i.status === 'maintenance').length,
      missing: instruments.filter(i => i.status === 'missing').length,
    };
  },

  // ── Loans API ─────────────────────────────────────────────
  async checkout({ student_id, student_number, borrow_purpose, due_date, instrument_ids, asset_tags }) {
    const res = await apiFetch('/api/loans/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        student_id,
        student_number,
        borrow_purpose: borrow_purpose || 'Chorale Use',
        due_date,
        instrument_ids,
        asset_tags,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Checkout request failed.');
    await Promise.all([this.loadLoans(), this.loadInstruments()]);
    return data.loan;
  },

  async returnItem({ loan_item_id, instrument_id, asset_tag, return_condition, remarks }) {
    const res = await apiFetch('/api/loans/return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loan_item_id,
        instrument_id,
        asset_tag,
        return_condition: return_condition || 'good',
        remarks: remarks || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Return request failed.');
    await Promise.all([this.loadLoans(), this.loadHistory(), this.loadInstruments()]);
    return data;
  },

  async logLoanFollowup(loanId, followup_note) {
    const res = await apiFetch(`/api/loans/${loanId}/followup`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ followup_note }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to save follow-up note.');
    await this.loadLoans();
    return data.loan;
  },

  // ── Borrowers Management API ──────────────────────────────
  async addStudent(data) {
    const res = await apiFetch('/api/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to add borrower.');
    await this.loadStudents();
    return result.student;
  },

  async updateBorrower(id, updates) {
    const res = await apiFetch(`/api/students/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to update borrower.');
    await this.loadStudents();
    return result.student;
  },

  async importCsv(csvText) {
    const res = await apiFetch('/api/students/import-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'CSV import failed.');
    await this.loadStudents();
    return result;
  },

  async toggleStudentStatus(id) {
    const s = this.students.find(st => st.id === id);
    if (!s) throw new Error('Borrower not found.');
    const newStatus = s.status === 'active' ? 'suspended' : 'active';
    const res = await apiFetch(`/api/students/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to update borrower status.');
    await this.loadStudents();
    return result.student;
  },

  async deleteStudent(id) {
    const res = await apiFetch(`/api/students/${id}`, { method: 'DELETE' });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to delete borrower.');
    await this.loadStudents();
    return true;
  },

  // ── Instruments Inventory API ─────────────────────────────
  async addInstrument(data) {
    const res = await apiFetch('/api/instruments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to register instrument.');
    await this.loadInstruments();
    return result.instrument;
  },

  async updateInstrument(id, updates) {
    const res = await apiFetch(`/api/instruments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to update instrument.');
    await this.loadInstruments();
    return result.instrument;
  },

  async repairInstrument(id, payload = {}) {
    const res = await apiFetch(`/api/instruments/${id}/repair`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to mark instrument repaired.');
    await this.loadInstruments();
    return result.instrument;
  },

  async deleteInstrument(id) {
    const res = await apiFetch(`/api/instruments/${id}`, { method: 'DELETE' });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to delete instrument.');
    await this.loadInstruments();
    return true;
  },

  // ── Staff & Users Management API ──────────────────────────
  getUsers() {
    return this.users;
  },

  async addUser({ username, password, full_name, role }) {
    const res = await apiFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, full_name, role }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to register user.');
    await this.loadUsers();
    return result.user;
  },

  async deleteUser(id) {
    const res = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to delete user.');
    await this.loadUsers();
    return true;
  },

  async updateUser(id, { full_name, username, role, password }) {
    const res = await apiFetch('/api/users/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name, username, role, password }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to update user account.');

    await this.loadUsers();
    const current = this.getCurrentUser();
    if (current && current.id === result.user.id) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify({ ...current, ...result.user }));
    }
    return result.user;
  },

  async updateProfile({ full_name, username, current_password, new_password }) {
    const res = await apiFetch('/api/users/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name, username, current_password, new_password }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Failed to update profile.');

    const current = this.getCurrentUser();
    if (current) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify({ ...current, ...result.user }));
    }
    if (current && current.role === 'admin') await this.loadUsers();
    return result.user;
  },

  // ── Cryptographic QR Signing & Verification ──────────────
  async signQr(type, id) {
    try {
      const res = await apiFetch('/api/scans/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.payload) return data.payload;
      return '';
    } catch (_) {
      return '';
    }
  },

  async signQrBatch(items) {
    try {
      const res = await apiFetch('/api/scans/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.payloads) return data.payloads;
      return {};
    } catch (_) {
      return {};
    }
  },

  async verifyScannedQr(payload, expectedType = null, context = 'general') {
    try {
      const res = await apiFetch('/api/scans/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload,
          expected_type: expectedType,
          action_context: context,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.valid) {
        return { valid: true, type: data.type, id: data.id };
      }
      return {
        valid: false,
        code: data.code || 'INVALID_QR',
        error: data.error || 'Invalid QR code: Not recognized by ChoraleVault.',
      };
    } catch (_) {
      return {
        valid: false,
        code: 'VERIFY_NETWORK_ERROR',
        error: 'Unable to verify QR code against backend server.',
      };
    }
  },

  async rotateQrKey() {
    const res = await apiFetch('/api/settings/rotate-qr-key', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to rotate QR signing key.');
    return data;
  },

  // ── Downloads (Authorized via Bearer query param) ─────────
  downloadBackup() {
    const token = getAuthToken();
    window.location.href = `/api/settings/backup?token=${encodeURIComponent(token)}`;
  },

  exportReportCsv(type) {
    const token = getAuthToken();
    window.location.href = `/api/reports/export/${encodeURIComponent(type)}?token=${encodeURIComponent(token)}`;
  },
};

if (typeof window !== 'undefined') {
  window.State = State;
  window.apiFetch = apiFetch;
  window.getAuthToken = getAuthToken;
}
if (typeof globalThis !== 'undefined') globalThis.State = State;
