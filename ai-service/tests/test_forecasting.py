"""Gider tahmini fonksiyonlarının birim testleri."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from forecasting import (  # noqa: E402
    MIN_MONTHS_FOR_TREND,
    hybrid_forecast,
    kese_forecast,
    lr_forecast,
    mean_forecast,
    monthly_totals,
    naive_forecast,
    wma_forecast,
)


class ForecastMethodTests(unittest.TestCase):
    def test_wma_son_aya_daha_fazla_agirlik_verir(self):
        # (1*1000 + 2*2000) / 3
        self.assertAlmostEqual(wma_forecast([1000, 2000]), 5000 / 3, places=6)

    def test_lr_dogrusal_trendi_surdurur(self):
        self.assertAlmostEqual(lr_forecast([1000, 2000, 3000]), 4000, places=6)

    def test_lr_negatif_tahmin_uretmez(self):
        self.assertEqual(lr_forecast([3000, 1000, 10]), 0.0)

    def test_hibrit_lr_ve_wma_ortalamasidir(self):
        values = [1000, 2000]
        expected = (lr_forecast(values) + wma_forecast(values)) / 2
        self.assertAlmostEqual(hybrid_forecast(values), expected, places=6)
        self.assertAlmostEqual(hybrid_forecast(values), (3000 + 5000 / 3) / 2, places=6)

    def test_kese_kurali_kisa_gecmiste_wma_kullanir(self):
        values = [1000, 3000, 1500, 4000]
        self.assertEqual(kese_forecast(values), wma_forecast(values))

    def test_kese_kurali_12_ay_ve_uzerinde_hibrit_kullanir(self):
        values = [1000 + 100 * i for i in range(MIN_MONTHS_FOR_TREND)]
        self.assertEqual(kese_forecast(values), hybrid_forecast(values))
        self.assertEqual(kese_forecast(values[:-1]), wma_forecast(values[:-1]))

    def test_tek_ay_verisinde_o_ay_dondurulur(self):
        for method in (kese_forecast, hybrid_forecast, lr_forecast, wma_forecast, naive_forecast, mean_forecast):
            self.assertEqual(method([1234.5]), 1234.5)

    def test_sabit_harcamada_tum_yontemler_ayni_degeri_verir(self):
        values = [2500.0] * 6
        for method in (hybrid_forecast, lr_forecast, wma_forecast, naive_forecast, mean_forecast):
            self.assertAlmostEqual(method(values), 2500.0, places=6)


class MonthlyTotalsTests(unittest.TestCase):
    def test_aylara_ve_kategorilere_gore_toplar(self):
        periods, totals, by_cat = monthly_totals([
            {"amount": "100", "transaction_date": "2026-10-05", "category_name": "Market & Mutfak"},
            {"amount": "50.5", "transaction_date": "2026-10-31", "category_name": "Ulaşım"},
            {"amount": "200", "transaction_date": "2026-11-01", "category_name": "Market & Mutfak"},
        ])
        self.assertEqual(periods, ["2026-10", "2026-11"])
        self.assertAlmostEqual(totals["2026-10"], 150.5)
        self.assertAlmostEqual(by_cat["Market & Mutfak"]["2026-11"], 200)

    def test_ay_basi_ve_ay_sonu_dogru_aya_sayilir(self):
        periods, totals, _ = monthly_totals([
            {"amount": 10, "transaction_date": "2026-11-30"},
            {"amount": 20, "transaction_date": "2026-12-01"},
        ])
        self.assertEqual(totals["2026-11"], 10)
        self.assertEqual(totals["2026-12"], 20)

    def test_kategorisiz_kayit_digere_eklenir(self):
        _, _, by_cat = monthly_totals([{"amount": 10, "transaction_date": "2026-11-02", "category_name": None}])
        self.assertIn("Diğer", by_cat)

    def test_hatali_kayit_atlanir(self):
        periods, totals, _ = monthly_totals([
            {"amount": "abc", "transaction_date": "2026-11-02"},
            {"amount": 10, "transaction_date": "2026-13-45"},
            {"amount": 5, "transaction_date": "2026-11-03"},
        ])
        self.assertEqual(periods, ["2026-11"])
        self.assertEqual(totals["2026-11"], 5)


if __name__ == "__main__":
    unittest.main()
