CREATE DATABASE IF NOT EXISTS parsu_appointment_queue;
USE parsu_appointment_queue;

CREATE TABLE IF NOT EXISTS offices (
  office_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  office_code VARCHAR(10) NOT NULL UNIQUE,
  office_name VARCHAR(140) NOT NULL UNIQUE,
  location VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS accounts (
  account_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  role ENUM('student','staff','admin') NOT NULL DEFAULT 'student',
  full_name VARCHAR(140) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  student_no VARCHAR(24) NULL UNIQUE,
  staff_no VARCHAR(24) NULL UNIQUE,
  program VARCHAR(120) NULL,
  year_level TINYINT UNSIGNED NULL,
  office_id INT UNSIGNED NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_accounts_office FOREIGN KEY (office_id) REFERENCES offices(office_id),
  CONSTRAINT chk_accounts_role_id CHECK (
    (role = 'student' AND student_no IS NOT NULL AND staff_no IS NULL) OR
    (role IN ('staff','admin') AND staff_no IS NOT NULL AND student_no IS NULL)
  ),
  CONSTRAINT chk_accounts_year CHECK (year_level IS NULL OR year_level BETWEEN 1 AND 8),
  INDEX idx_accounts_role_office_active (role, office_id, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS services (
  service_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  office_id INT UNSIGNED NOT NULL,
  service_code VARCHAR(16) NOT NULL UNIQUE,
  service_name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  audience VARCHAR(180) NOT NULL DEFAULT 'All students',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_services_office FOREIGN KEY (office_id) REFERENCES offices(office_id),
  INDEX idx_services_office_active (office_id, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS schedules (
  schedule_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  service_id INT UNSIGNED NOT NULL,
  schedule_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  capacity SMALLINT UNSIGNED NOT NULL,
  status ENUM('open','closed') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_schedules_service FOREIGN KEY (service_id) REFERENCES services(service_id),
  CONSTRAINT chk_schedules_time CHECK (end_time > start_time),
  CONSTRAINT chk_schedules_capacity CHECK (capacity > 0),
  UNIQUE KEY uq_schedule_slot (service_id, schedule_date, start_time),
  INDEX idx_schedules_date_status (schedule_date, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS appointments (
  appointment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  seed_key VARCHAR(80) NULL UNIQUE,
  student_id INT UNSIGNED NOT NULL,
  service_id INT UNSIGNED NOT NULL,
  schedule_id INT UNSIGNED NOT NULL,
  office_id INT UNSIGNED NOT NULL,
  purpose VARCHAR(1200) NOT NULL,
  status ENUM('pending','approved','serving','completed','rejected','cancelled','no_show') NOT NULL DEFAULT 'pending',
  queue_number VARCHAR(20) NULL,
  queue_date DATE NULL,
  rejection_reason VARCHAR(1200) NULL,
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  called_by INT UNSIGNED NULL,
  called_at DATETIME NULL,
  completed_by INT UNSIGNED NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_appointments_student FOREIGN KEY (student_id) REFERENCES accounts(account_id),
  CONSTRAINT fk_appointments_service FOREIGN KEY (service_id) REFERENCES services(service_id),
  CONSTRAINT fk_appointments_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(schedule_id),
  CONSTRAINT fk_appointments_office FOREIGN KEY (office_id) REFERENCES offices(office_id),
  CONSTRAINT fk_appointments_reviewer FOREIGN KEY (reviewed_by) REFERENCES accounts(account_id),
  CONSTRAINT fk_appointments_caller FOREIGN KEY (called_by) REFERENCES accounts(account_id),
  CONSTRAINT fk_appointments_completer FOREIGN KEY (completed_by) REFERENCES accounts(account_id),
  UNIQUE KEY uq_queue_number_per_office_day (office_id, queue_date, queue_number),
  INDEX idx_appointments_student_created (student_id, created_at),
  INDEX idx_appointments_schedule_status (schedule_id, status),
  INDEX idx_appointments_office_day_status (office_id, queue_date, status),
  INDEX idx_appointments_status_created (status, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS queue_counters (
  office_id INT UNSIGNED NOT NULL,
  queue_date DATE NOT NULL,
  last_number INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (office_id, queue_date),
  CONSTRAINT fk_queue_counters_office FOREIGN KEY (office_id) REFERENCES offices(office_id),
  CONSTRAINT chk_queue_counter_nonnegative CHECK (last_number >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
  notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NOT NULL,
  appointment_id BIGINT UNSIGNED NULL,
  notification_type VARCHAR(32) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message VARCHAR(800) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_account FOREIGN KEY (account_id) REFERENCES accounts(account_id),
  CONSTRAINT fk_notifications_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(appointment_id),
  INDEX idx_notifications_account_read_date (account_id, is_read, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS feedback (
  feedback_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  appointment_id BIGINT UNSIGNED NOT NULL UNIQUE,
  student_id INT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(1200) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_feedback_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(appointment_id),
  CONSTRAINT fk_feedback_student FOREIGN KEY (student_id) REFERENCES accounts(account_id),
  CONSTRAINT chk_feedback_rating CHECK (rating BETWEEN 1 AND 5),
  INDEX idx_feedback_student_date (student_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  session_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_account FOREIGN KEY (account_id) REFERENCES accounts(account_id),
  INDEX idx_sessions_expiry (expires_at)
) ENGINE=InnoDB;


INSERT INTO offices (office_id, office_code, office_name, location, description) VALUES
  (1, 'REG', 'Office of the University Registrar', 'Admin Building · Ground Floor', 'Academic records, enrollment documents, certificates and transcript requests.'),
  (2, 'ADM', 'Office of Administration', 'Main Administration Building', 'Administrative clearances, document routing and university service inquiries.'),
  (3, 'GCS', 'Guidance and Counseling Services', 'Student Center · Room 204', 'Confidential counseling, student guidance and personal development support.'),
  (4, 'OSAS', 'Office of Student Affairs and Services', 'Student Center · Ground Floor', 'Student organizations, campus activities, student assistance and welfare.'),
  (5, 'CLN', 'University Clinic', 'Health Services Building', 'Basic medical consultation, health certificates and student wellness.');

INSERT INTO accounts (account_id, role, full_name, email, student_no, staff_no, program, year_level, office_id, password_hash) VALUES
  (1, 'staff', 'Leandro Ramos', 'leandro.ramos@parsu.edu.ph', NULL, 'ST002', NULL, NULL, 1, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (2, 'staff', 'Celine Bautista', 'celine.bautista@parsu.edu.ph', NULL, 'ST003', NULL, NULL, 4, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (3, 'admin', 'ParSU System Administrator', 'admin@parsu.edu.ph', NULL, 'AD001', NULL, NULL, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (4, 'student', 'Mikaela Santos', 'mikaela.santos@students.parsu.edu.ph', '2023-0001', NULL, 'BS Information Technology', 3, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (5, 'student', 'Rafael Dela Cruz', 'rafael.delacruz@students.parsu.edu.ph', '2023-0002', NULL, 'BS Computer Science', 3, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (6, 'student', 'Isabel Reyes', 'isabel.reyes@students.parsu.edu.ph', '2024-0003', NULL, 'BS Nursing', 2, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (7, 'student', 'Gabriel Mendoza', 'gabriel.mendoza@students.parsu.edu.ph', '2024-0004', NULL, 'BS Business Administration', 2, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe'),
  (8, 'student', 'Amara Villanueva', 'amara.villanueva@students.parsu.edu.ph', '2022-0005', NULL, 'BA Communication', 4, NULL, '$2b$12$wh2A0G2wfuhS2bxqHCX/LOlEPJC28MmeSpEJBieEbh4U.hIybpIhe');

INSERT INTO services (service_id, office_id, service_code, service_name, description, audience) VALUES
  (1, 1, 'REG-ENR', 'Enrollment Certification', 'Request a certified proof of current enrollment.', 'Currently enrolled students'),
  (2, 1, 'REG-TRN', 'Transcript of Records', 'Request an official transcript or academic record copy.', 'Current students and alumni'),
  (3, 2, 'ADM-CLR', 'Administrative Clearance', 'Route and check a university administrative clearance.', 'Students and university personnel'),
  (4, 3, 'GCS-CNS', 'Guidance Consultation', 'Schedule a confidential student guidance consultation.', 'Currently enrolled students'),
  (5, 4, 'OSA-ORG', 'Student Organization Support', 'Discuss organization accreditation, activities or campus support.', 'Student organizations and officers'),
  (6, 5, 'CLN-MED', 'Medical Consultation', 'Book a basic medical consultation with the University Clinic.', 'Currently enrolled students'),
  (7, 5, 'CLN-HLT', 'Health Certificate', 'Request a routine student health certificate or clearance.', 'Currently enrolled students');

