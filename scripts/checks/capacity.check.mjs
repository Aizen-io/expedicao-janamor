import "./lib/ts-loader.mjs";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { after, before, describe, test } from "node:test";
import { startIsolatedServer } from "./lib/server-harness.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

function percentile(sortedValues, pct) {
  if (sortedValues.length === 0) return 0;
  const index = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sortedValues.length) - 1),
  );
  return sortedValues[index];
}

function roundMs(value) {
  return Number(value.toFixed(2));
}

function summarizeLatencies(latenciesMs) {
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  return {
    p50: roundMs(percentile(sorted, 50)),
    p95: roundMs(percentile(sorted, 95)),
    p99: roundMs(percentile(sorted, 99)),
    max: roundMs(sorted.length > 0 ? sorted[sorted.length - 1] : 0),
  };
}

function buildMixedFleetActions(baseUrl) {
  const users = [];

  // 3 Admins
  for (let i = 1; i <= 3; i += 1) {
    users.push({
      id: `admin-${i}`,
      actions: [
        {
          label: "GET /administracao",
          url: `${baseUrl}/administracao`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /api/health",
          url: `${baseUrl}/api/health`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /api/screen/settings",
          url: `${baseUrl}/api/screen/settings`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /api/admin/orders/history",
          url: `${baseUrl}/api/admin/orders/history`,
          init: { method: "GET" },
          expectedStatus: 401,
        },
      ],
    });
  }

  // 10 Employees (unique x-real-ip per virtual employee to stay well under 30/min /api/logs limit)
  for (let i = 1; i <= 10; i += 1) {
    const employeeIp = `198.51.100.${100 + i}`;
    users.push({
      id: `employee-${i}`,
      actions: [
        {
          label: "GET /funcionario",
          url: `${baseUrl}/funcionario`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /login",
          url: `${baseUrl}/login`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "POST /api/logs",
          url: `${baseUrl}/api/logs`,
          init: {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-real-ip": employeeIp,
            },
            body: JSON.stringify({
              level: "info",
              scope: "capacity-check",
              message: `employee-${i}-heartbeat`,
            }),
          },
          expectedStatus: 202,
        },
        {
          label: "POST /api/auth/login",
          url: `${baseUrl}/api/auth/login`,
          init: {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-real-ip": employeeIp,
            },
            body: JSON.stringify({}),
          },
          expectedStatus: 400,
          expectedJsonError: "INVALID_INPUT",
        },
      ],
    });
  }

  // 5 Delivery Drivers
  for (let i = 1; i <= 5; i += 1) {
    users.push({
      id: `driver-${i}`,
      actions: [
        {
          label: "GET /entregador",
          url: `${baseUrl}/entregador`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /api/delivery/lookup",
          url: `${baseUrl}/api/delivery/lookup?ref=123456789012345`,
          init: { method: "GET" },
          expectedStatus: 401,
        },
        {
          label: "GET /api/delivery/my-recent",
          url: `${baseUrl}/api/delivery/my-recent`,
          init: { method: "GET" },
          expectedStatus: 401,
        },
      ],
    });
  }

  // 2 Store Screens
  for (let i = 1; i <= 2; i += 1) {
    users.push({
      id: `screen-${i}`,
      actions: [
        {
          label: "GET /painel",
          url: `${baseUrl}/painel`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /api/screen/settings",
          url: `${baseUrl}/api/screen/settings`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
        {
          label: "GET /manifest.webmanifest",
          url: `${baseUrl}/manifest.webmanifest`,
          init: { method: "GET" },
          expectedStatus: 200,
        },
      ],
    });
  }

  return users;
}

describe("20-User Capacity & Real-Web Load Check", () => {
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

  test("1. Static Capacity & Scalability Audit", async () => {
    const migration017Path = path.join(
      repoRoot,
      "supabase",
      "migrations",
      "017_capacity_indexes.sql",
    );
    assert.ok(
      fs.existsSync(migration017Path),
      "supabase/migrations/017_capacity_indexes.sql must exist",
    );
    const migration017 = fs.readFileSync(migration017Path, "utf8");
    assert.match(
      migration017,
      /\bdelivery_proofs_uploaded_by_created_idx\b/,
      "017_capacity_indexes.sql must define delivery_proofs_uploaded_by_created_idx",
    );
    assert.match(
      migration017,
      /\bshipping_requests_proof_cleanup_idx\b/,
      "017_capacity_indexes.sql must define shipping_requests_proof_cleanup_idx",
    );

    const useRequestsPath = path.join(repoRoot, "src", "hooks", "use-requests.ts");
    const useRequestsSource = fs.readFileSync(useRequestsPath, "utf8");
    assert.match(
      useRequestsSource,
      /\bpostgres_changes\b/,
      "src/hooks/use-requests.ts must subscribe to postgres_changes",
    );
    assert.match(
      useRequestsSource,
      /\bpayload\.eventType\b/,
      "src/hooks/use-requests.ts must apply incremental updates via payload.eventType",
    );
    assert.match(
      useRequestsSource,
      /\bisStale\b/,
      "src/hooks/use-requests.ts must check cached.isStale on mount",
    );
    assert.match(
      useRequestsSource,
      /\brecentFetchAt\b/,
      "src/hooks/use-requests.ts must track recentFetchAt for fresh-mount deduplication",
    );

    const painelPagePath = path.join(repoRoot, "src", "app", "painel", "page.tsx");
    const painelSource = fs.readFileSync(painelPagePath, "utf8");
    assert.match(
      painelSource,
      /function\s+StoreScreenContent\b[\s\S]*?useNow\(\s*15_000\s*\)/,
      "StoreScreenContent in src/app/painel/page.tsx must use useNow(15_000)",
    );
    assert.match(
      painelSource,
      /function\s+StoreClock\b[\s\S]*?useNow\(\s*1_000\s*\)/,
      "StoreClock in src/app/painel/page.tsx must isolate useNow(1_000)",
    );

    const screenSettingsServerPath = path.join(
      repoRoot,
      "src",
      "lib",
      "supabase",
      "screen-settings-server.ts",
    );
    const screenSettingsServerSource = fs.readFileSync(screenSettingsServerPath, "utf8");
    assert.match(
      screenSettingsServerSource,
      /export\s+async\s+function\s+hashPasscodeAsync\b/,
      "screen-settings-server.ts must export hashPasscodeAsync",
    );
    assert.match(
      screenSettingsServerSource,
      /export\s+async\s+function\s+verifyPasscodeHashAsync\b/,
      "screen-settings-server.ts must export verifyPasscodeHashAsync",
    );

    const screenSettingsServerMod = await import("@/lib/supabase/screen-settings-server");
    assert.equal(typeof screenSettingsServerMod.hashPasscodeAsync, "function");
    assert.equal(typeof screenSettingsServerMod.verifyPasscodeHashAsync, "function");
  });

  test("2. 20-User Concurrent Mixed-Traffic Load Test (12 waves, 240 requests)", async () => {
    const fleet = buildMixedFleetActions(server.baseUrl);
    assert.equal(fleet.length, 20, "Fleet must represent exactly 20 concurrent virtual users");

    const waves = 12;
    const latenciesMs = [];
    const errorDetails = [];
    let unexpectedErrors = 0;

    const loadStart = performance.now();

    for (let wave = 0; wave < waves; wave += 1) {
      await Promise.all(
        fleet.map(async (user, userIndex) => {
          const action = user.actions[(wave + userIndex) % user.actions.length];
          const reqStart = performance.now();
          try {
            const response = await fetch(action.url, action.init);
            let jsonBody = null;
            if (action.expectedJsonError) {
              jsonBody = await response.json().catch(() => null);
            } else {
              await response.arrayBuffer();
            }
            const elapsed = performance.now() - reqStart;
            latenciesMs.push(elapsed);

            if (response.status >= 500 || response.status !== action.expectedStatus) {
              unexpectedErrors += 1;
              errorDetails.push(
                `${user.id} wave=${wave} ${action.label}: expected ${action.expectedStatus}, got ${response.status}`,
              );
              return;
            }

            if (
              action.expectedJsonError &&
              jsonBody?.error !== action.expectedJsonError
            ) {
              unexpectedErrors += 1;
              errorDetails.push(
                `${user.id} wave=${wave} ${action.label}: expected error=${action.expectedJsonError}, got ${JSON.stringify(jsonBody)}`,
              );
            }
          } catch (err) {
            const elapsed = performance.now() - reqStart;
            latenciesMs.push(elapsed);
            unexpectedErrors += 1;
            errorDetails.push(
              `${user.id} wave=${wave} ${action.label}: network error ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }),
      );
    }

    const durationMs = roundMs(performance.now() - loadStart);
    const totalRequests = latenciesMs.length;
    const throughputRps = Number(((totalRequests / durationMs) * 1000).toFixed(2));
    const stats = summarizeLatencies(latenciesMs);

    console.log(
      `[CAPACITY 20-USER MIXED LOAD] totalRequests=${totalRequests} durationMs=${durationMs} throughputRps=${throughputRps} unexpectedErrors=${unexpectedErrors} p50=${stats.p50}ms p95=${stats.p95}ms p99=${stats.p99}ms max=${stats.max}ms`,
    );

    assert.equal(totalRequests, 240);
    assert.equal(
      unexpectedErrors,
      0,
      `Expected 0 unexpected errors, got ${unexpectedErrors}: ${errorDetails.slice(0, 5).join("; ")}`,
    );
    assert.ok(
      stats.p95 < 500,
      `Expected mixed-traffic p95 < 500ms, got ${stats.p95}ms`,
    );
  });

  test("3. Event-Loop Responsiveness Under Concurrent scrypt Unlock Burst", async () => {
    // 3a. HTTP Burst: 10 concurrent POST /api/screen/unlock + 20 concurrent GET /api/health
    const unlockLatencies = [];
    const healthLatencies = [];

    const unlockPromises = Array.from({ length: 10 }, async (_, index) => {
      const start = performance.now();
      const response = await fetch(`${server.baseUrl}/api/screen/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": `198.51.100.${201 + index}`,
        },
        body: JSON.stringify({ passcode: "check-passcode-9876" }),
      });
      const body = await response.json();
      unlockLatencies.push(performance.now() - start);
      assert.equal(response.status, 200, `Unlock request ${index} must return 200`);
      assert.deepEqual(body, { unlocked: true });
    });

    const healthPromises = Array.from({ length: 20 }, async (_, index) => {
      const start = performance.now();
      const response = await fetch(`${server.baseUrl}/api/health`);
      const body = await response.json();
      healthLatencies.push(performance.now() - start);
      assert.equal(response.status, 200, `Health probe ${index} must return 200`);
      assert.equal(body.status, "ok");
    });

    await Promise.all([...unlockPromises, ...healthPromises]);

    const unlockStats = summarizeLatencies(unlockLatencies);
    const healthStats = summarizeLatencies(healthLatencies);

    console.log(
      `[CAPACITY HTTP UNLOCK BURST] unlocks=10 p95=${unlockStats.p95}ms max=${unlockStats.max}ms | healthProbes=20 p50=${healthStats.p50}ms p95=${healthStats.p95}ms p99=${healthStats.p99}ms max=${healthStats.max}ms`,
    );

    assert.ok(
      healthStats.p95 < 200,
      `Expected /api/health p95 < 200ms during concurrent unlock burst, got ${healthStats.p95}ms`,
    );

    // 3b. In-process async scrypt burst: 10 concurrent verifyPasscodeHashAsync calls
    const { hashPasscodeAsync, verifyPasscodeHashAsync } = await import(
      "@/lib/supabase/screen-settings-server"
    );
    const passcodeHash = await hashPasscodeAsync("check-passcode-9876");

    const loopDelayHistogram = monitorEventLoopDelay({ resolution: 10 });
    loopDelayHistogram.enable();

    const tickIntervalMs = 10;
    let lastTick = performance.now();
    let maxTickJitterMs = 0;
    const tickTimer = setInterval(() => {
      const now = performance.now();
      const drift = Math.max(0, now - lastTick - tickIntervalMs);
      if (drift > maxTickJitterMs) {
        maxTickJitterMs = drift;
      }
      lastTick = now;
    }, tickIntervalMs);

    const scryptStart = performance.now();
    let verifyResults = [];
    try {
      verifyResults = await Promise.all(
        Array.from({ length: 10 }, () =>
          verifyPasscodeHashAsync("check-passcode-9876", passcodeHash),
        ),
      );
    } finally {
      clearInterval(tickTimer);
      loopDelayHistogram.disable();
    }
    const scryptDurationMs = roundMs(performance.now() - scryptStart);

    // monitorEventLoopDelay reports nanoseconds (subtracting the 10ms timer resolution gives true excess delay)
    const rawMaxDelayMs = roundMs(loopDelayHistogram.max / 1_000_000);
    const p99DelayMs = roundMs(loopDelayHistogram.percentile(99) / 1_000_000);
    const roundedMaxJitterMs = roundMs(maxTickJitterMs);

    console.log(
      `[CAPACITY ASYNC SCRYPT BURST] concurrentVerifies=10 durationMs=${scryptDurationMs} monitorMaxDelayMs=${rawMaxDelayMs} monitorP99DelayMs=${p99DelayMs} maxTickJitterMs=${roundedMaxJitterMs}`,
    );

    assert.equal(verifyResults.length, 10);
    assert.ok(
      verifyResults.every((ok) => ok === true),
      "All 10 concurrent verifyPasscodeHashAsync calls must return true",
    );
    assert.ok(
      roundedMaxJitterMs < 50,
      `Expected max event-loop tick jitter < 50ms during async scrypt burst, got ${roundedMaxJitterMs}ms`,
    );
    assert.ok(
      rawMaxDelayMs < 50,
      `Expected max event-loop delay < 50ms during async scrypt burst, got ${rawMaxDelayMs}ms`,
    );
  });
});
