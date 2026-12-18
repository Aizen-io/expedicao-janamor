import { featureFlags } from "@/lib/feature-flags";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  context?: Record<string, unknown>;
  error?: {
    name: string;
    message: string;
    code?: string;
    stack?: string;
  };
}

const MAX_BUFFER_SIZE = 100;
const recentLogs: LogEntry[] = [];

function serializeError(err: unknown): LogEntry["error"] | undefined {
  if (!err) return undefined;
  if (err instanceof Error) {
    const code = "code" in err && typeof err.code === "string" ? err.code : undefined;
    return {
      name: err.name,
      message: err.message,
      code,
      stack: err.stack?.slice(0, 1500),
    };
  }
  if (typeof err === "object" && err !== null) {
    const record = err as Record<string, unknown>;
    return {
      name: typeof record.name === "string" ? record.name : "UnknownError",
      message: typeof record.message === "string" ? record.message : String(err),
      code: typeof record.code === "string" ? record.code : undefined,
    };
  }
  return { name: "Error", message: String(err) };
}

function pushRingBuffer(entry: LogEntry) {
  if (recentLogs.length >= MAX_BUFFER_SIZE) {
    recentLogs.shift();
  }
  recentLogs.push(entry);
}

function forwardClientError(entry: LogEntry) {
  if (typeof window === "undefined" || !featureFlags.enableRemoteErrorLogging) return;
  try {
    const payload = JSON.stringify({
      ...entry,
      url: window.location.pathname,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/logs", new Blob([payload], { type: "application/json" }));
    } else {
      void fetch("/api/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      });
    }
  } catch {
    // Never let logging crash the UI.
  }
}

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: { context?: Record<string, unknown>; error?: unknown },
) {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    message,
    ...(meta?.context ? { context: meta.context } : {}),
    ...(meta?.error ? { error: serializeError(meta.error) } : {}),
  };

  pushRingBuffer(entry);

  const isServer = typeof window === "undefined";
  const formatted = isServer ? JSON.stringify(entry) : `[${entry.scope}] ${entry.message}`;

  if (level === "error") {
    console.error(formatted, isServer ? "" : entry);
    forwardClientError(entry);
  } else if (level === "warn") {
    console.warn(formatted, isServer ? "" : entry);
  } else if (level === "info") {
    console.info(formatted, isServer ? "" : entry);
  } else if (process.env.NODE_ENV === "development") {
    console.debug(formatted, isServer ? "" : entry);
  }
}

export const logger = {
  debug: (scope: string, message: string, context?: Record<string, unknown>) =>
    emit("debug", scope, message, { context }),
  info: (scope: string, message: string, context?: Record<string, unknown>) =>
    emit("info", scope, message, { context }),
  warn: (scope: string, message: string, context?: Record<string, unknown>) =>
    emit("warn", scope, message, { context }),
  error: (scope: string, message: string, error?: unknown, context?: Record<string, unknown>) =>
    emit("error", scope, message, { error, context }),
  getRecentLogs: (): readonly LogEntry[] => recentLogs,
};
