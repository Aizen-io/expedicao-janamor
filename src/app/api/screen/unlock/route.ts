import { logger } from "@/lib/logger";
import {
  checkScreenUnlockRateLimitPersistent,
  clearScreenUnlockFailuresPersistent,
  recordScreenUnlockFailurePersistent,
} from "@/lib/login-rate-limit";
import { getTrustedClientIp } from "@/lib/security";
import {
  readScreenSettingsRow,
  safePlainCompare,
  verifyPasscodeHashAsync,
} from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const clientKey = getTrustedClientIp(request);
  const preCheck = await checkScreenUnlockRateLimitPersistent(clientKey);

  if (!preCheck.allowed) {
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: preCheck.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(preCheck.retryAfterSeconds) } },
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
    const failure = await recordScreenUnlockFailurePersistent(clientKey);

    if (failure.locked) {
      logger.warn("api/screen/unlock", "Kiosk passcode rate limit triggered", {
        clientKey,
        retryAfterSeconds: failure.retryAfterSeconds,
      });
      return Response.json(
        { error: "RATE_LIMITED", retryAfterSeconds: failure.retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(failure.retryAfterSeconds) } },
      );
    }

    return Response.json(
      { error: "INVALID_PASSCODE", attemptsRemaining: failure.attemptsRemaining },
      { status: 401 },
    );
  }

  await clearScreenUnlockFailuresPersistent(clientKey);
  return Response.json({ unlocked: true });
}
