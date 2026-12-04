// =====================================================================
// Kimlik doğrulama yardımcıları
//  - Şifreler scrypt ile tuzlanıp özetlenir (OWASP Password Storage
//    Cheat Sheet: N=2^17, r=8, p=1). Düz şifre hiçbir yerde saklanmaz.
//  - Oturum anahtarı JWT (RFC 7519), HS256 imzası ile üretilir.
//  - Sadece Node.js'in yerleşik crypto modülü kullanılır; ek paket gerekmez.
// =====================================================================
const crypto = require("crypto");
require("dotenv").config(); // JWT_SECRET, dosya tek başına yüklendiğinde de okunsun

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keylen: 64 };
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 gün

// JWT imza anahtarı .env dosyasından okunur. Tanımlı değilse sunucu her
// açılışta geçici bir anahtar üretir (bu durumda yeniden başlatınca
// kullanıcıların tekrar giriş yapması gerekir).
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  JWT_SECRET = crypto.randomBytes(48).toString("hex");
  console.warn(
    "Uyarı: .env içinde en az 32 karakterlik JWT_SECRET tanımlı değil. Geçici anahtar kullanılıyor.",
  );
}

function scryptAsync(password, salt, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      params.keylen,
      { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

// Saklanan biçim: scrypt$N$r$p$tuz$özet (tuz ve özet base64)
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scryptAsync(password, Buffer.from(saltB64, "base64"), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    keylen: expected.length,
  });
  // Sabit süreli karşılaştırma: zamanlama saldırısına karşı
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");

function signToken(payload, ttlSeconds = TOKEN_TTL_SECONDS) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const signature = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest();
  return `${header}.${body}.${b64url(signature)}`;
}

// Geçerliyse payload döner, değilse null
function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  try {
    const head = JSON.parse(Buffer.from(header, "base64url").toString());
    if (head.alg !== "HS256") return null; // "none" vb. algoritmalar reddedilir
    const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest();
    const given = Buffer.from(signature, "base64url");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// Express ara katmanı: "Authorization: Bearer <token>" başlığını doğrular
function requireAuth(req, res, next) {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  const payload = match ? verifyToken(match[1]) : null;
  if (!payload || !payload.sub) {
    return res.status(401).json({ error: "Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın." });
  }
  req.user = { id: Number(payload.sub), name: payload.name, email: payload.email };
  next();
}

// Kaba kuvvet denemelerine karşı basit sınırlama:
// aynı IP + e-posta için 15 dakikada en fazla 5 hatalı giriş
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const failedLogins = new Map();

function loginKey(ip, email) {
  return `${ip}|${String(email || "").toLowerCase()}`;
}
function isLoginBlocked(ip, email) {
  const entry = failedLogins.get(loginKey(ip, email));
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    failedLogins.delete(loginKey(ip, email));
    return false;
  }
  return entry.count >= MAX_FAILS;
}
function recordFailedLogin(ip, email) {
  const key = loginKey(ip, email);
  const entry = failedLogins.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) {
    failedLogins.set(key, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
}
function clearFailedLogins(ip, email) {
  failedLogins.delete(loginKey(ip, email));
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  requireAuth,
  isLoginBlocked,
  recordFailedLogin,
  clearFailedLogins,
};
