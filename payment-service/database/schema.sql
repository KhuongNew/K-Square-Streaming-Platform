CREATE DATABASE IF NOT EXISTS payment_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE payment_db;

CREATE TABLE IF NOT EXISTS plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  price DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  billing_interval ENUM('NONE', 'MONTH', 'YEAR') NOT NULL,
  duration_days SMALLINT UNSIGNED NULL,
  features_json JSON NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plans_code (code),
  KEY idx_plans_active (is_active, price),
  CONSTRAINT chk_plans_price CHECK (price >= 0),
  CONSTRAINT chk_plans_duration CHECK (duration_days IS NULL OR duration_days > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_code VARCHAR(80) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  plan_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  provider ENUM('MOCK', 'VNPAY', 'MOMO') NOT NULL DEFAULT 'MOCK',
  status ENUM('PENDING', 'PAID', 'FAILED', 'CANCELED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
  provider_order_reference VARCHAR(191) NULL,
  expires_at DATETIME NULL,
  paid_at DATETIME NULL,
  failure_reason VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_orders_code (order_code),
  UNIQUE KEY uq_payment_orders_provider_reference (provider, provider_order_reference),
  KEY idx_payment_orders_user_status (user_id, status, created_at),
  KEY idx_payment_orders_plan (plan_id),
  KEY idx_payment_orders_expiry (status, expires_at),
  CONSTRAINT fk_payment_orders_plan
    FOREIGN KEY (plan_id) REFERENCES plans (id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_payment_orders_amount CHECK (amount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  plan_id BIGINT UNSIGNED NOT NULL,
  source_order_id BIGINT UNSIGNED NULL,
  status ENUM('ACTIVE', 'PENDING', 'CANCELED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
  started_at DATETIME NULL,
  current_period_start DATETIME NULL,
  current_period_end DATETIME NULL,
  canceled_at DATETIME NULL,
  provider_reference VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscriptions_source_order (source_order_id),
  KEY idx_subscriptions_user_status (user_id, status, current_period_end),
  KEY idx_subscriptions_plan (plan_id),
  CONSTRAINT fk_subscriptions_plan
    FOREIGN KEY (plan_id) REFERENCES plans (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_subscriptions_source_order
    FOREIGN KEY (source_order_id) REFERENCES payment_orders (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('MOCK', 'VNPAY', 'MOMO') NOT NULL,
  provider_transaction_reference VARCHAR(191) NULL,
  transaction_type ENUM('CHARGE', 'REFUND') NOT NULL DEFAULT 'CHARGE',
  status ENUM('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELED') NOT NULL DEFAULT 'PENDING',
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  attempt_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  response_metadata JSON NULL,
  paid_at DATETIME NULL,
  failed_at DATETIME NULL,
  failure_reason VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_transactions_attempt (order_id, attempt_number),
  UNIQUE KEY uq_payment_transactions_provider_reference (provider, provider_transaction_reference),
  KEY idx_payment_transactions_order_status (order_id, status),
  CONSTRAINT fk_payment_transactions_order
    FOREIGN KEY (order_id) REFERENCES payment_orders (id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_payment_transactions_amount CHECK (amount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_callbacks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NULL,
  transaction_id BIGINT UNSIGNED NULL,
  provider ENUM('MOCK', 'VNPAY', 'MOMO') NOT NULL,
  callback_type ENUM('MOCK', 'RETURN', 'IPN') NOT NULL DEFAULT 'MOCK',
  event_key VARCHAR(191) NOT NULL,
  payload_hash CHAR(64) NULL,
  payload_json JSON NULL COMMENT 'Redacted provider metadata only; never store secrets',
  verification_status ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  processing_status ENUM('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED') NOT NULL DEFAULT 'RECEIVED',
  processing_error VARCHAR(1000) NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_callbacks_event (provider, event_key),
  KEY idx_payment_callbacks_type (provider, callback_type, received_at),
  KEY idx_payment_callbacks_order (order_id),
  KEY idx_payment_callbacks_transaction (transaction_id),
  KEY idx_payment_callbacks_processing (processing_status, received_at),
  CONSTRAINT fk_payment_callbacks_order
    FOREIGN KEY (order_id) REFERENCES payment_orders (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_payment_callbacks_transaction
    FOREIGN KEY (transaction_id) REFERENCES payment_transactions (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_number VARCHAR(80) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  order_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  status ENUM('DRAFT', 'ISSUED', 'PAID', 'VOID') NOT NULL DEFAULT 'DRAFT',
  issued_at DATETIME NULL,
  due_at DATETIME NULL,
  paid_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_number (invoice_number),
  UNIQUE KEY uq_invoices_order (order_id),
  KEY idx_invoices_user (user_id, created_at),
  CONSTRAINT fk_invoices_order
    FOREIGN KEY (order_id) REFERENCES payment_orders (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_invoices_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions (id)
    ON DELETE SET NULL,
  CONSTRAINT chk_invoices_subtotal CHECK (subtotal >= 0),
  CONSTRAINT chk_invoices_total CHECK (total >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO plans (
  code, name, description, price, currency, billing_interval,
  duration_days, features_json, is_active
) VALUES
  (
    'FREE',
    'Free',
    'Basic access to public K-Square media.',
    0,
    'VND',
    'NONE',
    NULL,
    JSON_ARRAY('PUBLIC_MEDIA'),
    TRUE
  ),
  (
    'PREMIUM_MONTHLY',
    'Premium Monthly',
    'Premium access billed for a 30-day development period.',
    99000,
    'VND',
    'MONTH',
    30,
    JSON_ARRAY('PREMIUM_MEDIA', 'AI_LYRICS_METADATA'),
    TRUE
  ),
  (
    'PREMIUM_YEARLY',
    'Premium Yearly',
    'Premium access billed for a 365-day development period.',
    990000,
    'VND',
    'YEAR',
    365,
    JSON_ARRAY('PREMIUM_MEDIA', 'AI_LYRICS_METADATA'),
    TRUE
  )
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description),
  price = VALUES(price),
  currency = VALUES(currency),
  billing_interval = VALUES(billing_interval),
  duration_days = VALUES(duration_days),
  features_json = VALUES(features_json),
  is_active = VALUES(is_active);
