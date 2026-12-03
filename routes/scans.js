'use strict';

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// ── POST /api/scans/sign (Sign single or batch official ChoraleVault QR payloads) ──
router.post('/sign', requireAuth, (req, res) => {
  try {
    const body = req.body || {};
    if (Array.isArray(body.items)) {
      const payloads = {};
      for (const item of body.items) {
        if (!item || !item.id) continue;
        const rawId = String(item.id).trim();
        payloads[rawId] = db.signQrPayload(item.type || 'instrument', rawId);
      }
      return res.json({ success: true, payloads });
    }

    const { type, id } = body;
    if (!id || !String(id).trim()) {
      return res.status(400).json({ error: 'id is required to sign a QR payload.' });
    }
    const payload = db.signQrPayload(type || 'instrument', id);
    return res.json({ success: true, payload });
  } catch (err) {
    console.error('[API /api/scans/sign] Error:', err);
    return res.status(500).json({ error: 'Failed to generate signed QR payload.' });
  }
});

// ── POST /api/scans/verify (Cryptographically verify optically scanned QR) ────
router.post('/verify', requireAuth, (req, res) => {
  try {
    const { payload, expected_type, action_context } = req.body || {};
    if (!payload || typeof payload !== 'string' || !payload.trim()) {
      return res.status(400).json({ success: false, valid: false, code: 'EMPTY_QR', error: 'Empty QR payload.' });
    }

    const cleanRaw = payload.trim();
    const resolvedContext = ['checkout', 'return', 'inventory', 'general'].includes(action_context)
      ? action_context
      : 'general';
    const userId = req.user && req.user.id ? req.user.id : null;

    const ver = db.verifyQrPayload(cleanRaw, expected_type || null);

    if (!ver.valid) {
      db.prepare(`
        INSERT INTO scan_logs (scanned_payload, scan_type, scanned_by_user_id, action_context)
        VALUES (?, 'unknown', ?, ?)
      `).run(cleanRaw.slice(0, 200), userId, resolvedContext);

      db.logActivity(
        req.user,
        'qr_rejected',
        'scan',
        ver.code,
        `${ver.code}: "${cleanRaw.slice(0, 80)}" (${resolvedContext})`
      );

      return res.status(400).json({
        success: false,
        valid: false,
        code: ver.code,
        error: ver.error,
      });
    }

    const logType = ver.type === 'borrower' ? 'student_badge' : 'instrument_tag';
    const scanRes = db.prepare(`
      INSERT INTO scan_logs (scanned_payload, scan_type, scanned_by_user_id, action_context)
      VALUES (?, ?, ?, ?)
    `).run(ver.id, logType, userId, resolvedContext);

    return res.json({
      success: true,
      valid: true,
      scan_id: scanRes.lastInsertRowid,
      type: ver.type,
      id: ver.id,
    });
  } catch (err) {
    console.error('[API /api/scans/verify] Error:', err);
    return res.status(500).json({ success: false, valid: false, error: 'Failed to verify QR payload.' });
  }
});

// ── POST /api/scans (Manual entry & audit logging) ────────────────────────────
router.post('/', requireAuth, (req, res) => {
  try {
    const { scanned_payload, scan_type, action_context } = req.body || {};

    if (!scanned_payload || typeof scanned_payload !== 'string' || !scanned_payload.trim()) {
      return res.status(400).json({ error: 'scanned_payload is required.' });
    }

    const payload = scanned_payload.trim();
    let resolvedType = scan_type;
    if (!['student_badge', 'instrument_tag', 'unknown'].includes(resolvedType)) {
      const studentMatch = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = UPPER(?)').get(payload);
      if (studentMatch || /^\d{4}-\d{4}$/.test(payload) || /^(STU|INST|FAC)-/i.test(payload)) {
        resolvedType = 'student_badge';
      } else {
        const instrumentMatch = db.prepare('SELECT id FROM instruments WHERE UPPER(TRIM(asset_tag)) = UPPER(?)').get(payload);
        if (instrumentMatch || /^(FLUTE|VIOLIN|TRUMPET|CLARINET|DRUM|KEYBOARD|SAXOPHONE|GUITAR|MR)-/i.test(payload)) {
          resolvedType = 'instrument_tag';
        } else {
          resolvedType = 'unknown';
        }
      }
    }

    const resolvedContext = ['checkout', 'return', 'inventory', 'general'].includes(action_context)
      ? action_context
      : 'general';

    const userId = req.user && req.user.id ? req.user.id : null;
    const result = db.prepare(`
      INSERT INTO scan_logs (scanned_payload, scan_type, scanned_by_user_id, action_context)
      VALUES (?, ?, ?, ?)
    `).run(payload, resolvedType, userId, resolvedContext);

    return res.status(201).json({
      success: true,
      scan_id: result.lastInsertRowid,
      scanned_payload: payload,
      scan_type: resolvedType,
      action_context: resolvedContext,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[API /api/scans POST] Error logging scan:', err);
    return res.status(500).json({ error: 'Internal server error while logging optical scan.' });
  }
});

// ── GET /api/scans (Admin Only) ───────────────────────────────────────────────
router.get('/', requireAdmin, (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 300);
    const { scan_type, action_context } = req.query;

    let sql = `
      SELECT s.id, s.scanned_payload, s.scan_type, s.action_context, s.scanned_at,
             u.id as operator_id, u.username as operator_username, u.full_name as operator_name, u.role as operator_role
      FROM scan_logs s
      LEFT JOIN users u ON u.id = s.scanned_by_user_id
    `;

    const where = [];
    const params = [];

    if (scan_type) {
      where.push('s.scan_type = ?');
      params.push(scan_type);
    }
    if (action_context) {
      where.push('s.action_context = ?');
      params.push(action_context);
    }
    if (where.length > 0) {
      sql += ' WHERE ' + where.join(' AND ');
    }

    sql += ' ORDER BY s.scanned_at DESC, s.id DESC LIMIT ?';
    params.push(limit);

    const logs = db.prepare(sql).all(...params);
    return res.json({ success: true, count: logs.length, logs });
  } catch (err) {
    console.error('[API /api/scans GET] Error fetching scan logs:', err);
    return res.status(500).json({ error: 'Internal server error while fetching scan logs.' });
  }
});

module.exports = router;
