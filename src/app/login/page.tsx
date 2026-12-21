"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, PackageCheck } from "lucide-react";
import { InstallAppButton } from "@/components/install-app-button";
import { LanguageToggle } from "@/components/language-toggle";
import { homeRouteForRole } from "@/lib/roles";
import { isSupabaseConfigured, supabase } from "@/lib/supabase/client";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

const LOGIN_LOCKED_UNTIL_KEY = "expedicao-login-locked-until";

function readLockedUntil(): number {
  if (typeof window === "undefined") return 0;
  const raw = window.sessionStorage.getItem(LOGIN_LOCKED_UNTIL_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
}

function writeLockedUntil(timestamp: number) {
  if (typeof window === "undefined") return;
  if (timestamp > Date.now()) {
    window.sessionStorage.setItem(LOGIN_LOCKED_UNTIL_KEY, String(timestamp));
  } else {
    window.sessionStorage.removeItem(LOGIN_LOCKED_UNTIL_KEY);
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { user, profile, loading } = useAuth();
  const { language, t } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const stored = readLockedUntil();
      const current = Date.now();
      if (stored > current) {
        setNow(current);
        setLockedUntil(stored);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (lockedUntil <= 0) return;

    const interval = window.setInterval(() => {
      const current = Date.now();
      if (current >= lockedUntil) {
        writeLockedUntil(0);
        setLockedUntil(0);
      } else {
        setNow(current);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [lockedUntil]);

  const secondsLeft = lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0;

  useEffect(() => {
    if (user && profile) {
      router.replace(homeRouteForRole(profile.role));
    }
  }, [profile, router, user]);

  function applyLockout(retryAfterSeconds: number) {
    const seconds = Math.max(1, retryAfterSeconds);
    const current = Date.now();
    const until = current + seconds * 1000;
    writeLockedUntil(until);
    setNow(current);
    setLockedUntil(until);
    setError("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || secondsLeft > 0) return;

    if (!supabase) {
      setError(t("configMissing"));
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const result = (await response.json().catch(() => null)) as {
        role?: string | null;
        session?: { access_token: string; refresh_token: string };
        error?: string;
        retryAfterSeconds?: number;
        attemptsRemaining?: number;
      } | null;

      if (response.status === 429 || result?.error === "RATE_LIMITED") {
        applyLockout(result?.retryAfterSeconds ?? 60);
        setPassword("");
        return;
      }

      if (result?.error === "CONFIG_MISSING") {
        setError(t("configMissing"));
        return;
      }

      if (!response.ok || !result?.session) {
        const remaining = result?.attemptsRemaining;
        if (typeof remaining === "number" && remaining > 0 && remaining <= 2) {
          setError(
            language === "pt"
              ? `${t("loginError")} (${remaining} ${remaining === 1 ? "tentativa restante" : "tentativas restantes"})`
              : `${t("loginError")} (${remaining} ${remaining === 1 ? "attempt remaining" : "attempts remaining"})`,
          );
        } else {
          setError(t("loginError"));
        }
        return;
      }

      writeLockedUntil(0);
      setLockedUntil(0);

      // Refresh session start timestamp before establishing the new session so
      // an expired timestamp from a previous day never triggers an instant sign-out.
      try {
        window.localStorage.setItem("expedicao-session-started-at", String(Date.now()));
      } catch {
        // Ignore storage errors in private browsing modes.
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: result.session.access_token,
        refresh_token: result.session.refresh_token,
      });

      if (sessionError) {
        setError(t("loginNetworkError"));
        return;
      }

      router.replace(homeRouteForRole(result.role));
    } catch {
      setError(t("loginNetworkError"));
    } finally {
      setSubmitting(false);
    }
  }

  const rateLimitMessage =
    secondsLeft > 0
      ? language === "pt"
        ? `Muitas tentativas de login. Aguarde ${secondsLeft}s para tentar novamente.`
        : `Too many login attempts. Please wait ${secondsLeft}s before trying again.`
      : "";
  const displayedError = rateLimitMessage || error;

  // Show a clean app skeleton while checking saved session cookies or redirecting,
  // so logged-in users never see a flash of the login form.
  if (loading || user) {
    return (
      <main className="skeleton-shell" aria-busy="true" aria-label={t("loading")}>
        <aside className="skeleton-sidebar">
          <div className="skeleton-brand-row">
            <span className="brand-mark"><PackageCheck size={20} /></span>
            <div className="skeleton-line" style={{ width: 110, height: 16 }} />
          </div>
          <div className="skeleton-nav-list">
            <div className="skeleton-line" style={{ width: "100%", height: 38 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 38 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 38 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 38 }} />
          </div>
        </aside>
        <section className="skeleton-main">
          <div className="skeleton-header-block">
            <div className="skeleton-line" style={{ width: 110, height: 12 }} />
            <div className="skeleton-line" style={{ width: 240, height: 28, marginTop: 10 }} />
            <div className="skeleton-line" style={{ width: 300, height: 14, marginTop: 8 }} />
          </div>
          <div className="stats-grid">
            {[0, 1, 2, 3].map((i) => (
              <div className="stat-card skeleton-card" key={i}>
                <div className="skeleton-line" style={{ width: "55%", height: 13 }} />
                <div className="skeleton-line" style={{ width: "35%", height: 30, marginTop: 10 }} />
                <div className="skeleton-line" style={{ width: "75%", height: 12, marginTop: 8 }} />
              </div>
            ))}
          </div>
          <div className="panel skeleton-table-panel">
            {[0, 1, 2, 3].map((i) => (
              <div className="skeleton-table-row" key={i}>
                <div className="skeleton-line" style={{ width: "22%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "28%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "18%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "16%", height: 24 }} />
              </div>
            ))}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <section className="login-visual">
        <div className="login-brand">
          <span className="brand-mark light"><PackageCheck size={24} /></span>
          <span><strong>Expedição</strong><small>JANAMOR</small></span>
        </div>

        <div className="visual-copy">
          <span className="eyebrow">{t("loginEyebrow").toUpperCase()}</span>
          <h1>{t("loginHeroTitleLine1")}<br />{t("loginHeroTitleLine2")}</h1>
          <p>{t("loginHeroSubtitle")}</p>
        </div>

        <div className="visual-cards">
          <div className="visual-card">
            <span>01</span>
            <div>
              <b>{t("loginCardOneTitle")}</b>
              <small>{t("loginCardOneMeta")}</small>
            </div>
          </div>
          <div className="visual-card">
            <span className="success">✓</span>
            <div>
              <b>{t("loginCardTwoTitle")}</b>
              <small>{t("loginCardTwoMeta")}</small>
            </div>
          </div>
        </div>
      </section>

      <section className="login-form-side">
        <div className="login-language"><LanguageToggle /></div>
        <form className="login-form" onSubmit={handleSubmit}>
          <div className="login-mobile-logo">
            <span className="brand-mark"><PackageCheck size={20} /></span>
            <span><strong>Expedição</strong><small>Janamor</small></span>
          </div>
          <span className="eyebrow accent">{t("loginAccessEyebrow").toUpperCase()}</span>
          <h2>{t("loginTitle")}</h2>
          <p>{t("loginSubtitle")}</p>

          <label className="field">
            <span>{t("email")}</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nome@janamor.com.br"
              autoComplete="email"
              required
            />
          </label>

          <label className="field">
            <span>{t("password")}</span>
            <span className="password-wrap">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          {displayedError && <div className="form-error" role="alert">{displayedError}</div>}
          {!isSupabaseConfigured && <div className="config-note">{t("configMissing")}</div>}

          <button
            className="primary-button login-button"
            type="submit"
            disabled={submitting || secondsLeft > 0}
          >
            {submitting
              ? t("loading")
              : secondsLeft > 0
                ? `${t("loginLockedButton")} (${secondsLeft}s)`
                : t("signIn")}
            {secondsLeft === 0 && <ArrowRight size={18} />}
          </button>

          <div className="login-install-slot">
            <InstallAppButton />
          </div>
        </form>
      </section>
    </main>
  );
}
