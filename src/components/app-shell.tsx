"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Archive,
  CalendarCheck2,
  ClipboardList,
  ClipboardPlus,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MonitorUp,
  PackageCheck,
  Settings,
  Truck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { homeRouteForRole, roleDisplayName } from "@/lib/roles";
import { supabase } from "@/lib/supabase/client";
import type { Language, UserRole } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { InstallAppButton } from "@/components/install-app-button";
import { LanguageToggle } from "@/components/language-toggle";

interface NavItem {
  href: string;
  label: string;
  mobileLabel?: string;
  icon: LucideIcon;
  matchPrefix?: boolean;
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

function getSidebarGroups(role: UserRole | undefined, language: Language): NavGroup[] {
  const pt = language === "pt";

  if (role === "admin") {
    return [
      {
        id: "admin",
        title: pt ? "Administração" : "Administration",
        items: [
          { href: "/administracao", label: pt ? "Solicitações" : "Requests", icon: ClipboardList },
          { href: "/administracao/historico", label: pt ? "Concluídos" : "Completed", icon: CalendarCheck2 },
          { href: "/administracao/arquivo", label: pt ? "Arquivo" : "Archive", icon: Archive },
          { href: "/administracao/equipe", label: pt ? "Equipe" : "Team", icon: Users },
          { href: "/administracao/alertas", label: pt ? "Alertas" : "Alerts", icon: Megaphone },
          { href: "/administracao/painel", label: pt ? "Configurações" : "Settings", icon: Settings },
        ],
      },
      {
        id: "operations",
        title: pt ? "Operação" : "Operations",
        items: [
          { href: "/funcionario", label: pt ? "Funcionário" : "Employee", icon: ClipboardPlus },
          { href: "/entregador", label: pt ? "Entregador" : "Delivery", icon: Truck },
          { href: "/painel", label: pt ? "Painel da loja" : "Store screen", icon: MonitorUp },
        ],
      },
    ];
  }

  if (role === "delivery") {
    return [
      {
        id: "delivery",
        title: pt ? "Operação" : "Operations",
        items: [{ href: "/entregador", label: pt ? "Entregador" : "Delivery", icon: Truck }],
      },
    ];
  }

  return [
    {
      id: "employee",
      title: pt ? "Operação" : "Operations",
      items: [
        { href: "/funcionario", label: pt ? "Solicitações" : "Requests", icon: ClipboardPlus },
        { href: "/painel", label: pt ? "Painel da loja" : "Store screen", icon: MonitorUp },
      ],
    },
  ];
}

function getMobileTabs(role: UserRole | undefined, language: Language): NavItem[] {
  const pt = language === "pt";

  if (role === "admin") {
    return [
      { href: "/administracao", label: pt ? "Administração" : "Administration", mobileLabel: "Admin", icon: LayoutDashboard, matchPrefix: true },
      { href: "/funcionario", label: pt ? "Funcionário" : "Employee", mobileLabel: pt ? "Pedidos" : "Orders", icon: ClipboardPlus },
      { href: "/entregador", label: pt ? "Entregador" : "Delivery", mobileLabel: pt ? "Entregas" : "Delivery", icon: Truck },
      { href: "/painel", label: pt ? "Painel da loja" : "Store screen", mobileLabel: pt ? "Painel" : "Screen", icon: MonitorUp },
    ];
  }

  if (role === "delivery") {
    return [{ href: "/entregador", label: pt ? "Entregador" : "Delivery", icon: Truck }];
  }

  return [
    { href: "/funcionario", label: pt ? "Funcionário" : "Employee", mobileLabel: pt ? "Pedidos" : "Orders", icon: ClipboardPlus },
    { href: "/painel", label: pt ? "Painel da loja" : "Store screen", mobileLabel: pt ? "Painel" : "Screen", icon: MonitorUp },
  ];
}

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.matchPrefix) {
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }
  return pathname === item.href;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const role = profile?.role;
  const homeHref = homeRouteForRole(role);
  const roleLabel = roleDisplayName(role, language);
  const sidebarGroups = getSidebarGroups(role, language);
  const mobileTabs = getMobileTabs(role, language);
  const showMobileNav = mobileTabs.length > 1;
  const liveLabel = language === "pt" ? "Tempo real" : "Live";

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  async function signOut() {
    setDrawerOpen(false);
    await supabase?.auth.signOut();
    router.replace("/login");
  }

  const sidebarContent = (
    <>
      <div className="sidebar-top">
        <Link className="brand sidebar-brand" href={homeHref} onClick={() => setDrawerOpen(false)}>
          <span className="brand-mark"><PackageCheck size={22} /></span>
          <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
        </Link>
        <div className="sidebar-live-badge" aria-live="polite">
          <span className="live-dot" />
          <span>{liveLabel}</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label={language === "pt" ? "Navegação principal" : "Main navigation"}>
        {sidebarGroups.map((group) => (
          <div className="nav-group" key={group.id}>
            <span className="nav-group-label">{group.title}</span>
            <div className="nav-group-items">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={active ? "nav-link active" : "nav-link"}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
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
    </>
  );

  return (
    <div className={`app-layout${showMobileNav ? " has-mobile-nav" : ""}`}>
      <a className="skip-link" href="#main-content">
        {language === "pt" ? "Pular para o conteúdo principal" : "Skip to main content"}
      </a>

      <aside className="sidebar">{sidebarContent}</aside>

      <header className="mobile-header">
        <div className="mobile-header-left">
          <button
            className="icon-button mobile-menu-btn"
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t("menu")}
            aria-expanded={drawerOpen}
          >
            <Menu size={20} />
          </button>
          <Link className="brand" href={homeHref}>
            <span className="brand-mark"><PackageCheck size={19} /></span>
            <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
          </Link>
        </div>

        <div className="mobile-actions">
          <span className="mobile-live-pill" aria-live="polite">
            <span className="live-dot" />
            <span>{liveLabel}</span>
          </span>
          <LanguageToggle compact />
          <button className="icon-button" type="button" onClick={signOut} title={t("signOut")} aria-label={t("signOut")}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {drawerOpen && (
        <div
          className="mobile-drawer-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside className="mobile-drawer" role="dialog" aria-modal="true" aria-label={t("menu")}>
            <button
              className="icon-button mobile-drawer-close"
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={t("cancel")}
            >
              <X size={18} />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      <main id="main-content" className="main-content">{children}</main>

      {showMobileNav && (
        <nav className="mobile-nav" aria-label={language === "pt" ? "Navegação inferior" : "Bottom navigation"}>
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? "active" : ""}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={20} />
                <span>{item.mobileLabel ?? item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
