"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ClipboardPlus, LayoutDashboard, LogOut, MonitorUp, PackageCheck, Truck } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { InstallAppButton } from "@/components/install-app-button";
import { LanguageToggle } from "@/components/language-toggle";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const isDelivery = profile?.role === "delivery";
  const homeHref = isDelivery ? "/entregador" : "/funcionario";

  const links = [
    { href: "/funcionario", label: t("employee"), icon: ClipboardPlus, show: !isDelivery },
    {
      href: "/administracao",
      label: t("administration"),
      icon: LayoutDashboard,
      show: profile?.role === "admin",
    },
    {
      href: "/entregador",
      label: language === "pt" ? "Entregador" : "Delivery",
      icon: Truck,
      show: profile?.role === "delivery" || profile?.role === "admin",
    },
    { href: "/painel", label: t("screen"), icon: MonitorUp, show: !isDelivery },
  ];

  const visibleLinks = links.filter((link) => link.show);
  const showMobileNav = visibleLinks.length > 1;

  const roleLabel =
    profile?.role === "admin"
      ? t("administration")
      : profile?.role === "delivery"
        ? language === "pt" ? "Entregador" : "Delivery"
        : t("employee");

  function isLinkActive(href: string) {
    return href === "/administracao" ? pathname.startsWith(href) : pathname === href;
  }

  async function signOut() {
    await supabase?.auth.signOut();
    router.replace("/login");
  }

  return (
    <div className={`app-layout${showMobileNav ? " has-mobile-nav" : ""}`}>
      <a className="skip-link" href="#main-content">
        {language === "pt" ? "Pular para o conteúdo principal" : "Skip to main content"}
      </a>
      <aside className="sidebar">
        <Link className="brand" href={homeHref}>
          <span className="brand-mark"><PackageCheck size={23} /></span>
          <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
        </Link>

        <nav className="sidebar-nav">
          {visibleLinks.map((link) => {
            const Icon = link.icon;
            const active = isLinkActive(link.href);
            return (
              <Link
                className={active ? "nav-link active" : "nav-link"}
                href={link.href}
                aria-current={active ? "page" : undefined}
                key={link.href}
              >
                <Icon size={19} />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <InstallAppButton />
          <LanguageToggle />
          <div className="user-card">
            <span className="avatar">{profile?.full_name?.slice(0, 2).toUpperCase() || "--"}</span>
            <span className="user-copy">
              <strong>{profile?.full_name || t("employee")}</strong>
              <small>{roleLabel}</small>
            </span>
            <button className="icon-button" type="button" onClick={signOut} title={t("signOut")} aria-label={t("signOut")}>
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      <div className="mobile-header">
        <Link className="brand" href={homeHref}>
          <span className="brand-mark"><PackageCheck size={20} /></span>
          <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
        </Link>
        <div className="mobile-actions">
          <InstallAppButton compact />
          <LanguageToggle compact />
          <button className="icon-button" type="button" onClick={signOut} title={t("signOut")} aria-label={t("signOut")}><LogOut size={18} /></button>
        </div>
      </div>

      <main id="main-content" className="main-content">{children}</main>

      {showMobileNav && (
        <nav className="mobile-nav">
          {visibleLinks.map((link) => {
            const Icon = link.icon;
            const active = isLinkActive(link.href);
            return (
              <Link className={active ? "active" : ""} href={link.href} aria-current={active ? "page" : undefined} key={link.href}>
                <Icon size={20} /><span>{link.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
