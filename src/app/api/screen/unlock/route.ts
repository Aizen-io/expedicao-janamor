import { logger } from "@/lib/logger";
import { getTrustedClientIp } from "@/lib/security";
import {
  readScreenSettingsRow,
  safePlainCompare,
  verifyPasscodeHashAsync,
} from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 60_000;
const MAX_TRACKED_IPS = 500;
const attemptMap = new Map<string, { failures: number; lockedUntil: number }>();

function getClientKey(request: Request): string {
  return getTrustedClientIp(request);
}

function pruneAttemptMap(now: number, reserveForKey: string) {
  if (attemptMap.size < MAX_TRACKED_IPS) return;

  for (const [key, entry] of attemptMap.entries()) {
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      attemptMap.delete(key);
    }
  }

  while (!attemptMap.has(reserveForKey) && attemptMap.size >= MAX_TRACKED_IPS) {
    const oldestKey = attemptMap.keys().next().value;
    if (oldestKey === undefined) break;
    attemptMap.delete(oldestKey);
  }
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
      ? await verifyPasscodeHashAsync(passcode, passcodeHash)
      : Boolean(envPasscode && safePlainCompare(passcode, envPasscode))
    : false;

  if (!isValid) {
    const nextFailures =
      (record && record.lockedUntil > 0 && record.lockedUntil <= now ? 0 : record?.failures ?? 0) +
      1;
    const lockedUntil = nextFailures >= MAX_ATTEMPTS ? now + COOLDOWN_MS : 0;
    pruneAttemptMap(now, clientKey);
    attemptMap.delete(clientKey);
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
