export const runtime = "nodejs";

const MAX_BODY_BYTES = 4096;

export async function POST(request: Request) {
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
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : new Date().toISOString(),
      level: typeof parsed.level === "string" ? parsed.level : "error",
      scope: typeof parsed.scope === "string" ? parsed.scope.slice(0, 64) : "unknown",
      message: typeof parsed.message === "string" ? parsed.message.slice(0, 300) : "Client error",
      url: typeof parsed.url === "string" ? parsed.url.slice(0, 200) : undefined,
      error: parsed.error,
      context: parsed.context,
    };

    console.error(JSON.stringify(sanitized));
    return Response.json({ received: true }, { status: 202 });
  } catch {
    return Response.json({ error: "Malformed JSON" }, { status: 400 });
  }
}
