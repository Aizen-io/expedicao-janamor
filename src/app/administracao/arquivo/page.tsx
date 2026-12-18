"use client";

import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";
import { AdministrationContent } from "../page";

export default function ArchivePage() {
  return (
    <AuthGate adminOnly>
      <AppShell><AdministrationContent initialFilter="cancelado" /></AppShell>
    </AuthGate>
  );
}
