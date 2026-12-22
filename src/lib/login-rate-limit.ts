import "server-only";

import { createHash } from "node:crypto";
import { logger } from "@/lib/logger";
import { getTrustedClientIp } from "@/lib/security";
import { createAdminClient } from "@/lib/supabase/admin";

export const EMAIL_MAX_ATTEMPTS = 5;
export const EMAIL_COOLDOWN_MS = 60_000; // 60 seconds
export const IP_MAX_ATTEMPTS = 15;
export const IP_COOLDOWN_MS = 5 * 60_000; // 5 minutes
export const ATTEMPT_WINDOW_MS = 15 * 60_000; // 15 minutes

export const SCREEN_UNLOCK_MAX_ATTEMPTS = 5;
export const SCREEN_UNLOCK_COOLDOWN_MS = 60_000; // 60 seconds

const MAX_TRACKED_KEYS = 500;

interface AttemptRecord {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number;
}

const accountAttempts = new Map<string, AttemptRecord>();
const ipAttempts = new Map<string, AttemptRecord>();
const screenUnlockAttempts = new Map<string, AttemptRecord>();

let dbFallbackWarned = false;
let dbUnavailableUntil = 0;
const DB_BACKOFF_MS = 30_000;

export function getClientIp(request: Request): string {
  return getTrustedClientIp(request);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function accountKey(ip: string, email: string): string {
  return `${ip}:${normalizeEmail(email)}`;
}

function dbLoginIpKey(ip: string): string {
  return `login:ip:${ip.slice(0, 120)}`;
}

function dbLoginAccountKey(ip: string, email: string): string {
  const digest = createHash("sha256").update(accountKey(ip, email)).digest("hex");
  return `login:acct:${digest}`;
}

function dbScreenIpKey(ip: string): string {
  return `screen:ip:${ip.slice(0, 120)}`;
}

function isPersistentStoreConfigured(): boolean {
  if (Date.now() < dbUnavailableUntil) return false;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return false;
  if (!url.startsWith("https://")) return false;
  if (url.includes("your-project") || url.includes("example.invalid")) return false;
  if (serviceRoleKey.includes("your-service-role") || serviceRoleKey.startsWith("check-")) {
    return false;
  }
  return true;
}

function warnDbFallbackOnce(error: unknown) {
  dbUnavailableUntil = Date.now() + DB_BACKOFF_MS;
  if (dbFallbackWarned) return;
  dbFallbackWarned = true;
  logger.warn("rate-limit", "Postgres auth_rate_limits unavailable; using in-memory fallback", {
    reason: error instanceof Error ? error.message : String(error),
  });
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
  while (map.size > MAX_TRACKED_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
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

  map.delete(key);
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

interface DbFailureRow {
  locked: boolean;
  retry_after_seconds: number;
  attempts_remaining: number;
}

async function queryDbLocks(keys: string[]): Promise<Map<string, number> | null> {
  if (!isPersistentStoreConfigured()) return null;
  try {
    const client = createAdminClient();
    const { data, error } = await client
      .from("auth_rate_limits")
      .select("rate_key, locked_until")
      .in("rate_key", keys);

    if (error) {
      warnDbFallbackOnce(error);
      return null;
    }

    const now = Date.now();
    const locks = new Map<string, number>();
    for (const row of data ?? []) {
      if (!row.locked_until) continue;
      const untilMs = Date.parse(row.locked_until);
      if (Number.isFinite(untilMs) && untilMs > now) {
        locks.set(row.rate_key, Math.max(1, Math.ceil((untilMs - now) / 1000)));
      }
    }
    return locks;
  } catch (error) {
    warnDbFallbackOnce(error);
    return null;
  }
}

async function recordDbFailure(
  rateKey: string,
  maxAttempts: number,
  windowMs: number,
  cooldownMs: number,
): Promise<{ locked: boolean; retryAfterSeconds: number; remaining: number } | null> {
  if (!isPersistentStoreConfigured()) return null;
  try {
    const client = createAdminClient();
    const { data, error } = await client.rpc("record_auth_rate_limit_failure", {
      p_rate_key: rateKey,
      p_max_attempts: maxAttempts,
      p_window_seconds: Math.ceil(windowMs / 1000),
      p_cooldown_seconds: Math.ceil(cooldownMs / 1000),
    });

    if (error) {
      warnDbFallbackOnce(error);
      return null;
    }

    const row = (Array.isArray(data) ? data[0] : data) as DbFailureRow | undefined;
    if (!row) return null;

    return {
      locked: Boolean(row.locked),
      retryAfterSeconds: Number(row.retry_after_seconds) || 0,
      remaining: Math.max(0, Number(row.attempts_remaining) || 0),
    };
  } catch (error) {
    warnDbFallbackOnce(error);
    return null;
  }
}

async function deleteDbKey(rateKey: string): Promise<void> {
  if (!isPersistentStoreConfigured()) return;
  try {
    const client = createAdminClient();
    const { error } = await client.from("auth_rate_limits").delete().eq("rate_key", rateKey);
    if (error) warnDbFallbackOnce(error);
  } catch (error) {
    warnDbFallbackOnce(error);
  }
}

export async function checkLoginRateLimitPersistent(
  ip: string,
  email: string,
): Promise<RateLimitCheckResult> {
  const local = checkLoginRateLimit(ip, email);
  if (!local.allowed) return local;

  const ipKey = dbLoginIpKey(ip);
  const acctKey = dbLoginAccountKey(ip, email);
  const locks = await queryDbLocks([ipKey, acctKey]);
  if (!locks) return local;

  const ipLockSeconds = locks.get(ipKey) ?? 0;
  const accountLockSeconds = locks.get(acctKey) ?? 0;

  if (ipLockSeconds > 0 || accountLockSeconds > 0) {
    if (ipLockSeconds >= accountLockSeconds) {
      return { allowed: false, retryAfterSeconds: ipLockSeconds, scope: "ip" };
    }
    return { allowed: false, retryAfterSeconds: accountLockSeconds, scope: "account" };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordLoginFailurePersistent(
  ip: string,
  email: string,
): Promise<FailureRecordResult> {
  const local = recordLoginFailure(ip, email);

  const [ipResult, accountResult] = await Promise.all([
    recordDbFailure(dbLoginIpKey(ip), IP_MAX_ATTEMPTS, ATTEMPT_WINDOW_MS, IP_COOLDOWN_MS),
    recordDbFailure(
      dbLoginAccountKey(ip, email),
      EMAIL_MAX_ATTEMPTS,
      ATTEMPT_WINDOW_MS,
      EMAIL_COOLDOWN_MS,
    ),
  ]);

  if (!ipResult || !accountResult) return local;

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

export async function clearLoginFailuresPersistent(ip: string, email: string): Promise<void> {
  clearLoginFailures(ip, email);
  await deleteDbKey(dbLoginAccountKey(ip, email));
}

export async function checkScreenUnlockRateLimitPersistent(
  ip: string,
): Promise<RateLimitCheckResult> {
  const now = Date.now();
  const localLock = getActiveLockSeconds(screenUnlockAttempts.get(ip), now);
  if (localLock > 0) {
    return { allowed: false, retryAfterSeconds: localLock, scope: "ip" };
  }

  const key = dbScreenIpKey(ip);
  const locks = await queryDbLocks([key]);
  const dbLock = locks?.get(key) ?? 0;
  if (dbLock > 0) {
    return { allowed: false, retryAfterSeconds: dbLock, scope: "ip" };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordScreenUnlockFailurePersistent(
  ip: string,
): Promise<FailureRecordResult> {
  const now = Date.now();
  const local = incrementBucket(
    screenUnlockAttempts,
    ip,
    SCREEN_UNLOCK_MAX_ATTEMPTS,
    SCREEN_UNLOCK_COOLDOWN_MS,
    now,
  );

  const dbResult = await recordDbFailure(
    dbScreenIpKey(ip),
    SCREEN_UNLOCK_MAX_ATTEMPTS,
    ATTEMPT_WINDOW_MS,
    SCREEN_UNLOCK_COOLDOWN_MS,
  );

  const effective = dbResult ?? local;
  return {
    locked: effective.locked,
    retryAfterSeconds: effective.retryAfterSeconds,
    attemptsRemaining: effective.remaining,
    scope: effective.locked ? "ip" : undefined,
  };
}

export async function clearScreenUnlockFailuresPersistent(ip: string): Promise<void> {
  screenUnlockAttempts.delete(ip);
  await deleteDbKey(dbScreenIpKey(ip));
}
