-- Expense claims. Employees are opaque EMPLOYEE_ codes; receipts are referenced, never uploaded here.

CREATE TABLE IF NOT EXISTS cost_centres (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  currency CHAR(3) NOT NULL,
  policy JSON NOT NULL,
  next_claim_no INT UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fx_reference (
  base_currency CHAR(3) NOT NULL,
  currency CHAR(3) NOT NULL,
  rate VARCHAR(20) NOT NULL,
  PRIMARY KEY (base_currency, currency)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS advances (
  id CHAR(36) NOT NULL PRIMARY KEY,
  cost_centre VARCHAR(32) NOT NULL,
  employee_code VARCHAR(32) NOT NULL,
  amount BIGINT NOT NULL,
  purpose VARCHAR(160) NOT NULL,
  status ENUM('ISSUED','SETTLED') NOT NULL DEFAULT 'ISSUED',
  issued_by VARCHAR(64) NOT NULL,
  KEY idx_adv_employee (employee_code, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS claims (
  id CHAR(36) NOT NULL PRIMARY KEY,
  cost_centre VARCHAR(32) NOT NULL,
  claim_no INT UNSIGNED NOT NULL,
  employee_code VARCHAR(32) NOT NULL,
  purpose VARCHAR(160) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  advance_id CHAR(36) NULL,
  claimed BIGINT NOT NULL,
  allowed BIGINT NOT NULL,
  status ENUM('SUBMITTED','APPROVED','REJECTED','PAID') NOT NULL DEFAULT 'SUBMITTED',
  approver VARCHAR(64) NULL,
  decision_note VARCHAR(255) NULL,
  reimbursed BIGINT NULL,
  employee_owes BIGINT NULL,
  paid_ref VARCHAR(60) NULL,
  UNIQUE KEY uq_claim_no (cost_centre, claim_no),
  CONSTRAINT fk_claim_cc FOREIGN KEY (cost_centre) REFERENCES cost_centres (code),
  CONSTRAINT fk_claim_adv FOREIGN KEY (advance_id) REFERENCES advances (id),
  CONSTRAINT chk_claim_dates CHECK (end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS claim_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  claim_id CHAR(36) NOT NULL,
  category ENUM('MEALS','LODGING','TRANSPORT','MILEAGE','PER_DIEM','OTHER') NOT NULL,
  line_date DATE NOT NULL,
  currency CHAR(3) NOT NULL,
  amount BIGINT NOT NULL,
  fx_rate VARCHAR(20) NOT NULL,
  tier ENUM('A','B') NOT NULL,
  meals_provided TINYINT NOT NULL,
  receipt_ref VARCHAR(40) NULL,
  justification VARCHAR(300) NOT NULL,
  base_amount BIGINT NOT NULL,
  allowed BIGINT NOT NULL,
  violations JSON NOT NULL,
  UNIQUE KEY uq_receipt (receipt_ref),
  CONSTRAINT fk_line_claim FOREIGN KEY (claim_id) REFERENCES claims (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
