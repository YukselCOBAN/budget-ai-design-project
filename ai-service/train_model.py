import os
import pandas as pd
import numpy as np
import joblib
from sklearn.model_selection import train_test_split, StratifiedKFold, cross_validate
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import MultinomialNB
from sklearn.svm import LinearSVC
from sklearn.calibration import CalibratedClassifierCV
from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.metrics import classification_report, accuracy_score, f1_score, confusion_matrix
from text_utils import tr_lower

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

TURKISH_STOPWORDS = [
    "ve", "veya", "ile", "için", "de", "da", "bu", "şu", "o", "bir",
    "gibi", "kadar", "sonra", "önce", "daha", "en", "çok", "az", "her",
    "tl", "try", "adet", "no", "sayılı"
]

# Öznitelik yapılandırmaları: (etiket, mod, stop-words)
FEATURE_CONFIGS = [
    ("Sadece Kelime N-gram (1-2)", "word_only", False),
    ("Sadece Karakter N-gram (char_wb 3-5)", "char_only", False),
    ("Birleşik (Kelime + Karakter N-gram)", "union", False),
    ("Birleşik + Türkçe Stop-Words", "union", True),
]


def build_features(mode="union", use_stopwords=False):
    # tr_lower: "MİGROS" ve "Migros" aynı biçime ("migros") getirilir
    sw = TURKISH_STOPWORDS if use_stopwords else None
    if mode == "word_only":
        return TfidfVectorizer(analyzer="word", ngram_range=(1, 2), preprocessor=tr_lower, stop_words=sw)
    elif mode == "char_only":
        return TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), preprocessor=tr_lower)
    else:
        return FeatureUnion([
            ("word_tfidf", TfidfVectorizer(analyzer="word", ngram_range=(1, 2), preprocessor=tr_lower, stop_words=sw)),
            ("char_tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), preprocessor=tr_lower))
        ])


def build_models():
    return {
        "Logistic Regression": LogisticRegression(max_iter=1000, C=2.0),
        "Multinomial Naive Bayes": MultinomialNB(alpha=0.5),
        "Calibrated Linear SVM": CalibratedClassifierCV(LinearSVC(random_state=42, C=1.0)),
    }

def run_training_and_evaluation(csv_path=None, extra_records=None, model_path=None):
    csv_path = csv_path or os.path.join(BASE_DIR, "expenses_dataset.csv")
    model_path = model_path or os.path.join(BASE_DIR, "expense_classifier.pkl")
    df = pd.read_csv(csv_path)

    # Aktif öğrenme (retrain) ile yeni doğrulanmış kayıtlar geldiyse birleştir
    skipped_records = 0
    if extra_records:
        extra_df = pd.DataFrame(extra_records)
        if not extra_df.empty and {"description", "category"}.issubset(extra_df.columns):
            # Yalnızca modelin tanıdığı 6 kategorideki kayıtlar eğitime alınır;
            # eski/ek kategoriler (ör. "Eğlence & Sosyal") eğitimi bozmasın diye atlanır.
            known = set(df["category"].unique())
            mask = extra_df["category"].isin(known)
            skipped_records = int((~mask).sum())
            df = pd.concat([df, extra_df.loc[mask, ["description", "category"]]], ignore_index=True)
            df.drop_duplicates(subset=["description", "category"], inplace=True)

    print(f"Toplam kayıt sayısı: {len(df)}")
    print(f"Kategori dağılımı:\n{df['category'].value_counts()}\n")

    # ---------------------------------------------------------
    # DENEY A: ÖZNİTELİK AYRIŞTIRMA (ABLATION) & STOP-WORDS TESTİ
    # ---------------------------------------------------------
    print("=" * 70)
    print("DENEY A: ÖZNİTELİK AYRIŞTIRMA (ABLATION) VE TÜRKÇE STOP-WORDS ANALİZİ")
    print("=" * 70)

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    ablation_results = []

    for label, mode, sw_flag in FEATURE_CONFIGS:
        pipe = Pipeline([
            ("features", build_features(mode=mode, use_stopwords=sw_flag)),
            ("clf", LogisticRegression(max_iter=1000, C=2.0))
        ])
        cv_scores = cross_validate(
            pipe, df["description"], df["category"],
            cv=skf, scoring=["accuracy", "f1_macro"]
        )
        mean_acc = cv_scores["test_accuracy"].mean() * 100
        std_acc = cv_scores["test_accuracy"].std() * 100
        mean_f1 = cv_scores["test_f1_macro"].mean() * 100
        std_f1 = cv_scores["test_f1_macro"].std() * 100

        print(f"- {label}")
        print(f"  5-Fold Accuracy : %{mean_acc:.2f} (±%{std_acc:.2f})")
        print(f"  5-Fold Macro-F1 : %{mean_f1:.2f} (±%{std_f1:.2f})\n")

        ablation_results.append({
            "config": label,
            "cv_accuracy": round(mean_acc, 2),
            "cv_macro_f1": round(mean_f1, 2)
        })

    # ---------------------------------------------------------
    # DENEY B: 5-KATLI ÇAPRAZ DOĞRULAMA İLE MODEL KARŞILAŞTIRMASI
    # ---------------------------------------------------------
    # Tüm öznitelik yapılandırmaları x tüm modeller (4 x 3 = 12 aday) birlikte denenir;
    # en yüksek ortalama Macro-F1'e sahip birleşim seçilir.
    print("=" * 70)
    print("DENEY B: ÖZNİTELİK x MODEL KARŞILAŞTIRMASI (5-FOLD CV, 12 ADAY)")
    print("=" * 70)

    best_model = None
    best_score = -1.0
    best_name = ""
    best_features = ""
    model_comparison = []

    candidates = [
        (feat_label, mode, sw_flag, name, clf)
        for feat_label, mode, sw_flag in FEATURE_CONFIGS
        for name, clf in build_models().items()
    ]
    for feat_label, mode, sw_flag, name, clf in candidates:
        pipeline = Pipeline([
            ("features", build_features(mode=mode, use_stopwords=sw_flag)),
            ("clf", clf)
        ])
        cv_scores = cross_validate(
            pipeline, df["description"], df["category"],
            cv=skf, scoring=["accuracy", "f1_macro"]
        )
        mean_acc = cv_scores["test_accuracy"].mean() * 100
        std_acc = cv_scores["test_accuracy"].std() * 100
        mean_f1 = cv_scores["test_f1_macro"].mean() * 100
        std_f1 = cv_scores["test_f1_macro"].std() * 100

        print(f"- {feat_label:40s} | {name:24s} | Acc %{mean_acc:.2f} (±{std_acc:.2f}) | F1 %{mean_f1:.2f} (±{std_f1:.2f})")

        model_comparison.append({
            "features": feat_label,
            "model": name,
            "cv_accuracy": round(mean_acc, 2),
            "cv_accuracy_std": round(std_acc, 2),
            "cv_macro_f1": round(mean_f1, 2),
            "cv_macro_f1_std": round(std_f1, 2)
        })

        if mean_f1 > best_score:
            best_score = mean_f1
            best_model = pipeline
            best_name = name
            best_features = feat_label

    print("\n" + "=" * 70)
    print(f"SEÇİLEN MODEL: {best_features} + {best_name} (5-Fold Macro-F1: %{best_score:.2f})")
    print("=" * 70)

    # %80/%20 Sabit Bölünme Raporu
    X_train, X_test, y_train, y_test = train_test_split(
        df["description"], df["category"], test_size=0.20, random_state=42, stratify=df["category"]
    )
    best_model.fit(X_train, y_train)
    y_best_pred = best_model.predict(X_test)
    holdout_acc = round(accuracy_score(y_test, y_best_pred) * 100, 2)
    holdout_f1 = round(f1_score(y_test, y_best_pred, average="macro") * 100, 2)

    print(f"\nSabit %20 Test Seti -> Accuracy: %{holdout_acc}, Macro-F1: %{holdout_f1}")
    print("\nDetaylı Sınıflandırma Raporu:\n")
    print(classification_report(y_test, y_best_pred))

    labels = sorted(df["category"].unique())
    cm = confusion_matrix(y_test, y_best_pred, labels=labels)
    print("\nKarmaşıklık Matrisi (Confusion Matrix):\n")
    print(pd.DataFrame(cm, index=labels, columns=labels))

    # Tüm veriyle eğit ve kaydet
    best_model.fit(df["description"], df["category"])
    joblib.dump(best_model, model_path)
    print(f"\nGüncel model '{os.path.basename(model_path)}' olarak kaydedildi.")

    return {
        "total_records": len(df),
        "skipped_records": skipped_records,
        "best_model": best_name,
        "best_features": best_features,
        "cv_macro_f1": round(best_score, 2),
        "holdout_accuracy": holdout_acc,
        "holdout_macro_f1": holdout_f1,
        "ablation": ablation_results,
        "models": model_comparison
    }

if __name__ == "__main__":
    run_training_and_evaluation()