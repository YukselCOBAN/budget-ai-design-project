"""Flask yapay zekâ servisinin uç nokta testleri (Flask test istemcisi ile)."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app as ai_app  # noqa: E402

import pandas as pd  # noqa: E402

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
# Modelin öğrendiği sınıflar: eğitim verisindeki kategoriler
CATEGORIES = set(pd.read_csv(ai_app.DATASET_PATH)["category"].unique())
# Model kabul eşiği: eğitimde hiç görülmemiş örneklerde en az %70 doğruluk
ACCEPTANCE_THRESHOLD = 0.70


class PredictCategoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = ai_app.app.test_client()

    def predict(self, title):
        return self.client.post("/predict-category", json={"title": title})

    def test_saglik_kontrolu(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()["status"], "ok")

    def test_yanit_alanlari_eksiksiz(self):
        body = self.predict("Migros market alışverişi").get_json()
        for key in ("predicted_category", "confidence", "is_low_confidence", "inference_time_ms"):
            self.assertIn(key, body)
        self.assertIn(body["predicted_category"], CATEGORIES)
        self.assertGreaterEqual(body["confidence"], 0)
        self.assertLessEqual(body["confidence"], 1)

    def test_model_kabul_testi_gorulmemis_ornekler(self):
        """Eğitim verisinde bulunmayan 30 yeni açıklamada doğruluk ölçülür."""
        samples = pd.read_csv(os.path.join(TESTS_DIR, "kabul_ornekleri.csv"))
        wrong = []
        for row in samples.itertuples():
            predicted = self.predict(row.description).get_json()["predicted_category"]
            if predicted != row.category:
                wrong.append(f"{row.description}: beklenen {row.category}, tahmin {predicted}")
        accuracy = 1 - len(wrong) / len(samples)
        print(f"\n  Kabul testi doğruluğu: %{accuracy * 100:.1f} ({len(samples) - len(wrong)}/{len(samples)})")
        for line in wrong:
            print(f"    Hatalı: {line}")
        self.assertGreaterEqual(accuracy, ACCEPTANCE_THRESHOLD)

    def test_her_sinif_en_az_bir_ornekte_dogru(self):
        samples = pd.read_csv(os.path.join(TESTS_DIR, "kabul_ornekleri.csv"))
        correct_classes = {
            row.category
            for row in samples.itertuples()
            if self.predict(row.description).get_json()["predicted_category"] == row.category
        }
        self.assertEqual(correct_classes, CATEGORIES)

    def test_buyuk_harfli_turkce_metin(self):
        self.assertEqual(self.predict("MİGROS MARKET").get_json()["predicted_category"], "Market & Mutfak")

    def test_dusuk_guven_bayragi_esikle_tutarli(self):
        body = self.predict("qzxw plk").get_json()
        self.assertEqual(body["is_low_confidence"], body["confidence"] < ai_app.CONFIDENCE_THRESHOLD)

    def test_bos_baslik_400(self):
        for payload in ({"title": ""}, {"title": "   "}, {}, [1, 2]):
            with self.subTest(payload=payload):
                res = self.client.post("/predict-category", json=payload)
                self.assertEqual(res.status_code, 400)

    def test_json_olmayan_govde_400(self):
        res = self.client.post("/predict-category", data="title=Migros", content_type="text/plain")
        self.assertEqual(res.status_code, 400)

    def test_cikarim_suresi_100_ms_altinda(self):
        # Gereksinim: kategori önerisi kullanıcıyı bekletmemeli
        times = [self.predict(f"market alışverişi {i}").get_json()["inference_time_ms"] for i in range(20)]
        self.assertLess(sorted(times)[len(times) // 2], 100)


class ForecastEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = ai_app.app.test_client()

    def forecast(self, transactions):
        return self.client.post("/forecast", json={"transactions": transactions}).get_json()

    def test_veri_yoksa_yetersiz_veri(self):
        body = self.forecast([])
        self.assertFalse(body["sufficient_data"])
        self.assertEqual(body["predicted_next_month_total"], 0)

    def test_tek_ay_verisi(self):
        body = self.forecast([{"amount": 750, "transaction_date": "2026-11-10", "category_name": "Ulaşım"}])
        self.assertFalse(body["sufficient_data"])
        self.assertEqual(body["predicted_next_month_total"], 750)

    def test_iki_ay_agirlikli_ortalama(self):
        body = self.forecast([
            {"amount": 1000, "transaction_date": "2026-10-10", "category_name": "Market & Mutfak"},
            {"amount": 2000, "transaction_date": "2026-11-10", "category_name": "Market & Mutfak"},
        ])
        self.assertTrue(body["sufficient_data"])
        self.assertEqual(body["method"], "Ağırlıklı Hareketli Ortalama")
        self.assertAlmostEqual(body["predicted_next_month_total"], round(5000 / 3, 2), places=2)
        self.assertEqual([h["period"] for h in body["historical_monthly"]], ["2026-10", "2026-11"])

    def test_12_ay_ve_uzerinde_hibrit(self):
        txs = [
            {"amount": 1000 + 100 * i, "transaction_date": f"{2025 + (i // 12)}-{i % 12 + 1:02d}-15"}
            for i in range(12)
        ]
        body = self.forecast(txs)
        self.assertEqual(body["method"], "Doğrusal Regresyon + Ağırlıklı Hareketli Ortalama (Hibrit)")
        values = [1000 + 100 * i for i in range(12)]
        lr = 1000 + 100 * 12
        wma = sum((i + 1) * v for i, v in enumerate(values)) / sum(range(1, 13))
        self.assertAlmostEqual(body["predicted_next_month_total"], round((lr + wma) / 2, 2), places=2)

    def test_kategori_tahminleri_buyukten_kucuge(self):
        body = self.forecast([
            {"amount": 100, "transaction_date": "2026-10-10", "category_name": "Ulaşım"},
            {"amount": 900, "transaction_date": "2026-10-11", "category_name": "Market & Mutfak"},
            {"amount": 200, "transaction_date": "2026-11-10", "category_name": "Ulaşım"},
        ])
        amounts = [c["predicted_amount"] for c in body["category_forecasts"]]
        self.assertEqual(amounts, sorted(amounts, reverse=True))

    def test_bozuk_govde_hata_vermez(self):
        res = self.client.post("/forecast", data="bozuk", content_type="application/json")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.get_json()["sufficient_data"])


class RetrainEndpointTests(unittest.TestCase):
    """Yeniden eğitim gerçek model dosyasına dokunmadan, sahte eğitimle sınanır."""

    @classmethod
    def setUpClass(cls):
        cls.client = ai_app.app.test_client()

    def test_kayitlar_egitime_iletilir_ve_model_yenilenir(self):
        fake_metrics = {"total_records": 301, "cv_macro_f1": 80.0}
        records = [{"description": "Migros", "category": "Market & Mutfak"}] * 3
        with mock.patch.object(ai_app, "run_training_and_evaluation", return_value=fake_metrics) as train, \
                mock.patch.object(ai_app.joblib, "load", return_value=ai_app.model) as load:
            res = self.client.post("/retrain", json={"records": records})
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(body["added_records_count"], 3)
        self.assertEqual(body["metrics"], fake_metrics)
        self.assertEqual(train.call_args.kwargs["extra_records"], records)
        self.assertEqual(train.call_args.kwargs["model_path"], ai_app.MODEL_PATH)
        load.assert_called_once_with(ai_app.MODEL_PATH)

    def test_egitim_hatasi_500_doner(self):
        with mock.patch.object(ai_app, "run_training_and_evaluation", side_effect=ValueError("bozuk veri")):
            res = self.client.post("/retrain", json={"records": []})
        self.assertEqual(res.status_code, 500)
        self.assertIn("bozuk veri", res.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
