const axios = require("axios");
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const pool = require("./db");
const {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  isLoginBlocked,
  recordFailedLogin,
  clearFailedLogins,
} = require("./auth");
const app = express();

// Yapay zekâ servisinin adresi .env üzerinden değiştirilebilir
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:5001";

const TR_MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

// "2026-12-05" biçimindeki tarihi yerel saatle öğlen 12:00 olarak yorumlar.
// Böylece saat dilimi dönüşümünde tarih bir gün kaymaz.
function parseDateInput(value) {
  if (!value) return new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (!m) return new Date(NaN);
  const [y, mo, d] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
  const date = new Date(y, mo - 1, d, 12, 0, 0);
  // 2026-02-30 gibi takvimde olmayan günler JavaScript'te sonraki aya kayar; reddedilir
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) {
    return new Date(NaN);
  }
  return date;
}

// Tutar ve limit sütunları NUMERIC(10, 2): en fazla 99.999.999,99
const MAX_AMOUNT = 99999999.99;

// "12abc" gibi değerleri kabul etmeden tutarı sayıya çevirir; geçersizse NaN
function parseMoney(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\s*\d+(\.\d+)?\s*$/.test(value)) return Number(value);
  return NaN;
}
const isValidMoney = (n) => Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;

// URL'deki kimlik pozitif tam sayı değilse null döner
function parseId(value) {
  return /^\d{1,9}$/.test(String(value)) ? parseInt(value, 10) : null;
}

async function categoryExists(categoryId) {
  const id = parseId(categoryId);
  if (id === null) return false;
  const result = await pool.query("SELECT 1 FROM categories WHERE id = $1", [id]);
  return result.rows.length > 0;
}

app.use(cors());
app.use(express.json());

// "2026-10" veya "2026-11" gibi period parametresini { year, month } nesnesine çevirir
function parsePeriodParam(period, fallbackMonth, fallbackYear) {
  if (!period || period === "all") {
    return null;
  }
  const match = /^(\d{4})-(\d{2})$/.exec(String(period).trim());
  if (!match || parseInt(match[2], 10) < 1 || parseInt(match[2], 10) > 12) {
    return { year: fallbackYear, month: fallbackMonth };
  }
  return {
    year: parseInt(match[1], 10),
    month: parseInt(match[2], 10),
  };
}

// Kategoriye göre akıllı tasarruf önerisi üreten yardımcı fonksiyon (Karar Destek)
function generateSavingsTip(categoryName, spent, limit, status) {
  if (status === "normal") return null;

  const overAmount = Math.max(0, spent - limit).toFixed(2);
  const tips = {
    "Yeme & İçme":
      status === "exceeded"
        ? `Dışarıda yeme-içme limitinizi ${overAmount} TL aştınız. Haftalık kahve ve restoran harcamalarını %20 azaltarak gelecek ay ortalama ${(spent * 0.2).toFixed(0)} TL tasarruf edebilirsiniz.`
        : "Yeme & İçme bütçenizde %80 uyarı eşiğine ulaştınız. Ay sonuna kadar ev yapımı öğünlere ağırlık vermeniz önerilir.",
    "Market & Mutfak":
      status === "exceeded"
        ? `Market bütçeniz ${overAmount} TL aşıldı. Alışveriş öncesi liste hazırlamak ve indirimli temel ürünleri tercih etmek harcamayı %15 düşürebilir.`
        : "Market bütçenizde %80 uyarı eşiğine ulaştınız. Toplu veya plansız market alışverişlerinden kaçınmanız önerilir.",
    "Giyim & Alışveriş":
      status === "exceeded"
        ? `Giyim & Alışveriş limitinizi ${overAmount} TL aştınız. Zorunlu olmayan alışverişler için 48 saat bekleme kuralı uygulamanız önerilir.`
        : "Giyim & Alışveriş bütçenizde %80 uyarı eşiğine ulaştınız. Kampanya dönemi dışı harcamaları ertelemeniz faydalı olur.",
    "Fatura & Abonelik":
      status === "exceeded"
        ? `Fatura & Abonelik giderleri limiti ${overAmount} TL aştı. Kullanılmayan dijital abonelikleri iptal ederek sabit giderleri düşürebilirsiniz.`
        : "Fatura & Abonelik bütçenizde %80 uyarı eşiğine ulaştınız. Enerji tüketimini ve otomatik yenilenen abonelikleri gözden geçirin.",
    Ulaşım:
      status === "exceeded"
        ? `Ulaşım bütçeniz ${overAmount} TL aşıldı. Kısa mesafelerde toplu taşıma veya abonman kart kullanımı maliyetinizi azaltabilir.`
        : "Ulaşım bütçenizde %80 uyarı eşiğine ulaştınız. Taksi/yakıt yerine toplu taşıma ağırlıklı planlama yapabilirsiniz.",
    "Kişisel Bakım & Sağlık":
      status === "exceeded"
        ? `Kişisel Bakım & Sağlık bütçeniz ${overAmount} TL aşıldı. Kozmetik/bakım alışverişlerini aylık periyotlarla sınırlandırmanız önerilir.`
        : "Kişisel Bakım & Sağlık bütçenizde %80 uyarı eşiğine ulaştınız. Zorunlu olmayan bakım alışverişlerini ay sonuna ertelemeniz önerilir.",
  };

  return (
    tips[categoryName] ||
    (status === "exceeded"
      ? `${categoryName} kategorisinde bütçenizi ${overAmount} TL aştınız. Bu kategorideki harcamaları ay sonuna kadar durdurmanız önerilir.`
      : `${categoryName} bütçenizde %80 uyarı eşiğine ulaştınız.`)
  );
}

// 1. Sağlık Kontrolü
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Kese Backend Sunucusu Çalışıyor!" });
});

// ---------------------------------------------------------------------
// Kimlik doğrulama: kayıt, giriş ve oturumdaki kullanıcı
// ---------------------------------------------------------------------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });

app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: "Ad soyad 2 ile 80 karakter arasında olmalıdır." });
    }
    if (!EMAIL_RE.test(email) || email.length > 120) {
      return res.status(400).json({ error: "Geçerli bir e-posta adresi giriniz." });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "Şifre en az 8 karakter olmalıdır." });
    }
    if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(password) || !/\d/.test(password)) {
      return res.status(400).json({ error: "Şifre en az bir harf ve bir rakam içermelidir." });
    }

    const exists = await pool.query("SELECT 1 FROM users WHERE email = $1", [email]);
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: "Bu e-posta adresiyle zaten bir hesap var." });
    }

    const passwordHash = await hashPassword(password);
    const result = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [name, email, passwordHash],
    );
    const user = result.rows[0];
    res.status(201).json({
      token: signToken({ sub: String(user.id), name: user.name, email: user.email }),
      user: publicUser(user),
    });
  } catch (err) {
    console.error("Kayıt hatası:", err.message);
    res.status(500).json({ error: "Hesap oluşturulurken sunucu hatası oluştu." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (isLoginBlocked(req.ip, email)) {
      return res.status(429).json({
        error: "Çok sayıda hatalı deneme yapıldı. Lütfen 15 dakika sonra tekrar deneyin.",
      });
    }

    const result = await pool.query(
      "SELECT id, name, email, password_hash FROM users WHERE email = $1",
      [email],
    );
    const user = result.rows[0];
    const ok = user ? await verifyPassword(password, user.password_hash) : false;

    if (!ok) {
      recordFailedLogin(req.ip, email);
      // Hangi bilginin yanlış olduğu bilerek söylenmez (hesap varlığı sızdırılmaz)
      return res.status(401).json({ error: "E-posta veya şifre hatalı." });
    }

    clearFailedLogins(req.ip, email);
    res.json({
      token: signToken({ sub: String(user.id), name: user.name, email: user.email }),
      user: publicUser(user),
    });
  } catch (err) {
    console.error("Giriş hatası:", err.message);
    res.status(500).json({ error: "Giriş yapılırken sunucu hatası oluştu." });
  }
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT id, name, email FROM users WHERE id = $1", [req.user.id]);
    if (result.rows.length === 0) {
      return res.status(401).json({ error: "Hesap bulunamadı. Lütfen tekrar giriş yapın." });
    }
    res.json({ user: publicUser(result.rows[0]) });
  } catch (err) {
    console.error("Oturum hatası:", err.message);
    res.status(500).json({ error: "Sunucu hatası oluştu." });
  }
});

// Bu satırdan sonraki tüm /api uç noktaları giriş yapmış kullanıcı ister
// (kategoriler herkese açık bir listedir, istisna olarak bırakılır)
app.use("/api", (req, res, next) => {
  if (req.path === "/categories" || req.path === "/health") return next();
  return requireAuth(req, res, next);
});

// 2. Tüm Kategorileri Getir (GET)
app.get("/api/categories", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM categories ORDER BY id ASC");
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res
      .status(500)
      .json({ error: "Kategoriler alınırken sunucu hatası oluştu." });
  }
});

// 3. Tüm Harcamaları Getir (GET)
app.get("/api/transactions", async (req, res) => {
  try {
    const query = `
      SELECT t.id, t.title, t.amount, t.transaction_date, t.category_id, c.name AS category_name, c.icon
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      WHERE t.user_id = $1
      ORDER BY t.transaction_date DESC, t.id DESC;
    `;
    const result = await pool.query(query, [req.user.id]);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res
      .status(500)
      .json({ error: "Harcamalar alınırken sunucu hatası oluştu." });
  }
});

// 4. Yeni Harcama Ekle (POST)
app.post("/api/transactions", async (req, res) => {
  try {
    const { title, amount, category_id, transaction_date } = req.body;

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ error: "Harcama başlığı zorunludur." });
    }
    if (title.trim().length > 255) {
      return res.status(400).json({ error: "Harcama başlığı en fazla 255 karakter olabilir." });
    }
    const parsedAmount = parseMoney(amount);
    if (!isValidMoney(parsedAmount)) {
      return res.status(400).json({
        error: "Harcama tutarı 0'dan büyük ve 99.999.999,99 TL'yi aşmayan bir sayı olmalıdır.",
      });
    }
    if (!category_id) {
      return res.status(400).json({ error: "Kategori seçimi zorunludur." });
    }
    if (!(await categoryExists(category_id))) {
      return res.status(400).json({ error: "Seçilen kategori bulunamadı." });
    }

    const txDate = parseDateInput(transaction_date);
    if (isNaN(txDate.getTime())) {
      return res
        .status(400)
        .json({ error: "Geçerli bir tarih giriniz (YYYY-AA-GG)." });
    }

    const newTransaction = await pool.query(
      `INSERT INTO transactions (user_id, title, amount, category_id, transaction_date)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.user.id, title.trim(), parsedAmount, category_id, txDate],
    );

    const month = txDate.getMonth() + 1;
    const year = txDate.getFullYear();

    const budgetCheck = await pool.query(
      `SELECT b.monthly_limit, c.name AS category_name,
              COALESCE((
                SELECT SUM(t.amount) FROM transactions t
                WHERE t.category_id = b.category_id
                  AND t.user_id = b.user_id
                  AND EXTRACT(MONTH FROM t.transaction_date) = $2
                  AND EXTRACT(YEAR FROM t.transaction_date) = $3
              ), 0) AS total_spent
       FROM budgets b
       JOIN categories c ON b.category_id = c.id
       WHERE b.category_id = $1 AND b.month = $2 AND b.year = $3 AND b.user_id = $4
       LIMIT 1`,
      [category_id, month, year, req.user.id],
    );

    let budget_alert = null;
    if (budgetCheck.rows.length > 0) {
      const { monthly_limit, category_name, total_spent } = budgetCheck.rows[0];
      const limitNum = parseFloat(monthly_limit);
      const spentNum = parseFloat(total_spent);
      const usagePercent =
        limitNum > 0 ? Math.round((spentNum / limitNum) * 100) : 0;

      if (spentNum > limitNum) {
        budget_alert = {
          status: "exceeded",
          usage_percent: usagePercent,
          message: `Dikkat! ${category_name} bütçe limitinizi (${limitNum} TL) aştınız. Toplam harcama: ${spentNum.toFixed(2)} TL (%${usagePercent}).`,
          suggestion: generateSavingsTip(
            category_name,
            spentNum,
            limitNum,
            "exceeded",
          ),
        };
      } else if (usagePercent >= 80) {
        budget_alert = {
          status: "warning",
          usage_percent: usagePercent,
          message: `Uyarı: ${category_name} bütçenizde kullanım oranı %${usagePercent} oldu (${spentNum.toFixed(2)} / ${limitNum} TL).`,
          suggestion: generateSavingsTip(
            category_name,
            spentNum,
            limitNum,
            "warning",
          ),
        };
      }
    }

    res.status(201).json({
      message: "Harcama başarıyla eklendi!",
      transaction: newTransaction.rows[0],
      budget_alert,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: "Harcama eklenirken bir hata oluştu." });
  }
});

// 5. Yapay Zekâ Kategori Önerisi Uç Noktası
app.post("/api/predict-category", async (req, res) => {
  try {
    const { title } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: "Harcama başlığı boş olamaz." });
    }

    const startTotal = Date.now();
    const aiResponse = await axios.post(
      `${AI_SERVICE_URL}/predict-category`,
      { title: title.trim() },
    );

    const {
      predicted_category,
      confidence,
      is_low_confidence,
      inference_time_ms,
    } = aiResponse.data;

    const catResult = await pool.query(
      "SELECT id, name FROM categories WHERE LOWER(name) = LOWER($1) LIMIT 1",
      [predicted_category],
    );

    const matchedCategory = catResult.rows[0] || null;
    const totalLatencyMs = Date.now() - startTotal;

    res.json({
      title: title.trim(),
      predicted_category,
      confidence,
      is_low_confidence,
      inference_time_ms,
      total_latency_ms: totalLatencyMs,
      category_id: matchedCategory ? matchedCategory.id : null,
    });
  } catch (error) {
    console.error("AI Servis Hatası:", error.message);
    res.status(502).json({
      error: "Yapay zekâ servisine şu an ulaşılamıyor.",
      details: error.message,
    });
  }
});

// 6. Harcama Kaydı Silme Uç Noktası
app.delete("/api/transactions/:id", async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) {
      return res.status(404).json({ error: "Silinecek harcama bulunamadı." });
    }
    const result = await pool.query(
      "DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING *",
      [id, req.user.id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Silinecek harcama bulunamadı." });
    }

    res.json({
      message: "Harcama başarıyla silindi.",
      deleted: result.rows[0],
    });
  } catch (error) {
    console.error("Silme hatası:", error.message);
    res.status(500).json({ error: "Sunucu hatası oluştu." });
  }
});

// Dönem listesi: harcama veya bütçe bulunan aylar + içinde bulunulan ay (yeniden eskiye)
app.get("/api/periods", async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT p.period, COALESCE(t.cnt, 0)::int AS transaction_count
      FROM (
        SELECT TO_CHAR(transaction_date, 'YYYY-MM') AS period FROM transactions WHERE user_id = $1
        UNION
        SELECT year::text || '-' || LPAD(month::text, 2, '0') FROM budgets WHERE user_id = $1
        UNION
        SELECT TO_CHAR(NOW(), 'YYYY-MM')
      ) p
      LEFT JOIN (
        SELECT TO_CHAR(transaction_date, 'YYYY-MM') AS period, COUNT(*) AS cnt
        FROM transactions WHERE user_id = $1 GROUP BY 1
      ) t ON t.period = p.period
      ORDER BY p.period DESC
    `,
      [req.user.id],
    );
    const periods = result.rows.map((r) => {
      const [y, m] = r.period.split("-");
      return {
        id: r.period,
        label: `${TR_MONTHS[parseInt(m, 10) - 1]} ${y}`,
        transaction_count: r.transaction_count,
      };
    });
    res.json(periods);
  } catch (err) {
    console.error("Dönem listesi hatası:", err.message);
    res.status(500).json({ error: "Dönem listesi alınırken hata oluştu." });
  }
});

// 7. Bütçe Yönetimi ve Karar Destek Endpoint'leri (Her Aya Özel Limit)
app.get("/api/budgets", async (req, res) => {
  try {
    const now = new Date();
    const defaultMonth = parseInt(req.query.month, 10) || now.getMonth() + 1;
    const defaultYear = parseInt(req.query.year, 10) || now.getFullYear();

    const parsedPeriod = parsePeriodParam(
      req.query.period,
      defaultMonth,
      defaultYear,
    );

    let query;
    let params = [];

    if (parsedPeriod) {
      query = `
        SELECT
          b.id,
          b.category_id,
          c.name AS category_name,
          b.monthly_limit,
          b.month,
          b.year,
          COALESCE((
            SELECT SUM(t.amount)
            FROM transactions t
            WHERE t.category_id = b.category_id
              AND t.user_id = b.user_id
              AND EXTRACT(MONTH FROM t.transaction_date) = b.month
              AND EXTRACT(YEAR FROM t.transaction_date) = b.year
          ), 0) AS spent_amount
        FROM budgets b
        JOIN categories c ON b.category_id = c.id
        WHERE b.month = $1 AND b.year = $2 AND b.user_id = $3
        ORDER BY b.id DESC;
      `;
      params = [parsedPeriod.month, parsedPeriod.year, req.user.id];
    } else {
      // "Tümü" seçiliyse tüm dönemlerin bütçe kayıtları ve toplam harcamaları
      query = `
        SELECT
          b.id,
          b.category_id,
          c.name AS category_name,
          b.monthly_limit,
          b.month,
          b.year,
          COALESCE((
            SELECT SUM(t.amount)
            FROM transactions t
            WHERE t.category_id = b.category_id
              AND t.user_id = b.user_id
              AND EXTRACT(MONTH FROM t.transaction_date) = b.month
              AND EXTRACT(YEAR FROM t.transaction_date) = b.year
          ), 0) AS spent_amount
        FROM budgets b
        JOIN categories c ON b.category_id = c.id
        WHERE b.user_id = $1
        ORDER BY b.year DESC, b.month DESC, b.id DESC;
      `;
      params = [req.user.id];
    }

    const result = await pool.query(query, params);

    const enrichedBudgets = result.rows.map((row) => {
      const limit = parseFloat(row.monthly_limit);
      const spent = parseFloat(row.spent_amount);
      const remaining = limit - spent;
      const usagePercent = limit > 0 ? Math.round((spent / limit) * 100) : 0;

      let status = "normal";
      if (spent > limit) status = "exceeded";
      else if (usagePercent >= 80) status = "warning";

      return {
        ...row,
        monthly_limit: limit,
        spent_amount: spent,
        remaining_amount: remaining,
        usage_percent: usagePercent,
        status,
        suggestion: generateSavingsTip(row.category_name, spent, limit, status),
      };
    });

    res.json(enrichedBudgets);
  } catch (err) {
    console.error("Bütçe listeleme hatası:", err.message);
    res.status(500).json({ error: "Bütçeler alınırken sunucu hatası oluştu." });
  }
});

app.post("/api/budgets", async (req, res) => {
  try {
    const { category_id, monthly_limit, month, year, period } = req.body;

    if (!category_id) {
      return res.status(400).json({ error: "Kategori seçimi zorunludur." });
    }
    const parsedLimit = parseMoney(monthly_limit);
    if (!isValidMoney(parsedLimit)) {
      return res
        .status(400)
        .json({ error: "Aylık bütçe limiti 0'dan büyük ve 99.999.999,99 TL'yi aşmayan bir sayı olmalıdır." });
    }
    if (!(await categoryExists(category_id))) {
      return res.status(400).json({ error: "Seçilen kategori bulunamadı." });
    }
    if (period !== undefined && period !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) {
      return res.status(400).json({ error: "Dönem YYYY-AA biçiminde olmalıdır (ör. 2026-12)." });
    }
    if (month !== undefined && !(parseInt(month, 10) >= 1 && parseInt(month, 10) <= 12)) {
      return res.status(400).json({ error: "Ay 1 ile 12 arasında olmalıdır." });
    }

    const now = new Date();
    const parsedPeriod = parsePeriodParam(
      period,
      now.getMonth() + 1,
      now.getFullYear(),
    );
    const targetMonth =
      parseInt(month, 10) ||
      (parsedPeriod ? parsedPeriod.month : now.getMonth() + 1);
    const targetYear =
      parseInt(year, 10) ||
      (parsedPeriod ? parsedPeriod.year : now.getFullYear());

    const existing = await pool.query(
      "SELECT id FROM budgets WHERE category_id = $1 AND month = $2 AND year = $3 AND user_id = $4 LIMIT 1",
      [category_id, targetMonth, targetYear, req.user.id],
    );

    let result;
    if (existing.rows.length > 0) {
      result = await pool.query(
        `UPDATE budgets SET monthly_limit = $1 WHERE id = $2 AND user_id = $3 RETURNING *`,
        [parsedLimit, existing.rows[0].id, req.user.id],
      );
    } else {
      result = await pool.query(
        `INSERT INTO budgets (user_id, category_id, monthly_limit, month, year)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [req.user.id, category_id, parsedLimit, targetMonth, targetYear],
      );
    }

    res.status(201).json({
      message: "Bütçe limiti kaydedildi.",
      budget: result.rows[0],
    });
  } catch (err) {
    console.error("Bütçe kaydetme hatası:", err.message);
    res
      .status(500)
      .json({ error: "Bütçe kaydedilirken sunucu hatası oluştu." });
  }
});

app.delete("/api/budgets/:id", async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) {
      return res.status(404).json({ error: "Silinecek bütçe limiti bulunamadı." });
    }
    const result = await pool.query(
      "DELETE FROM budgets WHERE id = $1 AND user_id = $2 RETURNING *",
      [id, req.user.id],
    );

    if (result.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "Silinecek bütçe limiti bulunamadı." });
    }

    res.json({ message: "Bütçe limiti silindi.", deleted: result.rows[0] });
  } catch (error) {
    console.error("Bütçe silme hatası:", error.message);
    res.status(500).json({ error: "Sunucu hatası oluştu." });
  }
});

// -------------------------------------------------------------
// 8. AKTİF ÖĞRENME (RETRAIN) VE GİDER TAHMİNİ (FORECAST)
// -------------------------------------------------------------

// Aktif Öğrenme: Veritabanındaki doğrulanmış kayıtlarla AI modelini yeniden eğit.
// Kategori modeli tüm kullanıcılar için ortaktır; modele yalnızca açıklama ve
// kategori gönderilir (kullanıcı kimliği, tutar ve tarih gönderilmez).
app.post("/api/retrain", async (req, res) => {
  try {
    const dbRecords = await pool.query(`
      SELECT t.title AS description, c.name AS category
      FROM transactions t
      JOIN categories c ON t.category_id = c.id
      WHERE LOWER(c.name) != 'diğer'
    `);

    const aiResponse = await axios.post(`${AI_SERVICE_URL}/retrain`, {
      records: dbRecords.rows,
    });

    res.json(aiResponse.data);
  } catch (error) {
    console.error("Retrain hatası:", error.message);
    res.status(502).json({
      error: "Model yeniden eğitilirken hata oluştu.",
      details: error.message,
    });
  }
});

// Gelecek Dönem Gider Tahmini (Seçili döneme kadar olan verileri baz alır)
app.get("/api/forecast", async (req, res) => {
  try {
    const parsedPeriod = parsePeriodParam(req.query.period, null, null);

    let txQuery = `
      SELECT t.amount, TO_CHAR(t.transaction_date, 'YYYY-MM-DD') AS transaction_date, c.name AS category_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      WHERE t.user_id = $1
    `;
    const params = [req.user.id];

    // Örneğin period="2026-10" ise yalnızca 2026-10 ve öncesindeki kayıtları AI servisine gönderir
    if (parsedPeriod) {
      txQuery += ` AND TO_CHAR(t.transaction_date, 'YYYY-MM') <= $2 `;
      params.push(
        `${parsedPeriod.year}-${String(parsedPeriod.month).padStart(2, "0")}`,
      );
    }

    txQuery += ` ORDER BY t.transaction_date ASC`;

    const txResult = await pool.query(txQuery, params);

    const aiResponse = await axios.post(`${AI_SERVICE_URL}/forecast`, {
      transactions: txResult.rows,
    });

    res.json(aiResponse.data);
  } catch (error) {
    console.error("Tahmin hatası:", error.message);
    res.status(502).json({
      error: "Gider tahmini hesaplanırken hata oluştu.",
      details: error.message,
    });
  }
});

const PORT = process.env.PORT || 5000;

// Dosya doğrudan çalıştırıldığında (node index.js) sunucu açılır;
// testlerde ise uygulama içe aktarılır ve rastgele bir portta başlatılır.
if (require.main === module) {
  app.listen(PORT, (err) => {
    // Express 5, port hatasını (ör. port başka bir program tarafından kullanılıyorsa)
    // bu fonksiyona iletir; hata varsa açıkça yazıp kapanıyoruz.
    if (err) {
      console.error(`Sunucu başlatılamadı: ${err.message}`);
      console.error(`${PORT} portu başka bir program tarafından kullanılıyor olabilir.`);
      process.exit(1);
    }
    console.log(`Sunucu ${PORT} portunda aktif!`);
  });
}

module.exports = app;
