"use client";

import { Archive, BadgeCheck, CircleCheck, CircleDashed, PackageOpen } from "lucide-react";
import { labelFor } from "@/lib/i18n";
import type { RequestStatus } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

export function StatusPill({ status }: { status: RequestStatus }) {
  const { language } = useLanguage();
  const Icon = status === "solicitado"
    ? CircleDashed
    : status === "confirmado"
      ? BadgeCheck
      : status === "em_separacao"
        ? PackageOpen
        : status === "pronto" || status === "entregue"
          ? CircleCheck
          : Archive;

  return (
    <span className={`status-pill status-${status}`}>
      <Icon size={14} />{labelFor(language, status)}
    </span>
  );
}
