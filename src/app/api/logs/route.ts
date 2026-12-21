import {
  checkFixedWindowRateLimit,
  getTrustedClientIp,
  type RateBucket,
} from "@/lib/security";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4096;
const LOG_WINDOW_MS = 60_000;
const MAX_LOGS_PER_WINDOW = 30;
const logBuckets = new Map<string, RateBucket>();

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function safeSnippet(value: unknown, maxLen: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value.slice(0, maxLen);
  try {
    return JSON.stringify(value).slice(0, maxLen);
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const clientIp = getTrustedClientIp(request);
  const rateLimit = checkFixedWindowRateLimit(
    logBuckets,
    clientIp,
    MAX_LOGS_PER_WINDOW,
    LOG_WINDOW_MS,
  );
  if (!rateLimit.allowed) {
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }

  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > MAX_BODY_BYTES) {
    return Response.json({ error: "Invalid log payload" }, { status: 400 });
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const sanitized = {
      source: "client",
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp.slice(0, 40) : new Date().toISOString(),
      level: parsed.level === "warn" || parsed.level === "info" ? parsed.level : "error",
      scope: typeof parsed.scope === "string" ? parsed.scope.slice(0, 64) : "unknown",
      message: typeof parsed.message === "string" ? parsed.message.slice(0, 300) : "Client error",
      url: typeof parsed.url === "string" ? parsed.url.slice(0, 200) : undefined,
      error: safeSnippet(parsed.error, 400),
      context: safeSnippet(parsed.context, 400),
    };

    console.error(JSON.stringify(sanitized));
    return Response.json({ received: true }, { status: 202 });
  } catch {
    return Response.json({ error: "Malformed JSON" }, { status: 400 });
  }
}
