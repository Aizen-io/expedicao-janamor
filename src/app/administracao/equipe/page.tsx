import { AdministrationPageFrame } from "@/components/admin/administration-page";
import { EmployeesPanel } from "@/components/admin/employees-panel";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";

export default function TeamAdministrationPage() {
  return (
    <AuthGate adminOnly>
      <AppShell>
        <AdministrationPageFrame view="team">
          <EmployeesPanel />
        </AdministrationPageFrame>
      </AppShell>
    </AuthGate>
  );
}
