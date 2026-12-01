import os
import time
from collections import defaultdict
from datetime import datetime
import numpy as np
import joblib
from flask import Flask, request, jsonify
from flask_cors import CORS
from sklearn.linear_model import LinearRegression
from train_model import run_training_and_evaluation

app = Flask(__name__)
CORS(app)

# Eğitilmiş modeli yükle
model = joblib.load("expense_classifier.pkl")
CONFIDENCE_THRESHOLD = 0.45

@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "ok",
        "service": "ai-expense-classifier",
        "confidence_threshold": CONFIDENCE_THRESHOLD
    })

@app.route("/predict-category", methods=["POST"])
def predict_category():
    start_time = time.perf_counter()
    data = request.get_json()
    if not data or "title" not in data or not str(data["title"]).strip():
        return jsonify({"error": "Geçerli bir 'title' alanı gönderilmelidir."}), 400

    title = str(data["title"]).strip()
    predicted_category = model.predict([title])[0]

    confidence = None
    if hasattr(model, "predict_proba"):
        probs = model.predict_proba([title])[0]
        confidence = round(float(max(probs)), 4)

    elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)
    is_low_confidence = confidence is not None and confidence < CONFIDENCE_THRESHOLD

    return jsonify({
        "title": title,
        "predicted_category": predicted_category,
        "confidence": confidence,
        "is_low_confidence": is_low_confidence,
        "inference_time_ms": elapsed_ms
    })

@app.route("/retrain", methods=["POST"])
def retrain():
    """Aktif Öğrenme: Veritabanından gelen doğrulanmış harcamalarla modeli yeniden eğitir."""
    global model
    start_time = time.perf_counter()
    data = request.get_json(silent=True) or {}
    records = data.get("records", [])

    try:
        metrics = run_training_and_evaluation(
            csv_path="expenses_dataset.csv",
            extra_records=records
        )
        model = joblib.load("expense_classifier.pkl")
        elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

        return jsonify({
            "message": "Model aktif öğrenme verileriyle başarıyla yeniden eğitildi.",
            "added_records_count": len(records),
            "retrain_time_ms": elapsed_ms,
            "metrics": metrics
        })
    except Exception as e:
        return jsonify({"error": f"Yeniden eğitim hatası: {str(e)}"}), 500

@app.route("/forecast", methods=["POST"])
def forecast():
    """Gelecek Dönem Gider Tahmini (Zaman Serisi / Doğrusal Regresyon + WMA)"""
    data = request.get_json(silent=True) or {}
    transactions = data.get("transactions", [])

    if not transactions:
        return jsonify({
            "sufficient_data": False,
            "message": "Tahmin üretmek için henüz yeterli harcama kaydı bulunmuyor.",
            "predicted_next_month_total": 0,
            "category_forecasts": []
        })

    # Harcamaları YYYY-MM dönemine göre grupla
    monthly_totals = defaultdict(float)
    category_monthly = defaultdict(lambda: defaultdict(float))

    for tx in transactions:
        try:
            amt = float(tx.get("amount", 0))
            cat = tx.get("category_name") or "Diğer"
            raw_date = str(tx.get("transaction_date", ""))[:10]
            dt = datetime.strptime(raw_date, "%Y-%m-%d") if len(raw_date) == 10 else datetime.now()
            period_key = f"{dt.year}-{dt.month:02d}"

            monthly_totals[period_key] += amt
            category_monthly[cat][period_key] += amt
        except Exception:
            continue

    sorted_periods = sorted(monthly_totals.keys())
    values = [monthly_totals[p] for p in sorted_periods]
    num_months = len(values)

    # Tahmin hesaplama (En az 2 dönem varsa Doğrusal Regresyon + WMA, tek dönem varsa mevcut ay bazlı öngörü)
    if num_months >= 2:
        X = np.arange(num_months).reshape(-1, 1)
        y = np.array(values)
        reg = LinearRegression().fit(X, y)
        lr_pred = max(0.0, float(reg.predict([[num_months]])[0]))

        # Ağırlıklı hareketli ortalama (son aya daha yüksek ağırlık)
        weights = np.arange(1, num_months + 1)
        wma_pred = float(np.dot(y, weights) / weights.sum())

        predicted_total = round((lr_pred + wma_pred) / 2, 2)
        method_used = "Doğrusal Regresyon + Ağırlıklı Hareketli Ortalama (Hibrit)"
        sufficient = True
        note = f"{num_months} aylık tarihsel veri üzerinden trend analizi yapıldı."
    else:
        predicted_total = round(values[0], 2)
        method_used = "Tek Dönem Bazlı Projeksiyon (Veri Birikimi Devam Ediyor)"
        sufficient = False
        note = "Henüz yalnızca 1 aylık veri bulunduğu için mevcut ay harcaması referans alınmıştır; çok aylı veri biriktikçe regresyon trendi devreye girecektir."

    # Kategori bazlı gelecek dönem tahmini
    cat_forecasts = []
    for cat, p_dict in category_monthly.items():
        cat_vals = [p_dict[p] for p in sorted_periods]
        if len(cat_vals) >= 2:
            w = np.arange(1, len(cat_vals) + 1)
            c_pred = round(float(np.dot(cat_vals, w) / w.sum()), 2)
        else:
            c_pred = round(cat_vals[0], 2)
        cat_forecasts.append({
            "category_name": cat,
            "predicted_amount": c_pred
        })

    cat_forecasts.sort(key=lambda x: x["predicted_amount"], reverse=True)

    return jsonify({
        "sufficient_data": sufficient,
        "periods_analyzed": sorted_periods,
        "historical_monthly": [{"period": p, "total": round(monthly_totals[p], 2)} for p in sorted_periods],
        "predicted_next_month_total": predicted_total,
        "method": method_used,
        "note": note,
        "category_forecasts": cat_forecasts
    })

if __name__ == "__main__":
    # Geliştirme sırasında FLASK_DEBUG=1 ile hata ayıklama kipi açılabilir
    app.run(host="127.0.0.1", port=5001, debug=os.environ.get("FLASK_DEBUG") == "1")