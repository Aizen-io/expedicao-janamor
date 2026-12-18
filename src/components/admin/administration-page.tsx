"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, CalendarCheck2, ClipboardList, Megaphone, MonitorCog, Users } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

export type AdministrationView = "requests" | "history" | "archive" | "team" | "alerts" | "screen";

const views = [
  { id: "requests", href: "/administracao", icon: ClipboardList },
  { id: "history", href: "/administracao/historico", icon: CalendarCheck2 },
  { id: "archive", href: "/administracao/arquivo", icon: Archive },
  { id: "team", href: "/administracao/equipe", icon: Users },
  { id: "alerts", href: "/administracao/alertas", icon: Megaphone },
  { id: "screen", href: "/administracao/painel", icon: MonitorCog },
] as const;

const copy = {
  pt: {
    eyebrow: "Administração",
    requests: { label: "Solicitações", title: "Controle de solicitações", description: "Confirme, acompanhe e conclua os pedidos ativos e de hoje." },
    history: { label: "Concluídos", title: "Histórico de concluídos", description: "Consulte todos os pedidos finalizados organizados por dia, incluindo ontem e datas anteriores." },
    archive: { label: "Arquivo", title: "Solicitações arquivadas", description: "Consulte pedidos cancelados e restaure o que precisar voltar para a fila." },
    team: { label: "Equipe", title: "Equipe e acessos", description: "Crie contas, altere permissões e redefina senhas da equipe." },
    alerts: { label: "Alertas", title: "Alertas da operação", description: "Publique avisos para funcionários e para a tela da loja." },
    screen: { label: "Painel", title: "Configurações do painel", description: "Gerencie a senha de saída do touchscreen e as preferências de exibição da TV." },
  },
  en: {
    eyebrow: "Administration",
    requests: { label: "Requests", title: "Request control", description: "Confirm, track, and complete active and today's shipping requests." },
    history: { label: "Completed", title: "Completed history", description: "Review all finished orders grouped by date, including yesterday and earlier days." },
    archive: { label: "Archive", title: "Archived requests", description: "Review cancelled requests and restore anything that belongs in the queue." },
    team: { label: "Team", title: "Team and access", description: "Create accounts, change permissions, and reset team passwords." },
    alerts: { label: "Alerts", title: "Operation alerts", description: "Publish notices for employees and the store screen." },
    screen: { label: "Screen", title: "Store screen settings", description: "Manage the touchscreen exit passcode and TV display preferences." },
  },
} as const;

export function AdministrationPageFrame({
  view,
  actions,
  children,
}: {
  view: AdministrationView;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { language } = useLanguage();
  const text = copy[language];
  const current = text[view];

  return (
    <div className="page-wrap admin-page">
      <header className="page-header admin-page-header">
        <div>
          <span className="eyebrow accent">{text.eyebrow.toUpperCase()}</span>
          <h1>{current.title}</h1>
          <p>{current.description}</p>
        </div>
        {actions && <div className="admin-header-actions">{actions}</div>}
      </header>

      <nav className="admin-section-nav" aria-label={text.eyebrow}>
        {views.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link className={active ? "active" : ""} href={item.href} aria-current={active ? "page" : undefined} key={item.id}>
              <Icon size={17} />
              <span>{text[item.id].label}</span>
            </Link>
          );
        })}
      </nav>

      {children}
    </div>
  );
}
