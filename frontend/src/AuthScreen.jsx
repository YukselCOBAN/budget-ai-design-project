import { useState } from "react";
import axios from "axios";
import Logo from "./Logo.jsx";

// Giriş ve kayıt ekranı. Başarılı olunca onAuth({ token, user }) çağrılır.
export default function AuthScreen({ apiUrl, onAuth, notice }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isRegister = mode === "register";

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setPassword("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = isRegister
        ? await axios.post(`${apiUrl}/auth/register`, { name, email, password })
        : await axios.post(`${apiUrl}/auth/login`, { email, password });
      onAuth(res.data);
    } catch (err) {
      setError(
        err?.response?.data?.error ||
          "Sunucuya ulaşılamadı. Arka uç sunucusunun çalıştığından emin olun.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <Logo />
            <span>
              Kese
              <small>Kişisel bütçe yönetimi</small>
            </span>
          </div>
        </div>
      </header>

      <main className="auth-main">
        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">{isRegister ? "Hesap oluştur" : "Giriş yap"}</h1>
          <p className="auth-lead">
            {isRegister
              ? "Harcamalarınız ve limitleriniz yalnızca sizin hesabınızda tutulur."
              : "Harcamalarınızı ve bütçenizi görmek için hesabınıza giriş yapın."}
          </p>

          {notice && !error && <div className="auth-msg info">{notice}</div>}
          {error && (
            <div className="auth-msg error" role="alert">
              {error}
            </div>
          )}

          <form className="form" onSubmit={handleSubmit} noValidate={false}>
            {isRegister && (
              <div className="field">
                <label htmlFor="a-name">Ad soyad</label>
                <input
                  id="a-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  minLength={2}
                  maxLength={80}
                  required
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="a-email">E-posta</label>
              <input
                id="a-email"
                type="email"
                autoComplete="email"
                placeholder="ornek@eposta.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="a-password">Şifre</label>
              <div className="password-wrap">
                <input
                  id="a-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={isRegister ? 8 : undefined}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                >
                  {showPassword ? "Gizle" : "Göster"}
                </button>
              </div>
              {isRegister && <div className="help">En az 8 karakter; en az bir harf ve bir rakam.</div>}
            </div>

            <button type="submit" className="btn full" disabled={busy}>
              {busy ? "Lütfen bekleyin…" : isRegister ? "Hesap oluştur" : "Giriş yap"}
            </button>
          </form>

          <div className="auth-switch">
            {isRegister ? (
              <>
                Zaten hesabınız var mı?{" "}
                <button className="link-btn" onClick={() => switchMode("login")}>
                  Giriş yapın
                </button>
              </>
            ) : (
              <>
                Hesabınız yok mu?{" "}
                <button className="link-btn" onClick={() => switchMode("register")}>
                  Hesap oluşturun
                </button>
              </>
            )}
          </div>
        </section>

        {!isRegister && (
          <p className="auth-demo">
            Denemek için hazır hesap: <strong>demo@kese.app</strong>, şifre <strong>Demo1234</strong>
          </p>
        )}
      </main>
    </div>
  );
}
