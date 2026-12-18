import { AdministrationPageFrame } from "@/components/admin/administration-page";
import { ScreenSettingsPanel } from "@/components/admin/screen-settings-panel";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";

export default function ScreenSettingsAdministrationPage() {
  return (
    <AuthGate adminOnly>
      <AppShell>
        <AdministrationPageFrame view="screen">
          <ScreenSettingsPanel />
        </AdministrationPageFrame>
      </AppShell>
    </AuthGate>
  );
}
