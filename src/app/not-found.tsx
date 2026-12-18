import Link from "next/link";
import { ArrowLeft, MonitorUp, PackageCheck } from "lucide-react";

export default function NotFoundPage() {
  return (
    <main className="centered-state">
      <div className="state-card">
        <span className="brand-mark"><PackageCheck size={22} /></span>
        <h2>404 · Página não encontrada</h2>
        <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.875rem", lineHeight: 1.5 }}>
          O endereço acessado não existe ou foi movido.
        </p>
        <div className="not-found-actions">
          <Link className="primary-button" href="/login">
            <ArrowLeft size={16} />
            Ir para o início
          </Link>
          <Link className="secondary-button" href="/painel">
            <MonitorUp size={16} />
            Painel da loja
          </Link>
        </div>
      </div>
    </main>
  );
}
