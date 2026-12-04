"""Aylık gider tahmini yöntemleri.

app.py'deki /forecast uç noktası ile tahmin karşılaştırma betiği
(evaluate_forecast.py) aynı fonksiyonları kullanır. Böylece uygulamada
çalışan yöntem ile raporda ölçülen yöntem birebir aynıdır.

Tüm fonksiyonlar, eskiden yeniye sıralı aylık toplamlar listesini alır
ve bir sonraki ayın tahminini döndürür.
"""
from collections import defaultdict
from datetime import datetime

import numpy as np
from sklearn.linear_model import LinearRegression


def monthly_totals(transactions):
    """İşlemleri YYYY-MM dönemine göre toplar.

    Dönüş: (sıralı dönem listesi, dönem -> toplam, kategori -> dönem -> toplam)
    Hatalı kayıtlar atlanır.
    """
    totals = defaultdict(float)
    by_category = defaultdict(lambda: defaultdict(float))
    for tx in transactions:
        try:
            amount = float(tx.get("amount", 0))
            category = tx.get("category_name") or "Diğer"
            raw_date = str(tx.get("transaction_date", ""))[:10]
            dt = datetime.strptime(raw_date, "%Y-%m-%d") if len(raw_date) == 10 else datetime.now()
            key = f"{dt.year}-{dt.month:02d}"
            totals[key] += amount
            by_category[category][key] += amount
        except (TypeError, ValueError):
            continue
    return sorted(totals.keys()), totals, by_category


def naive_forecast(values):
    """Son ayın aynısı (karşılaştırma için temel yöntem)."""
    return float(values[-1])


def mean_forecast(values):
    """Tüm ayların basit ortalaması."""
    return float(np.mean(values))


def wma_forecast(values):
    """Ağırlıklı hareketli ortalama: i. aya i ağırlığı verilir (son ay en ağır)."""
    y = np.asarray(values, dtype=float)
    weights = np.arange(1, len(y) + 1)
    return float(np.dot(y, weights) / weights.sum())


def lr_forecast(values):
    """Doğrusal regresyon trendinin bir sonraki aya uzatılması (negatif olamaz)."""
    if len(values) < 2:
        return float(values[-1])
    x = np.arange(len(values)).reshape(-1, 1)
    reg = LinearRegression().fit(x, np.asarray(values, dtype=float))
    return max(0.0, float(reg.predict([[len(values)]])[0]))


def hybrid_forecast(values):
    """LR ve WMA tahminlerinin ortalaması (12 ay ve üzeri geçmişte kullanılır).

    Tek aylık veride o ayın toplamı döndürülür.
    """
    if len(values) < 2:
        return float(values[-1])
    return (lr_forecast(values) + wma_forecast(values)) / 2


# Ölçüm sonucu (evaluate_forecast.py, MoneyVis verisi): 12 aydan kısa geçmişte
# doğrusal regresyon dengesizleşiyor ve hibrit yöntem naif tahminin bile
# gerisinde kalıyor. Bu nedenle kısa geçmişte yalnızca WMA kullanılır.
MIN_MONTHS_FOR_TREND = 12


def kese_forecast(values):
    """Uygulamada kullanılan kural: 12 aydan az veride WMA, sonra hibrit."""
    if len(values) < MIN_MONTHS_FOR_TREND:
        return wma_forecast(values)
    return hybrid_forecast(values)


METHODS = {
    "Son ay (naif)": naive_forecast,
    "Basit ortalama": mean_forecast,
    "Ağırlıklı ortalama (WMA)": wma_forecast,
    "Doğrusal regresyon (LR)": lr_forecast,
    "Hibrit (LR + WMA)": hybrid_forecast,
    "Kese kuralı (<12 ay WMA, sonra hibrit)": kese_forecast,
}
