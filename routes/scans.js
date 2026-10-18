'use strict';

const express = require('express');
const router = express.Router();
const db = require('../database/db');

// ── POST /api/scans ──────────────────────────────────────────────────────────
// Durably records every optical QR code / barcode capture into tbl_scan_logs
router.post('/', (req, res) => {
  try {
    const { scanned_payload, scan_type, action_context, user_id } = req.body;

    if (!scanned_payload || typeof scanned_payload !== 'string' || !scanned_payload.trim()) {
      return res.status(400).json({ error: 'scanned_payload is required.' });
    }

    const payload = scanned_payload.trim();

    // Auto-detect scan type if omitted or marked unknown
    let resolvedType = scan_type;
    if (!resolvedType || resolvedType === 'unknown') {
      const studentMatch = db.prepare('SELECT id FROM students WHERE student_number = ?').get(payload);
      if (studentMatch || /^\d{4}-\d{4}$/.test(payload) || payload.toUpperCase().startsWith('STU-')) {
        resolvedType = 'student_badge';
      } else {
        const instrumentMatch = db.prepare('SELECT id FROM instruments WHERE asset_tag = ?').get(payload);
        if (instrumentMatch || /^(FLUTE|VIOLIN|TRUMPET|CLARINET|DRUM|KEYBOARD|SAXOPHONE|GUITAR|MR-)/i.test(payload)) {
          resolvedType = 'instrument_tag';
        } else {
          resolvedType = 'unknown';
        }
      }
    }

    const resolvedContext = ['checkout', 'return', 'inventory', 'general'].includes(action_context)
      ? action_context
      : 'general';

    const stmt = db.prepare(`
      INSERT INTO scan_logs (scanned_payload, scan_type, scanned_by_user_id, action_context)
      VALUES (?, ?, ?, ?)
    `);

    const result = stmt.run(payload, resolvedType, user_id || null, resolvedContext);

    return res.status(201).json({
      success: true,
      scan_id: result.lastInsertRowid,
      scanned_payload: payload,
      scan_type: resolvedType,
      action_context: resolvedContext,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('[API /api/scans POST] Error logging scan:', err);
    return res.status(500).json({ error: 'Internal server error while logging optical scan.' });
  }
});

// ── GET /api/scans ───────────────────────────────────────────────────────────
// Returns chronological optical scan history for auditing and diagnostics
router.get('/', (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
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

    return res.json({
      success: true,
      count: logs.length,
      logs
    });
  } catch (err) {
    console.error('[API /api/scans GET] Error fetching scan logs:', err);
    return res.status(500).json({ error: 'Internal server error while fetching scan logs.' });
  }
});

module.exports = router;
