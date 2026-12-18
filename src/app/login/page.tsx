"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, PackageCheck } from "lucide-react";
import { InstallAppButton } from "@/components/install-app-button";
import { LanguageToggle } from "@/components/language-toggle";
import { isSupabaseConfigured, supabase } from "@/lib/supabase/client";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

function homeRouteForRole(role?: string | null) {
  if (role === "admin") return "/administracao";
  if (role === "delivery") return "/entregador";
  if (role === "screen") return "/painel";
  return "/funcionario";
}

export default function LoginPage() {
  const router = useRouter();
  const { user, profile } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user && profile) {
      router.replace(homeRouteForRole(profile.role));
    }
  }, [profile, router, user]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) {
      setError(t("configMissing"));
      return;
    }
    setSubmitting(true);
    setError("");
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) setError(t("loginError"));
    else if (data.user) {
      const { data: userProfile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .single();
      router.replace(homeRouteForRole(userProfile?.role));
    }
    setSubmitting(false);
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

          {error && <div className="form-error" role="alert">{error}</div>}
          {!isSupabaseConfigured && <div className="config-note">{t("configMissing")}</div>}

          <button className="primary-button login-button" type="submit" disabled={submitting}>
            {submitting ? t("loading") : t("signIn")}<ArrowRight size={18} />
          </button>

          <div className="login-install-slot">
            <InstallAppButton />
          </div>
        </form>
      </section>
    </main>
  );
}
