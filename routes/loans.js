const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { requireAuth } = require('../middleware/auth');

function isOverdueDate(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr) < new Date();
}

// ── GET /api/loans/active ─────────────────────────────────────
router.get('/active', requireAuth, (req, res) => {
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
        l.followup_note,
        l.followup_at,
        s.student_number,
        s.full_name AS student_name,
        s.department_or_org,
        s.contact_number,
        s.borrower_type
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
        borrower_type: loan.borrower_type || 'student',
        is_overdue: overdue,
        days_overdue: daysOverdue,
        total_items: items.length,
        unreturned_items: unreturnedCount,
        items,
      };
    });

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

// ── GET /api/loans/history ────────────────────────────────────
router.get('/history', requireAuth, (req, res) => {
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
        l.followup_note,
        l.followup_at,
        s.student_number,
        s.full_name AS student_name,
        s.department_or_org,
        s.contact_number,
        s.borrower_type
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
        borrower_type: loan.borrower_type || 'student',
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

// ── POST /api/loans/checkout ──────────────────────────────────
router.post('/checkout', requireAuth, (req, res) => {
  try {
    const { student_id, student_number, instrument_ids, asset_tags, borrow_purpose, due_date } = req.body || {};
    const settings = db.getPublicSettings();

    let student = null;
    if (student_id) {
      student = db.prepare('SELECT * FROM students WHERE id = ?').get(student_id);
    } else if (student_number) {
      student = db.prepare('SELECT * FROM students WHERE UPPER(TRIM(student_number)) = ?').get(student_number.trim().toUpperCase());
    }

    if (!student) {
      return res.status(400).json({ error: 'Borrower not found.' });
    }
    if (student.status === 'suspended') {
      return res.status(400).json({ error: `Cannot checkout: ${student.full_name} is suspended.` });
    }

    // Overdue borrower enforcement from System Settings
    if (settings.block_overdue_borrowers) {
      const activeLoans = db.prepare("SELECT due_date FROM loans WHERE student_id = ? AND status = 'active'").all(student.id);
      const overdueCount = activeLoans.filter(l => isOverdueDate(l.due_date)).length;
      if (overdueCount > 0) {
        return res.status(400).json({
          error: `Checkout blocked: ${student.full_name} has ${overdueCount} overdue loan(s). Please return overdue items first.`,
        });
      }
    }

    // Resolve instruments
    const instrumentsToBorrow = [];
    if (Array.isArray(instrument_ids) && instrument_ids.length > 0) {
      for (const id of instrument_ids) {
        const inst = db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);
        if (!inst) return res.status(400).json({ error: `Instrument ID "${id}" not found.` });
        instrumentsToBorrow.push(inst);
      }
    } else if (Array.isArray(asset_tags) && asset_tags.length > 0) {
      for (const tag of asset_tags) {
        const inst = db.prepare('SELECT * FROM instruments WHERE UPPER(TRIM(asset_tag)) = ?').get(tag.trim().toUpperCase());
        if (!inst) return res.status(400).json({ error: `Instrument with tag "${tag}" not found.` });
        instrumentsToBorrow.push(inst);
      }
    } else {
      return res.status(400).json({ error: 'At least one instrument must be selected for checkout.' });
    }

    const maxItems = Number(settings.max_items_per_loan) || 5;
    if (instrumentsToBorrow.length > maxItems) {
      return res.status(400).json({ error: `Maximum ${maxItems} instrument(s) allowed per checkout.` });
    }

    for (const inst of instrumentsToBorrow) {
      if (inst.status !== 'available') {
        return res.status(400).json({
          error: `Instrument "${inst.asset_tag}" (${inst.name}) is currently ${inst.status} and cannot be checked out.`,
        });
      }
    }

    if (!due_date) {
      return res.status(400).json({ error: 'Expected due date is required.' });
    }

    const dueParsed = new Date(due_date);
    if (isNaN(dueParsed.getTime())) {
      return res.status(400).json({ error: 'Invalid due date format.' });
    }

    const nowMs = Date.now();
    if (dueParsed.getTime() <= nowMs) {
      return res.status(400).json({ error: 'Due date & time must be in the future.' });
    }

    // Duration policy enforcement (default 24h / 1 day for staff; multi-day allowed for Admin or Instructor per Settings)
    const maxDays = Number(settings.max_loan_days_staff) || 1;
    const isAdmin = req.user.role === 'admin';
    const isInstructor = student.borrower_type === 'instructor';
    const canMultiDay = (isAdmin && settings.allow_admin_multiday) || (isInstructor && settings.allow_instructor_multiday);
    const maxAllowedMs = (maxDays * 24 + 1) * 3600 * 1000; // +1h grace buffer for picker rounding

    if (!canMultiDay && (dueParsed.getTime() - nowMs) > maxAllowedMs) {
      return res.status(400).json({
        error: `Maximum borrowing duration is ${maxDays} day(s). Ask an Administrator for multi-day borrowing.`,
      });
    }

    const purpose = (borrow_purpose || 'Chorale Use').trim();
    const custodian = req.user.full_name || req.user.username || 'Custodian';
    const borrowedAt = new Date().toISOString();
    const formattedDueDate = dueParsed.toISOString();

    let loanId = null;
    const checkoutTransaction = db.transaction(() => {
      const loanResult = db.prepare(`
        INSERT INTO loans (student_id, custodian_name, borrow_purpose, borrowed_at, due_date, status)
        VALUES (?, ?, ?, ?, ?, 'active')
      `).run(student.id, custodian, purpose, borrowedAt, formattedDueDate);
      loanId = loanResult.lastInsertRowid;

      const insertItem = db.prepare(`
        INSERT INTO loan_items (loan_id, instrument_id, asset_tag, instrument_name, category)
        VALUES (?, ?, ?, ?, ?)
      `);
      const updateInstrumentStatus = db.prepare(`
        UPDATE instruments SET status = 'borrowed' WHERE id = ?
      `);

      for (const inst of instrumentsToBorrow) {
        insertItem.run(loanId, inst.id, inst.asset_tag, inst.name, inst.category);
        updateInstrumentStatus.run(inst.id);
      }
    });

    checkoutTransaction();

    const createdLoan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
    const createdItems = db.prepare('SELECT * FROM loan_items WHERE loan_id = ?').all(loanId);
    db.logActivity(req.user, 'checkout', 'loan', loanId, `${student.full_name} (${student.student_number}) borrowed ${createdItems.map(i => i.asset_tag).join(', ')}`);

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

// ── POST /api/loans/return ────────────────────────────────────
router.post('/return', requireAuth, (req, res) => {
  try {
    const { loan_item_id, instrument_id, asset_tag, return_condition, remarks } = req.body || {};

    const condition = (return_condition || 'good').trim().toLowerCase();
    const itemRemarks = (remarks || '').trim();

    if (!['good', 'damaged', 'missing'].includes(condition)) {
      return res.status(400).json({ error: 'Condition must be "good", "damaged", or "missing".' });
    }

    let loanItem = null;
    if (loan_item_id) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status, l.student_id
        FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE li.id = ? AND li.returned_at IS NULL AND l.status = 'active'
      `).get(loan_item_id);
    } else if (instrument_id) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status, l.student_id
        FROM loan_items li
        JOIN loans l ON li.loan_id = l.id
        WHERE li.instrument_id = ? AND li.returned_at IS NULL AND l.status = 'active'
        LIMIT 1
      `).get(instrument_id);
    } else if (asset_tag) {
      loanItem = db.prepare(`
        SELECT li.*, l.status AS loan_status, l.student_id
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

    const returnTransaction = db.transaction(() => {
      db.prepare(`
        UPDATE loan_items
        SET returned_at = ?, return_condition = ?, remarks = ?
        WHERE id = ?
      `).run(returnTimestamp, condition, itemRemarks, loanItem.id);

      let newInstStatus = 'available';
      let newInstCondition = 'good';
      if (condition === 'damaged') {
        newInstStatus = 'maintenance';
        newInstCondition = 'damaged';
      } else if (condition === 'missing') {
        newInstStatus = 'missing';
        newInstCondition = 'fair';
      }

      if (condition === 'damaged' && itemRemarks) {
        const curInst = db.prepare('SELECT notes FROM instruments WHERE id = ?').get(loanItem.instrument_id);
        const noteLine = `[Damaged Return ${returnTimestamp.slice(0, 10)}]: ${itemRemarks}`;
        const merged = curInst && curInst.notes ? `${curInst.notes}\n${noteLine}` : noteLine;
        db.prepare(`
          UPDATE instruments SET status = ?, condition = ?, notes = ? WHERE id = ?
        `).run(newInstStatus, newInstCondition, merged, loanItem.instrument_id);
      } else {
        db.prepare(`
          UPDATE instruments SET status = ?, condition = ? WHERE id = ?
        `).run(newInstStatus, newInstCondition, loanItem.instrument_id);
      }

      const unreturnedCount = db.prepare(`
        SELECT COUNT(*) AS count FROM loan_items WHERE loan_id = ? AND returned_at IS NULL
      `).get(loanItem.loan_id).count;

      if (unreturnedCount === 0) {
        db.prepare(`
          UPDATE loans SET status = 'returned', returned_at = ? WHERE id = ?
        `).run(returnTimestamp, loanItem.loan_id);
        isLoanFullyReturned = true;
      }
    });

    returnTransaction();

    const updatedLoan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanItem.loan_id);
    const updatedItem = db.prepare('SELECT * FROM loan_items WHERE id = ?').get(loanItem.id);
    const updatedInstrument = db.prepare('SELECT * FROM instruments WHERE id = ?').get(loanItem.instrument_id);
    const borrower = db.prepare('SELECT student_number, full_name, department_or_org, contact_number, borrower_type FROM students WHERE id = ?').get(loanItem.student_id);

    db.logActivity(req.user, 'return', 'loan', loanItem.loan_id, `Returned ${loanItem.asset_tag} (${condition})`);

    return res.json({
      success: true,
      message: `Return recorded successfully for ${loanItem.asset_tag} (${condition}).`,
      is_loan_fully_returned: isLoanFullyReturned,
      returned_item: updatedItem,
      updated_instrument: updatedInstrument,
      loan: {
        ...updatedLoan,
        student: borrower,
      },
      custodian_name: req.user.full_name || req.user.username,
    });
  } catch (err) {
    console.error('Return error:', err);
    return res.status(500).json({ error: err.message || 'Failed to complete return transaction.' });
  }
});

// ── PUT /api/loans/:id/followup (Log Overdue Follow-Up Note) ──
router.put('/:id/followup', requireAuth, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(id);
    if (!loan) {
      return res.status(404).json({ error: 'Loan not found.' });
    }

    const note = String((req.body && req.body.followup_note) || '').trim();
    if (!note) {
      return res.status(400).json({ error: 'Follow-up note cannot be empty.' });
    }

    const timestamp = new Date().toISOString();
    const stampedNote = `${note} — (${req.user.full_name || req.user.username})`;
    db.prepare(`
      UPDATE loans SET followup_note = ?, followup_at = ? WHERE id = ?
    `).run(stampedNote, timestamp, id);

    db.logActivity(req.user, 'loan_followup', 'loan', id, stampedNote);

    const updated = db.prepare('SELECT * FROM loans WHERE id = ?').get(id);
    return res.json({
      success: true,
      message: 'Follow-up note saved.',
      loan: updated,
    });
  } catch (err) {
    console.error('Follow-up error:', err);
    return res.status(500).json({ error: 'Failed to save follow-up note.' });
  }
});

module.exports = router;
