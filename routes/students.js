const express = require('express');
const router = express.Router();
const db = require('../database/db');

// Helper to check if a due date has passed
function isOverdueDate(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr) < new Date();
}

// ── GET /api/students ───────────────────────────────────────────
// List all students with optional search filter and status filter
router.get('/', (req, res) => {
  try {
    const { search, status } = req.query;
    let query = 'SELECT * FROM students WHERE 1=1';
    const params = [];

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }

    if (search && search.trim()) {
      query += ' AND (LOWER(full_name) LIKE ? OR LOWER(student_number) LIKE ? OR LOWER(department_or_org) LIKE ?)';
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term);
    }

    query += ' ORDER BY full_name ASC';
    const students = db.prepare(query).all(...params);

    return res.json({
      success: true,
      count: students.length,
      students,
    });
  } catch (err) {
    console.error('Get students error:', err);
    return res.status(500).json({ error: 'Failed to retrieve students.' });
  }
});

// ── GET /api/students/:student_number ───────────────────────────
// Lookup student profile and check active loans/overdues by scanned QR
router.get('/:student_number', (req, res) => {
  try {
    const studentNumber = (req.params.student_number || '').trim().toUpperCase();

    const student = db.prepare(`
      SELECT * FROM students 
      WHERE UPPER(TRIM(student_number)) = ?
    `).get(studentNumber);

    if (!student) {
      return res.status(404).json({
        found: false,
        error: `Student with ID "${studentNumber}" not found.`,
      });
    }

    // Lookup any active loans for this student
    const activeLoans = db.prepare(`
      SELECT * FROM loans 
      WHERE student_id = ? AND status = 'active'
      ORDER BY due_date ASC
    `).all(student.id);

    // Fetch line items for each loan and detect overdue items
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
    const canBorrow = !isSuspended && overdueCount === 0;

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
        ? 'Student is suspended and cannot borrow instruments.' 
        : overdueCount > 0 
          ? `Student has ${overdueCount} overdue loan(s).` 
          : null,
    });
  } catch (err) {
    console.error('Student lookup error:', err);
    return res.status(500).json({ error: 'Failed to perform student lookup.' });
  }
});

// ── POST /api/students ──────────────────────────────────────────
// Quick-add individual student
router.post('/', (req, res) => {
  try {
    const { student_number, full_name, department_or_org, contact_number, status } = req.body;

    const sNum = (student_number || '').trim().toUpperCase();
    const fname = (full_name || '').trim();
    const dept = (department_or_org || '').trim();
    const contact = (contact_number || '').trim();
    const stat = (status || 'active').trim().toLowerCase();

    if (!sNum || !fname) {
      return res.status(400).json({ error: 'Student number and full name are required.' });
    }

    if (!['active', 'suspended'].includes(stat)) {
      return res.status(400).json({ error: 'Status must be "active" or "suspended".' });
    }

    const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(sNum);
    if (existing) {
      return res.status(409).json({ error: `Student number "${sNum}" already exists.` });
    }

    const insert = db.prepare(`
      INSERT INTO students (student_number, full_name, department_or_org, contact_number, status)
      VALUES (?, ?, ?, ?, ?)
    `);
    const info = insert.run(sNum, fname, dept, contact, stat);

    const student = db.prepare('SELECT * FROM students WHERE id = ?').get(info.lastInsertRowid);

    return res.status(201).json({
      success: true,
      message: `Student "${fname}" registered successfully.`,
      student,
    });
  } catch (err) {
    console.error('Add student error:', err);
    return res.status(500).json({ error: err.message || 'Failed to register student.' });
  }
});

// ── Robust CSV line parser supporting quoted fields ─────────────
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

// ── POST /api/students/import-csv ───────────────────────────────
// Parse uploaded CSV roster data and batch-insert into SQLite
router.post('/import-csv', (req, res) => {
  try {
    let rawContent = '';

    // Handle JSON payload with csvText or raw string body
    if (typeof req.body === 'string') {
      rawContent = req.body;
    } else if (req.body && req.body.csvText) {
      rawContent = req.body.csvText;
    } else if (req.body && Array.isArray(req.body.students)) {
      // If client pre-parsed an array of student objects
      const studentsToInsert = req.body.students;
      let inserted = 0;
      let skipped = 0;
      const errors = [];

      const insertStmt = db.prepare(`
        INSERT INTO students (student_number, full_name, department_or_org, contact_number, status)
        VALUES (?, ?, ?, ?, 'active')
      `);

      const batchTx = db.transaction(() => {
        for (let i = 0; i < studentsToInsert.length; i++) {
          const st = studentsToInsert[i];
          const sNum = (st.student_number || '').trim().toUpperCase();
          const fname = (st.full_name || '').trim();
          if (!sNum || !fname) {
            skipped++;
            errors.push(`Row ${i + 1}: Missing student number or full name.`);
            continue;
          }

          const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(sNum);
          if (existing) {
            skipped++;
            errors.push(`Row ${i + 1} (${sNum}): Already registered in database.`);
            continue;
          }

          insertStmt.run(sNum, fname, (st.department_or_org || '').trim(), (st.contact_number || '').trim());
          inserted++;
        }
      });

      batchTx();

      return res.json({
        success: true,
        inserted,
        skipped,
        total_processed: studentsToInsert.length,
        errors,
      });
    }

    if (!rawContent || !rawContent.trim()) {
      return res.status(400).json({ error: 'No CSV content provided. Provide csvText or raw CSV string.' });
    }

    const lines = rawContent.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) {
      return res.status(400).json({ error: 'CSV file is empty.' });
    }

    const firstRow = parseCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[\s_-]+/g, ''));
    let startIndex = 0;
    let colMap = { student_number: 0, full_name: 1, department_or_org: 2, contact_number: 3 };

    const hasHeader = firstRow.some(c => c.includes('student') || c.includes('name') || c.includes('dept') || c.includes('org') || c.includes('contact'));
    if (hasHeader) {
      startIndex = 1;
      firstRow.forEach((col, idx) => {
        if (col.includes('contact') || col.includes('phone') || col.includes('mobile')) colMap.contact_number = idx;
        else if (col.includes('dept') || col.includes('org') || col.includes('course')) colMap.department_or_org = idx;
        else if (col.includes('name')) colMap.full_name = idx;
        else if (col.includes('student') || col.includes('number') || col.includes('id')) colMap.student_number = idx;
      });
    }

    let inserted = 0;
    let skipped = 0;
    const errors = [];

    const insertStmt = db.prepare(`
      INSERT INTO students (student_number, full_name, department_or_org, contact_number, status)
      VALUES (?, ?, ?, ?, 'active')
    `);

    const batchTx = db.transaction(() => {
      for (let i = startIndex; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        if (!cols.length || (cols.length === 1 && !cols[0])) continue;

        const student_number = (cols[colMap.student_number] || '').trim().toUpperCase();
        const full_name      = (cols[colMap.full_name] || '').trim();
        const department_or_org = (cols[colMap.department_or_org] || '').trim();
        const contact_number = (cols[colMap.contact_number] || '').trim();

        if (!student_number || !full_name) {
          skipped++;
          errors.push(`Line ${i + 1}: Skipped (student_number and full_name are required).`);
          continue;
        }

        const existing = db.prepare('SELECT id FROM students WHERE UPPER(TRIM(student_number)) = ?').get(student_number);
        if (existing) {
          skipped++;
          errors.push(`Line ${i + 1} (${student_number}): Already exists in database.`);
          continue;
        }

        try {
          insertStmt.run(student_number, full_name, department_or_org, contact_number);
          inserted++;
        } catch (insertErr) {
          skipped++;
          errors.push(`Line ${i + 1} (${student_number}): ${insertErr.message}`);
        }
      }
    });

    batchTx();

    return res.json({
      success: true,
      inserted,
      skipped,
      total_processed: lines.length - startIndex,
      errors,
    });
  } catch (err) {
    console.error('CSV import error:', err);
    return res.status(500).json({ error: err.message || 'Failed to process CSV import.' });
  }
});

// ── PUT /api/students/:id ───────────────────────────────────────
// Update student profile or toggle active/suspended status
router.put('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const { full_name, department_or_org, contact_number, status } = req.body;

    const newName = full_name !== undefined ? full_name.trim() : existing.full_name;
    const newDept = department_or_org !== undefined ? department_or_org.trim() : existing.department_or_org;
    const newContact = contact_number !== undefined ? contact_number.trim() : existing.contact_number;
    const newStatus = status !== undefined ? status.trim().toLowerCase() : existing.status;

    if (!['active', 'suspended'].includes(newStatus)) {
      return res.status(400).json({ error: 'Status must be "active" or "suspended".' });
    }

    db.prepare(`
      UPDATE students 
      SET full_name = ?, department_or_org = ?, contact_number = ?, status = ?
      WHERE id = ?
    `).run(newName, newDept, newContact, newStatus, id);

    const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    return res.json({
      success: true,
      message: 'Student updated successfully.',
      student: updated,
    });
  } catch (err) {
    console.error('Update student error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update student.' });
  }
});

// ── DELETE /api/students/:id ────────────────────────────────────
// Delete student (guarded against students with active loans)
router.delete('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const activeLoans = db.prepare("SELECT COUNT(*) AS count FROM loans WHERE student_id = ? AND status = 'active'").get(id).count;
    if (activeLoans > 0) {
      return res.status(400).json({ error: `Cannot delete student with ${activeLoans} active loan(s).` });
    }

    const totalLoans = db.prepare('SELECT COUNT(*) AS count FROM loans WHERE student_id = ?').get(id).count;
    if (totalLoans > 0) {
      return res.status(400).json({ error: 'Cannot delete student who has existing loan history records. Suspend the student instead.' });
    }

    db.prepare('DELETE FROM students WHERE id = ?').run(id);

    return res.json({
      success: true,
      message: `Student "${existing.full_name}" deleted successfully.`,
    });
  } catch (err) {
    console.error('Delete student error:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete student.' });
  }
});

module.exports = router;
