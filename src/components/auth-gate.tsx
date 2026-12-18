"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, PackageCheck, ShieldAlert } from "lucide-react";
import type { UserRole } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

export function AuthGate({
  children,
  adminOnly = false,
  allowedRoles,
}: {
  children: React.ReactNode;
  adminOnly?: boolean;
  allowedRoles?: UserRole[];
}) {
  const { user, profile, loading } = useAuth();
  const { t } = useLanguage();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, router, user]);

  if (loading || !user) {
    return (
      <main className="skeleton-shell" aria-busy="true" aria-label={t("loading")}>
        <aside className="skeleton-sidebar">
          <div className="skeleton-brand-row">
            <span className="brand-mark"><PackageCheck size={20} /></span>
            <div className="skeleton-line" style={{ width: 110, height: 16 }} />
          </div>
          <div className="skeleton-nav-list">
            <div className="skeleton-line" style={{ width: "100%", height: 40 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 40 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 40 }} />
          </div>
        </aside>
        <section className="skeleton-main">
          <div className="skeleton-header-block">
            <div className="skeleton-line" style={{ width: 110, height: 12 }} />
            <div className="skeleton-line" style={{ width: 260, height: 28, marginTop: 10 }} />
            <div className="skeleton-line" style={{ width: 340, height: 14, marginTop: 8 }} />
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
            {[0, 1, 2, 3, 4].map((i) => (
              <div className="skeleton-table-row" key={i}>
                <div className="skeleton-line" style={{ width: "22%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "28%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "18%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "16%", height: 24 }} />
              </div>
            ))}
          </div>
          <div className="skeleton-sr-status">
            <LoaderCircle className="spin" size={15} />
            <span>{t("loading")}</span>
          </div>
        </section>
      </main>
    );
  }

  const requiredRoles = allowedRoles ?? (adminOnly ? (["admin"] as UserRole[]) : null);
  if (requiredRoles && (!profile || !requiredRoles.includes(profile.role))) {
    const fallbackHref =
      profile?.role === "screen"
        ? "/painel"
        : profile?.role === "delivery"
          ? "/entregador"
          : "/funcionario";
    return (
      <main className="centered-state">
        <div className="state-card">
          <span className="state-card-icon danger"><ShieldAlert size={24} /></span>
          <h2>{t("noAccess")}</h2>
          <Link className="primary-button" href={fallbackHref}>
            <ArrowLeft size={16} />
            {profile?.role === "screen" ? t("screen") : t("backToEmployee")}
          </Link>
        </div>
      </main>
    );
  }

  return children;
}
