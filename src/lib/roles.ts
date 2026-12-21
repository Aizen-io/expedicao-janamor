import type { Language, UserRole } from "@/lib/types";

export function homeRouteForRole(role?: UserRole | string | null): string {
  if (role === "admin") return "/administracao";
  if (role === "delivery") return "/entregador";
  if (role === "screen") return "/painel";
  return "/funcionario";
}

export function roleDisplayName(role: UserRole | string | undefined | null, language: Language): string {
  if (role === "admin") return language === "pt" ? "Administrador" : "Administrator";
  if (role === "delivery") return language === "pt" ? "Entregador" : "Delivery";
  if (role === "screen") return language === "pt" ? "Painel da loja" : "Store screen";
  return language === "pt" ? "Funcionário" : "Employee";
}

export function backToHomeLabel(role: UserRole | string | undefined | null, language: Language): string {
  if (role === "admin") {
    return language === "pt" ? "Ir para administração" : "Go to administration";
  }
  if (role === "delivery") {
    return language === "pt" ? "Ir para área do entregador" : "Go to delivery portal";
  }
  if (role === "screen") {
    return language === "pt" ? "Ir para o painel da loja" : "Go to store screen";
  }
  return language === "pt" ? "Ir para área do funcionário" : "Go to employee portal";
}
