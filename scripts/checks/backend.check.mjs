import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { startIsolatedServer } from "./lib/server-harness.mjs";
import "./lib/ts-loader.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

const { getUrgency, timeRemaining } = await import("@/lib/urgency");
const {
  defaultStoreScreenSettings,
  normalizeRetentionDays,
  normalizeWarningMinutes,
  retentionDayOptions,
  warningMinuteOptions,
} = await import("@/lib/screen-settings");
const {
  APP_TIMEZONE,
  getRelativeSaoPauloDateKey,
  saoPauloInputToIso,
  toSaoPauloDateKey,
  toSaoPauloDateTimeInput,
} = await import("@/lib/timezone");
const {
  deliveryTypes,
  paymentMethods,
  requestStatuses,
  transportPhases,
} = await import("@/lib/types");
const {
  hashPasscode,
  safePlainCompare,
  verifyPasscodeHash,
} = await import("@/lib/supabase/screen-settings-server");

describe("R3: Backend Check", () => {
  let server = null;

  before(async () => {
    server = await startIsolatedServer();
  });

  after(async () => {
    if (server) {
      await server.stop();
      server = null;
    }
  });

  describe("Live API endpoint contracts and input validation", () => {
    test("GET /api/health returns 200 with ok status, valid ISO timestamp, and no-store cache header", async () => {
      const response = await fetch(`${server.baseUrl}/api/health`);
      assert.equal(response.status, 200);

      const cacheControl = response.headers.get("cache-control") ?? "";
      assert.match(cacheControl, /\bno-store\b/);

      const body = await response.json();
      assert.equal(body.status, "ok");
      assert.equal(typeof body.timestamp, "string");
      assert.ok(Number.isFinite(Date.parse(body.timestamp)), "timestamp should be valid ISO date");
    });

    test("GET /api/screen/settings returns public settings contract and s-maxage=30 cache header", async () => {
      const response = await fetch(`${server.baseUrl}/api/screen/settings`);
      assert.equal(response.status, 200);

      const cacheControl = response.headers.get("cache-control") ?? "";
      assert.match(cacheControl, /\bs-maxage=30\b/);

      const body = await response.json();
      assert.ok([15, 30, 45, 60].includes(body.warningMinutes));
      assert.equal(typeof body.showNotes, "boolean");
      assert.equal(typeof body.screenTitle, "string");
      assert.equal(typeof body.requireProofForShipping, "boolean");
      assert.ok([0, 30, 90, 180, 365].includes(body.proofRetentionDays));
      assert.equal("passcodeHash" in body, false);
      assert.equal("passcode_hash" in body, false);
    });

    test("POST /api/auth/login rejects empty, missing-password, and invalid JSON payloads with 400 INVALID_INPUT", async () => {
      const cases = [
        { headers: { "content-type": "application/json" }, body: JSON.stringify({}) },
        {
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "user@example.com" }),
        },
        { headers: { "content-type": "application/json" }, body: "{bad" },
      ];

      for (const init of cases) {
        const response = await fetch(`${server.baseUrl}/api/auth/login`, {
          method: "POST",
          ...init,
        });
        assert.equal(response.status, 400);
        const body = await response.json();
        assert.deepEqual(body, { error: "INVALID_INPUT" });
      }
    });

    test("POST /api/logs validates empty body, malformed JSON, and accepts valid error log", async () => {
      const emptyRes = await fetch(`${server.baseUrl}/api/logs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "",
      });
      assert.equal(emptyRes.status, 400);
      assert.deepEqual(await emptyRes.json(), { error: "Invalid log payload" });

      const malformedRes = await fetch(`${server.baseUrl}/api/logs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad",
      });
      assert.equal(malformedRes.status, 400);
      assert.deepEqual(await malformedRes.json(), { error: "Malformed JSON" });

      const validRes = await fetch(`${server.baseUrl}/api/logs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          level: "error",
          scope: "backend-check",
          message: "probe",
        }),
      });
      assert.equal(validRes.status, 202);
      assert.deepEqual(await validRes.json(), { received: true });
    });

    test("POST /api/screen/unlock validates passcode with isolated IP rate-limit buckets", async () => {
      const validRes = await fetch(`${server.baseUrl}/api/screen/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.20",
        },
        body: JSON.stringify({ passcode: "check-passcode-9876" }),
      });
      assert.equal(validRes.status, 200);
      assert.deepEqual(await validRes.json(), { unlocked: true });

      const invalidJsonRes = await fetch(`${server.baseUrl}/api/screen/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.21",
        },
        body: "{bad",
      });
      assert.equal(invalidJsonRes.status, 401);
      const invalidJsonBody = await invalidJsonRes.json();
      assert.equal(invalidJsonBody.error, "INVALID_PASSCODE");
      assert.equal(typeof invalidJsonBody.attemptsRemaining, "number");

      const emptyPasscodeRes = await fetch(`${server.baseUrl}/api/screen/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.21",
        },
        body: JSON.stringify({ passcode: "" }),
      });
      assert.equal(emptyPasscodeRes.status, 401);
      const emptyPasscodeBody = await emptyPasscodeRes.json();
      assert.equal(emptyPasscodeBody.error, "INVALID_PASSCODE");
      assert.equal(typeof emptyPasscodeBody.attemptsRemaining, "number");
    });

    test("Protected endpoints fail closed with 401 Unauthorized when unauthenticated", async () => {
      const endpoints = [
        { method: "GET", path: "/api/admin/employees" },
        { method: "GET", path: "/api/admin/orders/history" },
        { method: "GET", path: "/api/admin/orders/search" },
        { method: "GET", path: "/api/delivery/lookup" },
        { method: "GET", path: "/api/delivery/my-recent" },
        { method: "POST", path: "/api/delivery/proof" },
        { method: "GET", path: "/api/proof/00000000-0000-0000-0000-000000000000" },
        { method: "DELETE", path: "/api/proof/00000000-0000-0000-0000-000000000000" },
      ];

      for (const endpoint of endpoints) {
        const response = await fetch(`${server.baseUrl}${endpoint.path}`, {
          method: endpoint.method,
        });
        assert.equal(
          response.status,
          401,
          `${endpoint.method} ${endpoint.path} should return 401`,
        );
        const body = await response.json();
        assert.deepEqual(
          body,
          { error: "Unauthorized" },
          `${endpoint.method} ${endpoint.path} should return { error: "Unauthorized" }`,
        );
      }
    });
  });

  describe("Pure backend and domain logic", () => {
    test("urgency.ts computes status urgency and timeRemaining accurately", () => {
      const now = Date.UTC(2026, 5, 15, 12, 0, 0);
      const atOffsetMinutes = (mins) => new Date(now + mins * 60_000).toISOString();

      assert.equal(getUrgency(atOffsetMinutes(-60), "entregue", now, 30), "completed");
      assert.equal(getUrgency(atOffsetMinutes(-60), "cancelado", now, 30), "completed");
      assert.equal(getUrgency(atOffsetMinutes(-10), "pronto", now, 30), "ready");
      assert.equal(getUrgency(atOffsetMinutes(120), "pronto", now, 30), "ready");

      assert.equal(getUrgency(atOffsetMinutes(0), "confirmado", now, 30), "overdue");
      assert.equal(getUrgency(atOffsetMinutes(-15), "em_separacao", now, 30), "overdue");

      assert.equal(getUrgency(atOffsetMinutes(1), "solicitado", now, 30), "soon");
      assert.equal(getUrgency(atOffsetMinutes(30), "confirmado", now, 30), "soon");
      assert.equal(getUrgency(atOffsetMinutes(45), "confirmado", now, 45), "soon");

      assert.equal(getUrgency(atOffsetMinutes(31), "confirmado", now, 30), "normal");
      assert.equal(getUrgency(atOffsetMinutes(150), "solicitado", now, 30), "normal");

      const future = timeRemaining(atOffsetMinutes(125), now);
      assert.equal(future.difference, 125 * 60_000);
      assert.equal(future.hours, 2);
      assert.equal(future.minutes, 5);

      const exact = timeRemaining(atOffsetMinutes(0), now);
      assert.equal(exact.difference, 0);
      assert.equal(exact.hours, 0);
      assert.equal(exact.minutes, 0);

      const past = timeRemaining(atOffsetMinutes(-75), now);
      assert.equal(past.difference, -75 * 60_000);
      assert.equal(past.hours, 1);
      assert.equal(past.minutes, 15);
    });

    test("screen-settings.ts normalizes warningMinutes and proofRetentionDays", () => {
      assert.deepEqual(warningMinuteOptions, [15, 30, 45, 60]);
      assert.deepEqual(retentionDayOptions, [30, 90, 180, 365, 0]);
      assert.equal(defaultStoreScreenSettings.warningMinutes, 30);
      assert.equal(defaultStoreScreenSettings.proofRetentionDays, 180);

      for (const valid of [15, 30, 45, 60]) {
        assert.equal(normalizeWarningMinutes(valid), valid);
        assert.equal(normalizeWarningMinutes(String(valid)), valid);
      }
      for (const invalid of [0, 10, 99, -30, "abc", null, undefined, Number.NaN]) {
        assert.equal(normalizeWarningMinutes(invalid), 30);
      }

      for (const valid of [0, 30, 90, 180, 365]) {
        assert.equal(normalizeRetentionDays(valid), valid);
        assert.equal(normalizeRetentionDays(String(valid)), valid);
      }
      for (const invalid of [-1, 15, 60, 730, "abc", undefined, Number.NaN]) {
        assert.equal(normalizeRetentionDays(invalid), 180);
      }
    });

    test("timezone.ts handles America/Sao_Paulo (-03:00) boundaries and roundtrips", () => {
      assert.equal(APP_TIMEZONE, "America/Sao_Paulo");

      // 01:30 UTC is 22:30 the previous day in Sao Paulo (-03:00)
      assert.equal(toSaoPauloDateKey("2026-06-15T01:30:00Z"), "2026-06-14");
      assert.equal(toSaoPauloDateKey("2026-06-15T03:00:00Z"), "2026-06-15");

      const boundaryNow = Date.parse("2026-06-15T01:30:00Z");
      assert.equal(getRelativeSaoPauloDateKey(0, boundaryNow), "2026-06-14");
      assert.equal(getRelativeSaoPauloDateKey(-1, boundaryNow), "2026-06-13");
      assert.equal(getRelativeSaoPauloDateKey(1, boundaryNow), "2026-06-15");

      assert.equal(toSaoPauloDateTimeInput("2026-06-15T13:30:00Z"), "2026-06-15T10:30");
      assert.equal(saoPauloInputToIso("2026-06-15T10:30"), "2026-06-15T13:30:00.000Z");
    });

    test("types.ts exports complete canonical domain option lists", () => {
      assert.deepEqual(deliveryTypes, [
        "pedido_onibus",
        "pedido_transportadora",
        "pedido_loja",
        "pendencia",
      ]);
      assert.deepEqual(transportPhases, ["OTHER", "SAME", "CARRIER"]);
      assert.deepEqual(paymentMethods, ["dinheiro", "boleto", "pix"]);
      assert.deepEqual(requestStatuses, [
        "solicitado",
        "confirmado",
        "em_separacao",
        "pronto",
        "entregue",
        "cancelado",
      ]);
    });

    test("screen-settings-server.ts hashes and verifies passcodes and performs length-safe plain compare", () => {
      const hashA = hashPasscode("kiosk-2026");
      const hashB = hashPasscode("kiosk-2026");

      assert.notEqual(hashA, hashB, "salted hashes should differ across calls");
      assert.match(hashA, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
      assert.equal(verifyPasscodeHash("kiosk-2026", hashA), true);
      assert.equal(verifyPasscodeHash("wrong-passcode", hashA), false);
      assert.equal(verifyPasscodeHash("kiosk-2026", ""), false);
      assert.equal(verifyPasscodeHash("kiosk-2026", "malformed-without-colon"), false);
      assert.equal(verifyPasscodeHash("kiosk-2026", "salt:not-hex"), false);

      assert.equal(safePlainCompare("check-passcode-9876", "check-passcode-9876"), true);
      assert.equal(safePlainCompare("check-passcode-9876", "check-passcode-0000"), false);
      assert.equal(safePlainCompare("short", "much-longer-passcode"), false);
      assert.equal(safePlainCompare("", "non-empty"), false);
    });
  });

  describe("Database migration sequence integrity", () => {
    test("supabase/migrations has contiguous 001..N prefixes, no duplicates, and non-empty SQL files", () => {
      const migrationsDir = path.join(repoRoot, "supabase", "migrations");
      const entries = fs.readdirSync(migrationsDir).sort();

      assert.ok(entries.length > 0, "supabase/migrations should contain at least one migration");

      const seenPrefixes = new Set();
      entries.forEach((filename, index) => {
        const match = /^(\d{3})_([a-z0-9_]+)\.sql$/.exec(filename);
        assert.ok(match, `Migration filename "${filename}" must match NNN_name.sql`);

        const prefixNum = Number(match[1]);
        const expectedNum = index + 1;
        assert.equal(
          prefixNum,
          expectedNum,
          `Expected migration prefix ${String(expectedNum).padStart(3, "0")} but found ${filename}`,
        );
        assert.equal(seenPrefixes.has(prefixNum), false, `Duplicate migration prefix: ${prefixNum}`);
        seenPrefixes.add(prefixNum);

        const fullPath = path.join(migrationsDir, filename);
        const stat = fs.statSync(fullPath);
        assert.ok(stat.isFile(), `${filename} must be a regular file`);

        const sql = fs.readFileSync(fullPath, "utf8").trim();
        assert.ok(sql.length > 0, `Migration "${filename}" must not be empty`);
      });
    });
  });
});
