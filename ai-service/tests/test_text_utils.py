"""Türkçeye uygun küçük harf dönüşümü testleri."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from text_utils import tr_lower  # noqa: E402


class TrLowerTests(unittest.TestCase):
    def test_noktali_buyuk_i(self):
        self.assertEqual(tr_lower("MİGROS"), "migros")

    def test_noktasiz_buyuk_i(self):
        self.assertEqual(tr_lower("ISPARTA"), "ısparta")

    def test_karisik_metin(self):
        self.assertEqual(tr_lower("İSKİ Su Faturası"), "iski su faturası")

    def test_diger_turkce_harfler(self):
        self.assertEqual(tr_lower("ÇĞÖŞÜ"), "çğöşü")

    def test_bozuk_birlesik_karakter_olusmaz(self):
        # Python'un str.lower() fonksiyonu "İ" harfini "i̇" (iki karakter) yapar
        self.assertNotIn("̇", tr_lower("İSTANBULKART"))

    def test_metin_olmayan_girdi(self):
        self.assertEqual(tr_lower(123), "123")


if __name__ == "__main__":
    unittest.main()
