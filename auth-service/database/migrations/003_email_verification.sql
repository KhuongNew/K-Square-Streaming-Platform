USE auth_db;

ALTER TABLE users
  MODIFY status ENUM('PENDING_EMAIL', 'ACTIVE', 'DISABLED') NOT NULL DEFAULT 'PENDING_EMAIL';

ALTER TABLE users
  ADD COLUMN email_verified_at DATETIME NULL AFTER status;

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at)
WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS email_verification_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  otp_expires_at DATETIME NOT NULL,
  otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  verified_at DATETIME NULL,
  invalidated_at DATETIME NULL,
  request_ip VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_email_verification_user_created (user_id, created_at),
  KEY idx_email_verification_state (
    user_id,
    verified_at,
    invalidated_at,
    otp_expires_at
  ),
  CONSTRAINT fk_email_verification_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
