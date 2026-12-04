// =====================================================================
// Kese yük ve performans testi (ek paket gerektirmez)
//
// Çalıştırma (arka uç ve yapay zekâ servisi açıkken, backend klasöründe):
//   npm run yuk-testi
// İsteğe bağlı ayarlar:
//   SURE=10            her ölçümün süresi (saniye)
//   KULLANICILAR=1,10,50,100   eşzamanlı kullanıcı sayıları
//   BASE_URL=http://localhost:5000/api
//
// Test, demo hesabıyla (demo@kese.app) giriş yapar ve yalnızca okuma
// yapan uç noktaları ölçer; veritabanına kayıt eklemez.
// Sonuçlar tests/sonuclar/ klasörüne JSON olarak da kaydedilir.
// =====================================================================
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const BASE_URL = process.env.BASE_URL || "http://localhost:5000/api";
const DURATION_S = Number(process.env.SURE || 10);
const LEVELS = (process.env.KULLANICILAR || "1,10,50,100").split(",").map(Number);
const EMAIL = process.env.TEST_EMAIL || "demo@kese.app";
const PASSWORD = process.env.TEST_PASSWORD || "Demo1234";

const agent = new http.Agent({ keepAlive: true, maxSockets: 1000 });

function request(method, url, { token, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(payload);
    }
    if (token) headers.Authorization = `Bearer ${token}`;
    const start = process.hrtime.bigint();
    const req = http.request(
      { method, hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers, agent },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          resolve({ status: res.statusCode, ms, text: Buffer.concat(chunks).toString() });
        });
      },
    );
    req.on("error", () => resolve({ status: 0, ms: Number(process.hrtime.bigint() - start) / 1e6, text: "" }));
    if (payload) req.write(payload);
    req.end();
  });
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function measure(scenario, token, users) {
  const latencies = [];
  let errors = 0;
  const deadline = Date.now() + DURATION_S * 1000;
  const worker = async () => {
    while (Date.now() < deadline) {
      const r = await request(scenario.method, BASE_URL + scenario.path, { token, body: scenario.body });
      latencies.push(r.ms);
      if (r.status < 200 || r.status >= 300) errors += 1;
    }
  };
  const started = Date.now();
  await Promise.all(Array.from({ length: users }, worker));
  const elapsed = (Date.now() - started) / 1000;
  latencies.sort((a, b) => a - b);
  return {
    senaryo: scenario.name,
    kullanici: users,
    istek: latencies.length,
    istek_saniye: Math.round(latencies.length / elapsed),
    ort_ms: +(latencies.reduce((s, x) => s + x, 0) / latencies.length).toFixed(1),
    p50_ms: +percentile(latencies, 50).toFixed(1),
    p95_ms: +percentile(latencies, 95).toFixed(1),
    p99_ms: +percentile(latencies, 99).toFixed(1),
    hata_orani: +((errors / latencies.length) * 100).toFixed(2),
  };
}

async function main() {
  const login = await request("POST", `${BASE_URL}/auth/login`, { body: { email: EMAIL, password: PASSWORD } });
  if (login.status !== 200) {
    console.error(`Giriş yapılamadı (${login.status}). Arka uç açık mı, demo hesabı var mı?`);
    process.exit(1);
  }
  const { token } = JSON.parse(login.text);
  const periods = JSON.parse((await request("GET", `${BASE_URL}/periods`, { token })).text);
  const period = periods.find((p) => p.transaction_count > 0)?.id || periods[0].id;

  const scenarios = [
    { name: "Sağlık kontrolü (GET /health)", method: "GET", path: "/health" },
    { name: "Harcama listesi (GET /transactions)", method: "GET", path: "/transactions" },
    { name: "Bütçe durumu (GET /budgets)", method: "GET", path: `/budgets?period=${period}` },
    { name: "Kategori önerisi (POST /predict-category)", method: "POST", path: "/predict-category", body: { title: "Migros market alışverişi" } },
    { name: "Gider tahmini (GET /forecast)", method: "GET", path: `/forecast?period=${period}` },
  ];

  console.log(`Kese yük testi: ${BASE_URL}, her ölçüm ${DURATION_S} sn, kullanıcı sayıları ${LEVELS.join(", ")}`);
  console.log(`Ortam: ${os.cpus()[0].model}, ${os.cpus().length} çekirdek, Node ${process.version}, ${os.platform()}\n`);

  const results = [];
  for (const scenario of scenarios) {
    for (const users of LEVELS) {
      const r = await measure(scenario, token, users);
      results.push(r);
      console.log(
        `${scenario.name.padEnd(44)} ${String(users).padStart(4)} kullanıcı | ` +
          `${String(r.istek_saniye).padStart(5)} istek/sn | ort ${r.ort_ms} ms | p95 ${r.p95_ms} ms | p99 ${r.p99_ms} ms | hata %${r.hata_orani}`,
      );
    }
  }

  const outDir = path.join(__dirname, "sonuclar");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `yuk_testi_${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        tarih: new Date().toISOString(),
        ortam: { cpu: os.cpus()[0].model, cekirdek: os.cpus().length, bellek_gb: Math.round(os.totalmem() / 1e9), node: process.version, platform: os.platform() },
        sure_sn: DURATION_S,
        sonuclar: results,
      },
      null,
      2,
    ),
  );
  console.log(`\nSonuçlar kaydedildi: ${path.relative(process.cwd(), file)}`);
  agent.destroy();
}

main();
