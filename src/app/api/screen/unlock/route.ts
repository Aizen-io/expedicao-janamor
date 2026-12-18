import { logger } from "@/lib/logger";
import {
  readScreenSettingsRow,
  safePlainCompare,
  verifyPasscodeHash,
} from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 60_000;
const attemptMap = new Map<string, { failures: number; lockedUntil: number }>();

function getClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "local";
}

export async function POST(request: Request) {
  const clientKey = getClientKey(request);
  const now = Date.now();
  const record = attemptMap.get(clientKey);

  if (record && record.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((record.lockedUntil - now) / 1000);
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as { passcode?: string } | null;
  const passcode = typeof body?.passcode === "string" ? body.passcode.trim() : "";

  const { passcodeHash } = await readScreenSettingsRow();
  const envPasscode = process.env.STORE_SCREEN_PASSCODE?.trim();

  if (!passcodeHash && !envPasscode) {
    return Response.json(
      { error: "STORE_SCREEN_PASSCODE_MISSING" },
      { status: 503 },
    );
  }

  const isValid = passcode
    ? passcodeHash
      ? verifyPasscodeHash(passcode, passcodeHash)
      : Boolean(envPasscode && safePlainCompare(passcode, envPasscode))
    : false;

  if (!isValid) {
    const nextFailures = (record && record.lockedUntil <= now ? 0 : record?.failures ?? 0) + 1;
    const lockedUntil = nextFailures >= MAX_ATTEMPTS ? now + COOLDOWN_MS : 0;
    attemptMap.set(clientKey, { failures: nextFailures, lockedUntil });

    if (lockedUntil > 0) {
      logger.warn("api/screen/unlock", "Kiosk passcode rate limit triggered", {
        clientKey,
        failures: nextFailures,
      });
      return Response.json(
        { error: "RATE_LIMITED", retryAfterSeconds: Math.ceil(COOLDOWN_MS / 1000) },
        { status: 429, headers: { "Retry-After": String(Math.ceil(COOLDOWN_MS / 1000)) } },
      );
    }

    return Response.json(
      { error: "INVALID_PASSCODE", attemptsRemaining: MAX_ATTEMPTS - nextFailures },
      { status: 401 },
    );
  }

  attemptMap.delete(clientKey);
  return Response.json({ unlocked: true });
}
