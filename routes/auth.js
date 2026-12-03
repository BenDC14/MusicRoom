const express = require('express');
const router = express.Router();
const db = require('../database/db');
const {
  checkRateLimit,
  recordFailedAttempt,
  clearFailedAttempts,
  createSession,
  revokeSession,
  requireAuth,
  requireAdmin,
} = require('../middleware/auth');

// ── POST /api/login ───────────────────────────────────────────
router.post('/login', (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    const cleanPassword = String(password).trim();

    const rate = checkRateLimit(req, cleanUsername);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Too many failed login attempts. Please wait ${rate.retryAfterSec} second(s) before trying again.`,
      });
    }

    const user = db.prepare(`
      SELECT id, username, password, full_name, role, created_at
      FROM users
      WHERE LOWER(TRIM(username)) = ?
    `).get(cleanUsername);

    if (!user || !db.verifyPassword(cleanPassword, user.password)) {
      recordFailedAttempt(req, cleanUsername);
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    clearFailedAttempts(req, cleanUsername);

    // Opportunistically upgrade legacy plaintext password to scrypt hash
    if (!user.password.startsWith('scrypt$')) {
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(db.hashPassword(cleanPassword), user.id);
    }

    const { token, expiresAt } = createSession(user.id, 24);

    const sessionUser = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      created_at: user.created_at,
    };

    db.logActivity(sessionUser, 'login', 'user', user.id, `Signed in as ${user.username}`);

    return res.json({
      success: true,
      message: 'Authentication successful.',
      token,
      expires_at: expiresAt,
      user: sessionUser,
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

// ── POST /api/logout ──────────────────────────────────────────
router.post('/logout', requireAuth, (req, res) => {
  try {
    revokeSession(req.authToken);
    db.logActivity(req.user, 'logout', 'user', req.user.id, 'Signed out');
    return res.json({ success: true, message: 'Signed out successfully.' });
  } catch (err) {
    console.error('Logout error:', err);
    return res.status(500).json({ error: 'Failed to sign out.' });
  }
});

// ── GET /api/me ───────────────────────────────────────────────
router.get('/me', requireAuth, (req, res) => {
  return res.json({ success: true, user: req.user });
});

// ── POST /api/forgot-password (Offline Admin Reset Queue) ───────
router.post('/forgot-password', (req, res) => {
  try {
    const { username, note } = req.body || {};
    const cleanUsername = String(username || '').trim();
    if (!cleanUsername) {
      return res.status(400).json({ error: 'Please enter your username.' });
    }

    const user = db.prepare(`
      SELECT id, username, full_name, role FROM users
      WHERE LOWER(TRIM(username)) = ?
    `).get(cleanUsername.toLowerCase());

    if (!user) {
      return res.status(404).json({
        error: `No account found for "@${cleanUsername}". Check the spelling or ask an Administrator to register you.`,
      });
    }

    const cleanNote = String(note || '').trim().slice(0, 300);

    // Prevent spam duplicate pending requests for the same username
    const existingPending = db.prepare(`
      SELECT id FROM password_reset_requests
      WHERE user_id = ? AND status = 'pending'
    `).get(user.id);

    if (!existingPending) {
      db.prepare(`
        INSERT INTO password_reset_requests (user_id, username, note, status)
        VALUES (?, ?, ?, 'pending')
      `).run(user.id, user.username, cleanNote);
    } else if (cleanNote) {
      db.prepare(`
        UPDATE password_reset_requests SET note = ? WHERE id = ?
      `).run(cleanNote, existingPending.id);
    }

    db.logActivity(user, 'password_reset_request', 'user', user.id, `Reset requested for @${user.username}`);

    return res.json({
      success: true,
      message: 'Password reset request submitted. Ask an Administrator to approve it in Staff Accounts, or use the Admin Recovery PIN if you are an Administrator.',
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Failed to submit password reset request.' });
  }
});

// ── POST /api/recover-admin (Admin Recovery PIN Reset) ──────────
router.post('/recover-admin', (req, res) => {
  try {
    const { username, recovery_pin, new_password } = req.body || {};
    const cleanUsername = String(username || '').trim().toLowerCase();
    const pin = String(recovery_pin || '').trim();
    const newPass = String(new_password || '').trim();

    if (!cleanUsername || !pin || !newPass) {
      return res.status(400).json({ error: 'Admin username, Recovery PIN, and new password are required.' });
    }

    const rate = checkRateLimit(req, `recover:${cleanUsername}`);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Too many failed recovery attempts. Wait ${rate.retryAfterSec} second(s).`,
      });
    }

    if (newPass.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const pinRow = db.prepare("SELECT value FROM system_settings WHERE key = 'admin_recovery_pin_hash'").get();
    if (!pinRow || !db.verifyPassword(pin, pinRow.value)) {
      recordFailedAttempt(req, `recover:${cleanUsername}`);
      return res.status(401).json({ error: 'Invalid Admin Recovery PIN.' });
    }

    const adminUser = db.prepare(`
      SELECT id, username, full_name, role FROM users
      WHERE LOWER(TRIM(username)) = ?
    `).get(cleanUsername);

    if (!adminUser || adminUser.role !== 'admin') {
      recordFailedAttempt(req, `recover:${cleanUsername}`);
      return res.status(403).json({ error: 'Admin Recovery PIN can only reset an Administrator account.' });
    }

    clearFailedAttempts(req, `recover:${cleanUsername}`);

    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(db.hashPassword(newPass), adminUser.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(adminUser.id);
    db.prepare(`
      UPDATE password_reset_requests
      SET status = 'resolved', resolved_at = datetime('now'), resolved_by = ?
      WHERE user_id = ? AND status = 'pending'
    `).run(adminUser.id, adminUser.id);

    db.logActivity(adminUser, 'admin_recovery', 'user', adminUser.id, `Password reset via Admin Recovery PIN`);

    return res.json({
      success: true,
      message: `Password reset for @${adminUser.username}. You may now sign in with your new password.`,
    });
  } catch (err) {
    console.error('Admin recovery error:', err);
    return res.status(500).json({ error: 'Failed to recover admin password.' });
  }
});

// ── GET /api/reset-requests (Admin Only) ──────────────────────
router.get('/reset-requests', requireAdmin, (req, res) => {
  try {
    const requests = db.prepare(`
      SELECT r.id, r.user_id, r.username, r.note, r.status, r.created_at, r.resolved_at,
             u.full_name, u.role
      FROM password_reset_requests r
      INNER JOIN users u ON r.user_id = u.id
      WHERE r.status = 'pending'
      ORDER BY r.created_at DESC, r.id DESC
    `).all();
    return res.json({ success: true, requests });
  } catch (err) {
    console.error('Get reset requests error:', err);
    return res.status(500).json({ error: 'Failed to load password reset requests.' });
  }
});

// ── POST /api/reset-requests/:id/resolve (Admin Only) ─────────
router.post('/reset-requests/:id/resolve', requireAdmin, (req, res) => {
  try {
    const reqId = parseInt(req.params.id, 10);
    const { new_password } = req.body || {};
    const newPass = String(new_password || '').trim();

    if (newPass.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const row = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(reqId);
    if (!row) {
      return res.status(404).json({ error: 'Reset request not found.' });
    }

    const targetUser = row.user_id
      ? db.prepare('SELECT id, username, full_name FROM users WHERE id = ?').get(row.user_id)
      : db.prepare('SELECT id, username, full_name FROM users WHERE LOWER(TRIM(username)) = ?').get(row.username.toLowerCase());

    if (!targetUser) {
      return res.status(404).json({ error: `No user account found matching "${row.username}". Dismiss the request or create the account.` });
    }

    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(db.hashPassword(newPass), targetUser.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUser.id);
    db.prepare(`
      UPDATE password_reset_requests
      SET status = 'resolved', resolved_at = datetime('now'), resolved_by = ?
      WHERE id = ?
    `).run(req.user.id, reqId);

    db.logActivity(req.user, 'resolve_password_reset', 'user', targetUser.id, `Reset password for @${targetUser.username}`);

    return res.json({
      success: true,
      message: `Password updated for @${targetUser.username}.`,
    });
  } catch (err) {
    console.error('Resolve reset request error:', err);
    return res.status(500).json({ error: 'Failed to resolve password reset request.' });
  }
});

// ── POST /api/reset-requests/:id/dismiss (Admin Only) ─────────
router.post('/reset-requests/:id/dismiss', requireAdmin, (req, res) => {
  try {
    const reqId = parseInt(req.params.id, 10);
    const row = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(reqId);
    if (!row) {
      return res.status(404).json({ error: 'Reset request not found.' });
    }
    db.prepare(`
      UPDATE password_reset_requests
      SET status = 'dismissed', resolved_at = datetime('now'), resolved_by = ?
      WHERE id = ?
    `).run(req.user.id, reqId);
    return res.json({ success: true, message: 'Reset request dismissed.' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to dismiss reset request.' });
  }
});

// ── GET /api/users (Admin Only) ───────────────────────────────
router.get('/users', requireAdmin, (req, res) => {
  try {
    const users = db.prepare(`
      SELECT id, username, full_name, role, created_at
      FROM users
      ORDER BY id ASC
    `).all();
    return res.json({ success: true, users });
  } catch (err) {
    console.error('Get users error:', err);
    return res.status(500).json({ error: 'Failed to retrieve user accounts.' });
  }
});

// ── POST /api/users (Admin Only) ──────────────────────────────
router.post('/users', requireAdmin, (req, res) => {
  try {
    const { username, password, full_name, role } = req.body || {};

    const uname = String(username || '').trim();
    const pass = String(password || '').trim();
    const fname = String(full_name || '').trim();
    const urole = String(role || 'staff').trim().toLowerCase();

    if (!uname || !pass || !fname) {
      return res.status(400).json({ error: 'Username, password, and full name are required.' });
    }
    if (pass.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (!['admin', 'staff'].includes(urole)) {
      return res.status(400).json({ error: 'Invalid role. Must be "admin" or "staff".' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ?').get(uname.toLowerCase());
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    const info = db.prepare(`
      INSERT INTO users (username, password, full_name, role)
      VALUES (?, ?, ?, ?)
    `).run(uname, db.hashPassword(pass), fname, urole);

    const newUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(info.lastInsertRowid);
    db.logActivity(req.user, 'create_user', 'user', newUser.id, `Created ${urole} account @${uname}`);

    return res.status(201).json({
      success: true,
      message: `Account for ${fname} created successfully.`,
      user: newUser,
    });
  } catch (err) {
    console.error('Create user error:', err);
    return res.status(500).json({ error: err.message || 'Failed to create user account.' });
  }
});

// ── PUT /api/users/profile (Authenticated Self-Service) ───────
const handleProfileUpdate = (req, res) => {
  try {
    const { username, full_name, current_password, new_password, password } = req.body || {};
    const targetId = req.user.id;

    const targetUser = db.prepare('SELECT id, username, password, full_name, role, created_at FROM users WHERE id = ?').get(targetId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    const currentPass = String(current_password || '').trim();
    if (!currentPass) {
      return res.status(400).json({ error: 'Current password is required to verify your identity.' });
    }

    if (!db.verifyPassword(currentPass, targetUser.password)) {
      return res.status(401).json({ error: 'Incorrect current password. Verification failed.' });
    }

    const uname = String(username || targetUser.username).trim();
    const fname = String(full_name || targetUser.full_name).trim();
    const candidateNewPass = String(new_password || password || '').trim();

    if (!uname || !fname) {
      return res.status(400).json({ error: 'Full name and username cannot be blank.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ? AND id != ?').get(uname.toLowerCase(), targetId);
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    if (candidateNewPass) {
      if (candidateNewPass.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      }
      db.prepare(`
        UPDATE users SET username = ?, full_name = ?, password = ? WHERE id = ?
      `).run(uname, fname, db.hashPassword(candidateNewPass), targetId);
    } else {
      db.prepare(`
        UPDATE users SET username = ?, full_name = ? WHERE id = ?
      `).run(uname, fname, targetId);
    }

    const updatedUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(targetId);
    db.logActivity(updatedUser, 'update_profile', 'user', targetId, `Updated personal profile (@${uname})`);

    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: updatedUser,
    });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update profile.' });
  }
};

router.put('/users/profile', requireAuth, handleProfileUpdate);
router.put('/users/me', requireAuth, handleProfileUpdate);
router.put('/profile', requireAuth, handleProfileUpdate);
router.put('/me', requireAuth, handleProfileUpdate);

// ── PUT /api/users/:id (Admin Account Management) ─────────────
router.put('/users/:id', requireAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const { username, password, full_name, role } = req.body || {};
    const uname = String(username || '').trim();
    const fname = String(full_name || '').trim();
    const urole = String(role || '').trim().toLowerCase();
    const newPass = typeof password === 'string' ? password.trim() : '';

    if (!uname || !fname) {
      return res.status(400).json({ error: 'Username and full name are required.' });
    }
    if (urole && !['admin', 'staff'].includes(urole)) {
      return res.status(400).json({ error: 'Invalid role. Must be "admin" or "staff".' });
    }
    if (newPass && newPass.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const targetUser = db.prepare('SELECT id, username, password, full_name, role, created_at FROM users WHERE id = ?').get(id);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ? AND id != ?').get(uname.toLowerCase(), id);
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    const finalRole = urole || targetUser.role;
    if (targetUser.role === 'admin' && finalRole !== 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last remaining administrator account.' });
      }
    }

    if (newPass) {
      db.prepare(`
        UPDATE users SET username = ?, full_name = ?, role = ?, password = ? WHERE id = ?
      `).run(uname, fname, finalRole, db.hashPassword(newPass), id);
    } else {
      db.prepare(`
        UPDATE users SET username = ?, full_name = ?, role = ? WHERE id = ?
      `).run(uname, fname, finalRole, id);
    }

    const updatedUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(id);
    db.logActivity(req.user, 'update_user', 'user', id, `Updated @${uname} (${finalRole})${newPass ? ' + password reset' : ''}`);

    return res.json({
      success: true,
      message: `Account for ${fname} updated successfully.`,
      user: updatedUser,
    });
  } catch (err) {
    console.error('Update user error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update user account.' });
  }
});

// ── DELETE /api/users/:id (Admin Only) ────────────────────────
router.delete('/users/:id', requireAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    if (req.user && req.user.id === id) {
      return res.status(400).json({ error: 'You cannot delete your own currently signed-in account.' });
    }

    const targetUser = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (targetUser.role === 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last admin account.' });
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    db.logActivity(req.user, 'delete_user', 'user', id, `Deleted account @${targetUser.username}`);

    return res.json({
      success: true,
      message: `User "${targetUser.username}" removed successfully.`,
    });
  } catch (err) {
    console.error('Delete user error:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete user.' });
  }
});

module.exports = router;
