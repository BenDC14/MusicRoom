const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Ensure database directory exists
const dbDir = path.join(__dirname);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// Database file path: database/inventory.db
const dbPath = path.join(dbDir, 'inventory.db');
const db = new Database(dbPath);

// Enable WAL mode for better concurrency and performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── Database Schema Creation ─────────────────────────────────
function initializeSchema() {
  db.exec(`
    -- Users Table (RBAC: admin, staff)
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Students Table
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_number TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      department_or_org TEXT,
      contact_number TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Instruments Table
    CREATE TABLE IF NOT EXISTS instruments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_tag TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      serial_number TEXT,
      condition TEXT DEFAULT 'good' CHECK (condition IN ('good', 'fair', 'damaged')),
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'borrowed', 'maintenance', 'missing')),
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Loans Table
    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      custodian_name TEXT NOT NULL DEFAULT 'Admin',
      borrow_purpose TEXT NOT NULL DEFAULT 'General Use',
      borrowed_at TEXT NOT NULL DEFAULT (datetime('now')),
      due_date TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'returned', 'overdue')),
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON UPDATE CASCADE
    );

    -- Loan Items Table (One loan can have multiple instrument items)
    CREATE TABLE IF NOT EXISTS loan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      instrument_id INTEGER NOT NULL,
      asset_tag TEXT NOT NULL,
      instrument_name TEXT NOT NULL,
      category TEXT,
      returned_at TEXT,
      return_condition TEXT CHECK (return_condition IN ('good', 'damaged', 'missing') OR return_condition IS NULL),
      remarks TEXT DEFAULT '',
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id) ON UPDATE CASCADE
    );

    -- QR Code Optical Scan Audit Logs Table
    CREATE TABLE IF NOT EXISTS scan_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scanned_payload TEXT NOT NULL,
      scan_type TEXT CHECK(scan_type IN ('student_badge', 'instrument_tag', 'unknown')) DEFAULT 'unknown',
      scanned_by_user_id INTEGER,
      action_context TEXT CHECK(action_context IN ('checkout', 'return', 'inventory', 'general')) DEFAULT 'general',
      scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (scanned_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    -- Indexes for common queries
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_students_number ON students(student_number);
    CREATE INDEX IF NOT EXISTS idx_instruments_tag ON instruments(asset_tag);
    CREATE INDEX IF NOT EXISTS idx_instruments_status ON instruments(status);
    CREATE INDEX IF NOT EXISTS idx_loans_student ON loans(student_id);
    CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
    CREATE INDEX IF NOT EXISTS idx_loan_items_loan ON loan_items(loan_id);
    CREATE INDEX IF NOT EXISTS idx_loan_items_instrument ON loan_items(instrument_id);
    CREATE INDEX IF NOT EXISTS idx_scan_logs_payload ON scan_logs(scanned_payload);
    CREATE INDEX IF NOT EXISTS idx_scan_logs_timestamp ON scan_logs(scanned_at);
  `);
}

// ── Default Datasets for Seeding ──────────────────────────────
const DEFAULT_USERS = [
  { id: 1, username: 'admin', password: 'admin123', full_name: 'System Administrator', role: 'admin' },
  { id: 2, username: 'staff', password: 'staff123', full_name: 'Lab Custodian',        role: 'staff' },
];

const DEFAULT_STUDENTS = [
  { id: 1, student_number: '2024-0001', full_name: 'Maria Santos',    department_or_org: 'University Chorale', contact_number: '09171234001', status: 'active',    created_at: '2024-01-10 08:00:00' },
  { id: 2, student_number: '2024-0002', full_name: 'Juan Dela Cruz',  department_or_org: 'BSIT',               contact_number: '09281234002', status: 'active',    created_at: '2024-01-11 09:30:00' },
  { id: 3, student_number: '2024-0003', full_name: 'Ana Reyes',       department_or_org: 'University Chorale', contact_number: '09391234003', status: 'active',    created_at: '2024-01-12 10:15:00' },
  { id: 4, student_number: '2024-0004', full_name: 'Carlo Mendoza',   department_or_org: 'Music Club',         contact_number: '09471234004', status: 'suspended', created_at: '2024-01-13 14:00:00' },
  { id: 5, student_number: '2024-0005', full_name: 'Liza Garcia',     department_or_org: 'BSED',               contact_number: '09561234005', status: 'active',    created_at: '2024-01-14 11:20:00' },
  { id: 6, student_number: '2024-0006', full_name: 'Rico Fernandez',  department_or_org: 'BSCS',               contact_number: '09671234006', status: 'active',    created_at: '2024-02-01 13:45:00' },
  { id: 7, student_number: '2024-0007', full_name: 'Sofia Bautista',  department_or_org: 'University Chorale', contact_number: '09781234007', status: 'active',    created_at: '2024-02-05 16:10:00' },
];

const DEFAULT_INSTRUMENTS = [
  { id: 1,  asset_tag: 'FLUTE-001',    name: 'Yamaha Standard Flute',          category: 'Woodwind',   serial_number: 'YFL-222-001', condition: 'good',    status: 'borrowed',     notes: '' },
  { id: 2,  asset_tag: 'FLUTE-002',    name: 'Yamaha Standard Flute',          category: 'Woodwind',   serial_number: 'YFL-222-002', condition: 'good',    status: 'available',    notes: '' },
  { id: 3,  asset_tag: 'FLUTE-003',    name: 'Yamaha Standard Flute',          category: 'Woodwind',   serial_number: 'YFL-222-003', condition: 'fair',    status: 'available',    notes: 'Key pad slightly worn' },
  { id: 4,  asset_tag: 'VIOLIN-001',   name: 'Stentor Student Violin 4/4',     category: 'Strings',    serial_number: 'STN-1018-01', condition: 'good',    status: 'borrowed',     notes: '' },
  { id: 5,  asset_tag: 'VIOLIN-002',   name: 'Stentor Student Violin 4/4',     category: 'Strings',    serial_number: 'STN-1018-02', condition: 'good',    status: 'available',    notes: '' },
  { id: 6,  asset_tag: 'VIOLIN-003',   name: 'Stentor Student Violin 3/4',     category: 'Strings',    serial_number: 'STN-1018-03', condition: 'fair',    status: 'maintenance',  notes: 'Bow needs rehairing' },
  { id: 7,  asset_tag: 'TRUMPET-001',  name: 'Jupiter Standard Trumpet',       category: 'Brass',      serial_number: 'JTR-700-01',  condition: 'good',    status: 'available',    notes: '' },
  { id: 8,  asset_tag: 'TRUMPET-002',  name: 'Jupiter Standard Trumpet',       category: 'Brass',      serial_number: 'JTR-700-02',  condition: 'good',    status: 'available',    notes: '' },
  { id: 9,  asset_tag: 'CLARINET-001', name: 'Buffet Crampon B12 Clarinet',    category: 'Woodwind',   serial_number: 'BC-B12-001',  condition: 'good',    status: 'available',    notes: '' },
  { id: 10, asset_tag: 'CLARINET-002', name: 'Buffet Crampon B12 Clarinet',    category: 'Woodwind',   serial_number: 'BC-B12-002',  condition: 'fair',    status: 'available',    notes: '' },
  { id: 11, asset_tag: 'DRUM-001',     name: 'Pearl Export Snare Drum 14"',    category: 'Percussion', serial_number: 'PRL-EXP-01',  condition: 'good',    status: 'available',    notes: '' },
  { id: 12, asset_tag: 'DRUM-002',     name: 'Pearl Export Bass Drum 22"',     category: 'Percussion', serial_number: 'PRL-EXP-02',  condition: 'good',    status: 'available',    notes: '' },
  { id: 13, asset_tag: 'KEYBOARD-001', name: 'Casio CT-S300 Keyboard',         category: 'Keyboard',   serial_number: 'CAS-CTS-001', condition: 'good',    status: 'borrowed',     notes: '' },
  { id: 14, asset_tag: 'SAXOPHONE-001',name: 'Yamaha Alto Saxophone',           category: 'Woodwind',   serial_number: 'YAS-26-001',  condition: 'good',    status: 'available',    notes: '' },
  { id: 15, asset_tag: 'GUITAR-001',   name: 'Yamaha F310 Acoustic Guitar',    category: 'Strings',    serial_number: 'YGT-F310-01', condition: 'good',    status: 'available',    notes: '' },
  { id: 16, asset_tag: 'GUITAR-002',   name: 'Yamaha F310 Acoustic Guitar',    category: 'Strings',    serial_number: 'YGT-F310-02', condition: 'fair',    status: 'missing',      notes: '' },
];

const DEFAULT_LOANS = [
  {
    id: 1,
    student_id: 1,
    custodian_name: 'Admin',
    borrow_purpose: 'Chorale Rehearsal',
    borrowed_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    due_date: new Date(Date.now() - 60 * 60 * 1000).toISOString(), // 1 hour ago = OVERDUE
    status: 'active',
    items: [
      { instrument_id: 1,  asset_tag: 'FLUTE-001',    instrument_name: 'Yamaha Standard Flute',        category: 'Woodwind' },
      { instrument_id: 4,  asset_tag: 'VIOLIN-001',   instrument_name: 'Stentor Student Violin 4/4',   category: 'Strings' },
    ],
  },
  {
    id: 2,
    student_id: 3,
    custodian_name: 'Admin',
    borrow_purpose: 'Music Practice',
    borrowed_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    due_date: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(), // 5 hrs from now
    status: 'active',
    items: [
      { instrument_id: 13, asset_tag: 'KEYBOARD-001', instrument_name: 'Casio CT-S300 Keyboard',       category: 'Keyboard' },
    ],
  },
];

// ── Self-seeding logic ────────────────────────────────────────
function seedIfEmpty() {
  const seedTransaction = db.transaction(() => {
    // 1. Seed users if empty
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    if (userCount === 0) {
      console.log('Seeding default users...');
      const insertUser = db.prepare(`
        INSERT INTO users (id, username, password, full_name, role)
        VALUES (@id, @username, @password, @full_name, @role)
      `);
      for (const user of DEFAULT_USERS) {
        insertUser.run(user);
      }
      console.log(`Seeded ${DEFAULT_USERS.length} users.`);
    }

    // 2. Seed students if empty
    const studentCount = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
    if (studentCount === 0) {
      console.log('Seeding default students...');
      const insertStudent = db.prepare(`
        INSERT INTO students (id, student_number, full_name, department_or_org, contact_number, status, created_at)
        VALUES (@id, @student_number, @full_name, @department_or_org, @contact_number, @status, @created_at)
      `);
      for (const student of DEFAULT_STUDENTS) {
        insertStudent.run(student);
      }
      console.log(`Seeded ${DEFAULT_STUDENTS.length} students.`);
    }

    // 3. Seed instruments if empty
    const instrumentCount = db.prepare('SELECT COUNT(*) AS count FROM instruments').get().count;
    if (instrumentCount === 0) {
      console.log('Seeding default instruments...');
      const insertInstrument = db.prepare(`
        INSERT INTO instruments (id, asset_tag, name, category, serial_number, condition, status, notes)
        VALUES (@id, @asset_tag, @name, @category, @serial_number, @condition, @status, @notes)
      `);
      for (const inst of DEFAULT_INSTRUMENTS) {
        insertInstrument.run(inst);
      }
      console.log(`Seeded ${DEFAULT_INSTRUMENTS.length} instruments.`);
    }

    // 4. Seed loans and loan_items if loans table is empty
    const loanCount = db.prepare('SELECT COUNT(*) AS count FROM loans').get().count;
    if (loanCount === 0) {
      console.log('Seeding default loans and loan items...');
      const insertLoan = db.prepare(`
        INSERT INTO loans (id, student_id, custodian_name, borrow_purpose, borrowed_at, due_date, status)
        VALUES (@id, @student_id, @custodian_name, @borrow_purpose, @borrowed_at, @due_date, @status)
      `);
      const insertLoanItem = db.prepare(`
        INSERT INTO loan_items (loan_id, instrument_id, asset_tag, instrument_name, category)
        VALUES (@loan_id, @instrument_id, @asset_tag, @instrument_name, @category)
      `);

      for (const loan of DEFAULT_LOANS) {
        insertLoan.run({
          id: loan.id,
          student_id: loan.student_id,
          custodian_name: loan.custodian_name,
          borrow_purpose: loan.borrow_purpose,
          borrowed_at: loan.borrowed_at,
          due_date: loan.due_date,
          status: loan.status,
        });

        for (const item of loan.items) {
          insertLoanItem.run({
            loan_id: loan.id,
            instrument_id: item.instrument_id,
            asset_tag: item.asset_tag,
            instrument_name: item.instrument_name,
            category: item.category,
          });
        }
      }
      console.log(`Seeded ${DEFAULT_LOANS.length} loans.`);
    }
  });

  seedTransaction();
}

// Initialize tables and perform self-seeding
initializeSchema();
seedIfEmpty();

module.exports = db;
