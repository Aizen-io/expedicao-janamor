import { AdministrationPageFrame } from "@/components/admin/administration-page";
import { HistoryPanel } from "@/components/admin/history-panel";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";

export default function HistoryAdministrationPage() {
  return (
    <AuthGate adminOnly>
      <AppShell>
        <AdministrationPageFrame view="history">
          <HistoryPanel />
        </AdministrationPageFrame>
      </AppShell>
    </AuthGate>
  );
}
