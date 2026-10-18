-- Enable foreign key support in SQLite
PRAGMA foreign_keys = ON;

-- 1. Custodian and Administrative Staff
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT CHECK(role IN ('admin', 'custodian')) DEFAULT 'custodian',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Student Borrowers Directory
CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_number TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    department_or_org TEXT,
    contact_number TEXT,
    status TEXT CHECK(status IN ('active', 'suspended')) DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. Individual Physical Musical Instruments
CREATE TABLE IF NOT EXISTS instruments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_tag TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    serial_number TEXT,
    condition TEXT CHECK(condition IN ('good', 'fair', 'damaged')) DEFAULT 'good',
    status TEXT CHECK(status IN ('available', 'borrowed', 'maintenance', 'missing')) DEFAULT 'available',
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Master Loan Transaction
CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    custodian_id INTEGER NOT NULL,
    borrow_purpose TEXT,
    borrowed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    due_date DATETIME NOT NULL,
    status TEXT CHECK(status IN ('active', 'returned', 'overdue')) DEFAULT 'active',
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    FOREIGN KEY (custodian_id) REFERENCES users(id) ON DELETE RESTRICT
);

-- 5. Individual Items Borrowed per Loan
CREATE TABLE IF NOT EXISTS loan_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL,
    instrument_id INTEGER NOT NULL,
    returned_at DATETIME,
    return_condition TEXT CHECK(return_condition IN ('good', 'damaged', 'missing')),
    remarks TEXT,
    FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
    FOREIGN KEY (instrument_id) REFERENCES instruments(id) ON DELETE RESTRICT
);

-- 6. QR Code Optical Scan Audit Logs
CREATE TABLE IF NOT EXISTS scan_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scanned_payload TEXT NOT NULL,
    scan_type TEXT CHECK(scan_type IN ('student_badge', 'instrument_tag', 'unknown')) DEFAULT 'unknown',
    scanned_by_user_id INTEGER,
    action_context TEXT CHECK(action_context IN ('checkout', 'return', 'inventory', 'general')) DEFAULT 'general',
    scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (scanned_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_students_number ON students(student_number);
CREATE INDEX IF NOT EXISTS idx_instruments_tag ON instruments(asset_tag);
CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
CREATE INDEX IF NOT EXISTS idx_loan_items_status ON loan_items(loan_id, returned_at);
CREATE INDEX IF NOT EXISTS idx_scan_logs_payload ON scan_logs(scanned_payload);
CREATE INDEX IF NOT EXISTS idx_scan_logs_timestamp ON scan_logs(scanned_at);
