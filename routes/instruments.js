const express = require('express');
const router = express.Router();
const db = require('../database/db');

// Helper to calculate statistics
function computeInstrumentStats() {
  const instruments = db.prepare('SELECT status FROM instruments').all();
  return {
    total: instruments.length,
    available: instruments.filter(i => i.status === 'available').length,
    borrowed: instruments.filter(i => i.status === 'borrowed').length,
    maintenance: instruments.filter(i => i.status === 'maintenance').length,
    missing: instruments.filter(i => i.status === 'missing').length,
  };
}

// ── GET /api/instruments ────────────────────────────────────────
// Get all instruments with optional filter support (category, status, search)
router.get('/', (req, res) => {
  try {
    const { category, status, search } = req.query;
    let query = 'SELECT * FROM instruments WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND LOWER(category) = LOWER(?)';
      params.push(category.trim());
    }

    if (status) {
      query += ' AND LOWER(status) = LOWER(?)';
      params.push(status.trim());
    }

    if (search && search.trim()) {
      query += ' AND (LOWER(asset_tag) LIKE ? OR LOWER(name) LIKE ? OR LOWER(serial_number) LIKE ? OR LOWER(notes) LIKE ?)';
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term, term);
    }

    query += ' ORDER BY id ASC';
    const instruments = db.prepare(query).all(...params);
    const stats = computeInstrumentStats();

    return res.json({
      success: true,
      count: instruments.length,
      stats,
      instruments,
    });
  } catch (err) {
    console.error('Get instruments error:', err);
    return res.status(500).json({ error: 'Failed to retrieve instruments.' });
  }
});

// ── GET /api/instruments/:asset_tag ─────────────────────────────
// Lookup item availability and active loan details by scanned QR tag
router.get('/:asset_tag', (req, res) => {
  try {
    const assetTag = (req.params.asset_tag || '').trim().toUpperCase();

    const instrument = db.prepare(`
      SELECT * FROM instruments 
      WHERE UPPER(TRIM(asset_tag)) = ?
    `).get(assetTag);

    if (!instrument) {
      return res.status(404).json({
        found: false,
        error: `Instrument with asset tag "${assetTag}" not found.`,
      });
    }

    // Lookup active loan for this instrument if borrowed
    const activeLoanData = db.prepare(`
      SELECT 
        l.id AS loan_id,
        l.student_id,
        l.custodian_name,
        l.borrow_purpose,
        l.borrowed_at,
        l.due_date,
        l.status AS loan_status,
        s.student_number,
        s.full_name AS student_name,
        s.department_or_org,
        s.contact_number,
        li.id AS loan_item_id,
        li.instrument_id,
        li.asset_tag,
        li.instrument_name,
        li.returned_at
      FROM loan_items li
      JOIN loans l ON li.loan_id = l.id
      JOIN students s ON l.student_id = s.id
      WHERE li.instrument_id = ? AND li.returned_at IS NULL AND l.status = 'active'
      LIMIT 1
    `).get(instrument.id);

    const isAvailable = instrument.status === 'available';
    const isOverdue = activeLoanData ? (new Date(activeLoanData.due_date) < new Date()) : false;
    const daysOverdue = isOverdue ? Math.floor((Date.now() - new Date(activeLoanData.due_date)) / 86400000) : 0;

    let loanInfo = null;
    if (activeLoanData) {
      loanInfo = {
        loan_id: activeLoanData.loan_id,
        loan_item_id: activeLoanData.loan_item_id,
        borrower: {
          id: activeLoanData.student_id,
          student_number: activeLoanData.student_number,
          full_name: activeLoanData.student_name,
          department_or_org: activeLoanData.department_or_org,
          contact_number: activeLoanData.contact_number,
        },
        custodian_name: activeLoanData.custodian_name,
        borrow_purpose: activeLoanData.borrow_purpose,
        borrowed_at: activeLoanData.borrowed_at,
        due_date: activeLoanData.due_date,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
      };
    }

    return res.json({
      success: true,
      found: true,
      instrument,
      is_available: isAvailable,
      active_loan: loanInfo,
    });
  } catch (err) {
    console.error('Instrument tag lookup error:', err);
    return res.status(500).json({ error: 'Failed to lookup instrument by tag.' });
  }
});

// ── POST /api/instruments ───────────────────────────────────────
// Register a new physical asset tag
router.post('/', (req, res) => {
  try {
    const { asset_tag, name, category, serial_number, condition, status, notes } = req.body;

    const tag = (asset_tag || '').trim().toUpperCase();
    const instName = (name || '').trim();
    const cat = (category || '').trim();
    const serial = (serial_number || '').trim();
    const cond = (condition || 'good').trim().toLowerCase();
    const stat = (status || 'available').trim().toLowerCase();
    const instNotes = (notes || '').trim();

    if (!tag || !instName || !cat) {
      return res.status(400).json({ error: 'Asset tag, name, and category are required.' });
    }

    if (!['good', 'fair', 'damaged'].includes(cond)) {
      return res.status(400).json({ error: 'Condition must be "good", "fair", or "damaged".' });
    }

    if (!['available', 'borrowed', 'maintenance', 'missing'].includes(stat)) {
      return res.status(400).json({ error: 'Status must be "available", "borrowed", "maintenance", or "missing".' });
    }

    const existing = db.prepare('SELECT id FROM instruments WHERE UPPER(TRIM(asset_tag)) = ?').get(tag);
    if (existing) {
      return res.status(409).json({ error: `Asset tag "${tag}" already exists.` });
    }

    const insert = db.prepare(`
      INSERT INTO instruments (asset_tag, name, category, serial_number, condition, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const info = insert.run(tag, instName, cat, serial, cond, stat, instNotes);

    const newInst = db.prepare('SELECT * FROM instruments WHERE id = ?').get(info.lastInsertRowid);

    return res.status(201).json({
      success: true,
      message: `Instrument "${tag}" registered successfully.`,
      instrument: newInst,
    });
  } catch (err) {
    console.error('Add instrument error:', err);
    return res.status(500).json({ error: err.message || 'Failed to register instrument.' });
  }
});

// ── PUT /api/instruments/:id ────────────────────────────────────
// Update instrument condition, status, or details
router.put('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Instrument not found.' });
    }

    const { name, category, serial_number, condition, status, notes } = req.body;

    const newName = name !== undefined ? name.trim() : existing.name;
    const newCategory = category !== undefined ? category.trim() : existing.category;
    const newSerial = serial_number !== undefined ? serial_number.trim() : existing.serial_number;
    const newCondition = condition !== undefined ? condition.trim().toLowerCase() : existing.condition;
    const newStatus = status !== undefined ? status.trim().toLowerCase() : existing.status;
    const newNotes = notes !== undefined ? notes.trim() : existing.notes;

    if (!['good', 'fair', 'damaged'].includes(newCondition)) {
      return res.status(400).json({ error: 'Invalid condition. Allowed: "good", "fair", "damaged".' });
    }

    if (!['available', 'borrowed', 'maintenance', 'missing'].includes(newStatus)) {
      return res.status(400).json({ error: 'Invalid status. Allowed: "available", "borrowed", "maintenance", "missing".' });
    }

    // Safety guard: if actively borrowed, prevent changing status to available manually without return
    if (existing.status === 'borrowed' && newStatus === 'available') {
      const activeLoan = db.prepare(`
        SELECT l.id FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE li.instrument_id = ? AND li.returned_at IS NULL AND l.status = 'active'
      `).get(id);
      if (activeLoan) {
        return res.status(400).json({
          error: `Cannot set status to "available" while item is actively borrowed under Loan #${activeLoan.id}. Please use the Return Desk.`
        });
      }
    }

    db.prepare(`
      UPDATE instruments 
      SET name = ?, category = ?, serial_number = ?, condition = ?, status = ?, notes = ?
      WHERE id = ?
    `).run(newName, newCategory, newSerial, newCondition, newStatus, newNotes, id);

    const updated = db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);

    return res.json({
      success: true,
      message: 'Instrument updated successfully.',
      instrument: updated,
    });
  } catch (err) {
    console.error('Update instrument error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update instrument.' });
  }
});

// ── DELETE /api/instruments/:id ─────────────────────────────────
// Delete instrument (guarded against borrowed items)
router.delete('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Instrument not found.' });
    }

    if (existing.status === 'borrowed') {
      return res.status(400).json({ error: `Cannot delete ${existing.asset_tag} because it is currently borrowed.` });
    }

    const historyCount = db.prepare('SELECT COUNT(*) AS count FROM loan_items WHERE instrument_id = ?').get(id).count;
    if (historyCount > 0) {
      return res.status(400).json({ error: `Cannot delete ${existing.asset_tag} because it is referenced in loan history records.` });
    }

    db.prepare('DELETE FROM instruments WHERE id = ?').run(id);

    return res.json({
      success: true,
      message: `Instrument "${existing.asset_tag}" deleted successfully.`,
    });
  } catch (err) {
    console.error('Delete instrument error:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete instrument.' });
  }
});

module.exports = router;
