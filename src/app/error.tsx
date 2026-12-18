"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { logger } from "@/lib/logger";

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("AppErrorBoundary", "Unhandled route error caught by error.tsx", error, {
      digest: error.digest,
    });
  }, [error]);

  return (
    <main className="centered-state">
      <div className="state-card">
        <span className="state-card-icon danger">
          <AlertTriangle size={24} />
        </span>
        <h2>Algo deu errado / Something went wrong</h2>
        <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.875rem" }}>
          O erro foi registrado automaticamente nos logs do sistema.
        </p>
        <button className="primary-button" type="button" onClick={reset}>
          <RefreshCw size={16} />
          Tentar novamente / Try again
        </button>
      </div>
    </main>
  );
}
