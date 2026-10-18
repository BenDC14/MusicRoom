const express = require('express');
const router = express.Router();
const db = require('../database/db');

// ── POST /api/login (or /api/auth/login) ──────────────────────────────────
// Validates credentials against the users table and returns user details
router.post('/login', (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanPassword = password.trim();

    const user = db.prepare(`
      SELECT id, username, password, full_name, role, created_at 
      FROM users 
      WHERE LOWER(TRIM(username)) = ?
    `).get(cleanUsername);

    if (!user || user.password !== cleanPassword) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    // Return user details without leaking raw password check logic
    const sessionUser = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      created_at: user.created_at,
    };

    return res.json({
      success: true,
      message: 'Authentication successful.',
      user: sessionUser,
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

// ── GET /api/users ────────────────────────────────────────────────────────
// List all registered staff and admin accounts
router.get('/users', (req, res) => {
  try {
    const users = db.prepare(`
      SELECT id, username, full_name, role, created_at 
      FROM users 
      ORDER BY id ASC
    `).all();

    return res.json({
      success: true,
      users,
    });
  } catch (err) {
    console.error('Get users error:', err);
    return res.status(500).json({ error: 'Failed to retrieve user accounts.' });
  }
});

// ── POST /api/users ───────────────────────────────────────────────────────
// Create a new staff or admin account (Admin only)
router.post('/users', (req, res) => {
  try {
    const { username, password, full_name, role } = req.body;

    const uname = (username || '').trim();
    const pass = (password || '').trim();
    const fname = (full_name || '').trim();
    const urole = (role || 'staff').trim().toLowerCase();

    if (!uname || !pass || !fname) {
      return res.status(400).json({ error: 'Username, password, and full name are required.' });
    }

    if (!['admin', 'staff'].includes(urole)) {
      return res.status(400).json({ error: 'Invalid role. Must be "admin" or "staff".' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ?').get(uname.toLowerCase());
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    const insert = db.prepare(`
      INSERT INTO users (username, password, full_name, role)
      VALUES (?, ?, ?, ?)
    `);
    const info = insert.run(uname, pass, fname, urole);

    const newUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(info.lastInsertRowid);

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

// ── PUT /api/users/profile or PUT /api/users/me (Self-Service User Profile Update) ───
// IMPORTANT: Registered BEFORE /api/users/:id to prevent :id capturing "profile" or "me"
const handleProfileUpdate = (req, res) => {
  try {
    const { user_id, id, username, full_name, current_password, new_password, password } = req.body;

    const targetId = parseInt(user_id || id || (req.session && req.session.user && req.session.user.id), 10);
    if (isNaN(targetId)) {
      return res.status(400).json({ error: 'User identifier is required.' });
    }

    const targetUser = db.prepare('SELECT id, username, password, full_name, role, created_at FROM users WHERE id = ?').get(targetId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    const currentPass = (current_password || '').trim();
    if (!currentPass) {
      return res.status(400).json({ error: 'Current password is required to verify your identity.' });
    }

    // Verify current password for security
    if (targetUser.password !== currentPass) {
      return res.status(401).json({ error: 'Incorrect current password. Verification failed.' });
    }

    const uname = (username || targetUser.username).trim();
    const fname = (full_name || targetUser.full_name).trim();
    const candidateNewPass = (new_password || password || '').trim();

    if (!uname || !fname) {
      return res.status(400).json({ error: 'Full name and username cannot be blank.' });
    }

    // Check duplicate username (case-insensitive, exclude self)
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ? AND id != ?').get(uname.toLowerCase(), targetId);
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    // Update query: with new password or preserving existing
    if (candidateNewPass) {
      if (candidateNewPass.length < 4) {
        return res.status(400).json({ error: 'New password must be at least 4 characters long.' });
      }
      db.prepare(`
        UPDATE users 
        SET username = ?, full_name = ?, password = ?
        WHERE id = ?
      `).run(uname, fname, candidateNewPass, targetId);
    } else {
      db.prepare(`
        UPDATE users 
        SET username = ?, full_name = ?
        WHERE id = ?
      `).run(uname, fname, targetId);
    }

    const updatedUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(targetId);

    // Update active session if present
    if (req.session && req.session.user && req.session.user.id === targetId) {
      req.session.user = { ...updatedUser };
    }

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

router.put('/users/profile', handleProfileUpdate);
router.put('/users/me', handleProfileUpdate);
router.put('/profile', handleProfileUpdate);
router.put('/me', handleProfileUpdate);

// ── PUT /api/users/:id (Admin Account Management) ─────────────────────────
// Allows an Administrator to update any user's full_name, username, role, and optionally password
router.put('/users/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const { username, password, full_name, role } = req.body;

    const uname = (username || '').trim();
    const fname = (full_name || '').trim();
    const urole = (role || '').trim().toLowerCase();
    const newPass = typeof password === 'string' ? password.trim() : '';

    if (!uname || !fname) {
      return res.status(400).json({ error: 'Username and full name are required.' });
    }

    if (urole && !['admin', 'staff'].includes(urole)) {
      return res.status(400).json({ error: 'Invalid role. Must be "admin" or "staff".' });
    }

    const targetUser = db.prepare('SELECT id, username, password, full_name, role, created_at FROM users WHERE id = ?').get(id);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Check duplicate username (case-insensitive, exclude self)
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = ? AND id != ?').get(uname.toLowerCase(), id);
    if (existing) {
      return res.status(409).json({ error: `Username "${uname}" is already taken.` });
    }

    const finalRole = urole || targetUser.role;

    // Safeguard against demoting or locking out the last remaining administrator
    if (targetUser.role === 'admin' && finalRole !== 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last remaining administrator account.' });
      }
    }

    // Update query: with new password or preserving existing
    if (newPass) {
      db.prepare(`
        UPDATE users 
        SET username = ?, full_name = ?, role = ?, password = ?
        WHERE id = ?
      `).run(uname, fname, finalRole, newPass, id);
    } else {
      db.prepare(`
        UPDATE users 
        SET username = ?, full_name = ?, role = ?
        WHERE id = ?
      `).run(uname, fname, finalRole, id);
    }

    const updatedUser = db.prepare('SELECT id, username, full_name, role, created_at FROM users WHERE id = ?').get(id);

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

// ── DELETE /api/users/:id ─────────────────────────────────────────────────
// Delete a staff account (Admin only; cannot delete last admin)
router.delete('/users/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const targetUser = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Guard against deleting the last admin
    if (targetUser.role === 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last admin account.' });
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);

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