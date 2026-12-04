<div align="center">

# Kese

**Yapay Zekâ Destekli Kişisel Bütçe ve Gider Optimizasyon Sistemi**

Harcamalarınızı otomatik kategorilendiren, her ay için ayrı bütçe limiti tutan, limit aşımında uyarıp tasarruf önerisi veren ve gelecek ayın giderini tahmin eden tam yığın (full-stack) web uygulaması.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Express_5-339933?logo=node.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python-Flask-3776AB?logo=python&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-F7931E?logo=scikit-learn&logoColor=white)

<img src="docs/images/genel-bakis.png" alt="Genel Bakış ekranı" width="900">

</div>

---

## İçindekiler

- [Özellikler](#özellikler)
- [Ekran Görüntüleri](#ekran-görüntüleri)
- [Mimari](#mimari)
- [Teknolojiler](#teknolojiler)
- [Proje Yapısı](#proje-yapısı)
- [Kurulum](#kurulum)
- [API Uç Noktaları](#api-uç-noktaları)
- [Yapay Zekâ Modülü](#yapay-zekâ-modülü)
- [Testler](#testler)
- [Yol Haritası](#yol-haritası)
- [Proje Bilgileri](#proje-bilgileri)

---

## Özellikler

| Özellik | Açıklama |
|---|---|
| **Kullanıcı hesapları** | E-posta ve şifreyle kayıt ve giriş. Her kullanıcı yalnızca kendi harcamalarını ve limitlerini görür. Şifreler scrypt ile özetlenerek saklanır, oturum JWT ile yürütülür. |
| **Otomatik kategori önerisi** | Harcama açıklaması yazılırken model 6 kategoriden birini güven oranıyla önerir ve listeyi otomatik seçer. Model emin değilse seçimi kullanıcıya bırakır. |
| **Dönem bazlı görünüm** | Dönem seçici, veritabanında harcaması veya bütçesi olan ayları otomatik listeler ve tüm ekranları aynı anda günceller. |
| **Aya özel bütçe limitleri** | Her kategori ve her ay için ayrı limit. Aynı ay için tekrar kayıt yapılırsa limit güncellenir. |
| **Uyarı ve tasarruf önerisi** | Kullanım %80'e ulaşınca uyarı, limit aşılınca kırmızı bant ve kategoriye özel tasarruf önerisi. |
| **Gider tahmini** | Seçili döneme kadar olan verilerle gelecek ay tahmini: kısa geçmişte ağırlıklı hareketli ortalama, 12 aydan sonra doğrusal regresyon ile hibrit. Kural, gerçek banka verisiyle yapılan karşılaştırmaya dayanır. |
| **Aktif öğrenme** | “Modeli Güncelle” ile kullanıcının onayladığı kayıtlar eğitime eklenir; model servis kapanmadan yenilenir. |

---

## Ekran Görüntüleri

<table>
  <tr>
    <td width="50%"><img src="docs/images/giris.png" alt="Giriş ekranı"><br><sub><b>Giriş ekranı:</b> e-posta ve şifreyle oturum açma</sub></td>
    <td width="50%"><img src="docs/images/hesap-menusu.png" alt="Hesap menüsü"><br><sub><b>Hesap menüsü:</b> oturumdaki kullanıcı ve çıkış</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/donem-secici.png" alt="Dönem seçici"><br><sub><b>Dönem seçici:</b> Ekim 2026 görünümü</sub></td>
    <td width="50%"><img src="docs/images/butce-yonetimi.png" alt="Bütçe yönetimi"><br><sub><b>Bütçe yönetimi:</b> kullanım oranına göre sıralı limitler</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/butce-uyari.png" alt="Bütçe uyarısı"><br><sub><b>Limit aşımı:</b> durum etiketi ve tasarruf önerisi</sub></td>
    <td width="50%" align="center"><img src="docs/images/kategori-onerisi.png" alt="Kategori önerisi" width="280"><br><sub><b>Kategori önerisi:</b> önerilen kategori ve güven oranı</sub></td>
  </tr>
</table>

---

## Mimari

Sistem birbirinden bağımsız çalışan üç servisten ve bir veritabanından oluşur. Arayüz yalnızca REST API ile konuşur; API veritabanı ile yapay zekâ servisi arasında ağ geçidi görevi görür.

```mermaid
flowchart LR
    UI["React + Vite<br/>Port 5173"] -- "HTTP / JSON" --> API["Node.js / Express<br/>Port 5000"]
    API -- "parametreli SQL<br/>(her sorguda user_id)" --> DB[("PostgreSQL")]
    API -- "HTTP / JSON" --> AI["Python / Flask<br/>Port 5001"]
    AI --> M["expense_classifier.pkl<br/>expenses_dataset.csv"]
```

**Kimlik doğrulama:** Giriş veya kayıt başarılı olunca sunucu 7 gün geçerli bir JWT üretir. Arayüz bu anahtarı her isteğin `Authorization: Bearer` başlığına ekler. Sunucu imzayı ve süreyi doğrular, kullanıcı kimliğini anahtardan alır ve tüm sorguları bu kimlikle sınırlar. Anahtar geçersizse arayüz giriş ekranına döner.

**Örnek akış — kategori önerisi:** Kullanıcı en az 3 karakter yazar → arayüz 450 ms bekleyip `POST /api/predict-category` gönderir → Express başlığı Flask servisine iletir → model kategoriyi ve güven oranını döndürür → Express kategori adını veritabanındaki `id` ile eşleştirir → arayüz kategori listesini otomatik seçer.

---

## Teknolojiler

| Katman | Teknoloji | Kullanım amacı |
|---|---|---|
| Arayüz | React 19, Vite 8, Axios | Tek sayfa uygulama, API istekleri |
| Sunucu | Node.js, Express 5, `pg`, `dotenv` | REST API, bağlantı havuzu, gizli yapılandırma |
| Güvenlik | Node.js `crypto` (scrypt, HMAC-SHA256) | Şifre özetleme, JWT imzalama; ek paket gerektirmez |
| Veritabanı | PostgreSQL | Harcama, kategori ve bütçe verileri |
| Yapay zekâ | Python, Flask, scikit-learn, pandas, NumPy, joblib | Sınıflandırma, çapraz doğrulama, tahmin, model kaydı |

---

## Proje Yapısı

```text
budget-ai-tracker/
├── ai-service/
│   ├── app.py                   # Flask: /predict-category, /retrain, /forecast, /health
│   ├── train_model.py           # Ablation, 5 katlı CV, 12 aday arasından model seçimi
│   ├── text_utils.py            # Türkçeye uygun küçük harf dönüşümü
│   ├── forecasting.py           # Gider tahmini yöntemleri ve uygulamanın tahmin kuralı
│   ├── evaluate_forecast.py     # Tahmin yöntemlerinin gerçek banka verisiyle karşılaştırılması
│   ├── data/                    # MoneyVis aylık özeti ve karşılaştırma sonuçları
│   ├── tests/                   # unittest/pytest testleri ve model kabul örnekleri
│   ├── expenses_dataset.csv     # 298 kayıtlık etiketli veri seti
│   ├── expense_classifier.pkl   # Eğitilmiş model
│   └── requirements.txt         # Python bağımlılıkları
├── backend/
│   ├── index.js                 # REST uç noktaları, bütçe ve öneri mantığı
│   ├── auth.js                  # Şifre özetleme, JWT, oturum ara katmanı, deneme sınırı
│   ├── tests/                   # Otomatik testler ve yük testi betiği
│   ├── db.js                    # PostgreSQL bağlantı havuzu
│   └── *.http                   # API test istekleri (VS Code REST Client)
├── database/
│   ├── schema.sql               # Tablolar ve başlangıç kategorileri
│   └── migrations/
│       └── 002_kullanici_hesaplari.sql  # Mevcut veritabanına kullanıcı hesaplarını ekler
├── docs/images/                 # README görselleri
└── frontend/
    └── src/
        ├── App.jsx              # Oturum yönetimi ve panel: sekmeler, dönem seçici, formlar
        ├── AuthScreen.jsx       # Giriş ve kayıt ekranı
        └── Logo.jsx             # Kese logosu
```

---

## Kurulum

### Gereksinimler

- [Node.js](https://nodejs.org/) 20.19 veya üzeri (Vite 8 için)
- [Python](https://www.python.org/) 3.10 veya üzeri
- [PostgreSQL](https://www.postgresql.org/) 14 veya üzeri

### 1. Depoyu klonlayın

```bash
git clone https://github.com/YukselCOBAN/budget-ai-design-project.git
cd budget-ai-design-project
```

### 2. Veritabanını hazırlayın

```bash
createdb -U postgres budget_ai
psql -U postgres -d budget_ai -f database/schema.sql
```

> pgAdmin kullanıyorsanız yeni bir veritabanı oluşturup **Query Tool** içinde `database/schema.sql` dosyasını çalıştırabilirsiniz.

**Önceki bir sürümden güncelliyorsanız** yalnızca geçiş dosyasını çalıştırın. Var olan harcama ve limitler demo hesabına aktarılır (`demo@kese.app` / `Demo1234`):

```bash
psql -U postgres -d budget_ai -f database/migrations/002_kullanici_hesaplari.sql
```

### 3. Ortam değişkenlerini ayarlayın

`backend/.env` dosyası oluşturun:

```env
DB_USER=postgres
DB_PASSWORD=sifreniz
DB_HOST=localhost
DB_PORT=5432
DB_NAME=budget_ai
PORT=5000
JWT_SECRET=en_az_32_karakterlik_rastgele_bir_deger
# İsteğe bağlı: AI_SERVICE_URL=http://127.0.0.1:5001
```

`JWT_SECRET` üretmek için: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Tanımlanmazsa sunucu geçici bir anahtar kullanır ve her yeniden başlatmada kullanıcıların tekrar giriş yapması gerekir.

> Örnek dosya: `backend/.env.example`

> **Uyarı:** `.env` dosyası `.gitignore` ile depo dışında tutulur; şifrenizi asla commit etmeyin.

### 4. Servisleri başlatın

Her servisi **ayrı bir terminalde**, şu sırayla çalıştırın:

```bash
# 1) Yapay zekâ servisi  →  http://127.0.0.1:5001
cd ai-service
pip install -r requirements.txt
python app.py
```

```bash
# 2) Backend  →  http://localhost:5000
cd backend
npm install
node index.js
```

```bash
# 3) Arayüz  →  http://localhost:5173
cd frontend
npm install
npm run dev
```

Tarayıcıda **http://localhost:5173** adresini açın. Yeni bir hesap oluşturabilir ya da demo hesabıyla (`demo@kese.app` / `Demo1234`) giriş yapabilirsiniz.

---

## API Uç Noktaları

**Backend (Express, port 5000)**

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| `GET` | `/api/health` | Sunucu sağlık kontrolü |
| `POST` | `/api/auth/register` | Kayıt (ad, e-posta, şifre); token ve kullanıcı döndürür |
| `POST` | `/api/auth/login` | Giriş; 15 dakikada 5 hatalı denemeden sonra 429 |
| `GET` | `/api/auth/me` | Oturumdaki kullanıcı |
| `GET` | `/api/categories` | Kategori listesi |
| `GET` | `/api/periods` | Harcaması veya bütçesi olan aylar (yeniden eskiye) |
| `GET` | `/api/transactions` | Tüm harcamalar (kategori adıyla) |
| `POST` | `/api/transactions` | Yeni harcama; bütçe eşiğine göre `budget_alert` döndürür |
| `DELETE` | `/api/transactions/:id` | Harcama silme |
| `POST` | `/api/predict-category` | Kategori önerisi, güven oranı, düşük güven bayrağı, gecikme |
| `GET` | `/api/budgets?period=YYYY-MM` | Seçili ayın limitleri, harcanan tutar, kullanım %, durum, öneri |
| `POST` | `/api/budgets` | Kategori + ay için limit ekleme veya güncelleme |
| `DELETE` | `/api/budgets/:id` | Limit kaldırma |
| `GET` | `/api/forecast?period=YYYY-MM` | Seçili döneme kadar olan verilerle gelecek ay tahmini |
| `POST` | `/api/retrain` | Onaylı kayıtlarla modeli yeniden eğitme |

`health`, `categories` ve `auth` dışındaki tüm uç noktalar `Authorization: Bearer <token>` başlığı ister ve yalnızca o kullanıcının verisiyle çalışır. `period` parametresi `YYYY-MM` biçimindedir; `all` verilirse tüm dönemler kullanılır.

<details>
<summary><b>Örnek istek ve yanıt</b></summary>

```http
POST /api/predict-category
Content-Type: application/json

{ "title": "İSKİ Su Faturası" }
```

```json
{
  "title": "İSKİ Su Faturası",
  "predicted_category": "Fatura & Abonelik",
  "confidence": 0.9156,
  "is_low_confidence": false,
  "inference_time_ms": 7.5,
  "total_latency_ms": 137,
  "category_id": 7
}
```
</details>

---

## Yapay Zekâ Modülü

### Harcama sınıflandırma

- **Veri seti:** Türkiye'deki banka POS ekstre kalıpları ve günlük ifadelerle derlenmiş **298 etiketli kayıt**, 6 kategori. Gizlilik (KVKK) nedeniyle gerçek ekstre kullanılmamıştır.
- **Öznitelikler:** Kelime N-gram (1–2) ve karakter N-gram (`char_wb`, 3–5) TF-IDF, isteğe bağlı Türkçe stop-words listesi. Metin önce Türkçeye uygun biçimde küçük harfe çevrilir (`MİGROS` → `migros`).
- **Modeller:** Logistic Regression, Multinomial Naive Bayes, Calibrated Linear SVM.
- **Değerlendirme:** 5 katlı katmanlı çapraz doğrulama. 4 öznitelik yapılandırması × 3 model = 12 aday denenir; en yüksek ortalama Macro-F1'e sahip birleşim her eğitimde otomatik seçilir.
- **Düşük güven:** Olasılık 0.45'in altındaysa `is_low_confidence = true` döner.

| Öznitelik + model (298 kayıt, 5 katlı CV) | Doğruluk | Macro-F1 |
|---|---|---|
| Kelime N-gram + Logistic Regression | %75.52 ± 6.66 | %75.48 ± 6.77 |
| Karakter N-gram + Multinomial Naive Bayes | %80.86 ± 5.16 | %80.32 ± 5.62 |
| Birleşik + stop-words + Logistic Regression | %79.85 ± 5.73 | %79.46 ± 6.10 |
| **Birleşik + stop-words + Calibrated Linear SVM** | **%81.20 ± 6.21** | **%80.75 ± 6.70** |

Türkçeye uygun küçük harf dönüşümü, en iyi Macro-F1 değerini %78.22'den **%80.75'e** çıkarmıştır. Karakter N-gram, Türkçenin eklemeli yapısında kelime N-grama göre daha başarılıdır. Ortalama çıkarım süresi **8.35 ms**'dir.

### Gider tahmini

Kayıtlar aylara göre toplanır. Tahmin kuralı, geçmişin uzunluğuna göre değişir:

| Kayıtlı ay | Yöntem |
|---|---|
| 1 | O ayın toplamı |
| 2–11 | Ağırlıklı hareketli ortalama (son aylara daha fazla ağırlık) |
| 12 ve üzeri | Doğrusal regresyon ile ağırlıklı ortalamanın ortalaması (hibrit) |

```text
WMA = Σ (i+1)·yᵢ / Σ (i+1)          hibrit = ( LR(n) + WMA ) / 2
```

Geçmiş bir dönem seçildiğinde yalnızca o döneme kadar olan veriler kullanılır.

**Yöntem karşılaştırması (`ai-service/evaluate_forecast.py`).** Kural, gerçek bir banka hesabının 83 aylık verisi (MoneyVis, Firat vd., EuroVis 2023) üzerinde kayan başlangıçlı geriye dönük testle seçilmiştir: her ay yalnızca önceki aylar kullanılarak tahmin edilmiş, 71 ay test edilmiştir. Tüketim harcamasında ortalama mutlak hata (MAE, aylık ortalama 2.204 £):

| Kullanılan geçmiş | Son ay (naif) | Ağırlıklı ortalama | Hibrit | Kese kuralı |
|---|---|---|---|---|
| Tüm geçmiş | 1.006 £ | 688 £ | 687 £ | **687 £** |
| Son 12 ay | 1.006 £ | 678 £ | 735 £ | **735 £** |
| Son 6 ay | 1.006 £ | 732 £ | 826 £ | **732 £** |
| Son 3 ay | 1.006 £ | 810 £ | 1.071 £ | **810 £** |

Kısa geçmişte doğrusal regresyon dengesizleştiği için hibrit yöntem 3 aylık veride naif tahminden %6 daha kötü sonuç vermiştir; bu nedenle 12 aydan kısa geçmişte yalnızca ağırlıklı ortalama kullanılır. Karşılaştırmayı yeniden üretmek için veri setini indirip `python evaluate_forecast.py laramee26openBankTransactionData.xlsx` komutunu çalıştırın; dosya verilmezse depodaki aylık özet (`ai-service/data/moneyvis_aylik_harcama.csv`) kullanılır.

### Aktif öğrenme

<img src="docs/images/model-guncelle.png" alt="Model güncelleme" align="right" width="230">

“Modeli Güncelle” düğmesi veritabanındaki onaylı harcama-kategori çiftlerini temel veri setine ekleyip modeli yeniden eğitir ve sonucu (kayıt sayısı, Macro-F1) gösterir. Modelin tanımadığı kategorilerdeki kayıtlar eğitime alınmaz. Kategori modeli tüm kullanıcılar için ortaktır; modele yalnızca açıklama ve kategori gönderilir, kullanıcı kimliği, tutar ve tarih gönderilmez.

<br clear="right"/>

---

## Testler

### Otomatik testler

Testler ek paket gerektirmez: arka uçta Node.js'in yerleşik test çalıştırıcısı (`node:test`), yapay zekâ servisinde Python'un `unittest` modülü kullanılır (pytest ile de çalışır).

```bash
# Arka uç: 5 birim + 30 entegrasyon testi (PostgreSQL açık olmalı)
cd backend
npm test

# Yapay zekâ servisi: 32 test
cd ai-service
python -m unittest discover -s tests -v
```

| Test grubu | Kapsam |
|---|---|
| `backend/tests/auth.test.js` | Şifre özetleme (tuz, doğrulama, bozuk özet), JWT imzalama ve süre kontrolü |
| `backend/tests/api.test.js` | Kayıt ve giriş, deneme sınırı, JWT saldırı senaryoları, harcama ve limit doğrulamaları, %80 uyarısı ve limit aşımı, kullanıcılar arası veri ayrımı, dönem listesi, yapay zekâ servisiyle bütünleşme |
| `ai-service/tests/test_text_utils.py` | Türkçe büyük/küçük harf dönüşümü |
| `ai-service/tests/test_forecasting.py` | LR, WMA ve hibrit tahmin hesapları, aylık toplama |
| `ai-service/tests/test_api.py` | Uç nokta sözleşmeleri, görülmemiş 30 örnekte model kabul testi (eşik %70), yeniden eğitim (model dosyasına dokunmadan) |

Entegrasyon testleri her çalıştırmada benzersiz test kullanıcıları açar ve en sonda bunları verileriyle birlikte siler; mevcut kayıtlara dokunulmaz. Yapay zekâ servisi kapalıysa ona bağlı testler atlanır.

### Yük testi

Arka uç ve yapay zekâ servisi açıkken:

```bash
cd backend
npm run yuk-testi
```

Demo hesabıyla giriş yapılır; 5 uç nokta 1, 10, 50 ve 100 eşzamanlı kullanıcıyla 10'ar saniye ölçülür. İstek/saniye, ortalama, p50, p95, p99 yanıt süresi ve hata oranı ekrana yazılır ve `backend/tests/sonuclar/` klasörüne kaydedilir. Süre ve kullanıcı sayıları `SURE` ve `KULLANICILAR` ortam değişkenleriyle değiştirilebilir.

### Elle çalıştırılan API istekleri

`backend/` klasöründeki `.http` dosyaları [VS Code REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client) eklentisiyle tek tıkla çalıştırılabilir. Her dosya önce demo hesabıyla giriş yapar ve sonraki isteklerde bu oturumu kullanır. Test kayıtları dosyaların sonunda otomatik silinir.

| Dosya | Kapsam |
|---|---|
| `test.http` | Temel uç noktalar |
| `test_auth.http` | Kayıt, giriş, zayıf şifre, aynı e-posta, yetkisiz erişim, hesaplar arası veri ayrımı |
| `test_ara_rapor3.http` | Aya özel limit güncelleme, %80 ve aşım uyarıları, hatalı girdi (400) |
| `test_duzeltmeler.http` | Uyarı mesajı ve ayın ilk gününe girilen kaydın doğru aya sayılması |

---

## Yol Haritası

- [x] Harcama CRUD ve PostgreSQL entegrasyonu
- [x] Yapay zekâ ile otomatik kategori önerisi
- [x] Dönem bazlı filtreleme ve aya özel bütçe limitleri
- [x] Bütçe uyarıları ve tasarruf önerileri
- [x] Gider tahmini (LR + WMA)
- [x] Aktif öğrenme ile model güncelleme
- [x] Kullanıcı hesabı ve kimlik doğrulama (scrypt + JWT)
- [x] Düşük güvenli önerilerde kullanıcıya seçim bırakma
- [x] Harcama formuna tarih alanı ve veritabanından dinamik dönem listesi
- [x] Türkçeye uygun metin ön işleme ve 12 aday arasından otomatik model seçimi
- [x] Tahmin isabetinin ölçülmesi (MAE, RMSE, MAPE) ve ölçüme dayalı tahmin kuralı
- [x] Otomatik testler (node:test, unittest) ve yük testi

---

## Proje Bilgileri

Bu proje, **Sakarya Üniversitesi Bilgisayar Mühendisliği Bölümü — BSM 401 Bilgisayar Mühendisliği Tasarımı** dersi kapsamında geliştirilmektedir.

| | |
|---|---|
| **Geliştirici** | Yüksel ÇOBAN |
| **Danışman** | Prof. Dr. Cemil ÖZ |
| **Dönem** | 2026–2027 Güz |
