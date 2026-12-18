"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, sans-serif", background: "#f4f6f9", color: "#0f172a" }}>
        <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24 }}>
          <div style={{ maxWidth: 400, width: "100%", padding: 32, borderRadius: 16, background: "#fff", border: "1px solid #dce4ee", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
            <AlertTriangle size={28} color="#dc2626" />
            <h2 style={{ margin: 0, fontSize: "1.125rem" }}>Erro inesperado / Unexpected error</h2>
            <p style={{ margin: 0, color: "#475569", fontSize: "0.875rem" }}>
              Recarregue a página para continuar.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ minHeight: 44, padding: "0 18px", borderRadius: 10, border: 0, background: "#2563eb", color: "#fff", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}
            >
              <RefreshCw size={16} />
              Recarregar / Reload
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
