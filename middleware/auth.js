'use strict';

const crypto = require('crypto');
const db = require('../database/db');

// ── In-Memory Login Rate Limiter ──────────────────────────────
const loginAttempts = new Map();
const MAX_FAILED_ATTEMPTS = 8;
const WINDOW_MS = 5 * 60 * 1000;

function getAttemptKey(req, username) {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  return `${ip}:${String(username || '').trim().toLowerCase()}`;
}

function checkRateLimit(req, username) {
  const key = getAttemptKey(req, username);
  const entry = loginAttempts.get(key);
  if (!entry) return { allowed: true };
  if (Date.now() - entry.firstAt > WINDOW_MS) {
    loginAttempts.delete(key);
    return { allowed: true };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    const retryAfterSec = Math.ceil((WINDOW_MS - (Date.now() - entry.firstAt)) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

function recordFailedAttempt(req, username) {
  const key = getAttemptKey(req, username);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(req, username) {
  loginAttempts.delete(getAttemptKey(req, username));
}

// ── Session Token Helpers ─────────────────────────────────────
function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

function createSession(userId, hours = 24) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at)
    VALUES (?, ?, ?)
  `).run(token, userId, expiresAt);
  return { token, expiresAt };
}

function revokeSession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const row = db.prepare(`
    SELECT s.token, s.expires_at, u.id, u.username, u.full_name, u.role, u.created_at
    FROM sessions s
    JOIN users u ON s.user_id = u.id
    WHERE s.token = ?
  `).get(token);

  if (!row) {
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    revokeSession(token);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  req.authToken = token;
  req.user = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    created_at: row.created_at,
  };
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator permission required for this action.' });
    }
    next();
  });
}

module.exports = {
  checkRateLimit,
  recordFailedAttempt,
  clearFailedAttempts,
  createSession,
  revokeSession,
  requireAuth,
  requireAdmin,
};
