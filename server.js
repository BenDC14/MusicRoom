const express = require('express');
const path = require('path');
const db = require('./database/db');

// Route modules
const authRoutes = require('./routes/auth');
const studentsRoutes = require('./routes/students');
const instrumentsRoutes = require('./routes/instruments');
const loansRoutes = require('./routes/loans');
const scansRoutes = require('./routes/scans');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// ── Core Middlewares ──────────────────────────────────────────
// Support JSON, form-encoded, and raw CSV text payloads
app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logger for debugging network connections
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.url} - ${req.ip}`);
  next();
});

// ── API Routes ────────────────────────────────────────────────
// Authentication & User Management (/api/login, /api/auth/login, /api/users)
app.use('/api', authRoutes);
app.use('/api/auth', authRoutes);

// Students & CSV Import (/api/students, /api/students/:student_number, /api/students/import-csv)
app.use('/api/students', studentsRoutes);

// Instrument Inventory (/api/instruments, /api/instruments/:asset_tag)
app.use('/api/instruments', instrumentsRoutes);

// Loans & Transactions (/api/loans/checkout, /api/loans/return, /api/loans/active, /api/loans/history)
app.use('/api/loans', loansRoutes);

// QR Optical Scan Audit Logs (/api/scans)
app.use('/api/scans', scansRoutes);

// ── Static File Serving ───────────────────────────────────────
// Serves index.html, login.html, js/*, css/*, etc. from root directory
app.use(express.static(path.join(__dirname)));

// ── Health Check & API Status ─────────────────────────────────
app.get('/api/health', (req, res) => {
  try {
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const instrumentCount = db.prepare('SELECT COUNT(*) AS count FROM instruments').get().count;
    const studentCount = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
    const loanCount = db.prepare('SELECT COUNT(*) AS count FROM loans').get().count;
    const activeLoanCount = db.prepare("SELECT COUNT(*) AS count FROM loans WHERE status = 'active'").get().count;
    const scanCount = db.prepare('SELECT COUNT(*) AS count FROM scan_logs').get().count;

    res.json({
      status: 'online',
      message: 'MusicRoom backend server is operating normally.',
      timestamp: new Date().toISOString(),
      database: {
        connected: true,
        file: 'database/inventory.db',
        records: {
          users: userCount,
          students: studentCount,
          instruments: instrumentCount,
          loans: loanCount,
          active_loans: activeLoanCount,
          scan_logs: scanCount
        }
      },
      endpoints: [
        'POST /api/login',
        'GET /api/users',
        'POST /api/users',
        'PUT /api/users/:id',
        'PUT /api/users/profile',
        'DELETE /api/users/:id',
        'GET /api/students',
        'GET /api/students/:student_number',
        'POST /api/students',
        'POST /api/students/import-csv',
        'GET /api/instruments',
        'GET /api/instruments/:asset_tag',
        'POST /api/instruments',
        'PUT /api/instruments/:id',
        'POST /api/loans/checkout',
        'POST /api/loans/return',
        'GET /api/loans/active',
        'GET /api/loans/history'
      ]
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      message: err.message
    });
  }
});

// ── Fallback Route (SPA support) ──────────────────────────────
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Global Error Handler ──────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

// ── Server Startup ────────────────────────────────────────────
const server = app.listen(PORT, HOST, () => {
  console.log('=======================================================');
  console.log('       🎵 MusicRoom Inventory & Borrowing Server       ');
  console.log('=======================================================');
  console.log(` Status: Running`);
  console.log(` Local:   http://localhost:${PORT}`);
  console.log(` Network: http://${HOST}:${PORT}`);
  console.log(` Database: SQLite (database/inventory.db)`);
  console.log(' Static files served from project root');
  console.log(' API routes loaded: /api/auth, /api/students, /api/instruments, /api/loans');
  console.log('=======================================================');
});

module.exports = { app, server, db };
