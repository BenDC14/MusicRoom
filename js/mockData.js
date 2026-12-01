/* =========================================================
   mockData.js — Live State & Backend API Client
   ========================================================= */

'use strict';

// ── Storage Keys ───────────────────────────────────────────
const STORAGE_KEYS = {
  CURRENT_USER: 'mr_current_user',
};

// ── QR Code generator (Branded Framed QR with Quiet Zone) ──
const QR_FRAME_COLORS = {
  instrument: '#4f46e5', // MusicRoom Indigo
  student:    '#1e293b', // MusicRoom Deep Slate Navy
};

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
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          // Outer solid brand frame
          ctx.fillStyle = frameColor;
          ctx.fillRect(0, 0, totalSize, totalSize);
          // Pure white quiet-zone QR centered inside the frame
          const innerSize = totalSize - padding * 2;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(padding, padding, innerSize, innerSize);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, padding, padding, innerSize, innerSize);
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          console.warn('frameQRDataURL canvas error:', err);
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
  const frameColor = options.frameColor || QR_FRAME_COLORS[variant] || QR_FRAME_COLORS.instrument;
  const qrOpts = {
    width: 240,
    margin: 3,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' }
  };

  return new Promise((resolve) => {
    const finish = (rawUrl) => {
      if (!rawUrl) { resolve(''); return; }
      frameQRDataURL(rawUrl, frameColor, 288, 24).then(resolve);
    };

    try {
      if (typeof QRCode !== 'undefined' && typeof QRCode.toDataURL === 'function') {
        QRCode.toDataURL(text, qrOpts, (err, url) => {
          if (!err && url) {
            finish(url);
          } else {
            QRCode.toDataURL(text, qrOpts)
              .then(finish)
              .catch((e) => {
                console.warn('QRCode generation failed:', e);
                resolve('');
              });
          }
        });
      } else {
        console.warn('QRCode library is not loaded on window.');
        resolve('');
      }
    } catch (err) {
      console.warn('generateQRDataURL error:', err);
      resolve('');
    }
  });
}

// ── Application State & Live Backend API Client ────────────
const State = {
  students: [],
  instruments: [],
  loans: [],
  loanHistory: [],
  users: [],
  stats: { total: 0, available: 0, borrowed: 0, maintenance: 0, missing: 0 },
  isLoaded: false,

  // ── Auth & Session ───────────────────────────────────────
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
      if (!res.ok || !data.user) {
        return { error: data.error || 'Invalid username or password.' };
      }
      try {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(data.user));
      } catch (_) {}
      return { user: data.user };
    } catch (err) {
      return { error: 'Network error connecting to backend server.' };
    }
  },

  logout() {
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    } catch (_) {}
  },

  // ── Startup & State Hydration Loaders ─────────────────────
  async initStorage() {
    // Backwards compatibility alias
    return this.loadAll();
  },

  async loadAll() {
    try {
      await Promise.all([
        this.loadInstruments(),
        this.loadStudents(),
        this.loadLoans(),
        this.loadHistory(),
        this.loadUsers(),
      ]);
      this.isLoaded = true;
      return true;
    } catch (err) {
      console.warn('State.loadAll encountered an error:', err);
      return false;
    }
  },

  async loadInstruments(params = {}) {
    try {
      const query = new URLSearchParams(params).toString();
      const res = await fetch(`/api/instruments${query ? `?${query}` : ''}`);
      const data = await res.json();
      if (res.ok && data.instruments) {
        this.instruments = data.instruments;
        if (data.stats) this.stats = data.stats;
      }
      return this.instruments;
    } catch (err) {
      console.error('Failed to load instruments from backend:', err);
      return this.instruments;
    }
  },

  async loadStudents(params = {}) {
    try {
      const query = new URLSearchParams(params).toString();
      const res = await fetch(`/api/students${query ? `?${query}` : ''}`);
      const data = await res.json();
      if (res.ok && data.students) {
        this.students = data.students;
      }
      return this.students;
    } catch (err) {
      console.error('Failed to load students from backend:', err);
      return this.students;
    }
  },

  async loadLoans() {
    try {
      const res = await fetch('/api/loans/active');
      const data = await res.json();
      if (res.ok && data.loans) {
        this.loans = data.loans;
      }
      return this.loans;
    } catch (err) {
      console.error('Failed to load active loans from backend:', err);
      return this.loans;
    }
  },

  async loadHistory() {
    try {
      const res = await fetch('/api/loans/history');
      const data = await res.json();
      if (res.ok && data.loans) {
        this.loanHistory = data.loans;
      }
      return this.loanHistory;
    } catch (err) {
      console.error('Failed to load loan history from backend:', err);
      return this.loanHistory;
    }
  },

  async loadUsers() {
    try {
      const res = await fetch('/api/users');
      const data = await res.json();
      if (res.ok && data.users) {
        this.users = data.users;
      }
      return this.users;
    } catch (err) {
      console.error('Failed to load users from backend:', err);
      return this.users;
    }
  },

  // ── Synchronous & Asynchronous Helpers ────────────────────
  getStudentByNumber(num) {
    if (!num) return null;
    return this.students.find(s => s.student_number.trim().toUpperCase() === num.trim().toUpperCase()) || null;
  },

  async fetchStudentByNumber(num) {
    if (!num) return null;
    try {
      const res = await fetch(`/api/students/${encodeURIComponent(num.trim())}`);
      const data = await res.json();
      if (res.ok && data.found) return data;
      return null;
    } catch (err) {
      console.warn('fetchStudentByNumber error:', err);
      return null;
    }
  },

  getInstrumentByTag(tag) {
    if (!tag) return null;
    return this.instruments.find(i => i.asset_tag.trim().toUpperCase() === tag.trim().toUpperCase()) || null;
  },

  async fetchInstrumentByTag(tag) {
    if (!tag) return null;
    try {
      const res = await fetch(`/api/instruments/${encodeURIComponent(tag.trim())}`);
      const data = await res.json();
      if (res.ok && data.found) return data;
      return null;
    } catch (err) {
      console.warn('fetchInstrumentByTag error:', err);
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

  // ── Transactions API: Checkout & Return ───────────────────
  async checkout({ student_id, student_number, borrow_purpose, due_date, instrument_ids, asset_tags, custodian_name }) {
    const currentUser = this.getCurrentUser();
    const payload = {
      student_id,
      student_number,
      borrow_purpose: borrow_purpose || 'General Use',
      due_date,
      instrument_ids,
      asset_tags,
      custodian_name: custodian_name || (currentUser ? currentUser.full_name : 'Admin'),
    };

    const res = await fetch('/api/loans/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Checkout request failed.');
    }

    // Refresh active loans and inventory in background
    await Promise.all([this.loadLoans(), this.loadInstruments()]);
    return data.loan;
  },

  async returnItem({ loan_item_id, instrument_id, asset_tag, return_condition, remarks }) {
    const payload = {
      loan_item_id,
      instrument_id,
      asset_tag,
      return_condition: return_condition || 'good',
      remarks: remarks || '',
    };

    const res = await fetch('/api/loans/return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Return request failed.');
    }

    // Refresh active loans, history, and inventory in background
    await Promise.all([this.loadLoans(), this.loadHistory(), this.loadInstruments()]);
    return data;
  },

  // ── Students Management API ───────────────────────────────
  async addStudent(data) {
    const res = await fetch('/api/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to add student.');
    }

    await this.loadStudents();
    return result.student;
  },

  async importCsv(csvText) {
    const res = await fetch('/api/students/import-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText }),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'CSV import failed.');
    }

    await this.loadStudents();
    return result;
  },

  async toggleStudentStatus(id) {
    const s = this.students.find(st => st.id === id);
    if (!s) throw new Error('Student not found.');
    const newStatus = s.status === 'active' ? 'suspended' : 'active';

    const res = await fetch(`/api/students/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to update student status.');
    }

    await this.loadStudents();
    return result.student;
  },

  async deleteStudent(id) {
    const res = await fetch(`/api/students/${id}`, {
      method: 'DELETE',
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to delete student.');
    }

    await this.loadStudents();
    return true;
  },

  // ── Instruments Inventory API ─────────────────────────────
  async addInstrument(data) {
    const res = await fetch('/api/instruments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to register instrument.');
    }

    await this.loadInstruments();
    return result.instrument;
  },

  async updateInstrument(id, updates) {
    const res = await fetch(`/api/instruments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to update instrument.');
    }

    await this.loadInstruments();
    return result.instrument;
  },

  async deleteInstrument(id) {
    const res = await fetch(`/api/instruments/${id}`, {
      method: 'DELETE',
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to delete instrument.');
    }

    await this.loadInstruments();
    return true;
  },

  // ── Staff & Users Management API ──────────────────────────
  getUsers() {
    return this.users;
  },

  async addUser({ username, password, full_name, role }) {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, full_name, role }),
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to register user.');
    }

    await this.loadUsers();
    return result.user;
  },

  async deleteUser(id) {
    const res = await fetch(`/api/users/${id}`, {
      method: 'DELETE',
    });
    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.error || 'Failed to delete user.');
    }

    await this.loadUsers();
    return true;
  },

  async updateUser(id, { full_name, username, role, password }) {
    const res = await fetch('/api/users/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name, username, role, password }),
    });
    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(result.error || 'Failed to update user account.');
    }

    await this.loadUsers();

    // If updating currently logged in user, refresh localStorage session
    const current = this.getCurrentUser();
    if (current && current.id === result.user.id) {
      const updatedSession = { ...current, ...result.user };
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(updatedSession));
    }

    return result.user;
  },

  async updateProfile({ full_name, username, current_password, new_password }) {
    const current = this.getCurrentUser();
    if (!current || !current.id) {
      throw new Error('No active user session found. Please sign in again.');
    }

    const res = await fetch('/api/users/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: current.id,
        full_name,
        username,
        current_password,
        new_password,
      }),
    });
    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(result.error || 'Failed to update profile.');
    }

    // Refresh active session in localStorage
    const updatedSession = { ...current, ...result.user };
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(updatedSession));

    await this.loadUsers();
    return result.user;
  },
};

// Expose globally
if (typeof window !== 'undefined') window.State = State;
if (typeof globalThis !== 'undefined') globalThis.State = State;

