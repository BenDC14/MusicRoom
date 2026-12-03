'use strict';

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const router = express.Router();
const db = require('../database/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// ── GET /api/settings/public (Public safe branding & policies) ─
router.get('/public', (req, res) => {
  try {
    return res.json({
      success: true,
      settings: db.getPublicSettings(),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load public settings.' });
  }
});

// ── GET /api/settings (Authenticated) ─────────────────────────
router.get('/', requireAuth, (req, res) => {
  try {
    const settings = db.getPublicSettings();
    const hasPin = Boolean(db.prepare("SELECT value FROM system_settings WHERE key = 'admin_recovery_pin_hash'").get());
    return res.json({
      success: true,
      settings: {
        ...settings,
        has_recovery_pin: hasPin,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load system settings.' });
  }
});

// ── PUT /api/settings (Admin Only) ────────────────────────────
router.put('/', requireAdmin, (req, res) => {
  try {
    const body = req.body || {};
    const upsert = db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);

    const stringKeys = [
      'system_name',
      'system_subtitle',
      'system_badge',
      'organization_name',
      'room_location',
      'academic_year',
      'badge_footer',
    ];
    const colorKeys = ['qr_color_instrument', 'qr_color_borrower'];
    const boolKeys = ['allow_admin_multiday', 'allow_instructor_multiday', 'block_overdue_borrowers'];

    const tx = db.transaction(() => {
      for (const key of stringKeys) {
        if (body[key] !== undefined) {
          const val = String(body[key]).trim();
          if (key === 'system_name' && !val) throw new Error('System Name cannot be empty.');
          if (key === 'system_badge') {
            upsert.run(key, (val || 'CV').toUpperCase().slice(0, 4));
          } else if (val || key === 'badge_footer') {
            upsert.run(key, val);
          }
        }
      }

      for (const key of colorKeys) {
        if (body[key] !== undefined) {
          const val = String(body[key]).trim();
          if (/^#[0-9a-fA-F]{6}$/.test(val)) {
            upsert.run(key, val.toLowerCase());
          } else {
            throw new Error(`Invalid hex color for ${key}. Expected #RRGGBB.`);
          }
        }
      }

      for (const key of boolKeys) {
        if (body[key] !== undefined) {
          const val = body[key] === true || body[key] === 'true' || body[key] === '1';
          upsert.run(key, val ? 'true' : 'false');
        }
      }

      if (body.default_loan_hours !== undefined) {
        const hrs = parseInt(body.default_loan_hours, 10);
        if (isNaN(hrs) || hrs < 1 || hrs > 720) throw new Error('Default loan hours must be between 1 and 720.');
        upsert.run('default_loan_hours', String(hrs));
      }

      if (body.max_loan_days_staff !== undefined) {
        const days = parseInt(body.max_loan_days_staff, 10);
        if (isNaN(days) || days < 1 || days > 30) throw new Error('Maximum loan days must be between 1 and 30.');
        upsert.run('max_loan_days_staff', String(days));
      }

      if (body.max_items_per_loan !== undefined) {
        const maxItems = parseInt(body.max_items_per_loan, 10);
        if (isNaN(maxItems) || maxItems < 1 || maxItems > 25) throw new Error('Max items per checkout must be between 1 and 25.');
        upsert.run('max_items_per_loan', String(maxItems));
      }

      if (body.categories !== undefined) {
        const list = Array.isArray(body.categories)
          ? body.categories
          : String(body.categories).split(',');
        const cleaned = [...new Set(list.map(c => String(c).trim()).filter(Boolean))];
        if (!cleaned.length) throw new Error('At least one instrument category is required.');
        upsert.run('categories', JSON.stringify(cleaned));
      }

      if (body.admin_recovery_pin !== undefined && String(body.admin_recovery_pin).trim() !== '') {
        const pin = String(body.admin_recovery_pin).trim();
        if (pin.length < 4) throw new Error('Admin Recovery PIN must be at least 4 characters.');
        upsert.run('admin_recovery_pin_hash', db.hashPassword(pin));
      }
    });

    tx();
    const updated = db.getPublicSettings();
    db.logActivity(req.user, 'update_settings', 'system', 'settings', `Updated system settings (${updated.system_name})`);

    return res.json({
      success: true,
      message: 'System settings saved.',
      settings: updated,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to update settings.' });
  }
});

// ── POST /api/settings/rotate-qr-key (Admin Only — Invalidate old QR passes) ─
router.post('/rotate-qr-key', requireAdmin, (req, res) => {
  try {
    db.rotateQrSigningSecret();
    db.logActivity(req.user, 'rotate_qr_key', 'system', 'qr_signing_secret', 'Rotated HMAC-SHA256 QR signing key');
    return res.json({
      success: true,
      message: 'QR signing key rotated. Previously printed QR codes are now invalid — please reprint badges and labels.',
    });
  } catch (err) {
    console.error('Rotate QR key error:', err);
    return res.status(500).json({ error: 'Failed to rotate QR signing key.' });
  }
});

// ── GET /api/settings/backup (Admin Only — Atomic SQLite Backup) ──
router.get('/backup', requireAdmin, async (req, res) => {
  const stamp = new Date().toISOString().slice(0, 10);
  const tmpFile = path.join(os.tmpdir(), `choralevault_backup_${Date.now()}.db`);
  try {
    await db.backup(tmpFile);
    db.logActivity(req.user, 'download_backup', 'database', stamp, 'Downloaded SQLite database backup');
    res.download(tmpFile, `ChoraleVault_backup_${stamp}.db`, (err) => {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send database backup.' });
      }
    });
  } catch (err) {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
    console.error('Database backup error:', err);
    return res.status(500).json({ error: 'Failed to create SQLite database backup.' });
  }
});

module.exports = router;
