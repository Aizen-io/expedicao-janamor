import "server-only";

export const EMAIL_MAX_ATTEMPTS = 5;
export const EMAIL_COOLDOWN_MS = 60_000; // 60 seconds
export const IP_MAX_ATTEMPTS = 15;
export const IP_COOLDOWN_MS = 5 * 60_000; // 5 minutes
export const ATTEMPT_WINDOW_MS = 15 * 60_000; // 15 minutes

const MAX_TRACKED_KEYS = 500;

interface AttemptRecord {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number;
}

const accountAttempts = new Map<string, AttemptRecord>();
const ipAttempts = new Map<string, AttemptRecord>();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "local";
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function accountKey(ip: string, email: string): string {
  return `${ip}:${normalizeEmail(email)}`;
}

function pruneMap(map: Map<string, AttemptRecord>, now: number) {
  if (map.size <= MAX_TRACKED_KEYS) return;
  for (const [key, record] of map.entries()) {
    const windowExpired = now - record.windowStartedAt >= ATTEMPT_WINDOW_MS;
    const lockExpired = record.lockedUntil <= now;
    if (windowExpired && lockExpired) {
      map.delete(key);
    }
  }
}

function getActiveLockSeconds(record: AttemptRecord | undefined, now: number): number {
  if (!record || record.lockedUntil <= now) return 0;
  return Math.max(1, Math.ceil((record.lockedUntil - now) / 1000));
}

function incrementBucket(
  map: Map<string, AttemptRecord>,
  key: string,
  maxAttempts: number,
  cooldownMs: number,
  now: number,
): { locked: boolean; retryAfterSeconds: number; remaining: number } {
  pruneMap(map, now);

  const existing = map.get(key);
  const shouldReset =
    !existing ||
    (existing.lockedUntil > 0 && existing.lockedUntil <= now) ||
    now - existing.windowStartedAt >= ATTEMPT_WINDOW_MS;

  const nextFailures = (shouldReset ? 0 : existing.failures) + 1;
  const windowStartedAt = shouldReset ? now : existing.windowStartedAt;
  const lockedUntil = nextFailures >= maxAttempts ? now + cooldownMs : 0;

  map.set(key, {
    failures: nextFailures,
    windowStartedAt,
    lockedUntil,
  });

  if (lockedUntil > 0) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil(cooldownMs / 1000)),
      remaining: 0,
    };
  }

  return {
    locked: false,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxAttempts - nextFailures),
  };
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  scope?: "account" | "ip";
}

export function checkLoginRateLimit(
  ip: string,
  email: string,
  now = Date.now(),
): RateLimitCheckResult {
  const ipLockSeconds = getActiveLockSeconds(ipAttempts.get(ip), now);
  const accountLockSeconds = getActiveLockSeconds(
    accountAttempts.get(accountKey(ip, email)),
    now,
  );

  if (ipLockSeconds > 0 || accountLockSeconds > 0) {
    if (ipLockSeconds >= accountLockSeconds) {
      return { allowed: false, retryAfterSeconds: ipLockSeconds, scope: "ip" };
    }
    return { allowed: false, retryAfterSeconds: accountLockSeconds, scope: "account" };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export interface FailureRecordResult {
  locked: boolean;
  retryAfterSeconds: number;
  attemptsRemaining: number;
  scope?: "account" | "ip";
}

export function recordLoginFailure(
  ip: string,
  email: string,
  now = Date.now(),
): FailureRecordResult {
  const ipResult = incrementBucket(ipAttempts, ip, IP_MAX_ATTEMPTS, IP_COOLDOWN_MS, now);
  const accountResult = incrementBucket(
    accountAttempts,
    accountKey(ip, email),
    EMAIL_MAX_ATTEMPTS,
    EMAIL_COOLDOWN_MS,
    now,
  );

  if (ipResult.locked || accountResult.locked) {
    if (ipResult.retryAfterSeconds >= accountResult.retryAfterSeconds) {
      return {
        locked: true,
        retryAfterSeconds: ipResult.retryAfterSeconds,
        attemptsRemaining: 0,
        scope: "ip",
      };
    }
    return {
      locked: true,
      retryAfterSeconds: accountResult.retryAfterSeconds,
      attemptsRemaining: 0,
      scope: "account",
    };
  }

  return {
    locked: false,
    retryAfterSeconds: 0,
    attemptsRemaining: Math.min(accountResult.remaining, ipResult.remaining),
  };
}

export function clearLoginFailures(ip: string, email: string): void {
  accountAttempts.delete(accountKey(ip, email));
}
