import os
import time
import joblib
from flask import Flask, request, jsonify
from flask_cors import CORS
from train_model import run_training_and_evaluation
from forecasting import MIN_MONTHS_FOR_TREND, kese_forecast, monthly_totals, wma_forecast

app = Flask(__name__)
CORS(app)

# Eğitilmiş modeli yükle (betik hangi klasörden çalıştırılırsa çalıştırılsın)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "expense_classifier.pkl")
DATASET_PATH = os.path.join(BASE_DIR, "expenses_dataset.csv")
model = joblib.load(MODEL_PATH)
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
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or "title" not in data or not str(data["title"]).strip():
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
            csv_path=DATASET_PATH,
            extra_records=records,
            model_path=MODEL_PATH
        )
        model = joblib.load(MODEL_PATH)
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
    sorted_periods, monthly, category_monthly = monthly_totals(transactions)
    values = [monthly[p] for p in sorted_periods]
    num_months = len(values)

    # Tahmin: 12 aydan az veride ağırlıklı hareketli ortalama, 12 ay ve üzerinde
    # doğrusal regresyon + WMA hibriti; tek aylık veride o ayın toplamı
    predicted_total = round(kese_forecast(values), 2)
    if num_months >= MIN_MONTHS_FOR_TREND:
        method_used = "Doğrusal Regresyon + Ağırlıklı Hareketli Ortalama (Hibrit)"
        sufficient = True
        note = f"{num_months} aylık tarihsel veri üzerinden trend analizi yapıldı."
    elif num_months >= 2:
        method_used = "Ağırlıklı Hareketli Ortalama"
        sufficient = True
        note = f"{num_months} aylık veri var; trend analizi {MIN_MONTHS_FOR_TREND} aylık veriden sonra devreye girer."
    else:
        method_used = "Tek Dönem Bazlı Projeksiyon (Veri Birikimi Devam Ediyor)"
        sufficient = False
        note = "Henüz yalnızca 1 aylık veri bulunduğu için mevcut ay harcaması referans alınmıştır; çok aylı veri biriktikçe regresyon trendi devreye girecektir."

    # Kategori bazlı gelecek dönem tahmini
    cat_forecasts = []
    for cat, p_dict in category_monthly.items():
        cat_vals = [p_dict[p] for p in sorted_periods]
        c_pred = round(wma_forecast(cat_vals), 2)
        cat_forecasts.append({
            "category_name": cat,
            "predicted_amount": c_pred
        })

    cat_forecasts.sort(key=lambda x: x["predicted_amount"], reverse=True)

    return jsonify({
        "sufficient_data": sufficient,
        "periods_analyzed": sorted_periods,
        "historical_monthly": [{"period": p, "total": round(monthly[p], 2)} for p in sorted_periods],
        "predicted_next_month_total": predicted_total,
        "method": method_used,
        "trend_min_months": MIN_MONTHS_FOR_TREND,
        "note": note,
        "category_forecasts": cat_forecasts
    })

if __name__ == "__main__":
    # Geliştirme sırasında FLASK_DEBUG=1 ile hata ayıklama kipi açılabilir
    app.run(host="127.0.0.1", port=5001, debug=os.environ.get("FLASK_DEBUG") == "1")