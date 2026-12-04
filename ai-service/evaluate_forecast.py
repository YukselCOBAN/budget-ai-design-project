"""Gider tahmini yöntemlerinin gerçek banka verisiyle karşılaştırılması.

Veri seti (CC BY 4.0):
  Firat, E. E., Vytia, D., Vasudeva, N., Jiang, Z., Laramee, R. S. (2023).
  MoneyVis: Open Bank Transaction Data for Visualization and Beyond.
  EuroVis 2023 Short Papers. https://doi.org/10.2312/evs.20231052
  İndirme: https://data.mendeley.com/datasets/dnxtg6n4rv/1

Kullanım (ai-service klasöründe):
  python evaluate_forecast.py laramee26openBankTransactionData.xlsx
  python evaluate_forecast.py            # depodaki aylık özet CSV ile

Yöntem:
  - Harcamalar aylara göre toplanır; yarım kalan ilk ve son ay çıkarılır.
  - Kayan başlangıçlı geriye dönük test: her ay için yalnızca o aydan önceki
    aylar kullanılarak bir sonraki ay tahmin edilir ve gerçek değerle
    karşılaştırılır. Tüm yöntemler aynı aylarda değerlendirilir.
  - Pencere: "tüm geçmiş" (uygulamadaki gibi) ve yeni kullanıcıyı
    temsil eden son 3, 6 ve 12 ay.
  - Ölçütler: MAE, RMSE, MAPE ve naif yönteme göre MAE oranı.
"""
import datetime as dt
import json
import os
import sys

import numpy as np
import pandas as pd

from forecasting import METHODS

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SUMMARY_CSV = os.path.join(BASE_DIR, "data", "moneyvis_aylik_harcama.csv")
RESULTS_DIR = os.path.join(BASE_DIR, "data")

# Tüketim harcaması sayılmayan çıkışlar: yatırım, birikim, hesaplar arası
# aktarım, konut kredisi ve nakit çekimi (nakit harcamanın kendisi bilinmez).
NON_CONSUMPTION = {
    "Investment",
    "Account transfer",
    "Savings",
    "Mortgage",
    "Cash",
    "Safety Deposit Return",
}

WARMUP_MONTHS = 12          # İlk yıl yalnızca geçmiş olarak kullanılır
WINDOWS = [None, 3, 6, 12]  # None: tüm geçmiş


def parse_date(value):
    """Excel'in gün/ay yerini değiştirdiği tarihleri düzeltir.

    Dosyada tarihler gg/aa/yyyy metni olarak tutulur. Günü 12'den küçük
    olanları Excel tarih nesnesine çevirirken gün ile ayı yer değiştirmiştir
    (1 Eylül 2015 -> 9 Ocak 2015). Bu kayıtlarda gün ve ay geri çevrilir.
    """
    if isinstance(value, (dt.datetime, pd.Timestamp)):
        return pd.Timestamp(year=value.year, month=value.day, day=value.month)
    return pd.to_datetime(str(value).strip(), format="%d/%m/%Y")


def build_monthly_summary(xlsx_path):
    df = pd.read_excel(xlsx_path, sheet_name=0)
    df["date"] = df["Transaction Date"].map(parse_date)

    # Doğrulama: düzeltilmiş tarihler işlem numarasıyla aynı sırada olmalı
    ordered = df.sort_values("Transaction Number")["date"]
    if not (ordered.is_monotonic_increasing or ordered.is_monotonic_decreasing):
        raise ValueError("Tarih düzeltmesi tutarsız: işlem sırası ile tarih sırası uyuşmuyor.")

    df["debit"] = df["Debit Amount"].fillna(0.0)
    df["period"] = df["date"].dt.to_period("M")
    consumption = df[~df["Category"].isin(NON_CONSUMPTION)]

    summary = pd.DataFrame({
        "tuketim_harcamasi": consumption.groupby("period")["debit"].sum(),
        "tum_cikislar": df.groupby("period")["debit"].sum(),
        "islem_sayisi": df.groupby("period").size(),
    }).fillna(0.0)

    # Yarım kalan ilk ve son ay
    first, last = df["date"].min(), df["date"].max()
    if first.day > 1:
        summary = summary.drop(first.to_period("M"))
    if last != last + pd.offsets.MonthEnd(0):
        summary = summary.drop(last.to_period("M"))

    summary.index = summary.index.astype(str)
    summary.index.name = "ay"
    return summary.round(2)


def backtest(values, window):
    """Her test ayı için tahmin ve gerçek değerleri döndürür."""
    rows = []
    for t in range(WARMUP_MONTHS, len(values)):
        history = values[:t] if window is None else values[max(0, t - window):t]
        actual = values[t]
        rows.append({name: fn(history) for name, fn in METHODS.items()} | {"_actual": actual})
    return pd.DataFrame(rows)


def metrics(frame):
    actual = frame["_actual"].to_numpy()
    out = {}
    naive_mae = np.mean(np.abs(frame["Son ay (naif)"].to_numpy() - actual))
    for name in METHODS:
        err = frame[name].to_numpy() - actual
        mae = float(np.mean(np.abs(err)))
        out[name] = {
            "MAE": round(mae, 2),
            "RMSE": round(float(np.sqrt(np.mean(err ** 2))), 2),
            "MAPE": round(float(np.mean(np.abs(err) / actual) * 100), 2),
            "naife_gore": round(mae / naive_mae, 3),
        }
    return out


def main():
    os.makedirs(RESULTS_DIR, exist_ok=True)
    if len(sys.argv) > 1:
        summary = build_monthly_summary(sys.argv[1])
        summary.to_csv(SUMMARY_CSV, encoding="utf-8")
        print(f"Aylık özet kaydedildi: {os.path.relpath(SUMMARY_CSV)}")
    else:
        summary = pd.read_csv(SUMMARY_CSV, index_col="ay")

    print(f"Veri: {summary.index[0]} - {summary.index[-1]}, {len(summary)} tam ay")
    print(f"Test edilen ay sayısı: {len(summary) - WARMUP_MONTHS} (ilk {WARMUP_MONTHS} ay yalnızca geçmiş)\n")

    results = {}
    for series in ("tuketim_harcamasi", "tum_cikislar"):
        values = summary[series].astype(float).tolist()
        results[series] = {}
        print(f"=== {series} (aylık ortalama {np.mean(values):,.0f} GBP, std {np.std(values):,.0f}) ===")
        for window in WINDOWS:
            label = "tum_gecmis" if window is None else f"son_{window}_ay"
            m = metrics(backtest(values, window))
            results[series][label] = m
            print(f"\n  Pencere: {label}")
            print(f"  {'Yöntem':40} {'MAE':>9} {'RMSE':>9} {'MAPE %':>8} {'Naife göre':>11}")
            for name, v in sorted(m.items(), key=lambda kv: kv[1]["MAE"]):
                print(f"  {name:40} {v['MAE']:9,.2f} {v['RMSE']:9,.2f} {v['MAPE']:8.2f} {v['naife_gore']:11.3f}")
        print()

    out = os.path.join(RESULTS_DIR, "tahmin_karsilastirma_sonuclari.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(
            {
                "veri_araligi": [summary.index[0], summary.index[-1]],
                "ay_sayisi": len(summary),
                "test_ay_sayisi": len(summary) - WARMUP_MONTHS,
                "tuketim_disi_kategoriler": sorted(NON_CONSUMPTION),
                "sonuclar": results,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
    print(f"Sonuçlar kaydedildi: {os.path.relpath(out)}")


if __name__ == "__main__":
    main()
