USE payment_db;

ALTER TABLE payment_callbacks
  ADD COLUMN callback_type ENUM('MOCK', 'RETURN', 'IPN') NOT NULL DEFAULT 'MOCK'
    AFTER provider,
  ADD KEY idx_payment_callbacks_type (provider, callback_type, received_at);
