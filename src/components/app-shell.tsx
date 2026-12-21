"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Archive,
  CalendarCheck2,
  ClipboardList,
  ClipboardPlus,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MonitorCog,
  MonitorUp,
  PackageCheck,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { homeRouteForRole, roleDisplayName } from "@/lib/roles";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";
import { InstallAppButton } from "@/components/install-app-button";
import { LanguageToggle } from "@/components/language-toggle";

interface NavItem {
  href: string;
  label: string;
  mobileLabel?: string;
  icon: LucideIcon;
  exact?: boolean;
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile } = useAuth();
  const { language, t } = useLanguage();

  const role = profile?.role;
  const isAdmin = role === "admin";
  const isDelivery = role === "delivery";
  const homeHref = homeRouteForRole(role);
  const roleLabel = roleDisplayName(role, language);

  const sidebarGroups: NavGroup[] = isAdmin
    ? [
        {
          id: "admin",
          title: t("administration"),
          items: [
            {
              href: "/administracao",
              label: language === "pt" ? "Solicitações" : "Requests",
              icon: ClipboardList,
              exact: true,
            },
            {
              href: "/administracao/historico",
              label: language === "pt" ? "Concluídos" : "Completed",
              icon: CalendarCheck2,
              exact: true,
            },
            {
              href: "/administracao/arquivo",
              label: language === "pt" ? "Arquivo" : "Archive",
              icon: Archive,
              exact: true,
            },
            {
              href: "/administracao/equipe",
              label: language === "pt" ? "Equipe" : "Team",
              icon: Users,
              exact: true,
            },
            {
              href: "/administracao/alertas",
              label: language === "pt" ? "Alertas" : "Alerts",
              icon: Megaphone,
              exact: true,
            },
            {
              href: "/administracao/painel",
              label: language === "pt" ? "Config. do painel" : "Screen settings",
              icon: MonitorCog,
              exact: true,
            },
          ],
        },
        {
          id: "operations",
          title: language === "pt" ? "Operação" : "Operations",
          items: [
            { href: "/funcionario", label: t("employee"), icon: ClipboardPlus, exact: true },
            {
              href: "/entregador",
              label: language === "pt" ? "Entregador" : "Delivery",
              icon: Truck,
              exact: true,
            },
            { href: "/painel", label: t("screen"), icon: MonitorUp, exact: true },
          ],
        },
      ]
    : isDelivery
      ? [
          {
            id: "delivery",
            title: language === "pt" ? "Operação" : "Operations",
            items: [
              {
                href: "/entregador",
                label: language === "pt" ? "Entregador" : "Delivery",
                icon: Truck,
                exact: true,
              },
            ],
          },
        ]
      : [
          {
            id: "employee",
            title: language === "pt" ? "Operação" : "Operations",
            items: [
              { href: "/funcionario", label: t("employee"), icon: ClipboardPlus, exact: true },
              { href: "/painel", label: t("screen"), icon: MonitorUp, exact: true },
            ],
          },
        ];

  const mobileLinks: NavItem[] = isAdmin
    ? [
        {
          href: "/administracao",
          label: t("administration"),
          mobileLabel: "Admin",
          icon: LayoutDashboard,
          exact: false,
        },
        {
          href: "/funcionario",
          label: t("employee"),
          mobileLabel: language === "pt" ? "Pedidos" : "Orders",
          icon: ClipboardPlus,
          exact: true,
        },
        {
          href: "/entregador",
          label: language === "pt" ? "Entregador" : "Delivery",
          mobileLabel: language === "pt" ? "Entregas" : "Delivery",
          icon: Truck,
          exact: true,
        },
        {
          href: "/painel",
          label: t("screen"),
          mobileLabel: language === "pt" ? "Painel" : "Screen",
          icon: MonitorUp,
          exact: true,
        },
      ]
    : isDelivery
      ? [
          {
            href: "/entregador",
            label: language === "pt" ? "Entregador" : "Delivery",
            icon: Truck,
            exact: true,
          },
        ]
      : [
          {
            href: "/funcionario",
            label: t("employee"),
            mobileLabel: language === "pt" ? "Pedidos" : "Orders",
            icon: ClipboardPlus,
            exact: true,
          },
          {
            href: "/painel",
            label: t("screen"),
            mobileLabel: language === "pt" ? "Painel" : "Screen",
            icon: MonitorUp,
            exact: true,
          },
        ];

  const showMobileNav = mobileLinks.length > 1;

  function isLinkActive(item: NavItem) {
    if (item.exact === false) {
      return pathname === item.href || pathname.startsWith(`${item.href}/`);
    }
    return pathname === item.href;
  }

  async function signOut() {
    await supabase?.auth.signOut();
    router.replace("/login");
  }

  const brandAriaLabel = isAdmin
    ? language === "pt"
      ? "Expedição Janamor — Ir para Administração"
      : "Expedição Janamor — Go to Administration"
    : `Expedição Janamor — ${roleLabel}`;

  return (
    <div className={`app-layout${showMobileNav ? " has-mobile-nav" : ""}`}>
      <a className="skip-link" href="#main-content">
        {language === "pt" ? "Pular para o conteúdo principal" : "Skip to main content"}
      </a>
      <aside className="sidebar">
        <Link className="brand sidebar-brand" href={homeHref} aria-label={brandAriaLabel}>
          <span className="brand-mark"><PackageCheck size={23} /></span>
          <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
        </Link>

        <nav className="sidebar-nav" aria-label={language === "pt" ? "Navegação principal" : "Main navigation"}>
          {sidebarGroups.map((group) => (
            <div className="nav-group" key={group.id}>
              <span className="nav-group-label">{group.title}</span>
              <div className="nav-group-items">
                {group.items.map((link) => {
                  const Icon = link.icon;
                  const active = isLinkActive(link);
                  return (
                    <Link
                      className={active ? "nav-link active" : "nav-link"}
                      href={link.href}
                      aria-current={active ? "page" : undefined}
                      key={link.href}
                    >
                      <Icon size={18} />
                      <span>{link.label}</span>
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
      </aside>

      <div className="mobile-header">
        <Link className="brand" href={homeHref} aria-label={brandAriaLabel}>
          <span className="brand-mark"><PackageCheck size={20} /></span>
          <span><strong>Expedição</strong><small>{t("brandSubtitle")}</small></span>
        </Link>
        <div className="mobile-actions">
          <InstallAppButton compact />
          <LanguageToggle compact />
          <button className="icon-button" type="button" onClick={signOut} title={t("signOut")} aria-label={t("signOut")}>
            <LogOut size={18} />
          </button>
        </div>
      </div>

      <main id="main-content" className="main-content">{children}</main>

      {showMobileNav && (
        <nav className="mobile-nav" aria-label={language === "pt" ? "Navegação inferior" : "Bottom navigation"}>
          {mobileLinks.map((link) => {
            const Icon = link.icon;
            const active = isLinkActive(link);
            return (
              <Link
                className={active ? "active" : ""}
                href={link.href}
                aria-current={active ? "page" : undefined}
                key={link.href}
              >
                <Icon size={20} />
                <span>{link.mobileLabel ?? link.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
