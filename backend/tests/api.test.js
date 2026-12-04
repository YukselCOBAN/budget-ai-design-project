// =====================================================================
// Kese arka uç entegrasyon testleri
// Çalıştırma: backend klasöründe  npm test
// Gereksinimler: PostgreSQL (backend/.env ayarlarıyla) çalışıyor olmalı.
// Yapay zekâ servisi kapalıysa ona bağlı testler atlanır.
// Her çalıştırmada benzersiz test kullanıcıları açılır ve en sonda
// (harcama ve limitleriyle birlikte) silinir; mevcut verilere dokunulmaz.
// =====================================================================
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");

const app = require("../index.js");
const pool = require("../db");
const { signToken } = require("../auth");

const RUN = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const TEST_DOMAIN = "test.kese.local";
const PASSWORD = "Deneme2026";

let server;
let base;
let categories = {};
let aiUp = false;

const emailFor = (name) => `${name}.${RUN}@${TEST_DOMAIN}`;

async function api(method, path, { token, body, raw } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function register(name) {
  const res = await api("POST", "/auth/register", {
    body: { name: `Test ${name}`, email: emailFor(name), password: PASSWORD },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data;
}

async function addTx(token, { title = "Test harcaması", amount = 100, category = "Market & Mutfak", date = "2026-11-15" } = {}) {
  return api("POST", "/transactions", {
    token,
    body: { title, amount, category_id: categories[category], transaction_date: date },
  });
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;

  const cats = await api("GET", "/categories");
  categories = Object.fromEntries(cats.data.map((c) => [c.name, c.id]));

  try {
    const aiUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:5001";
    const health = await fetch(`${aiUrl}/health`, { signal: AbortSignal.timeout(2000) });
    aiUp = health.ok;
  } catch {
    aiUp = false;
  }
});

after(async () => {
  try {
    await pool.query("DELETE FROM users WHERE email LIKE $1", [`%.${RUN}@${TEST_DOMAIN}`]);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  }
});

// ---------------------------------------------------------------------
describe("Kayıt ve giriş", () => {
  test("T-01 geçerli bilgilerle kayıt 201 döner, şifre özeti saklanır", async () => {
    const data = await register("kayit");
    assert.ok(data.token.split(".").length === 3, "JWT üç parçalı olmalı");
    assert.equal(data.user.email, emailFor("kayit"));
    assert.equal(data.user.password_hash, undefined, "şifre özeti yanıtta olmamalı");

    const row = await pool.query("SELECT password_hash FROM users WHERE email = $1", [emailFor("kayit")]);
    assert.match(row.rows[0].password_hash, /^scrypt\$131072\$8\$1\$/);
    assert.ok(!row.rows[0].password_hash.includes(PASSWORD), "düz şifre saklanmamalı");
  });

  test("T-02 hatalı kayıt bilgileri 400 döner", async () => {
    const cases = [
      { name: "A", email: emailFor("x1"), password: PASSWORD },
      { name: "Ad Soyad", email: "gecersiz-eposta", password: PASSWORD },
      { name: "Ad Soyad", email: emailFor("x2"), password: "Kisa1" },
      { name: "Ad Soyad", email: emailFor("x3"), password: "sadeceharf" },
      { name: "Ad Soyad", email: emailFor("x4"), password: "12345678" },
    ];
    for (const body of cases) {
      const res = await api("POST", "/auth/register", { body });
      assert.equal(res.status, 400, `beklenen 400: ${JSON.stringify(body)}`);
    }
  });

  test("T-03 aynı e-postayla ikinci kayıt 409 döner (büyük/küçük harf farkı dahil)", async () => {
    await register("tekrar");
    const res = await api("POST", "/auth/register", {
      body: { name: "Test", email: emailFor("tekrar").toUpperCase(), password: PASSWORD },
    });
    assert.equal(res.status, 409);
  });

  test("T-04 doğru bilgilerle giriş 200, yanlış şifre 401 ve aynı genel mesaj", async () => {
    await register("giris");
    const ok = await api("POST", "/auth/login", { body: { email: emailFor("giris"), password: PASSWORD } });
    assert.equal(ok.status, 200);
    assert.ok(ok.data.token);

    const wrongPass = await api("POST", "/auth/login", { body: { email: emailFor("giris"), password: "Yanlis2026" } });
    const noUser = await api("POST", "/auth/login", { body: { email: emailFor("yok"), password: PASSWORD } });
    assert.equal(wrongPass.status, 401);
    assert.equal(noUser.status, 401);
    assert.equal(wrongPass.data.error, noUser.data.error, "hesabın var olup olmadığı belli edilmemeli");
  });

  test("T-05 5 hatalı denemeden sonra giriş 429 ile engellenir", async () => {
    await register("kilit");
    const body = { email: emailFor("kilit"), password: "Yanlis2026" };
    for (let i = 0; i < 5; i++) {
      assert.equal((await api("POST", "/auth/login", { body })).status, 401);
    }
    const blocked = await api("POST", "/auth/login", { body: { ...body, password: PASSWORD } });
    assert.equal(blocked.status, 429, "doğru şifre bile engel süresince kabul edilmemeli");
  });

  test("T-06 /auth/me oturumdaki kullanıcıyı döndürür", async () => {
    const { token, user } = await register("me");
    const res = await api("GET", "/auth/me", { token });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.id, user.id);
  });
});

// ---------------------------------------------------------------------
describe("Oturum anahtarı (JWT) güvenliği", () => {
  let token;
  let userId;
  before(async () => {
    ({ token, user: { id: userId } } = await register("jwt"));
  });

  test("T-07 anahtar olmadan korumalı uç noktalar 401 döner", async () => {
    for (const path of ["/transactions", "/budgets", "/periods", "/forecast", "/auth/me"]) {
      assert.equal((await api("GET", path)).status, 401, path);
    }
  });

  test("T-08 imzası değiştirilmiş anahtar 401 döner", async () => {
    const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    assert.equal((await api("GET", "/transactions", { token: tampered })).status, 401);
  });

  test("T-09 içeriği değiştirilmiş anahtar (başka kullanıcı kimliği) 401 döner", async () => {
    const [h, p, s] = token.split(".");
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    payload.sub = String(Number(payload.sub) + 1);
    const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${s}`;
    assert.equal((await api("GET", "/transactions", { token: forged })).status, 401);
  });

  test("T-10 'alg: none' ile imzasız anahtar 401 döner", async () => {
    const p = token.split(".")[1];
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    assert.equal((await api("GET", "/transactions", { token: `${header}.${p}.` })).status, 401);
  });

  test("T-11 süresi dolmuş anahtar 401 döner", async () => {
    const expired = signToken({ sub: String(userId), name: "x", email: "x" }, -60);
    assert.equal((await api("GET", "/transactions", { token: expired })).status, 401);
  });
});

// ---------------------------------------------------------------------
describe("Harcamalar", () => {
  let token;
  before(async () => {
    ({ token } = await register("harcama"));
  });

  test("T-12 yeni hesabın harcama listesi boştur", async () => {
    const res = await api("GET", "/transactions", { token });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, []);
  });

  test("T-13 geçerli harcama 201 ile eklenir ve listede görünür", async () => {
    const res = await addTx(token, { title: "Migros alışverişi", amount: 245.5 });
    assert.equal(res.status, 201);
    assert.equal(Number(res.data.transaction.amount), 245.5);
    const list = await api("GET", "/transactions", { token });
    assert.equal(list.data.length, 1);
    assert.equal(list.data[0].category_name, "Market & Mutfak");
  });

  test("T-14 ayın ilk ve son günü girilen tarih kaymadan saklanır", async () => {
    await addTx(token, { title: "Ay başı", date: "2026-12-01" });
    await addTx(token, { title: "Ay sonu", date: "2026-11-30" });
    const rows = await pool.query(
      "SELECT title, TO_CHAR(transaction_date, 'YYYY-MM-DD') AS d FROM transactions t JOIN users u ON u.id = t.user_id WHERE u.email = $1",
      [emailFor("harcama")],
    );
    const byTitle = Object.fromEntries(rows.rows.map((r) => [r.title, r.d]));
    assert.equal(byTitle["Ay başı"], "2026-12-01");
    assert.equal(byTitle["Ay sonu"], "2026-11-30");
  });

  test("T-15 hatalı harcama girdileri 400 döner", async () => {
    const valid = { title: "Test", amount: 10, category_id: categories["Ulaşım"], transaction_date: "2026-11-10" };
    const cases = {
      "boş başlık": { ...valid, title: "   " },
      "metin olmayan başlık": { ...valid, title: 12345 },
      "255 karakterden uzun başlık": { ...valid, title: "a".repeat(256) },
      "sıfır tutar": { ...valid, amount: 0 },
      "negatif tutar": { ...valid, amount: -5 },
      "sayı olmayan tutar": { ...valid, amount: "on lira" },
      "sayıyla başlayıp harf içeren tutar": { ...valid, amount: "12abc" },
      "sütun sınırını aşan tutar": { ...valid, amount: 1e12 },
      "kategori yok": { ...valid, category_id: undefined },
      "olmayan kategori": { ...valid, category_id: 999999 },
      "geçersiz tarih": { ...valid, transaction_date: "tarih" },
      "takvimde olmayan gün": { ...valid, transaction_date: "2026-02-30" },
    };
    const failures = [];
    for (const [label, body] of Object.entries(cases)) {
      const res = await api("POST", "/transactions", { token, body });
      if (res.status !== 400) failures.push(`${label} -> ${res.status}`);
    }
    assert.deepEqual(failures, [], `400 dönmeyen girdiler: ${failures.join(", ")}`);
  });

  test("T-16 olmayan ya da geçersiz kimlikli harcamayı silmek 404 döner", async () => {
    assert.equal((await api("DELETE", "/transactions/99999999", { token })).status, 404);
    assert.equal((await api("DELETE", "/transactions/abc", { token })).status, 404);
    assert.equal((await api("DELETE", "/budgets/abc", { token })).status, 404);
  });

  test("T-17 kendi harcamasını silebilir", async () => {
    const created = await addTx(token, { title: "Silinecek" });
    const del = await api("DELETE", `/transactions/${created.data.transaction.id}`, { token });
    assert.equal(del.status, 200);
    const list = await api("GET", "/transactions", { token });
    assert.ok(!list.data.some((t) => t.title === "Silinecek"));
  });
});

// ---------------------------------------------------------------------
describe("Kullanıcılar arası veri ayrımı", () => {
  let a;
  let b;
  let aTxId;
  let aBudgetId;
  before(async () => {
    a = await register("ayse");
    b = await register("mehmet");
    aTxId = (await addTx(a.token, { title: "Ayşe'nin harcaması", amount: 500 })).data.transaction.id;
    aBudgetId = (
      await api("POST", "/budgets", {
        token: a.token,
        body: { category_id: categories["Market & Mutfak"], monthly_limit: 1000, period: "2026-11" },
      })
    ).data.budget.id;
  });

  test("T-18 bir kullanıcı diğerinin harcamalarını, limitlerini ve dönemlerini göremez", async () => {
    assert.deepEqual((await api("GET", "/transactions", { token: b.token })).data, []);
    assert.deepEqual((await api("GET", "/budgets?period=2026-11", { token: b.token })).data, []);
    const periods = (await api("GET", "/periods", { token: b.token })).data.map((p) => p.id);
    assert.ok(!periods.includes("2026-11") || new Date().toISOString().startsWith("2026-11"));
  });

  test("T-19 bir kullanıcı diğerinin harcamasını ve limitini silemez", async () => {
    assert.equal((await api("DELETE", `/transactions/${aTxId}`, { token: b.token })).status, 404);
    assert.equal((await api("DELETE", `/budgets/${aBudgetId}`, { token: b.token })).status, 404);
    assert.equal((await api("GET", "/transactions", { token: a.token })).data.length, 1);
  });

  test("T-20 bir kullanıcının harcaması diğerinin limit hesabına girmez", async () => {
    await api("POST", "/budgets", {
      token: b.token,
      body: { category_id: categories["Market & Mutfak"], monthly_limit: 1000, period: "2026-11" },
    });
    const bBudget = (await api("GET", "/budgets?period=2026-11", { token: b.token })).data[0];
    assert.equal(Number(bBudget.spent_amount), 0);
  });
});

// ---------------------------------------------------------------------
describe("Bütçe limitleri ve uyarılar", () => {
  let token;
  const cat = () => categories["Yeme & İçme"];
  before(async () => {
    ({ token } = await register("butce"));
  });

  test("T-21 limit eklenir, aynı ay ve kategoride tekrar kaydedilince güncellenir", async () => {
    const first = await api("POST", "/budgets", { token, body: { category_id: cat(), monthly_limit: 1000, period: "2026-12" } });
    assert.equal(first.status, 201);
    const second = await api("POST", "/budgets", { token, body: { category_id: cat(), monthly_limit: 1500, period: "2026-12" } });
    assert.equal(second.data.budget.id, first.data.budget.id);
    const list = (await api("GET", "/budgets?period=2026-12", { token })).data;
    assert.equal(list.length, 1);
    assert.equal(Number(list[0].monthly_limit), 1500);
  });

  test("T-22 %80 altında uyarı yok, %80'de uyarı, limit aşılınca aşım bildirilir", async () => {
    await api("POST", "/budgets", { token, body: { category_id: cat(), monthly_limit: 1000, period: "2026-12" } });
    const r1 = await addTx(token, { category: "Yeme & İçme", amount: 700, date: "2026-12-05" });
    assert.equal(r1.data.budget_alert, null);

    const r2 = await addTx(token, { category: "Yeme & İçme", amount: 100, date: "2026-12-06" });
    assert.equal(r2.data.budget_alert.status, "warning");
    assert.equal(r2.data.budget_alert.usage_percent, 80);
    assert.ok(r2.data.budget_alert.suggestion);

    const r3 = await addTx(token, { category: "Yeme & İçme", amount: 250, date: "2026-12-07" });
    assert.equal(r3.data.budget_alert.status, "exceeded");
    assert.equal(r3.data.budget_alert.usage_percent, 105);

    const list = (await api("GET", "/budgets?period=2026-12", { token })).data;
    assert.equal(list[0].status, "exceeded");
    assert.equal(Number(list[0].spent_amount), 1050);
  });

  test("T-23 başka aya girilen harcama bu ayın limitini etkilemez", async () => {
    const r = await addTx(token, { category: "Yeme & İçme", amount: 5000, date: "2027-01-02" });
    assert.equal(r.data.budget_alert, null);
    const list = (await api("GET", "/budgets?period=2026-12", { token })).data;
    assert.equal(Number(list[0].spent_amount), 1050);
  });

  test("T-24 hatalı limit girdileri 400 döner", async () => {
    const cases = {
      "kategori yok": { monthly_limit: 100, period: "2026-12" },
      "olmayan kategori": { category_id: 999999, monthly_limit: 100, period: "2026-12" },
      "sıfır limit": { category_id: cat(), monthly_limit: 0, period: "2026-12" },
      "sütun sınırını aşan limit": { category_id: cat(), monthly_limit: 1e12, period: "2026-12" },
      "geçersiz dönem": { category_id: cat(), monthly_limit: 100, period: "2026-13" },
    };
    const failures = [];
    for (const [label, body] of Object.entries(cases)) {
      const res = await api("POST", "/budgets", { token, body });
      if (res.status !== 400) failures.push(`${label} -> ${res.status}`);
    }
    assert.deepEqual(failures, [], `400 dönmeyen girdiler: ${failures.join(", ")}`);
  });

  test("T-25 limit kaldırılır", async () => {
    const id = (await api("GET", "/budgets?period=2026-12", { token })).data[0].id;
    assert.equal((await api("DELETE", `/budgets/${id}`, { token })).status, 200);
    assert.deepEqual((await api("GET", "/budgets?period=2026-12", { token })).data, []);
  });
});

// ---------------------------------------------------------------------
describe("Dönemler", () => {
  test("T-26 dönem listesi harcama ve limit aylarını yeniden eskiye sıralar", async () => {
    const { token } = await register("donem");
    await addTx(token, { date: "2026-09-10" });
    await addTx(token, { date: "2026-09-20" });
    await api("POST", "/budgets", { token, body: { category_id: categories["Ulaşım"], monthly_limit: 100, period: "2026-07" } });
    const ids = (await api("GET", "/periods", { token })).data.map((p) => p.id);
    assert.ok(ids.includes("2026-09") && ids.includes("2026-07"));
    assert.deepEqual(ids, [...ids].sort().reverse());
    const sept = (await api("GET", "/periods", { token })).data.find((p) => p.id === "2026-09");
    assert.equal(sept.transaction_count, 2);
  });
});

// ---------------------------------------------------------------------
describe("Yapay zekâ servisiyle bütünleşme", () => {
  let token;
  before(async () => {
    ({ token } = await register("ai"));
  });

  test("T-27 kategori önerisi veritabanı kategori kimliğiyle döner", async (t) => {
    if (!aiUp) return t.skip("yapay zekâ servisi kapalı");
    const res = await api("POST", "/predict-category", { token, body: { title: "Migros market alışverişi" } });
    assert.equal(res.status, 200);
    assert.equal(res.data.predicted_category, "Market & Mutfak");
    assert.equal(res.data.category_id, categories["Market & Mutfak"]);
  });

  test("T-28 boş açıklama için öneri istenince 400 döner", async () => {
    assert.equal((await api("POST", "/predict-category", { token, body: { title: "  " } })).status, 400);
  });

  test("T-29 gider tahmini yalnızca kullanıcının kendi verisiyle yapılır", async (t) => {
    if (!aiUp) return t.skip("yapay zekâ servisi kapalı");
    await addTx(token, { amount: 1000, date: "2026-10-10" });
    await addTx(token, { amount: 2000, date: "2026-11-10" });
    const res = await api("GET", "/forecast?period=2026-11", { token });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.periods_analyzed, ["2026-10", "2026-11"]);
    // 12 aydan az veri: ağırlıklı hareketli ortalama (1*1000 + 2*2000) / 3
    assert.equal(res.data.predicted_next_month_total, Math.round((5000 / 3) * 100) / 100);
  });

  test("T-30 geçmiş bir dönem seçilince sonraki aylar tahmine katılmaz", async (t) => {
    if (!aiUp) return t.skip("yapay zekâ servisi kapalı");
    const res = await api("GET", "/forecast?period=2026-10", { token });
    assert.deepEqual(res.data.periods_analyzed, ["2026-10"]);
    assert.equal(res.data.predicted_next_month_total, 1000);
  });
});
