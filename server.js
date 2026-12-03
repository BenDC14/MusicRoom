const express = require('express');
const path = require('path');
const db = require('./database/db');
const { requireAuth } = require('./middleware/auth');

// Route modules
const authRoutes = require('./routes/auth');
const settingsRoutes = require('./routes/settings');
const studentsRoutes = require('./routes/students');
const instrumentsRoutes = require('./routes/instruments');
const loansRoutes = require('./routes/loans');
const scansRoutes = require('./routes/scans');
const reportsRoutes = require('./routes/reports');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// ── Core Middlewares ──────────────────────────────────────────
app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logger
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.url.split('?')[0]} - ${req.ip}`);
  next();
});

// ── API Routes ────────────────────────────────────────────────
app.use('/api', authRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/students', studentsRoutes);
app.use('/api/borrowers', studentsRoutes);
app.use('/api/instruments', instrumentsRoutes);
app.use('/api/loans', loansRoutes);
app.use('/api/scans', scansRoutes);
app.use('/api/reports', reportsRoutes);

// ── Restricted Static Asset Serving (Never expose database/, routes/, server.js) ──
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));

app.get('/', (req, res) => {
  res.redirect('/login.html');
});

app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/index.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Health Check & API Status ─────────────────────────────────
app.get('/api/health', (req, res) => {
  try {
    const publicSettings = db.getPublicSettings();
    res.json({
      status: 'online',
      system_name: publicSettings.system_name || 'ChoraleVault',
      message: `${publicSettings.system_name || 'ChoraleVault'} backend server is operating normally.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.get('/api/health/details', requireAuth, (req, res) => {
  try {
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const instrumentCount = db.prepare('SELECT COUNT(*) AS count FROM instruments').get().count;
    const studentCount = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
    const loanCount = db.prepare('SELECT COUNT(*) AS count FROM loans').get().count;
    const activeLoanCount = db.prepare("SELECT COUNT(*) AS count FROM loans WHERE status = 'active'").get().count;
    const scanCount = db.prepare('SELECT COUNT(*) AS count FROM scan_logs').get().count;

    res.json({
      status: 'online',
      timestamp: new Date().toISOString(),
      database: {
        connected: true,
        records: {
          users: userCount,
          borrowers: studentCount,
          instruments: instrumentCount,
          loans: loanCount,
          active_loans: activeLoanCount,
          scan_logs: scanCount,
        },
      },
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// ── Global Error Handler ──────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

// ── Server Startup ────────────────────────────────────────────
const server = app.listen(PORT, HOST, () => {
  console.log('=======================================================');
  console.log('       ChoraleVault Instrument Borrowing Server        ');
  console.log('=======================================================');
  console.log(' Status:   Running');
  console.log(` Local:    http://localhost:${PORT}`);
  console.log(` Network:  http://${HOST}:${PORT}`);
  console.log(' Database: SQLite (WAL mode)');
  console.log(' Security: Auth tokens & static asset lockdown enabled');
  console.log('=======================================================');
});

module.exports = { app, server, db };
