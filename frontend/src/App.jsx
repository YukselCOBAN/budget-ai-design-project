import { Fragment, useState, useEffect, useCallback } from "react";
import axios from "axios";
import "./App.css";
import Logo from "./Logo.jsx";
import AuthScreen from "./AuthScreen.jsx";

const API_URL = "http://localhost:5000/api";

const TR_MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

// Yerel saate göre bugünün tarihi (YYYY-AA-GG) ve ayı (YYYY-AA)
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const currentMonth = () => todayStr().slice(0, 7);

// "2026-11" -> "2026-10" / "2026-12"
const shiftPeriod = (id, delta) => {
  const [y, m] = id.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const labelOf = (id) => {
  if (id === "all") return "Tüm dönemler";
  const [y, m] = String(id).split("-");
  return m ? `${TR_MONTHS[parseInt(m, 10) - 1]} ${y}` : String(id);
};

const money = (n) =>
  Number(n || 0).toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

// Eğilim (doğrusal regresyon) tahmine bu kadar aylık veriden sonra katılır (ai-service/forecasting.py)
const TREND_MIN_MONTHS = 12;

const STATUS_TEXT = {
  normal: "Yolunda",
  warning: "Sınıra yaklaştı",
  exceeded: "Aşıldı",
};
// Basit çizgi ikonları (harici kütüphane kullanılmadan)
const ICONS = {
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3",
};
function Icon({ name, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

// ---------------------------------------------------------------------
// Oturum: anahtar tarayıcıda saklanır, her isteğe eklenir
// ---------------------------------------------------------------------
const STORAGE_KEY = "kese_session";

function loadSession() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function saveSession(session) {
  try {
    if (session) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Tarayıcı depolamaya izin vermiyorsa oturum yalnızca bu sekmede yaşar
  }
}
function setAuthHeader(token) {
  if (token) axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete axios.defaults.headers.common.Authorization;
}

const initialSession = loadSession();
setAuthHeader(initialSession?.token);

// Süresi dolan ya da geçersiz oturumda (401) giriş ekranına dönülür.
// Yakalayıcı modül düzeyinde bir kez kurulur; böylece ilk açılıştaki
// isteklere de uygulanır.
let onUnauthorized = null;
axios.interceptors.response.use(
  (res) => res,
  (error) => {
    const url = error?.config?.url || "";
    if (error?.response?.status === 401 && !url.includes("/auth/") && onUnauthorized) {
      onUnauthorized();
    }
    return Promise.reject(error);
  },
);

export default function App() {
  const [session, setSession] = useState(initialSession);
  const [authNotice, setAuthNotice] = useState("");

  const handleAuth = ({ token, user }) => {
    const next = { token, user };
    setAuthHeader(token);
    saveSession(next);
    setAuthNotice("");
    setSession(next);
  };

  const handleLogout = useCallback((notice = "") => {
    setAuthHeader(null);
    saveSession(null);
    setAuthNotice(notice);
    setSession(null);
  }, []);

  useEffect(() => {
    onUnauthorized = () => handleLogout("Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.");
    return () => {
      onUnauthorized = null;
    };
  }, [handleLogout]);

  if (!session) {
    return <AuthScreen apiUrl={API_URL} onAuth={handleAuth} notice={authNotice} />;
  }
  return <Dashboard key={session.user.id} user={session.user} onLogout={() => handleLogout()} />;
}

const initialsOf = (name) =>
  String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase("tr-TR"))
    .join("");

function Dashboard({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedPeriod, setSelectedPeriod] = useState(null);
  const [periods, setPeriods] = useState([]);
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [forecast, setForecast] = useState(null);

  // Harcama formu
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [transactionDate, setTransactionDate] = useState(todayStr());

  // Bütçe formu
  const [budgetCategoryId, setBudgetCategoryId] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [activeAlert, setActiveAlert] = useState(null);

  // Yapay zekâ ve model durumu
  const [aiSuggestion, setAiSuggestion] = useState(null);
  const [isPredicting, setIsPredicting] = useState(false);
  const [isRetraining, setIsRetraining] = useState(false);
  const [retrainStatus, setRetrainStatus] = useState(null);
  const [aiError, setAiError] = useState("");

  // Dönem listesi: harcama veya bütçe olan aylar (yeniden eskiye)
  const fetchPeriods = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/periods`);
      setPeriods(res.data);
      // İlk açılışta harcaması olan en son ayı seç
      setSelectedPeriod((prev) => {
        if (prev) return prev;
        const withData = res.data.find((p) => p.transaction_count > 0);
        return withData ? withData.id : currentMonth();
      });
    } catch (error) {
      console.error("Dönem listesi hatası:", error);
      setSelectedPeriod((prev) => prev || currentMonth());
    }
  }, []);

  useEffect(() => {
    // Asenkron veri çekme: state, istek tamamlandıktan sonra güncellenir
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchPeriods();
  }, [fetchPeriods]);

  const fetchData = useCallback(async () => {
    if (!selectedPeriod) return;
    try {
      const [catRes, tranRes, budgetRes, forecastRes] = await Promise.all([
        axios.get(`${API_URL}/categories`),
        axios.get(`${API_URL}/transactions`),
        axios.get(`${API_URL}/budgets`, { params: { period: selectedPeriod } }),
        axios.get(`${API_URL}/forecast`, { params: { period: selectedPeriod } }),
      ]);
      setCategories(catRes.data);
      setTransactions(tranRes.data);
      setBudgets(budgetRes.data);
      setForecast(forecastRes.data);
      if (catRes.data.length > 0) {
        setCategoryId((prev) => prev || catRes.data[0].id);
        setBudgetCategoryId((prev) => prev || catRes.data[0].id);
      }
    } catch (error) {
      console.error("Veri çekme hatası:", error);
    }
  }, [selectedPeriod]);

  useEffect(() => {
    // Asenkron veri çekme: state, istek tamamlandıktan sonra güncellenir
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  const handleTitleChange = (value) => {
    setTitle(value);
    if (value.trim().length < 3) {
      setAiSuggestion(null);
      setAiError("");
    }
  };

  // Açıklama yazıldıktan 450 ms sonra kategori önerisi istenir
  useEffect(() => {
    if (title.trim().length < 3) return;
    const timer = setTimeout(async () => {
      try {
        setIsPredicting(true);
        setAiError("");
        const res = await axios.post(`${API_URL}/predict-category`, {
          title: title.trim(),
        });
        setAiSuggestion(res.data);
        // Model emin değilse kategori otomatik seçilmez; seçim kullanıcıya bırakılır
        if (res.data.category_id && !res.data.is_low_confidence) {
          setCategoryId(res.data.category_id);
        }
      } catch (error) {
        console.error("Tahmin hatası:", error);
        setAiSuggestion(null);
        setAiError("Öneri alınamadı. Kategoriyi listeden seçebilirsiniz.");
      } finally {
        setIsPredicting(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [title]);

  // Sunucudan gelen hata mesajını kullanıcıya gösterir
  const alertError = (error, fallback) => {
    if (error?.response?.status === 401) return; // giriş ekranına yönlendirilecek
    window.alert(error?.response?.data?.error || fallback);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title || !amount || !categoryId) return;
    try {
      const res = await axios.post(`${API_URL}/transactions`, {
        title,
        amount: parseFloat(amount),
        category_id: parseInt(categoryId),
        transaction_date: transactionDate,
      });
      setActiveAlert(res.data.budget_alert || null);
      setTitle("");
      setAmount("");
      setAiSuggestion(null);
      // Kaydın ait olduğu aya geç
      const txPeriod = transactionDate.slice(0, 7);
      await fetchPeriods();
      if (selectedPeriod === txPeriod) {
        fetchData();
      } else {
        setSelectedPeriod(txPeriod);
      }
    } catch (error) {
      console.error("Kayıt hatası:", error);
      alertError(error, "Harcama kaydedilemedi. Sunucunun çalıştığından emin olun.");
    }
  };

  const handleDelete = async (id) => {
    try {
      await axios.delete(`${API_URL}/transactions/${id}`);
      fetchPeriods();
      fetchData();
    } catch (error) {
      console.error("Silme hatası:", error);
      alertError(error, "Harcama silinemedi.");
    }
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    if (!budgetCategoryId || !monthlyLimit || selectedPeriod === "all") return;
    try {
      await axios.post(`${API_URL}/budgets`, {
        category_id: parseInt(budgetCategoryId),
        monthly_limit: parseFloat(monthlyLimit),
        period: selectedPeriod,
      });
      setMonthlyLimit("");
      fetchPeriods();
      fetchData();
    } catch (error) {
      console.error("Bütçe kayıt hatası:", error);
      alertError(error, "Bütçe limiti kaydedilemedi.");
    }
  };

  const handleDeleteBudget = async (id) => {
    try {
      await axios.delete(`${API_URL}/budgets/${id}`);
      fetchData();
    } catch (error) {
      console.error("Bütçe silme hatası:", error);
      alertError(error, "Bütçe limiti kaldırılamadı.");
    }
  };

  const handleRetrainModel = async () => {
    try {
      setIsRetraining(true);
      setRetrainStatus(null);
      const res = await axios.post(`${API_URL}/retrain`);
      setRetrainStatus(res.data);
    } catch (error) {
      console.error("Yeniden eğitim hatası:", error);
      setRetrainStatus({ error: "Model güncellenemedi. Yapay zekâ servisinin çalıştığından emin olun." });
    } finally {
      setIsRetraining(false);
    }
  };

  /* ------------------------------------------------------------------
     Türetilmiş veriler
     ------------------------------------------------------------------ */
  const periodLabel = (id) => {
    const found = periods.find((p) => p.id === id);
    return found ? found.label : labelOf(id);
  };

  const getYearMonth = (dateStr) => {
    if (!dateStr) return currentMonth();
    const d = new Date(dateStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  const inPeriod = (t, period) =>
    period === "all" || getYearMonth(t.transaction_date) === period;

  const displayedTransactions = transactions
    .filter((t) => selectedPeriod && inPeriod(t, selectedPeriod))
    .sort((a, b) => parseFloat(b.amount) - parseFloat(a.amount));

  const totalSpent = displayedTransactions.reduce(
    (sum, t) => sum + parseFloat(t.amount || 0),
    0,
  );

  // Önceki ay ile karşılaştırma
  const prevPeriod =
    selectedPeriod && selectedPeriod !== "all" ? shiftPeriod(selectedPeriod, -1) : null;
  const prevTotal = prevPeriod
    ? transactions
        .filter((t) => inPeriod(t, prevPeriod))
        .reduce((sum, t) => sum + parseFloat(t.amount || 0), 0)
    : 0;

  // Kategori dağılımı (harcama şeridi)
  const byCategory = Object.values(
    displayedTransactions.reduce((acc, t) => {
      const name = t.category_name || "Diğer";
      acc[name] = acc[name] || { name, total: 0 };
      acc[name].total += parseFloat(t.amount || 0);
      return acc;
    }, {}),
  ).sort((a, b) => b.total - a.total);

  const sortedBudgets = [...budgets].sort((a, b) => b.usage_percent - a.usage_percent);
  const exceededCount = budgets.filter((b) => b.status === "exceeded").length;
  const warningCount = budgets.filter((b) => b.status === "warning").length;
  const totalBudgetLimit = budgets.reduce((sum, b) => sum + parseFloat(b.monthly_limit || 0), 0);

  const isAll = selectedPeriod === "all";
  const selLabel = selectedPeriod ? periodLabel(selectedPeriod) : "";

  const formatTxDate = (dateStr) =>
    dateStr
      ? new Date(dateStr).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" })
      : "-";

  // Tahmin: hangi ay için?
  const analyzed = forecast?.periods_analyzed || [];
  const nextPeriod = analyzed.length ? shiftPeriod(analyzed[analyzed.length - 1], 1) : null;
  const historyBars = (forecast?.historical_monthly || []).slice(-6);


  /* ------------------------------------------------------------------
     Özet hesapları
     ------------------------------------------------------------------ */
  const change = totalSpent - prevTotal;
  const changePct = prevTotal > 0 ? Math.round((Math.abs(change) / prevTotal) * 100) : null;
  const totalBudgetSpent = budgets.reduce((sum, b) => sum + parseFloat(b.spent_amount || 0), 0);
  const remainingBudget = totalBudgetLimit - totalBudgetSpent;
  const budgetUsagePct = totalBudgetLimit > 0 ? Math.round((totalBudgetSpent / totalBudgetLimit) * 100) : 0;

  // Kategori tablosu: harcama toplamları ile o kategorinin limiti tek satırda
  const budgetByCat = isAll ? {} : Object.fromEntries(budgets.map((b) => [b.category_name, b]));
  const categoryRows = [
    ...byCategory.map((c) => ({ ...c, budget: budgetByCat[c.name] })),
    ...(isAll ? [] : budgets)
      .filter((b) => !byCategory.some((c) => c.name === b.category_name))
      .map((b) => ({ name: b.category_name, total: 0, budget: b })),
  ];

  // Tahmin tablosu: geçmiş aylar + tahmin edilen ay
  const lastMonth = historyBars.length ? historyBars[historyBars.length - 1] : null;
  const forecastChange = lastMonth ? (forecast?.predicted_next_month_total || 0) - lastMonth.total : 0;
  const monthRows = [
    ...historyBars.map((h, i) => ({
      ...h,
      diff: i > 0 ? h.total - historyBars[i - 1].total : null,
    })),
    ...(nextPeriod
      ? [{ period: nextPeriod, total: forecast?.predicted_next_month_total || 0, diff: lastMonth ? forecastChange : null, predicted: true }]
      : []),
  ].reverse();
  const catForecastTotal = (forecast?.category_forecasts || []).reduce((s, c) => s + c.predicted_amount, 0);

  const headTitle = {
    overview: "Genel Bakış",
    budgets: "Bütçe Yönetimi",
    forecast: "Dönem Tahmini",
  }[activeTab];

  let headSentence;
  if (activeTab === "overview") {
    headSentence = isAll
      ? `Tüm dönemlerdeki harcamalarınızın özeti.`
      : `${selLabel} dönemine ait harcamalarınızın özeti.`;
  } else if (activeTab === "budgets") {
    headSentence = isAll
      ? "Tüm aylardaki limitler listeleniyor. Yeni limit eklemek için üstten bir ay seçin."
      : `${selLabel} için kategori bazında aylık harcama limitlerinizi belirleyin ve takip edin.`;
  } else {
    headSentence = nextPeriod
      ? `${labelOf(nextPeriod)} için beklenen harcama, geçmiş aylardaki kayıtlarınıza göre hesaplandı.`
      : "Tahmin için henüz harcama kaydı yok.";
  }

  return (
    <>
      {/* ------------------------- Üst bant ------------------------- */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <Logo />
            <span>
              Kese
              <small>Kişisel bütçe yönetimi</small>
            </span>
          </div>

          <nav className="tabs" aria-label="Ana menü">
            {[
              { id: "overview", label: "Genel Bakış" },
              { id: "budgets", label: "Bütçe Yönetimi" },
              { id: "forecast", label: "Dönem Tahmini" },
            ].map((item) => (
              <button
                key={item.id}
                className={`tab ${activeTab === item.id ? "active" : ""}`}
                onClick={() => setActiveTab(item.id)}
                aria-current={activeTab === item.id ? "page" : undefined}
              >
                {item.label}
                {item.id === "budgets" && exceededCount > 0 && (
                  <span className="tab-badge" title="Aşılan limit sayısı">
                    {exceededCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="topbar-right">
            <label className="period-select">
              Dönem
              <select
                value={selectedPeriod || ""}
                onChange={(e) => setSelectedPeriod(e.target.value)}
              >
                {periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="all">Tüm dönemler</option>
              </select>
            </label>
            <button
              className="btn-top"
              onClick={handleRetrainModel}
              disabled={isRetraining}
              title="Kayıtlı harcamalarla kategori önerme modelini yeniden eğitir"
            >
              {isRetraining ? "Model eğitiliyor…" : "Modeli güncelle"}
            </button>
            <details className="user-menu">
              <summary aria-label="Hesap menüsü">
                <span className="avatar" aria-hidden="true">{initialsOf(user.name)}</span>
                <span className="user-name">{user.name}</span>
              </summary>
              <div className="user-pop">
                <div className="who">
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                </div>
                <button className="btn light full" onClick={onLogout}>
                  Çıkış yap
                </button>
              </div>
            </details>
          </div>
        </div>
      </header>

      {/* ------------------------- İçerik ------------------------- */}
      <main className="content">
        <div className="page-head">
          <h1>{headTitle}</h1>
          <p>{headSentence}</p>
        </div>

        {retrainStatus && (
          <div className={`notice ${retrainStatus.error ? "error" : "info"}`} role="status">
            <div>
              <strong>
                {retrainStatus.error ? "Model güncellenemedi" : "Kategori önerme modeli güncellendi"}
              </strong>
              <p>
                {retrainStatus.error
                  ? retrainStatus.error
                  : `${retrainStatus.metrics.total_records} kayıtla yeniden eğitildi. Doğruluk ölçüsü (F1): %${retrainStatus.metrics.cv_macro_f1}`}
              </p>
            </div>
            <button className="btn light" onClick={() => setRetrainStatus(null)}>
              Kapat
            </button>
          </div>
        )}

        {activeAlert && (
          <div className={`notice ${activeAlert.status}`} role="alert">
            <div>
              <strong>{activeAlert.message.replace(/\s*\([^)]*\)/g, "")}</strong>
              {activeAlert.suggestion && <p>{activeAlert.suggestion}</p>}
            </div>
            <button className="btn light" onClick={() => setActiveAlert(null)}>
              Kapat
            </button>
          </div>
        )}

        {/* ======================= GENEL BAKIŞ ======================= */}
        {activeTab === "overview" && (
          <>
            <section className="summary" aria-label="Özet">
              <div className="summary-item">
                <div className="label">{isAll ? "Toplam harcama" : `${selLabel} harcaması`}</div>
                <div className="value num">{money(totalSpent)} TL</div>
                <div className="sub">{displayedTransactions.length} işlem</div>
              </div>
              <div className="summary-item">
                <div className="label">Önceki aya göre</div>
                {!isAll && prevTotal > 0 ? (
                  <>
                    <div className={`value num ${change > 0 ? "up" : "down"}`}>
                      {change > 0 ? "+" : "−"}
                      {money(Math.abs(change))} TL
                    </div>
                    <div className="sub num">
                      %{changePct} {change > 0 ? "artış" : "azalış"} ({labelOf(prevPeriod)}: {money(prevTotal)} TL)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="value">-</div>
                    <div className="sub">Karşılaştırılacak önceki ay yok</div>
                  </>
                )}
              </div>
              <div className="summary-item">
                <div className="label">Gelecek ay tahmini</div>
                <div className="value num">{money(forecast?.predicted_next_month_total)} TL</div>
                <div className="sub">{nextPeriod ? labelOf(nextPeriod) : "Veri biriktikçe hesaplanır"}</div>
              </div>
              <div className="summary-item">
                <div className="label">Kalan bütçe</div>
                {budgets.length === 0 ? (
                  <>
                    <div className="value">-</div>
                    <div className="sub">Bu dönem için limit tanımlanmadı</div>
                  </>
                ) : (
                  <>
                    <div className={`value num ${remainingBudget < 0 ? "up" : ""}`}>{money(remainingBudget)} TL</div>
                    <div className="sub">
                      {exceededCount > 0 ? (
                        <span className="bad-text">{exceededCount} limit aşıldı</span>
                      ) : warningCount > 0 ? (
                        <span className="warn-text">{warningCount} limit sınıra yaklaştı</span>
                      ) : (
                        `Toplam limitin %${budgetUsagePct}'i kullanıldı`
                      )}
                    </div>
                  </>
                )}
              </div>
            </section>

            <section className="panel flush" aria-labelledby="cat-title">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title" id="cat-title">Kategorilere göre harcama</h2>
                  <p className="panel-sub">
                    {isAll ? "Tüm dönemler" : selLabel} için kategori toplamları
                    {!isAll && " ve limit durumu"}
                  </p>
                </div>
                {!isAll && (
                  <button className="link-btn" onClick={() => setActiveTab("budgets")}>
                    Limitleri düzenle
                  </button>
                )}
              </div>
              {categoryRows.length === 0 ? (
                <div className="empty">
                  <strong>Bu dönemde harcama yok</strong>
                  Aşağıdaki formdan harcama ekleyebilirsiniz.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th className="right">Harcama</th>
                        <th className="right">Pay</th>
                        {!isAll && <th className="right">Limit</th>}
                        {!isAll && <th className="right">Kalan</th>}
                        {!isAll && <th>Durum</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {categoryRows.map((c) => (
                        <tr key={c.name}>
                          <td>{c.name}</td>
                          <td className="right num amount">{money(c.total)} TL</td>
                          <td className="right num muted">
                            {totalSpent > 0 ? `%${Math.round((c.total / totalSpent) * 100)}` : "-"}
                          </td>
                          {!isAll && (
                            <td className="right num muted">{c.budget ? `${money(c.budget.monthly_limit)} TL` : "-"}</td>
                          )}
                          {!isAll && (
                            <td className={`right num ${c.budget && c.budget.monthly_limit - c.total < 0 ? "bad-text" : ""}`}>
                              {c.budget ? `${money(c.budget.monthly_limit - c.total)} TL` : "-"}
                            </td>
                          )}
                          {!isAll && (
                            <td>
                              {c.budget ? (
                                <span className={`chip ${c.budget.status}`}>
                                  {STATUS_TEXT[c.budget.status]} (%{c.budget.usage_percent})
                                </span>
                              ) : (
                                <span className="muted">Limit yok</span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Toplam</td>
                        <td className="right num">{money(totalSpent)} TL</td>
                        <td className="right num muted">{totalSpent > 0 ? "%100" : "-"}</td>
                        {!isAll && <td className="right num muted">{budgets.length ? `${money(totalBudgetLimit)} TL` : "-"}</td>}
                        {!isAll && (
                          <td className={`right num ${remainingBudget < 0 ? "bad-text" : ""}`}>
                            {budgets.length ? `${money(remainingBudget)} TL` : "-"}
                          </td>
                        )}
                        {!isAll && <td />}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>

            <div className="grid-work">
              {/* Harcama formu */}
              <section className="panel" aria-labelledby="form-title">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title" id="form-title">Yeni harcama</h2>
                    <p className="panel-sub">Açıklamayı yazınca kategori otomatik önerilir.</p>
                  </div>
                </div>

                <form className="form" onSubmit={handleSubmit}>
                  <div className="field">
                    <label htmlFor="f-title">Açıklama</label>
                    <input
                      id="f-title"
                      type="text"
                      placeholder="Örnek: Migros market alışverişi"
                      value={title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      required
                    />
                  </div>

                  {isPredicting && <div className="ai-note waiting">Kategori belirleniyor…</div>}

                  {!isPredicting && aiSuggestion && (
                    <div className={`ai-note ${aiSuggestion.is_low_confidence ? "unsure" : "sure"}`} aria-live="polite">
                      <div className="row">
                        <span>
                          Önerilen kategori: <strong>{aiSuggestion.predicted_category}</strong>
                        </span>
                        <span className="num nowrap">%{(aiSuggestion.confidence * 100).toFixed(0)} güven</span>
                      </div>
                      <div className="sub">
                        {aiSuggestion.is_low_confidence
                          ? "Öneri güvenilir değil. Lütfen kategoriyi aşağıdan seçin."
                          : "Kategori otomatik seçildi, isterseniz değiştirebilirsiniz."}
                      </div>
                    </div>
                  )}

                  {!isPredicting && aiError && <div className="ai-note error">{aiError}</div>}

                  <div className="field">
                    <label htmlFor="f-amount">Tutar (TL)</label>
                    <input
                      id="f-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      inputMode="decimal"
                      placeholder="0,00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="f-date">Tarih</label>
                    <input
                      id="f-date"
                      type="date"
                      value={transactionDate}
                      onChange={(e) => setTransactionDate(e.target.value)}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="f-cat">Kategori</label>
                    <select id="f-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button type="submit" className="btn full">
                    Harcamayı kaydet
                  </button>
                </form>
              </section>

              {/* Harcama listesi */}
              <section className="panel" aria-labelledby="list-title" style={{ padding: 0, overflow: "hidden" }}>
                <div className="panel-head" style={{ padding: "20px 24px 0" }}>
                  <div>
                    <h2 className="panel-title" id="list-title">Harcamalar</h2>
                    <p className="panel-sub">
                      {displayedTransactions.length} işlem, tutara göre büyükten küçüğe
                    </p>
                  </div>
                </div>

                {displayedTransactions.length === 0 ? (
                  <div className="empty">
                    <strong>Bu dönemde harcama yok</strong>
                    Soldaki formdan ilk harcamanızı ekleyebilirsiniz.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Tarih</th>
                          <th>Açıklama</th>
                          <th>Kategori</th>
                          <th className="right">Tutar</th>
                          <th className="right">
                            <span className="sr-only">İşlem</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedTransactions.map((t) => (
                          <tr key={t.id}>
                            <td className="muted">{formatTxDate(t.transaction_date)}</td>
                            <td>{t.title}</td>
                            <td className="muted">
                              {t.category_name || "Kategorisiz"}
                            </td>
                            <td className="right amount num">{money(t.amount)} TL</td>
                            <td className="right">
                              <button
                                className="icon-btn"
                                onClick={() => handleDelete(t.id)}
                                aria-label={`${t.title} harcamasını sil`}
                                title="Sil"
                              >
                                <Icon name="trash" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* ======================= BÜTÇE YÖNETİMİ ======================= */}
        {activeTab === "budgets" && (
          <>
            {!isAll && budgets.length > 0 && (
              <section className="summary" aria-label="Bütçe özeti">
                <div className="summary-item">
                  <div className="label">Toplam limit</div>
                  <div className="value num">{money(totalBudgetLimit)} TL</div>
                  <div className="sub">{budgets.length} kategori</div>
                </div>
                <div className="summary-item">
                  <div className="label">Harcanan</div>
                  <div className="value num">{money(totalBudgetSpent)} TL</div>
                  <div className="sub">Limitin %{budgetUsagePct}'i</div>
                </div>
                <div className="summary-item">
                  <div className="label">Kalan</div>
                  <div className={`value num ${remainingBudget < 0 ? "up" : ""}`}>{money(remainingBudget)} TL</div>
                  <div className="sub">{selLabel} sonuna kadar</div>
                </div>
                <div className="summary-item">
                  <div className="label">Durum</div>
                  <div className="value">
                    {exceededCount ? (
                      <span className="bad-text">{exceededCount} limit aşıldı</span>
                    ) : warningCount ? (
                      <span className="warn-text">{warningCount} limit sınırda</span>
                    ) : (
                      <span className="ok-text">Hepsi yolunda</span>
                    )}
                  </div>
                  <div className="sub">%80'e ulaşınca uyarı verilir</div>
                </div>
              </section>
            )}

            <div className="grid-work">
              <section className="panel" aria-labelledby="limit-title">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title" id="limit-title">Limit belirle</h2>
                    <p className="panel-sub">{isAll ? "Önce bir ay seçin" : `${selLabel} için`}</p>
                  </div>
                </div>
                {isAll ? (
                  <div className="empty" style={{ padding: "12px 0" }}>
                    Limit eklemek için üst bantta bir ay seçin.
                  </div>
                ) : (
                  <form className="form" onSubmit={handleSaveBudget}>
                    <div className="field">
                      <label htmlFor="b-cat">Kategori</label>
                      <select id="b-cat" value={budgetCategoryId} onChange={(e) => setBudgetCategoryId(e.target.value)}>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="b-limit">Aylık limit (TL)</label>
                      <input
                        id="b-limit"
                        type="number"
                        step="0.01"
                        min="0.01"
                        placeholder="0,00"
                        value={monthlyLimit}
                        onChange={(e) => setMonthlyLimit(e.target.value)}
                        required
                      />
                      <div className="help">Aynı kategoriye tekrar kaydederseniz limit güncellenir.</div>
                    </div>
                    <button type="submit" className="btn full">
                      Limiti kaydet
                    </button>
                  </form>
                )}
              </section>

              <section className="panel" aria-labelledby="limits-title" style={{ padding: 0, overflow: "hidden" }}>
                <div className="panel-head" style={{ padding: "20px 24px 0" }}>
                  <div>
                    <h2 className="panel-title" id="limits-title">Limitler</h2>
                    <p className="panel-sub">En çok kullanılan limit en üstte</p>
                  </div>
                </div>
                {sortedBudgets.length === 0 ? (
                  <div className="empty">
                    <strong>Henüz limit yok</strong>
                    {isAll ? "Bir ay seçip limit ekleyebilirsiniz." : "Soldaki formdan ilk limitinizi ekleyin."}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Kategori</th>
                          {isAll && <th>Ay</th>}
                          <th className="right">Limit</th>
                          <th className="right">Harcanan</th>
                          <th className="right">Kalan</th>
                          <th style={{ width: 150 }}>Kullanım</th>
                          <th>Durum</th>
                          <th className="right">
                            <span className="sr-only">İşlem</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedBudgets.map((b) => {
                          const remaining = b.monthly_limit - b.spent_amount;
                          return (
                            <Fragment key={b.id}>
                              <tr>
                                <td>
                                  {b.category_name}
                                </td>
                                {isAll && (
                                  <td className="muted">{periodLabel(`${b.year}-${String(b.month).padStart(2, "0")}`)}</td>
                                )}
                                <td className="right num">{money(b.monthly_limit)}</td>
                                <td className="right num amount">{money(b.spent_amount)}</td>
                                <td className={`right num ${remaining < 0 ? "bad-text" : ""}`}>
                                  {remaining < 0 ? `−${money(-remaining)}` : money(remaining)}
                                </td>
                                <td>
                                  <div className="bar-track" title={`%${b.usage_percent}`}>
                                    <div
                                      className="bar-fill"
                                      style={{ width: `${Math.min(100, b.usage_percent)}%`, background: b.status === "exceeded" ? "var(--bad)" : b.status === "warning" ? "var(--warn)" : "var(--navy-2)" }}
                                    />
                                  </div>
                                  <div className="help num" style={{ marginTop: 3 }}>%{b.usage_percent}</div>
                                </td>
                                <td>
                                  <span className={`chip ${b.status}`}>{STATUS_TEXT[b.status]}</span>
                                </td>
                                <td className="right">
                                  <button
                                    className="icon-btn"
                                    onClick={() => handleDeleteBudget(b.id)}
                                    aria-label={`${b.category_name} limitini kaldır`}
                                    title="Limiti kaldır"
                                  >
                                    <Icon name="trash" />
                                  </button>
                                </td>
                              </tr>
                              {b.suggestion && (
                                <tr className="tip-row">
                                  <td colSpan={isAll ? 8 : 7}>
                                    <div className={`tip ${b.status}`}>{b.suggestion}</div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* ======================= DÖNEM TAHMİNİ ======================= */}
        {activeTab === "forecast" && forecast && (
          <>
            <section className="summary" aria-label="Tahmin özeti">
              <div className="summary-item">
                <div className="label">{nextPeriod ? `${labelOf(nextPeriod)} tahmini` : "Tahmin"}</div>
                <div className="value num">{money(forecast.predicted_next_month_total)} TL</div>
                <div className="sub">Beklenen toplam harcama</div>
              </div>
              <div className="summary-item">
                <div className="label">Son ay harcaması</div>
                <div className="value num">{money(lastMonth ? lastMonth.total : 0)} TL</div>
                <div className="sub">{lastMonth ? labelOf(lastMonth.period) : "-"}</div>
              </div>
              <div className="summary-item">
                <div className="label">Beklenen değişim</div>
                {lastMonth && lastMonth.total > 0 ? (
                  <>
                    <div className={`value num ${forecastChange > 0 ? "up" : "down"}`}>
                      {forecastChange > 0 ? "+" : "−"}
                      {money(Math.abs(forecastChange))} TL
                    </div>
                    <div className="sub">Son aya göre</div>
                  </>
                ) : (
                  <div className="value">-</div>
                )}
              </div>
              <div className="summary-item">
                <div className="label">Kullanılan veri</div>
                <div className="value num">{analyzed.length} ay</div>
                <div className="sub">
                  {!forecast.sufficient_data
                    ? "Veri birikiyor"
                    : analyzed.length >= TREND_MIN_MONTHS
                      ? "Eğilim analizi yapıldı"
                      : "Ağırlıklı ortalama kullanıldı"}
                </div>
              </div>
            </section>

            <div className="grid-2">
              <section className="panel flush" aria-labelledby="fc-title">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title" id="fc-title">Aylık harcamalar</h2>
                    <p className="panel-sub">Son aylar ve bir sonraki ay için tahmin</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Ay</th>
                        <th className="right">Toplam</th>
                        <th className="right">Önceki aya göre</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthRows.map((m) => (
                        <tr key={m.period} className={m.predicted ? "row-forecast" : ""}>
                          <td>
                            {labelOf(m.period)}
                            {m.predicted && <span className="tag">Tahmin</span>}
                          </td>
                          <td className="right num amount">{money(m.total)} TL</td>
                          <td className={`right num ${m.diff == null ? "muted" : m.diff > 0 ? "up" : "down"}`}>
                            {m.diff == null ? "-" : `${m.diff > 0 ? "+" : "−"}${money(Math.abs(m.diff))} TL`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details className="explain">
                  <summary>Bu tahmin nasıl hesaplanıyor?</summary>
                  <p>
                    {!forecast.sufficient_data
                      ? "Henüz yalnızca bir aylık veri olduğu için tahmin o ayın toplamına eşit alındı. İki aylık kayıt biriktiğinde ağırlıklı ortalama devreye girer."
                      : analyzed.length >= TREND_MIN_MONTHS
                        ? `Son ${analyzed.length} ayın toplam harcamaları kullanıldı. İki yöntemin ortalaması alındı: doğrusal regresyon aylar arasındaki artış veya azalış eğilimini devam ettirir, ağırlıklı ortalama ise son aylara daha fazla önem verir.`
                        : `Son ${analyzed.length} ayın toplam harcamaları, son aylara daha fazla ağırlık verilerek ortalandı. Artış veya azalış eğilimi ${TREND_MIN_MONTHS} aylık kayıt biriktiğinde hesaba katılır; daha kısa geçmişte eğilim tahmini yanıltıcı olabildiği için kullanılmaz.`}
                  </p>
                </details>
              </section>

              <section className="panel flush" aria-labelledby="fc-cat-title">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title" id="fc-cat-title">Kategori bazında tahmin</h2>
                    <p className="panel-sub">{nextPeriod ? `${labelOf(nextPeriod)} için beklenen harcama` : ""}</p>
                  </div>
                </div>
                {(forecast.category_forecasts || []).length === 0 ? (
                  <div className="empty">
                    <strong>Henüz tahmin yok</strong>
                    Harcama ekledikçe kategori tahminleri burada görünür.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Kategori</th>
                          <th className="right">Tahmin</th>
                          <th className="right">Pay</th>
                        </tr>
                      </thead>
                      <tbody>
                        {forecast.category_forecasts.map((c) => (
                          <tr key={c.category_name}>
                            <td>{c.category_name}</td>
                            <td className="right num amount">{money(c.predicted_amount)} TL</td>
                            <td className="right num muted">
                              {catForecastTotal > 0 ? `%${Math.round((c.predicted_amount / catForecastTotal) * 100)}` : "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
