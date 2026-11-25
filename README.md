# Bütçe AI Tracker — Dönem Bazlı Finans ve Bütçe Yönetim Uygulaması

React, Node.js/Express, PostgreSQL ve Python tabanlı yapay zekâ servisinden oluşan tam yığın (full-stack) kişisel finans, dönem bazlı bütçe takibi ve gider tahmini uygulaması.

## Öne Çıkan Özellikler

* **Dönem Bazlı Görünüm (Kasım 2026 / Ekim 2026 / Tümü):** Genel Bakış, Bütçe Yönetimi ve Dönem Tahmini ekranlarında seçilen döneme göre dinamik veri filtreleme.
* **Aya Özel Bütçe Limitleri:** Her ay ve kategori için ayrı limit tanımlama, harcama oranlarını (`%`) izleme ve limit aşımı / yaklaşma uyarıları.
* **Gider Tahmini:** Seçili döneme kadar biriken tarihsel verilere dayanarak Doğrusal Regresyon ve Ağırlıklı Hareketli Ortalama (WMA) yaklaşımlarıyla kategori bazlı ve toplam dönem tahmini.
* **Yapay Zekâ Kategori Önerisi ve Model Güncelleme:** Harcama açıklamasına göre otomatik kategori önerisi ve veritabanındaki kayıtlarla modeli yeniden eğitme (`retrain`) desteği.

## Mimari

* **Frontend:** React (`Vite` / `Axios`)
* **Backend:** Node.js, Express, `pg` (PostgreSQL bağlantı havuzu)
* **Veritabanı:** PostgreSQL
* **AI Servisi:** Python tabanlı kategori sınıflandırma ve tahmin servisi (Port `5001`)

## Yerel Çalıştırma

1. **AI Servisi (Port 5001):** İlgili dizinde Python servisini başlatın.
2. **Backend (Port 5000):**
   ```bash
   cd backend
   npm install
   node index.js
