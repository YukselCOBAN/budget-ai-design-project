// auth.js birim testleri: şifre özetleme ve oturum anahtarı
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { hashPassword, verifyPassword, signToken, verifyToken } = require("../auth");

test("U-01 aynı şifre her seferinde farklı tuzla farklı özete dönüşür", async () => {
  const [h1, h2] = await Promise.all([hashPassword("Deneme2026"), hashPassword("Deneme2026")]);
  assert.notEqual(h1, h2);
  assert.match(h1, /^scrypt\$131072\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
});

test("U-02 doğru şifre doğrulanır, yanlış şifre reddedilir", async () => {
  const hash = await hashPassword("Deneme2026");
  assert.equal(await verifyPassword("Deneme2026", hash), true);
  assert.equal(await verifyPassword("deneme2026", hash), false);
  assert.equal(await verifyPassword("", hash), false);
});

test("U-03 bozuk ya da eksik özet güvenli biçimde reddedilir", async () => {
  for (const stored of [null, "", "duz-sifre", "bcrypt$1$2$3$4$5", "scrypt$1$2"]) {
    assert.equal(await verifyPassword("Deneme2026", stored), false, String(stored));
  }
});

test("U-04 imzalanan anahtar doğrulanır ve içeriği korunur", () => {
  const token = signToken({ sub: "42", name: "Ayşe", email: "a@b.co" });
  const payload = verifyToken(token);
  assert.equal(payload.sub, "42");
  assert.equal(payload.name, "Ayşe");
  assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
});

test("U-05 süresi dolmuş, bozuk ya da imzasız anahtar reddedilir", () => {
  const good = signToken({ sub: "1" });
  const [h, p] = good.split(".");
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  for (const token of [signToken({ sub: "1" }, -1), "", "a.b", "a.b.c", `${h}.${p}.`, `${none}.${p}.`, `${h}.${p}x.${good.split(".")[2]}`]) {
    assert.equal(verifyToken(token), null, token);
  }
});
