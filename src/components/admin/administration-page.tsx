"use client";

import { useLanguage } from "@/providers/language-provider";

export type AdministrationView = "requests" | "history" | "archive" | "team" | "alerts" | "screen";

const copy = {
  pt: {
    eyebrow: "Administração",
    requests: {
      title: "Controle de solicitações",
      description: "Confirme, acompanhe e conclua os pedidos ativos e de hoje.",
    },
    history: {
      title: "Histórico de concluídos",
      description: "Consulte os pedidos finalizados organizados por dia.",
    },
    archive: {
      title: "Solicitações arquivadas",
      description: "Consulte pedidos cancelados e restaure o que precisar voltar para a fila.",
    },
    team: {
      title: "Equipe e acessos",
      description: "Crie contas, altere permissões e redefina senhas da equipe.",
    },
    alerts: {
      title: "Alertas da operação",
      description: "Publique avisos para funcionários e para a tela da loja.",
    },
    screen: {
      title: "Configurações",
      description: "Gerencie a senha de saída da tela da loja e as preferências de exibição.",
    },
  },
  en: {
    eyebrow: "Administration",
    requests: {
      title: "Request control",
      description: "Confirm, track, and complete active and today's shipping requests.",
    },
    history: {
      title: "Completed history",
      description: "Review finished orders grouped by date.",
    },
    archive: {
      title: "Archived requests",
      description: "Review cancelled requests and restore anything that belongs in the queue.",
    },
    team: {
      title: "Team and access",
      description: "Create accounts, change permissions, and reset team passwords.",
    },
    alerts: {
      title: "Operation alerts",
      description: "Publish notices for employees and the store screen.",
    },
    screen: {
      title: "Settings",
      description: "Manage the store screen exit passcode and display preferences.",
    },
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

      {children}
    </div>
  );
}
