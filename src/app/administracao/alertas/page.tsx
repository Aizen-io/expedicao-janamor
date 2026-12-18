import { AdministrationPageFrame } from "@/components/admin/administration-page";
import { AlertsPanel } from "@/components/admin/alerts-panel";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";

export default function AlertsAdministrationPage() {
  return (
    <AuthGate adminOnly>
      <AppShell>
        <AdministrationPageFrame view="alerts">
          <AlertsPanel />
        </AdministrationPageFrame>
      </AppShell>
    </AuthGate>
  );
}
