const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

function isOverdueDate(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr) < new Date();
}

const VALID_BORROWER_TYPES = ['student', 'instructor', 'staff'];

function normalizeBorrowerType(raw) {
  const v = String(raw || 'student').trim().toLowerCase();
  if (['instructor', 'faculty', 'teacher', 'conductor', 'coach'].includes(v)) return 'instructor';
  if (['staff', 'chorale staff', 'custodian', 'officer'].includes(v)) return 'staff';
  return 'student';
}

// ── GET /api/students (and /api/borrowers) ─────────────────────
router.get('/', requireAuth, (req, res) => {
  try {
    const { search, status, type } = req.query;
    let query = 'SELECT * FROM students WHERE 1=1';
    const params = [];

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }

    if (type && VALID_BORROWER_TYPES.includes(type.toLowerCase())) {
      query += ' AND borrower_type = ?';
      params.push(type.toLowerCase());
    }

    if (search && search.trim()) {
      query += ' AND (LOWER(full_name) LIKE ? OR LOWER(student_number) LIKE ? OR LOWER(department_or_org) LIKE ? OR LOWER(contact_number) LIKE ?)';
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term, term);
    }

    query += ' ORDER BY full_name ASC';
    const students = db.prepare(query).all(...params);

    return res.json({
      success: true,
      count: students.length,
      students,
    });
  } catch (err) {
    console.error('Get borrowers error:', err);
    return res.status(500).json({ error: 'Failed to retrieve borrowers.' });
  }
});

// ── GET /api/students/:id/loans (Borrower loan history) ───────
router.get('/:id/loans', requireAuth, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid borrower ID.' });
    }
    const loans = db.prepare(`
      SELECT * FROM loans WHERE student_id = ? ORDER BY borrowed_at DESC, id DESC LIMIT 50
    `).all(id);
    const enriched = loans.map(l => ({
      ...l,
      items: db.prepare('SELECT * FROM loan_items WHERE loan_id = ?').all(l.id),
    }));
    return res.json({ success: true, loans: enriched });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load borrower loan history.' });
  }
});

// ── GET /api/students/:student_number ─────────────────────────
router.get('/:student_number', requireAuth, (req, res) => {
  try {
    const studentNumber = (req.params.student_number || '').trim().toUpperCase();
    const settings = db.getPublicSettings();

    const student = db.prepare(`
      SELECT * FROM students
      WHERE UPPER(TRIM(student_number)) = ?
    `).get(studentNumber);

    if (!student) {
      return res.status(404).json({
        found: false,
        error: `Borrower with ID "${studentNumber}" not found.`,
      });
    }

    const activeLoans = db.prepare(`
      SELECT * FROM loans
      WHERE student_id = ? AND status = 'active'
      ORDER BY due_date ASC
    `).all(student.id);

    const loansWithItems = activeLoans.map(loan => {
      const items = db.prepare(`
        SELECT * FROM loan_items
        WHERE loan_id = ? AND returned_at IS NULL
      `).all(loan.id);

      const overdue = isOverdueDate(loan.due_date);
      const daysOverdue = overdue ? Math.floor((Date.now() - new Date(loan.due_date)) / 86400000) : 0;

      return {
        ...loan,
        is_overdue: overdue,
        days_overdue: daysOverdue,
        items,
      };
    });

    const overdueCount = loansWithItems.filter(l => l.is_overdue).length;
    const isSuspended = student.status === 'suspended';
    const blockOverdue = Boolean(settings.block_overdue_borrowers);
    const canBorrow = !isSuspended && (!blockOverdue || overdueCount === 0);

    return res.json({
      success: true,
      found: true,
      student,
      active_loans: loansWithItems,
      active_loan_count: loansWithItems.length,
      overdue_count: overdueCount,
      is_suspended: isSuspended,
      can_borrow: canBorrow,
      borrow_warning: isSuspended
        ? 'Borrower is suspended and cannot borrow instruments.'
        : overdueCount > 0
          ? `Borrower has ${overdueCount} overdue loan(s).`
          : null,
    });
  } catch (err) {
    console.error('Borrower lookup error:', err);
    return res.status(500).json({ error: 'Failed to perform borrower lookup.' });
  }
});

// ── POST /api/students ────────────────────────────────────────
router.post('/', requireAuth, (req, res) => {
  try {
    const { student_number, full_name, department_or_org, contact_number, status, borrower_type } = req.body || {};

    const sNum = (student_number || '').trim().toUpperCase();
    const fname = (full_name || '').trim();
    const dept = (department_or_org || '').trim();
    const contact = (contact_number || '').trim();
    const stat = (status || 'active').trim().toLowerCase();
    const bType = normalizeBorrowerType(borrower_type);

    if (!sNum || !fname) {
      return res.status(400).json({ error: 'Borrower ID number and full name are required.' });
    }
    if (!['active', 'suspended'].includes(stat)) {
      return res.status(400).json({ error: 'Status must be "active" or "suspended".' });
    }

    const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(sNum);
    if (existing) {
      return res.status(409).json({ error: `Borrower ID "${sNum}" already exists.` });
    }

    const info = db.prepare(`
      INSERT INTO students (student_number, full_name, department_or_org, contact_number, borrower_type, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sNum, fname, dept, contact, bType, stat);

    const student = db.prepare('SELECT * FROM students WHERE id = ?').get(info.lastInsertRowid);
    db.logActivity(req.user, 'create_borrower', 'borrower', sNum, `Registered ${bType}: ${fname}`);

    return res.status(201).json({
      success: true,
      message: `${bType === 'instructor' ? 'Instructor' : 'Borrower'} "${fname}" registered successfully.`,
      student,
    });
  } catch (err) {
    console.error('Add borrower error:', err);
    return res.status(500).json({ error: err.message || 'Failed to register borrower.' });
  }
});

// ── Robust CSV line parser supporting quoted fields ───────────
function parseCsvLine(line) {
  const values = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' || char === "'") {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      values.push(cur.trim().replace(/^["']|["']$/g, ''));
      cur = '';
    } else {
      cur += char;
    }
  }
  values.push(cur.trim().replace(/^["']|["']$/g, ''));
  return values;
}

// ── POST /api/students/import-csv (Admin Only) ────────────────
router.post('/import-csv', requireAdmin, (req, res) => {
  try {
    let rawContent = '';
    if (typeof req.body === 'string') {
      rawContent = req.body;
    } else if (req.body && req.body.csvText) {
      rawContent = req.body.csvText;
    } else if (req.body && Array.isArray(req.body.students)) {
      const studentsToInsert = req.body.students;
      let inserted = 0;
      let skipped = 0;
      const inserted_ids = [];
      const errors = [];

      const insertStmt = db.prepare(`
        INSERT INTO students (student_number, full_name, department_or_org, contact_number, borrower_type, status)
        VALUES (?, ?, ?, ?, ?, 'active')
      `);

      const batchTx = db.transaction(() => {
        for (let i = 0; i < studentsToInsert.length; i++) {
          const st = studentsToInsert[i];
          const sNum = (st.student_number || '').trim().toUpperCase();
          const fname = (st.full_name || '').trim();
          if (!sNum || !fname) {
            skipped++;
            errors.push(`Row ${i + 1}: Missing ID number or full name.`);
            continue;
          }
          const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(sNum);
          if (existing) {
            skipped++;
            errors.push(`Row ${i + 1} (${sNum}): Already registered.`);
            continue;
          }
          const info = insertStmt.run(
            sNum,
            fname,
            (st.department_or_org || '').trim(),
            (st.contact_number || '').trim(),
            normalizeBorrowerType(st.borrower_type)
          );
          inserted++;
          inserted_ids.push(info.lastInsertRowid);
        }
      });

      batchTx();
      db.logActivity(req.user, 'import_csv', 'borrower', 'batch', `Imported ${inserted} borrower(s), skipped ${skipped}`);
      return res.json({ success: true, inserted, skipped, inserted_ids, total_processed: studentsToInsert.length, errors });
    }

    if (!rawContent || !rawContent.trim()) {
      return res.status(400).json({ error: 'No CSV content provided.' });
    }

    const lines = rawContent.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) {
      return res.status(400).json({ error: 'CSV file is empty.' });
    }

    const firstRow = parseCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[\s_-]+/g, ''));
    let startIndex = 0;
    const colMap = { student_number: 0, full_name: 1, department_or_org: 2, contact_number: 3, borrower_type: 4 };

    const hasHeader = firstRow.some(c =>
      c.includes('student') || c.includes('name') || c.includes('dept') || c.includes('org') || c.includes('contact') || c.includes('type') || c.includes('role')
    );
    if (hasHeader) {
      startIndex = 1;
      firstRow.forEach((col, idx) => {
        if (col.includes('contact') || col.includes('phone') || col.includes('mobile')) colMap.contact_number = idx;
        else if (col.includes('type') || col.includes('role') || col.includes('category')) colMap.borrower_type = idx;
        else if (col.includes('dept') || col.includes('org') || col.includes('course') || col.includes('section')) colMap.department_or_org = idx;
        else if (col.includes('name')) colMap.full_name = idx;
        else if (col.includes('student') || col.includes('number') || col.includes('id')) colMap.student_number = idx;
      });
    }

    let inserted = 0;
    let skipped = 0;
    const inserted_ids = [];
    const errors = [];

    const insertStmt = db.prepare(`
      INSERT INTO students (student_number, full_name, department_or_org, contact_number, borrower_type, status)
      VALUES (?, ?, ?, ?, ?, 'active')
    `);

    const batchTx = db.transaction(() => {
      for (let i = startIndex; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        if (!cols.length || (cols.length === 1 && !cols[0])) continue;

        const student_number = (cols[colMap.student_number] || '').trim().toUpperCase();
        const full_name = (cols[colMap.full_name] || '').trim();
        const department_or_org = (cols[colMap.department_or_org] || '').trim();
        const contact_number = (cols[colMap.contact_number] || '').trim();
        const rawType = colMap.borrower_type < cols.length ? cols[colMap.borrower_type] : 'student';
        const borrower_type = normalizeBorrowerType(rawType);

        if (!student_number || !full_name) {
          skipped++;
          errors.push(`Line ${i + 1}: Skipped (ID number and full name are required).`);
          continue;
        }

        const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(student_number);
        if (existing) {
          skipped++;
          errors.push(`Line ${i + 1} (${student_number}): Already exists in database.`);
          continue;
        }

        try {
          const info = insertStmt.run(student_number, full_name, department_or_org, contact_number, borrower_type);
          inserted++;
          inserted_ids.push(info.lastInsertRowid);
        } catch (insertErr) {
          skipped++;
          errors.push(`Line ${i + 1} (${student_number}): ${insertErr.message}`);
        }
      }
    });

    batchTx();
    db.logActivity(req.user, 'import_csv', 'borrower', 'batch', `Imported ${inserted} borrower(s), skipped ${skipped}`);

    return res.json({
      success: true,
      inserted,
      skipped,
      inserted_ids,
      total_processed: lines.length - startIndex,
      errors,
    });
  } catch (err) {
    console.error('CSV import error:', err);
    return res.status(500).json({ error: err.message || 'Failed to process CSV import.' });
  }
});

// ── PUT /api/students/:id (Admin Only) ────────────────────────
router.put('/:id', requireAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Borrower not found.' });
    }

    const { full_name, department_or_org, contact_number, status, borrower_type } = req.body || {};

    const newName = full_name !== undefined ? String(full_name).trim() : existing.full_name;
    const newDept = department_or_org !== undefined ? String(department_or_org).trim() : existing.department_or_org;
    const newContact = contact_number !== undefined ? String(contact_number).trim() : existing.contact_number;
    const newStatus = status !== undefined ? String(status).trim().toLowerCase() : existing.status;
    const newType = borrower_type !== undefined ? normalizeBorrowerType(borrower_type) : existing.borrower_type;

    if (!newName) {
      return res.status(400).json({ error: 'Full name cannot be empty.' });
    }
    if (!['active', 'suspended'].includes(newStatus)) {
      return res.status(400).json({ error: 'Status must be "active" or "suspended".' });
    }

    db.prepare(`
      UPDATE students
      SET full_name = ?, department_or_org = ?, contact_number = ?, borrower_type = ?, status = ?
      WHERE id = ?
    `).run(newName, newDept, newContact, newType, newStatus, id);

    const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    db.logActivity(req.user, 'update_borrower', 'borrower', existing.student_number, `Updated ${newName} (${newType}, ${newStatus})`);

    return res.json({
      success: true,
      message: 'Borrower updated successfully.',
      student: updated,
    });
  } catch (err) {
    console.error('Update borrower error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update borrower.' });
  }
});

// ── DELETE /api/students/:id (Admin Only) ─────────────────────
router.delete('/:id', requireAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Borrower not found.' });
    }

    const activeLoans = db.prepare("SELECT COUNT(*) AS count FROM loans WHERE student_id = ? AND status = 'active'").get(id).count;
    if (activeLoans > 0) {
      return res.status(400).json({ error: `Cannot delete borrower with ${activeLoans} active loan(s).` });
    }

    const totalLoans = db.prepare('SELECT COUNT(*) AS count FROM loans WHERE student_id = ?').get(id).count;
    if (totalLoans > 0) {
      return res.status(400).json({ error: 'Cannot delete borrower who has existing loan history records. Suspend the borrower instead.' });
    }

    db.prepare('DELETE FROM students WHERE id = ?').run(id);
    db.logActivity(req.user, 'delete_borrower', 'borrower', existing.student_number, `Deleted ${existing.full_name}`);

    return res.json({
      success: true,
      message: `Borrower "${existing.full_name}" deleted successfully.`,
    });
  } catch (err) {
    console.error('Delete borrower error:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete borrower.' });
  }
});

module.exports = router;
