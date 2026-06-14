USE auth_db;

CREATE TABLE IF NOT EXISTS password_reset_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  otp_expires_at DATETIME NOT NULL,
  otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  otp_verified_at DATETIME NULL,
  reset_token_hash CHAR(64) NULL,
  reset_token_expires_at DATETIME NULL,
  used_at DATETIME NULL,
  invalidated_at DATETIME NULL,
  request_ip VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_requests_token_hash (reset_token_hash),
  KEY idx_password_reset_requests_user_created (user_id, created_at),
  KEY idx_password_reset_requests_otp_state (
    user_id,
    used_at,
    invalidated_at,
    otp_expires_at
  ),
  KEY idx_password_reset_requests_token_expiry (
    reset_token_hash,
    reset_token_expires_at
  ),
  CONSTRAINT fk_password_reset_requests_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
