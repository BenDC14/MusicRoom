'use strict';

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { requireAdmin } = require('../middleware/auth');

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return lines.join('\r\n');
}

// ── GET /api/reports/activity (Admin Activity Audit Logs) ─────
router.get('/activity', requireAdmin, (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 300);
    const logs = db.prepare(`
      SELECT a.*, u.username AS actor_username, u.role AS actor_role
      FROM activity_logs a
      LEFT JOIN users u ON a.user_id = u.id
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ?
    `).all(limit);

    return res.json({ success: true, count: logs.length, logs });
  } catch (err) {
    console.error('Get activity logs error:', err);
    return res.status(500).json({ error: 'Failed to retrieve activity logs.' });
  }
});

// ── GET /api/reports/export/:type (CSV Downloads, Admin Only) ─
router.get('/export/:type', requireAdmin, (req, res) => {
  try {
    const type = String(req.params.type || '').toLowerCase();
    const stamp = new Date().toISOString().slice(0, 10);
    let csv = '';
    let filename = `choralevault_${type}_${stamp}.csv`;

    if (type === 'inventory') {
      const items = db.prepare('SELECT * FROM instruments ORDER BY asset_tag ASC').all();
      csv = toCsv(
        ['Asset Tag', 'Instrument Name', 'Category', 'Serial Number', 'Condition', 'Status', 'Notes', 'Created At'],
        items.map(i => [i.asset_tag, i.name, i.category, i.serial_number, i.condition, i.status, i.notes, i.created_at])
      );
    } else if (type === 'borrowers') {
      const borrowers = db.prepare('SELECT * FROM students ORDER BY full_name ASC').all();
      csv = toCsv(
        ['Borrower ID', 'Full Name', 'Borrower Type', 'Organization / Dept', 'Contact Number', 'Status', 'Registered At'],
        borrowers.map(s => [s.student_number, s.full_name, s.borrower_type || 'student', s.department_or_org, s.contact_number, s.status, s.created_at])
      );
    } else if (type === 'active-loans') {
      const loans = db.prepare(`
        SELECT l.*, s.student_number, s.full_name, s.borrower_type, s.department_or_org, s.contact_number
        FROM loans l
        JOIN students s ON l.student_id = s.id
        WHERE l.status = 'active'
        ORDER BY l.due_date ASC
      `).all();
      csv = toCsv(
        ['Loan ID', 'Borrower ID', 'Borrower Name', 'Type', 'Org / Dept', 'Contact Number', 'Instruments', 'Purpose', 'Borrowed At', 'Due Date', 'Overdue', 'Follow-Up Note'],
        loans.map(l => {
          const items = db.prepare('SELECT asset_tag, instrument_name FROM loan_items WHERE loan_id = ? AND returned_at IS NULL').all(l.id);
          const overdue = new Date(l.due_date) < new Date() ? 'YES' : 'NO';
          return [
            l.id,
            l.student_number,
            l.full_name,
            l.borrower_type || 'student',
            l.department_or_org,
            l.contact_number,
            items.map(it => `${it.asset_tag} (${it.instrument_name})`).join('; '),
            l.borrow_purpose,
            l.borrowed_at,
            l.due_date,
            overdue,
            l.followup_note || '',
          ];
        })
      );
    } else if (type === 'loan-history') {
      const loans = db.prepare(`
        SELECT l.*, s.student_number, s.full_name, s.borrower_type, s.department_or_org
        FROM loans l
        JOIN students s ON l.student_id = s.id
        WHERE l.status = 'returned'
        ORDER BY l.returned_at DESC, l.id DESC
      `).all();
      csv = toCsv(
        ['Loan ID', 'Borrower ID', 'Borrower Name', 'Type', 'Org / Dept', 'Instruments & Return Condition', 'Custodian', 'Purpose', 'Borrowed At', 'Due Date', 'Returned At'],
        loans.map(l => {
          const items = db.prepare('SELECT asset_tag, instrument_name, return_condition, remarks FROM loan_items WHERE loan_id = ?').all(l.id);
          return [
            l.id,
            l.student_number,
            l.full_name,
            l.borrower_type || 'student',
            l.department_or_org,
            items.map(it => `${it.asset_tag} (${it.return_condition || 'good'}${it.remarks ? ': ' + it.remarks : ''})`).join('; '),
            l.custodian_name,
            l.borrow_purpose,
            l.borrowed_at,
            l.due_date,
            l.returned_at,
          ];
        })
      );
    } else {
      return res.status(400).json({ error: 'Unknown export type. Allowed: inventory, borrowers, active-loans, loan-history.' });
    }

    db.logActivity(req.user, 'export_report', 'report', type, `Exported ${filename}`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csv);
  } catch (err) {
    console.error('Export report error:', err);
    return res.status(500).json({ error: 'Failed to export CSV report.' });
  }
});

module.exports = router;
