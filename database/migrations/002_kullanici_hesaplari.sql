-- =====================================================================
-- Kese - 002: Kullanıcı hesapları
-- Mevcut bir veritabanına giriş/kayıt özelliğini ekler.
-- Var olan tüm harcama ve limitler "demo" hesabına aktarılır.
--   Demo hesabı: demo@kese.app / Demo1234
-- Kullanım (pgAdmin): budget_ai veritabanında Query Tool ile çalıştırın.
-- Dosya birden fazla çalıştırılsa da sorun çıkarmaz.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS users (
    id             SERIAL PRIMARY KEY,
    name           VARCHAR(80)  NOT NULL,
    email          VARCHAR(120) NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,          -- scrypt özeti, düz şifre saklanmaz
    created_at     TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- Demo hesabı (şifre: Demo1234)
INSERT INTO users (name, email, password_hash) VALUES (
    'Demo Kullanıcı',
    'demo@kese.app',
    'scrypt$131072$8$1$J2Wh8pIKy0Id9YY0ADx7qQ==$gZitQUHJmwXC4yGzgEQbEwodC/zZU6ORqrgrDc2N3Setg9dKwe7HgCMHvg5hnqMMwpKYWn/rKnXk7BB/bCNAPA=='
) ON CONFLICT (email) DO NOTHING;

-- Sahibi olmayan kayıtları demo hesabına aktar
UPDATE transactions SET user_id = (SELECT id FROM users WHERE email = 'demo@kese.app') WHERE user_id IS NULL;
UPDATE budgets      SET user_id = (SELECT id FROM users WHERE email = 'demo@kese.app') WHERE user_id IS NULL;

-- Artık her kayıt bir kullanıcıya ait olmak zorunda
ALTER TABLE transactions ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE budgets      ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_user_id_fkey;
ALTER TABLE transactions ADD CONSTRAINT transactions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE budgets DROP CONSTRAINT IF EXISTS budgets_user_id_fkey;
ALTER TABLE budgets ADD CONSTRAINT budgets_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions (user_id, transaction_date);
-- Bir kullanıcının aynı ay ve kategoride tek limiti olabilir
CREATE UNIQUE INDEX IF NOT EXISTS uq_budgets_user_period ON budgets (user_id, category_id, year, month);

COMMIT;
