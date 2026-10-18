const express = require('express');
const router = express.Router();
const db = require('../database/db');

// Helper to check if a due date has passed
function isOverdueDate(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr) < new Date();
}

// ── GET /api/loans/active ───────────────────────────────────────
// Returns current active and overdue loans with borrower and line items
router.get('/active', (req, res) => {
  try {
    const { search } = req.query;

    let query = `
      SELECT 
        l.id,
        l.student_id,
        l.custodian_name,
        l.borrow_purpose,
        l.borrowed_at,
        l.due_date,
        l.returned_at,
        l.status,
        s.student_number,
        s.full_name AS student_name,
        s.department_or_org,
        s.contact_number
      FROM loans l
      JOIN students s ON l.student_id = s.id
      WHERE l.status = 'active'
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (
        LOWER(s.full_name) LIKE ? OR 
        LOWER(s.student_number) LIKE ? OR 
        LOWER(s.department_or_org) LIKE ? OR 
        LOWER(l.borrow_purpose) LIKE ?
      )`;
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term, term);
    }

    query += ' ORDER BY l.due_date ASC';
    const loans = db.prepare(query).all(...params);

    const loansWithDetails = loans.map(loan => {
      const items = db.prepare(`
        SELECT 
          li.id AS loan_item_id,
          li.loan_id,
          li.instrument_id,
          li.asset_tag,
          li.instrument_name,
          li.category,
          li.returned_at,
          li.return_condition,
          li.remarks,
          i.condition AS current_condition
        FROM loan_items li
        LEFT JOIN instruments i ON li.instrument_id = i.id
        WHERE li.loan_id = ?
      `).all(loan.id);

      const overdue = isOverdueDate(loan.due_date);
      const daysOverdue = overdue ? Math.floor((Date.now() - new Date(loan.due_date)) / 86400000) : 0;
      const unreturnedCount = items.filter(it => !it.returned_at).length;

      return {
        ...loan,
        is_overdue: overdue,
        days_overdue: daysOverdue,
        total_items: items.length,
        unreturned_items: unreturnedCount,
        items,
      };
    });

    // Sort overdue loans to the top, then by due date
    loansWithDetails.sort((a, b) => {
      if (a.is_overdue && !b.is_overdue) return -1;
      if (!a.is_overdue && b.is_overdue) return 1;
      return new Date(a.due_date) - new Date(b.due_date);
    });

    return res.json({
      success: true,
      count: loansWithDetails.length,
      overdue_count: loansWithDetails.filter(l => l.is_overdue).length,
      loans: loansWithDetails,
    });
  } catch (err) {
    console.error('Get active loans error:', err);
    return res.status(500).json({ error: 'Failed to retrieve active loans.' });
  }
});

// ── GET /api/loans/history ──────────────────────────────────────
// Returns completed transaction audit log (returned loans)
router.get('/history', (req, res) => {
  try {
    const { search, limit } = req.query;
    const maxLimit = Math.min(parseInt(limit, 10) || 100, 500);

    let query = `
      SELECT 
        l.id,
        l.student_id,
        l.custodian_name,
        l.borrow_purpose,
        l.borrowed_at,
        l.due_date,
        l.returned_at,
        l.status,
        s.student_number,
        s.full_name AS student_name,
        s.department_or_org,
        s.contact_number
      FROM loans l
      JOIN students s ON l.student_id = s.id
      WHERE l.status = 'returned'
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (
        LOWER(s.full_name) LIKE ? OR 
        LOWER(s.student_number) LIKE ? OR 
        LOWER(l.borrow_purpose) LIKE ? OR 
        LOWER(l.custodian_name) LIKE ?
      )`;
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term, term);
    }

    query += ` ORDER BY l.returned_at DESC, l.id DESC LIMIT ${maxLimit}`;
    const loans = db.prepare(query).all(...params);

    const loansWithDetails = loans.map(loan => {
      const items = db.prepare(`
        SELECT 
          li.id AS loan_item_id,
          li.loan_id,
          li.instrument_id,
          li.asset_tag,
          li.instrument_name,
          li.category,
          li.returned_at,
          li.return_condition,
          li.remarks
        FROM loan_items li
        WHERE li.loan_id = ?
      `).all(loan.id);

      return {
        ...loan,
        items,
      };
    });

    return res.json({
      success: true,
      count: loansWithDetails.length,
      loans: loansWithDetails,
    });
  } catch (err) {
    console.error('Get loan history error:', err);
    return res.status(500).json({ error: 'Failed to retrieve loan history.' });
  }
});

// ── POST /api/loans/checkout ────────────────────────────────────
// Atomic transaction: creates loan, inserts line items, updates instrument status to 'borrowed'
router.post('/checkout', (req, res) => {
  try {
    const { student_id, student_number, instrument_ids, asset_tags, borrow_purpose, due_date, custodian_name } = req.body;

    // Resolve student
    let student = null;
    if (student_id) {
      student = db.prepare('SELECT * FROM students WHERE id = ?').get(student_id);
    } else if (student_number) {
      student = db.prepare('SELECT * FROM students WHERE UPPER(TRIM(student_number)) = ?').get(student_number.trim().toUpperCase());
    }

    if (!student) {
      return res.status(400).json({ error: 'Student not found.' });
    }

    if (student.status === 'suspended') {
      return res.status(400).json({ error: `Cannot checkout: ${student.full_name} is suspended.` });
    }

    // Resolve instruments
    let instrumentsToBorrow = [];
    if (Array.isArray(instrument_ids) && instrument_ids.length > 0) {
      for (const id of instrument_ids) {
        const inst = db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);
        if (!inst) {
          return res.status(400).json({ error: `Instrument ID "${id}" not found.` });
        }
        instrumentsToBorrow.push(inst);
      }
    } else if (Array.isArray(asset_tags) && asset_tags.length > 0) {
      for (const tag of asset_tags) {
        const inst = db.prepare('SELECT * FROM instruments WHERE UPPER(TRIM(asset_tag)) = ?').get(tag.trim().toUpperCase());
        if (!inst) {
          return res.status(400).json({ error: `Instrument with tag "${tag}" not found.` });
        }
        instrumentsToBorrow.push(inst);
      }
    } else {
      return res.status(400).json({ error: 'At least one instrument must be selected for checkout.' });
    }

    // Check availability of ALL items before checkout
    for (const inst of instrumentsToBorrow) {
      if (inst.status !== 'available') {
        return res.status(400).json({
          error: `Instrument "${inst.asset_tag}" (${inst.name}) is currently ${inst.status} and cannot be checked out.`
        });
      }
    }

    if (!due_date) {
      return res.status(400).json({ error: 'Expected due date is required.' });
    }

    const purpose = (borrow_purpose || 'General Use').trim();
    const custodian = (custodian_name || 'Admin').trim();
    const borrowedAt = new Date().toISOString();
    const formattedDueDate = new Date(due_date).toISOString();

    // Perform atomic transaction
    let loanId = null;
    const checkoutTransaction = db.transaction(() => {
      // 1. Insert master loan record
      const insertLoan = db.prepare(`
        INSERT INTO loans (student_id, custodian_name, borrow_purpose, borrowed_at, due_date, status)
        VALUES (?, ?, ?, ?, ?, 'active')
      `);
      const loanResult = insertLoan.run(student.id, custodian, purpose, borrowedAt, formattedDueDate);
      loanId = loanResult.lastInsertRowid;

      // 2. Prepare line items and instrument status updates
      const insertItem = db.prepare(`
        INSERT INTO loan_items (loan_id, instrument_id, asset_tag, instrument_name, category)
        VALUES (?, ?, ?, ?, ?)
      `);
      const updateInstrumentStatus = db.prepare(`
        UPDATE instruments 
        SET status = 'borrowed' 
        WHERE id = ?
      `);

      for (const inst of instrumentsToBorrow) {
        insertItem.run(loanId, inst.id, inst.asset_tag, inst.name, inst.category);
        updateInstrumentStatus.run(inst.id);
      }
    });

    checkoutTransaction();

    // Retrieve the created loan and line items
    const createdLoan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
    const createdItems = db.prepare('SELECT * FROM loan_items WHERE loan_id = ?').all(loanId);

    return res.status(201).json({
      success: true,
      message: `Checkout successful! Loan #${loanId} created.`,
      loan: {
        ...createdLoan,
        student,
        items: createdItems,
      },
    });
  } catch (err) {
    console.error('Checkout error:', err);
    return res.status(500).json({ error: err.message || 'Failed to complete checkout transaction.' });
  }
});

// ── POST /api/loans/return ──────────────────────────────────────
// Atomic transaction: marks item returned, updates condition (good, damaged, missing),
// resets instrument status, and updates master loan status if all items returned.
router.post('/return', (req, res) => {
  try {
    const { loan_item_id, instrument_id, asset_tag, return_condition, remarks } = req.body;

    const condition = (return_condition || 'good').trim().toLowerCase();
    const itemRemarks = (remarks || '').trim();

    if (!['good', 'damaged', 'missing'].includes(condition)) {
      return res.status(400).json({ error: 'Condition must be "good", "damaged", or "missing".' });
    }

    // Locate active unreturned line item
    let loanItem = null;

    if (loan_item_id) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status 
        FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE li.id = ? AND li.returned_at IS NULL AND l.status = 'active'
      `).get(loan_item_id);
    } else if (instrument_id) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status 
        FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE li.instrument_id = ? AND li.returned_at IS NULL AND l.status = 'active'
        LIMIT 1
      `).get(instrument_id);
    } else if (asset_tag) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status 
        FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE UPPER(TRIM(li.asset_tag)) = UPPER(TRIM(?)) AND li.returned_at IS NULL AND l.status = 'active'
        LIMIT 1
      `).get(asset_tag.trim().toUpperCase());
    }

    if (!loanItem) {
      return res.status(404).json({ error: 'Active loan item not found for return. The instrument may already be returned or is not on active loan.' });
    }

    const returnTimestamp = new Date().toISOString();
    let isLoanFullyReturned = false;

    // Atomic Return Transaction
    const returnTransaction = db.transaction(() => {
      // 1. Mark line item as returned
      db.prepare(`
        UPDATE loan_items 
        SET returned_at = ?, return_condition = ?, remarks = ?
        WHERE id = ?
      `).run(returnTimestamp, condition, itemRemarks, loanItem.id);

      // 2. Update physical instrument status & condition
      let newInstStatus = 'available';
      let newInstCondition = 'good';

      if (condition === 'good') {
        newInstStatus = 'available';
        newInstCondition = 'good';
      } else if (condition === 'damaged') {
        newInstStatus = 'maintenance';
        newInstCondition = 'damaged';
      } else if (condition === 'missing') {
        newInstStatus = 'missing';
        newInstCondition = 'fair';
      }

      db.prepare(`
        UPDATE instruments 
        SET status = ?, condition = ?
        WHERE id = ?
      `).run(newInstStatus, newInstCondition, loanItem.instrument_id);

      // 3. Check if all items belonging to this loan are returned
      const unreturnedCount = db.prepare(`
        SELECT COUNT(*) AS count 
        FROM loan_items 
        WHERE loan_id = ? AND returned_at IS NULL
      `).get(loanItem.loan_id).count;

      if (unreturnedCount === 0) {
        db.prepare(`
          UPDATE loans 
          SET status = 'returned', returned_at = ? 
          WHERE id = ?
        `).run(returnTimestamp, loanItem.loan_id);
        isLoanFullyReturned = true;
      }
    });

    returnTransaction();

    const updatedLoan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanItem.loan_id);
    const updatedItem = db.prepare('SELECT * FROM loan_items WHERE id = ?').get(loanItem.id);
    const updatedInstrument = db.prepare('SELECT * FROM instruments WHERE id = ?').get(loanItem.instrument_id);

    return res.json({
      success: true,
      message: `Return recorded successfully for ${loanItem.asset_tag} (${condition}).`,
      is_loan_fully_returned: isLoanFullyReturned,
      returned_item: updatedItem,
      updated_instrument: updatedInstrument,
      loan: updatedLoan,
    });
  } catch (err) {
    console.error('Return error:', err);
    return res.status(500).json({ error: err.message || 'Failed to complete return transaction.' });
  }
});

module.exports = router;
