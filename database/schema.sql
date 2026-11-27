-- =====================================================================
-- Bütçe AI Tracker - Veritabanı şeması (PostgreSQL)
-- Kullanım:  psql -U postgres -d budget_ai -f database/schema.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS categories (
    id    SERIAL PRIMARY KEY,
    name  VARCHAR(50) NOT NULL UNIQUE,
    icon  VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS transactions (
    id               SERIAL PRIMARY KEY,
    user_id          INTEGER,                         -- kullanıcı hesabı için ayrıldı (henüz kullanılmıyor)
    category_id      INTEGER REFERENCES categories(id),
    title            VARCHAR(255) NOT NULL,
    amount           NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
    transaction_date TIMESTAMP NOT NULL DEFAULT NOW(),
    created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS budgets (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER,                           -- kullanıcı hesabı için ayrıldı (henüz kullanılmıyor)
    category_id    INTEGER NOT NULL REFERENCES categories(id),
    monthly_limit  NUMERIC(10, 2) NOT NULL CHECK (monthly_limit > 0),
    month          INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
    year           INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_date     ON transactions (transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions (category_id);
CREATE INDEX IF NOT EXISTS idx_budgets_period        ON budgets (year, month);

-- Modelin tanıdığı 6 kategori + elle seçilebilen 2 kategori
INSERT INTO categories (name) VALUES
    ('Market & Mutfak'),
    ('Fatura & Abonelik'),
    ('Ulaşım'),
    ('Yeme & İçme'),
    ('Kişisel Bakım & Sağlık'),
    ('Giyim & Alışveriş'),
    ('Eğlence & Sosyal'),
    ('Diğer')
ON CONFLICT (name) DO NOTHING;
