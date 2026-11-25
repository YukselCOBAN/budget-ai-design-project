import { useState, useEffect, useCallback } from "react";
import axios from "axios";

const API_URL = "http://localhost:5000/api";

export default function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedPeriod, setSelectedPeriod] = useState("2026-11");
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [forecast, setForecast] = useState(null);

  // Harcama Formu
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");

  // Bütçe Formu
  const [budgetCategoryId, setBudgetCategoryId] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [activeAlert, setActiveAlert] = useState(null);

  // Yapay Zekâ ve Model Durumu
  const [aiSuggestion, setAiSuggestion] = useState(null);
  const [isPredicting, setIsPredicting] = useState(false);
  const [isRetraining, setIsRetraining] = useState(false);
  const [retrainStatus, setRetrainStatus] = useState(null);

  const fetchData = useCallback(async () => {
    try {
      const [catRes, tranRes, budgetRes, forecastRes] = await Promise.all([
        axios.get(`${API_URL}/categories`),
        axios.get(`${API_URL}/transactions`),
        axios.get(`${API_URL}/budgets`, { params: { period: selectedPeriod } }),
        axios.get(`${API_URL}/forecast`, {
          params: { period: selectedPeriod },
        }),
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
    fetchData();
  }, [fetchData]);

  const handleTitleChange = (value) => {
    setTitle(value);
    if (value.trim().length < 3) {
      setAiSuggestion(null);
    }
  };

  useEffect(() => {
    if (title.trim().length < 3) return;

    const timer = setTimeout(async () => {
      try {
        setIsPredicting(true);
        const res = await axios.post(`${API_URL}/predict-category`, {
          title: title.trim(),
        });
        setAiSuggestion(res.data);
        if (res.data.category_id) {
          setCategoryId(res.data.category_id);
        }
      } catch (error) {
        console.error("Tahmin hatası:", error);
      } finally {
        setIsPredicting(false);
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [title]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title || !amount || !categoryId) return;

    try {
      const res = await axios.post(`${API_URL}/transactions`, {
        title,
        amount: parseFloat(amount),
        category_id: parseInt(categoryId),
      });

      setActiveAlert(res.data.budget_alert || null);
      setTitle("");
      setAmount("");
      setAiSuggestion(null);
      setSelectedPeriod("2026-11");
      fetchData();
    } catch (error) {
      console.error("Kayıt hatası:", error);
    }
  };

  const handleDelete = async (id) => {
    try {
      await axios.delete(`${API_URL}/transactions/${id}`);
      fetchData();
    } catch (error) {
      console.error("Silme hatası:", error);
    }
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    if (!budgetCategoryId || !monthlyLimit) return;

    try {
      await axios.post(`${API_URL}/budgets`, {
        category_id: parseInt(budgetCategoryId),
        monthly_limit: parseFloat(monthlyLimit),
        period: selectedPeriod,
      });
      setMonthlyLimit("");
      fetchData();
    } catch (error) {
      console.error("Bütçe kayıt hatası:", error);
    }
  };

  const handleDeleteBudget = async (id) => {
    try {
      await axios.delete(`${API_URL}/budgets/${id}`);
      fetchData();
    } catch (error) {
      console.error("Bütçe silme hatası:", error);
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
    } finally {
      setIsRetraining(false);
    }
  };

  const getYearMonth = (dateStr) => {
    if (!dateStr) return "2026-11";
    const d = new Date(dateStr);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  };

  const displayedTransactions = transactions
    .filter((t) => {
      if (selectedPeriod === "all") return true;
      return getYearMonth(t.transaction_date) === selectedPeriod;
    })
    .sort((a, b) => parseFloat(b.amount) - parseFloat(a.amount));

  const sortedBudgets = [...budgets].sort(
    (a, b) => b.usage_percent - a.usage_percent,
  );

  const selectedPeriodTotalSpent = displayedTransactions.reduce(
    (sum, t) => sum + parseFloat(t.amount || 0),
    0,
  );

  const selectedPeriodLabel =
    selectedPeriod === "2026-11"
      ? "KASIM 2026"
      : selectedPeriod === "2026-10"
        ? "EKİM 2026"
        : "TÜM DÖNEMLER";

  const totalBudgetLimit = budgets.reduce(
    (sum, b) => sum + parseFloat(b.monthly_limit || 0),
    0,
  );
  const exceededCount = budgets.filter((b) => b.status === "exceeded").length;

  const formatTxDate = (dateStr) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleDateString("tr-TR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const panelStyle = {
    backgroundColor: "#FFFFFF",
    border: "1px solid #CBD5E1",
    borderRadius: "0px",
  };

  const inputStyle = {
    width: "100%",
    boxSizing: "border-box",
    padding: "11px 14px",
    border: "1px solid #94A3B8",
    borderRadius: "0px",
    fontSize: "15px",
    color: "#0F172A",
    backgroundColor: "#FFFFFF",
    outline: "none",
  };

  const labelStyle = {
    display: "block",
    fontSize: "12.5px",
    fontWeight: "700",
    color: "#334155",
    marginBottom: "6px",
    letterSpacing: "0.05em",
  };

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        backgroundColor: "#EEF2F6",
        fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif",
        color: "#0F172A",
      }}
    >
      {/* SOL KURUMSAL MENÜ */}
      <aside
        style={{
          width: "260px",
          backgroundColor: "#0B132B",
          color: "#F8FAFC",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flexShrink: 0,
        }}
      >
        <div>
          <div
            style={{
              padding: "26px 24px",
              borderBottom: "1px solid #1C2541",
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <div
              style={{
                width: "12px",
                height: "24px",
                backgroundColor: "#10B981",
              }}
            />
            <div
              style={{
                fontSize: "18px",
                fontWeight: "800",
                letterSpacing: "0.04em",
                color: "#FFFFFF",
              }}
            >
              FİNANS YÖNETİMİ
            </div>
          </div>

          <nav style={{ display: "flex", flexDirection: "column" }}>
            {[
              { id: "overview", label: "Genel Bakış" },
              { id: "budgets", label: "Bütçe Yönetimi" },
              { id: "forecast", label: "Dönem Tahmini" },
            ].map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "16px 24px",
                    border: "none",
                    borderBottom: "1px solid #1C2541",
                    borderLeft: active
                      ? "4px solid #10B981"
                      : "4px solid transparent",
                    backgroundColor: active ? "#1C2541" : "transparent",
                    color: active ? "#FFFFFF" : "#CBD5E1",
                    fontSize: "15px",
                    fontWeight: active ? "700" : "500",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span>{item.label}</span>
                  {item.id === "budgets" && exceededCount > 0 && (
                    <span
                      style={{
                        backgroundColor: "#DC2626",
                        color: "#FFFFFF",
                        fontSize: "12px",
                        fontWeight: "700",
                        padding: "2px 8px",
                      }}
                    >
                      {exceededCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Model Eğitim Alanı */}
        <div
          style={{
            padding: "20px 24px",
            borderTop: "1px solid #1C2541",
            backgroundColor: "#070D1F",
          }}
        >
          <button
            onClick={handleRetrainModel}
            disabled={isRetraining}
            style={{
              width: "100%",
              backgroundColor: "#047857",
              color: "#FFFFFF",
              border: "none",
              borderRadius: "0px",
              padding: "12px 14px",
              fontSize: "14px",
              fontWeight: "700",
              cursor: isRetraining ? "not-allowed" : "pointer",
            }}
          >
            {isRetraining ? "Eğitiliyor..." : "Modeli Güncelle"}
          </button>

          {retrainStatus && (
            <div
              style={{
                marginTop: "10px",
                fontSize: "12.5px",
                color: "#34D399",
              }}
            >
              {retrainStatus.metrics.total_records} kayıt · F1 %
              {retrainStatus.metrics.cv_macro_f1}
            </div>
          )}
        </div>
      </aside>

      {/* ANA İÇERİK */}
      <main
        style={{
          flex: 1,
          padding: "28px 36px",
          maxWidth: "1280px",
        }}
      >
        {/* Üst Başlık ve Global Dönem Seçici */}
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "16px",
            paddingBottom: "18px",
            borderBottom: "2px solid #CBD5E1",
            marginBottom: "24px",
          }}
        >
          <h1
            style={{
              fontSize: "26px",
              fontWeight: "800",
              margin: 0,
              color: "#0F172A",
              letterSpacing: "-0.02em",
            }}
          >
            {activeTab === "overview" && "Genel Bakış"}
            {activeTab === "budgets" && "Bütçe Yönetimi"}
            {activeTab === "forecast" && "Dönem Tahmini"}
          </h1>

          {/* Tüm Menülerde Geçerli Dönem Seçici */}
          <div style={{ display: "flex", border: "1px solid #0B132B" }}>
            {[
              { id: "2026-11", label: "Kasım 2026" },
              { id: "2026-10", label: "Ekim 2026" },
              { id: "all", label: "Tümü" },
            ].map((period, index) => {
              const active = selectedPeriod === period.id;
              return (
                <button
                  key={period.id}
                  onClick={() => setSelectedPeriod(period.id)}
                  style={{
                    padding: "9px 18px",
                    border: "none",
                    borderRight: index < 2 ? "1px solid #0B132B" : "none",
                    backgroundColor: active ? "#0B132B" : "#FFFFFF",
                    color: active ? "#FFFFFF" : "#0F172A",
                    fontSize: "14px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  {period.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Uyarı Bandı */}
        {activeAlert && (
          <div
            style={{
              backgroundColor:
                activeAlert.status === "exceeded" ? "#FEF2F2" : "#FFFBEB",
              border: `1px solid ${
                activeAlert.status === "exceeded" ? "#DC2626" : "#D97706"
              }`,
              borderLeft: `6px solid ${
                activeAlert.status === "exceeded" ? "#DC2626" : "#D97706"
              }`,
              color: "#0F172A",
              padding: "14px 18px",
              marginBottom: "22px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "16px",
              fontSize: "15px",
            }}
          >
            <div>
              <strong>
                {activeAlert.message.replace(/\s*\([^)]*\)/g, "")}
              </strong>
              {activeAlert.suggestion && (
                <div style={{ marginTop: "4px", color: "#334155" }}>
                  {activeAlert.suggestion}
                </div>
              )}
            </div>
            <button
              onClick={() => setActiveAlert(null)}
              style={{
                background: "#0B132B",
                color: "#FFFFFF",
                border: "none",
                padding: "7px 14px",
                fontSize: "13px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              Kapat
            </button>
          </div>
        )}

        {/* 3 ÖZET GÖSTERGE KARTI */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: "20px",
            marginBottom: "24px",
          }}
        >
          <div
            style={{
              ...panelStyle,
              padding: "20px 24px",
              borderTop: "4px solid #0B132B",
            }}
          >
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: "700",
                color: "#475569",
                letterSpacing: "0.05em",
              }}
            >
              {selectedPeriodLabel} HARCAMASI
            </div>
            <div
              style={{
                fontSize: "30px",
                fontWeight: "800",
                color: "#0F172A",
                marginTop: "8px",
              }}
            >
              {selectedPeriodTotalSpent.toLocaleString("tr-TR", {
                minimumFractionDigits: 2,
              })}{" "}
              <span style={{ fontSize: "18px", fontWeight: "700" }}>TL</span>
            </div>
          </div>

          <div
            style={{
              ...panelStyle,
              padding: "20px 24px",
              borderTop: "4px solid #047857",
            }}
          >
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: "700",
                color: "#475569",
                letterSpacing: "0.05em",
              }}
            >
              GELECEK AY TAHMİNİ
            </div>
            <div
              style={{
                fontSize: "30px",
                fontWeight: "800",
                color: "#047857",
                marginTop: "8px",
              }}
            >
              {forecast
                ? forecast.predicted_next_month_total.toLocaleString("tr-TR", {
                    minimumFractionDigits: 2,
                  })
                : "0,00"}{" "}
              <span style={{ fontSize: "18px", fontWeight: "700" }}>TL</span>
            </div>
          </div>

          <div
            style={{
              ...panelStyle,
              padding: "20px 24px",
              borderTop: "4px solid #1D4ED8",
            }}
          >
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: "700",
                color: "#475569",
                letterSpacing: "0.05em",
              }}
            >
              BÜTÇE LİMİTİ
            </div>
            <div
              style={{
                fontSize: "30px",
                fontWeight: "800",
                color: "#1D4ED8",
                marginTop: "8px",
              }}
            >
              {totalBudgetLimit.toLocaleString("tr-TR", {
                minimumFractionDigits: 2,
              })}{" "}
              <span style={{ fontSize: "18px", fontWeight: "700" }}>TL</span>
            </div>
          </div>
        </div>

        {/* SEKME 1: GENEL BAKIŞ */}
        {activeTab === "overview" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "380px 1fr",
              gap: "24px",
              alignItems: "start",
            }}
          >
            {/* Harcama Giriş Formu */}
            <div style={{ ...panelStyle, padding: "24px" }}>
              <h2
                style={{
                  fontSize: "18px",
                  fontWeight: "800",
                  margin: "0 0 18px 0",
                  paddingBottom: "12px",
                  borderBottom: "1px solid #E2E8F0",
                  color: "#0F172A",
                }}
              >
                Harcama Ekle
              </h2>

              <form
                onSubmit={handleSubmit}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "16px",
                }}
              >
                <div>
                  <label style={labelStyle}>AÇIKLAMA</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    style={inputStyle}
                    required
                  />
                </div>

                {isPredicting && (
                  <div
                    style={{
                      fontSize: "14px",
                      color: "#334155",
                      backgroundColor: "#F1F5F9",
                      padding: "10px 12px",
                      borderLeft: "4px solid #64748B",
                    }}
                  >
                    Analiz ediliyor...
                  </div>
                )}

                {!isPredicting && aiSuggestion && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "14px",
                      backgroundColor: "#EFF6FF",
                      color: "#1E3A8A",
                      padding: "10px 12px",
                      border: "1px solid #BFDBFE",
                      borderLeft: "4px solid #1D4ED8",
                    }}
                  >
                    <strong>{aiSuggestion.predicted_category}</strong>
                    <span style={{ fontWeight: "700" }}>
                      %{(aiSuggestion.confidence * 100).toFixed(0)} ·{" "}
                      {aiSuggestion.total_latency_ms} ms
                    </span>
                  </div>
                )}

                <div>
                  <label style={labelStyle}>TUTAR</label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    style={inputStyle}
                    required
                  />
                </div>

                <div>
                  <label style={labelStyle}>KATEGORİ</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    style={{ ...inputStyle, cursor: "pointer" }}
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  style={{
                    marginTop: "4px",
                    backgroundColor: "#0B132B",
                    color: "#FFFFFF",
                    border: "none",
                    borderRadius: "0px",
                    padding: "13px 18px",
                    fontSize: "15px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  Kaydet
                </button>
              </form>
            </div>

            {/* Harcama Tablosu */}
            <div style={panelStyle}>
              <div
                style={{
                  padding: "18px 24px",
                  borderBottom: "1px solid #CBD5E1",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <h2
                  style={{
                    fontSize: "18px",
                    fontWeight: "800",
                    margin: 0,
                    color: "#0F172A",
                  }}
                >
                  Harcamalar
                </h2>
                <span
                  style={{
                    fontSize: "13px",
                    fontWeight: "700",
                    color: "#334155",
                    backgroundColor: "#F1F5F9",
                    padding: "4px 12px",
                    border: "1px solid #CBD5E1",
                  }}
                >
                  {displayedTransactions.length} Kayıt
                </span>
              </div>

              {displayedTransactions.length === 0 ? (
                <div
                  style={{
                    padding: "48px 24px",
                    textAlign: "center",
                    fontSize: "15px",
                    color: "#64748B",
                  }}
                >
                  Kayıt bulunmuyor.
                </div>
              ) : (
                <div style={{ maxHeight: "420px", overflowY: "auto" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      textAlign: "left",
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          backgroundColor: "#F8FAFC",
                          borderBottom: "2px solid #CBD5E1",
                          fontSize: "13px",
                          color: "#334155",
                          letterSpacing: "0.04em",
                        }}
                      >
                        <th style={{ padding: "14px 20px", fontWeight: "700" }}>
                          TARİH
                        </th>
                        <th style={{ padding: "14px 16px", fontWeight: "700" }}>
                          AÇIKLAMA
                        </th>
                        <th style={{ padding: "14px 16px", fontWeight: "700" }}>
                          KATEGORİ
                        </th>
                        <th
                          style={{
                            padding: "14px 16px",
                            fontWeight: "700",
                            textAlign: "right",
                          }}
                        >
                          TUTAR
                        </th>
                        <th
                          style={{
                            padding: "14px 20px",
                            fontWeight: "700",
                            textAlign: "right",
                          }}
                        >
                          İŞLEM
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedTransactions.map((t) => (
                        <tr
                          key={t.id}
                          style={{
                            borderBottom: "1px solid #E2E8F0",
                            fontSize: "15px",
                          }}
                        >
                          <td
                            style={{
                              padding: "14px 20px",
                              fontSize: "13.5px",
                              fontWeight: "600",
                              color: "#475569",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {formatTxDate(t.transaction_date)}
                          </td>
                          <td
                            style={{
                              padding: "14px 16px",
                              fontWeight: "600",
                              color: "#0F172A",
                            }}
                          >
                            {t.title}
                          </td>
                          <td style={{ padding: "14px 16px" }}>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "4px 10px",
                                fontSize: "13px",
                                fontWeight: "700",
                                backgroundColor: "#F1F5F9",
                                color: "#1E293B",
                                border: "1px solid #CBD5E1",
                              }}
                            >
                              {t.category_name || "Kategorisiz"}
                            </span>
                          </td>
                          <td
                            style={{
                              padding: "14px 16px",
                              textAlign: "right",
                              fontWeight: "800",
                              color: "#0F172A",
                            }}
                          >
                            {parseFloat(t.amount).toLocaleString("tr-TR", {
                              minimumFractionDigits: 2,
                            })}{" "}
                            TL
                          </td>
                          <td
                            style={{ padding: "14px 20px", textAlign: "right" }}
                          >
                            <button
                              onClick={() => handleDelete(t.id)}
                              style={{
                                backgroundColor: "#FFFFFF",
                                border: "1px solid #DC2626",
                                color: "#DC2626",
                                padding: "5px 12px",
                                fontSize: "13px",
                                fontWeight: "700",
                                cursor: "pointer",
                              }}
                            >
                              Sil
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SEKME 2: BÜTÇE YÖNETİMİ */}
        {activeTab === "budgets" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "380px 1fr",
              gap: "24px",
              alignItems: "start",
            }}
          >
            <div style={{ ...panelStyle, padding: "24px" }}>
              <h2
                style={{
                  fontSize: "18px",
                  fontWeight: "800",
                  margin: "0 0 18px 0",
                  paddingBottom: "12px",
                  borderBottom: "1px solid #E2E8F0",
                  color: "#0F172A",
                }}
              >
                Limit Ekle
              </h2>

              <form
                onSubmit={handleSaveBudget}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "16px",
                }}
              >
                <div>
                  <label style={labelStyle}>KATEGORİ</label>
                  <select
                    value={budgetCategoryId}
                    onChange={(e) => setBudgetCategoryId(e.target.value)}
                    style={inputStyle}
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={labelStyle}>AYLIK LİMİT</label>
                  <input
                    type="number"
                    step="0.01"
                    value={monthlyLimit}
                    onChange={(e) => setMonthlyLimit(e.target.value)}
                    style={inputStyle}
                    required
                  />
                </div>

                <button
                  type="submit"
                  style={{
                    backgroundColor: "#0B132B",
                    color: "#FFFFFF",
                    border: "none",
                    borderRadius: "0px",
                    padding: "13px 18px",
                    fontSize: "15px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  Kaydet
                </button>
              </form>
            </div>

            <div
              style={{ display: "flex", flexDirection: "column", gap: "16px" }}
            >
              {sortedBudgets.length === 0 ? (
                <div
                  style={{
                    ...panelStyle,
                    padding: "40px",
                    textAlign: "center",
                    fontSize: "15px",
                    color: "#64748B",
                  }}
                >
                  Kayıt bulunmuyor.
                </div>
              ) : (
                sortedBudgets.map((b) => {
                  const barColor =
                    b.status === "exceeded"
                      ? "#DC2626"
                      : b.status === "warning"
                        ? "#D97706"
                        : "#047857";

                  return (
                    <div
                      key={b.id}
                      style={{ ...panelStyle, padding: "22px 24px" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "12px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                          }}
                        >
                          <span style={{ fontWeight: "800", fontSize: "17px" }}>
                            {b.category_name}
                          </span>
                          <span
                            style={{
                              fontSize: "13px",
                              fontWeight: "700",
                              color: "#FFFFFF",
                              backgroundColor: barColor,
                              padding: "3px 10px",
                            }}
                          >
                            %{b.usage_percent}
                          </span>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "16px",
                          }}
                        >
                          <span style={{ fontSize: "15px" }}>
                            <strong>
                              {b.spent_amount.toLocaleString("tr-TR", {
                                minimumFractionDigits: 2,
                              })}{" "}
                              TL
                            </strong>{" "}
                            /{" "}
                            {b.monthly_limit.toLocaleString("tr-TR", {
                              minimumFractionDigits: 2,
                            })}{" "}
                            TL
                          </span>
                          <button
                            onClick={() => handleDeleteBudget(b.id)}
                            style={{
                              backgroundColor: "#FFFFFF",
                              border: "1px solid #94A3B8",
                              color: "#334155",
                              padding: "5px 12px",
                              fontSize: "13px",
                              fontWeight: "700",
                              cursor: "pointer",
                            }}
                          >
                            Kaldır
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          width: "100%",
                          height: "12px",
                          backgroundColor: "#E2E8F0",
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, b.usage_percent)}%`,
                            height: "100%",
                            backgroundColor: barColor,
                          }}
                        />
                      </div>

                      {b.suggestion && (
                        <div
                          style={{
                            marginTop: "14px",
                            padding: "12px 16px",
                            backgroundColor:
                              b.status === "exceeded" ? "#FEF2F2" : "#FFFBEB",
                            borderLeft: `4px solid ${barColor}`,
                            color: "#0F172A",
                            fontSize: "14.5px",
                            lineHeight: "1.5",
                          }}
                        >
                          {b.suggestion}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* SEKME 3: DÖNEM TAHMİNİ */}
        {activeTab === "forecast" && forecast && (
          <div style={{ ...panelStyle, padding: "28px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                paddingBottom: "20px",
                borderBottom: "1px solid #CBD5E1",
                marginBottom: "22px",
              }}
            >
              <h2 style={{ fontSize: "20px", fontWeight: "800", margin: 0 }}>
                Kategori Tahminleri
              </h2>

              <div
                style={{
                  fontSize: "30px",
                  fontWeight: "800",
                  color: "#047857",
                }}
              >
                {forecast.predicted_next_month_total.toLocaleString("tr-TR", {
                  minimumFractionDigits: 2,
                })}{" "}
                TL
              </div>
            </div>

            {forecast.category_forecasts &&
              forecast.category_forecasts.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: "16px",
                  }}
                >
                  {forecast.category_forecasts.map((cf, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "18px 20px",
                        border: "1px solid #CBD5E1",
                        borderLeft: "4px solid #0B132B",
                        backgroundColor: "#F8FAFC",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "14px",
                          fontWeight: "700",
                          color: "#334155",
                        }}
                      >
                        {cf.category_name}
                      </div>
                      <div
                        style={{
                          fontSize: "22px",
                          fontWeight: "800",
                          color: "#0F172A",
                          marginTop: "6px",
                        }}
                      >
                        {cf.predicted_amount.toLocaleString("tr-TR", {
                          minimumFractionDigits: 2,
                        })}{" "}
                        TL
                      </div>
                    </div>
                  ))}
                </div>
              )}
          </div>
        )}
      </main>
    </div>
  );
}
