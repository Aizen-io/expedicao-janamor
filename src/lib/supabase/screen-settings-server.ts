import "server-only";

import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  defaultStoreScreenSettings,
  normalizeRetentionDays,
  normalizeWarningMinutes,
  type StoreScreenPublicSettings,
} from "@/lib/screen-settings";

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
) => Promise<Buffer>;

interface ScreenSettingsRowResult {
  settings: StoreScreenPublicSettings;
  passcodeHash: string | null;
  tableReady: boolean;
}

const CACHE_TTL_MS = 60_000;
const ERROR_CACHE_TTL_MS = 5_000;
let cachedRow: { value: ScreenSettingsRowResult; expiresAt: number } | null = null;
let inFlightRead: Promise<ScreenSettingsRowResult> | null = null;
let cacheEpoch = 0;
let cacheHits = 0;
let cacheMisses = 0;

export function invalidateScreenSettingsCache() {
  cachedRow = null;
  inFlightRead = null;
  cacheEpoch += 1;
}

export function getScreenSettingsCacheStats() {
  return {
    cached: Boolean(cachedRow && Date.now() < cachedRow.expiresAt),
    ttlMs: CACHE_TTL_MS,
    hits: cacheHits,
    misses: cacheMisses,
  };
}

export function hashPasscode(passcode: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(passcode, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export async function hashPasscodeAsync(passcode: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(passcode, salt, 32);
  return `${salt}:${derived.toString("hex")}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(passcode, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export async function verifyPasscodeHashAsync(passcode: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = await scryptAsync(passcode, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function safePlainCompare(input: string, expected: string): boolean {
  const inputBuffer = Buffer.from(input, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (inputBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(inputBuffer, expectedBuffer);
}

export async function readScreenSettingsRow(options?: { bypassCache?: boolean }): Promise<ScreenSettingsRowResult> {
  const bypassCache = Boolean(options?.bypassCache);
  const now = Date.now();
  if (!bypassCache && cachedRow && now < cachedRow.expiresAt) {
    cacheHits += 1;
    return cachedRow.value;
  }

  if (!bypassCache && inFlightRead) {
    cacheHits += 1;
    return inFlightRead;
  }

  cacheMisses += 1;
  const readEpoch = cacheEpoch;

  const executeRead = async (): Promise<ScreenSettingsRowResult> => {
    try {
      const client = createAdminClient();
      const { data, error } = await client
        .from("store_screen_settings")
        .select("warning_minutes, show_notes, screen_title, require_proof_for_shipping, proof_retention_days, passcode_hash")
        .eq("id", 1)
        .maybeSingle();

      if (error) {
        logger.warn("screenSettings", "store_screen_settings query failed; falling back to defaults", {
          code: error.code,
          message: error.message,
        });
        const fallback: ScreenSettingsRowResult = {
          settings: defaultStoreScreenSettings,
          passcodeHash: null,
          tableReady: false,
        };
        if (!bypassCache && cacheEpoch === readEpoch) {
          cachedRow = { value: fallback, expiresAt: Date.now() + ERROR_CACHE_TTL_MS };
        }
        return fallback;
      }

      const result: ScreenSettingsRowResult = !data
        ? { settings: defaultStoreScreenSettings, passcodeHash: null, tableReady: true }
        : {
            settings: {
              warningMinutes: normalizeWarningMinutes(data.warning_minutes),
              showNotes: Boolean(data.show_notes),
              screenTitle: typeof data.screen_title === "string" ? data.screen_title : "",
              requireProofForShipping: Boolean(data.require_proof_for_shipping),
              proofRetentionDays: normalizeRetentionDays(data.proof_retention_days),
            },
            passcodeHash: typeof data.passcode_hash === "string" ? data.passcode_hash : null,
            tableReady: true,
          };

      if (cacheEpoch === readEpoch) {
        cachedRow = { value: result, expiresAt: Date.now() + CACHE_TTL_MS };
      }
      return result;
    } catch (err) {
      logger.error("screenSettings", "Unexpected error reading store_screen_settings", err);
      const fallback: ScreenSettingsRowResult = {
        settings: defaultStoreScreenSettings,
        passcodeHash: null,
        tableReady: false,
      };
      if (!bypassCache && cacheEpoch === readEpoch) {
        cachedRow = { value: fallback, expiresAt: Date.now() + ERROR_CACHE_TTL_MS };
      }
      return fallback;
    }
  };

  const readPromise = executeRead();
  if (!bypassCache) {
    inFlightRead = readPromise;
    void readPromise.finally(() => {
      if (inFlightRead === readPromise) {
        inFlightRead = null;
      }
    });
  }

  return readPromise;
}
