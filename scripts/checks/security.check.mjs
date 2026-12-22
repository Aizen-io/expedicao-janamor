import "./lib/ts-loader.mjs";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { startIsolatedServer } from "./lib/server-harness.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

const EXPECTED_SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(self), microphone=(), geolocation=()",
};

const FORBIDDEN_CLIENT_PATTERN =
  /\b(?:SUPABASE_SERVICE_ROLE_KEY|STORE_SCREEN_PASSCODE|createAdminClient|passcode_hash)\b/;

function walkFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile() && /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function isClientComponentFile(filePath) {
  const head = fs.readFileSync(filePath, "utf8").slice(0, 256);
  return /^\s*["']use client["']/.test(head);
}

describe("R1 — Security Check", () => {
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

  test("1. Static client/server secret boundary & RLS migration audit", () => {
    const clientDirs = ["src/components", "src/providers", "src/hooks"];
    const clientFiles = clientDirs.flatMap((rel) => walkFiles(path.join(repoRoot, rel)));
    const appClientFiles = walkFiles(path.join(repoRoot, "src/app")).filter(isClientComponentFile);
    const allClientFiles = [...new Set([...clientFiles, ...appClientFiles])];

    assert.ok(allClientFiles.length > 0, "Expected client source files to scan");

    const leaks = [];
    for (const filePath of allClientFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      const match = content.match(FORBIDDEN_CLIENT_PATTERN);
      if (match) {
        leaks.push(`${path.relative(repoRoot, filePath)} matched ${match[0]}`);
      }
    }
    assert.deepEqual(leaks, [], `Server-only identifiers found in client code: ${leaks.join("; ")}`);

    const serverOnlyModules = [
      "src/lib/security.ts",
      "src/lib/login-rate-limit.ts",
      "src/lib/supabase/admin.ts",
      "src/lib/supabase/screen-settings-server.ts",
    ];
    for (const relPath of serverOnlyModules) {
      const content = fs.readFileSync(path.join(repoRoot, relPath), "utf8");
      assert.match(
        content,
        /import\s+["']server-only["']/,
        `${relPath} must import "server-only"`,
      );
    }

    const migration016 = fs.readFileSync(
      path.join(repoRoot, "supabase/migrations/016_security_pentest_fixes.sql"),
      "utf8",
    );
    assert.match(
      migration016.toLowerCase(),
      /drop\s+policy\s+if\s+exists\s+"store screen can read active requests"\s+on\s+public\.shipping_requests/,
      "Migration 016 must drop the legacy anon SELECT policy on public.shipping_requests",
    );
    assert.match(
      migration016.toLowerCase(),
      /create\s+policy\s+"employees can create their requests"\s+on\s+public\.shipping_requests\s+for\s+insert[\s\S]*p\.role\s+in\s*\(\s*'employee'\s*,\s*'admin'\s*\)/,
      "Migration 016 must restrict shipping_requests INSERT to ('employee', 'admin')",
    );
  });

  test("2. HTTP security headers on /login and /api/health", async () => {
    for (const route of ["/login", "/api/health"]) {
      const res = await fetch(`${server.baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected HTTP 200 from ${route}`);
      for (const [headerName, expectedValue] of Object.entries(EXPECTED_SECURITY_HEADERS)) {
        assert.equal(
          res.headers.get(headerName),
          expectedValue,
          `Unexpected ${headerName} header on ${route}`,
        );
      }
      await res.body?.cancel();
    }
  });

  test("3. Fail-closed authorization & non-leakage on protected endpoints", async () => {
    const protectedEndpoints = [
      { method: "GET", path: "/api/admin/employees" },
      { method: "GET", path: "/api/admin/orders/history" },
      { method: "GET", path: "/api/admin/orders/search?q=test" },
      { method: "POST", path: "/api/admin/proof-cleanup" },
      { method: "GET", path: "/api/admin/screen-settings" },
      { method: "GET", path: "/api/delivery/lookup?ref=123456789012345" },
      { method: "GET", path: "/api/delivery/my-recent" },
      { method: "POST", path: "/api/delivery/proof" },
      { method: "GET", path: "/api/proof/00000000-0000-0000-0000-000000000000" },
    ];

    for (const endpoint of protectedEndpoints) {
      const unauthRes = await fetch(`${server.baseUrl}${endpoint.path}`, {
        method: endpoint.method,
      });
      assert.equal(
        unauthRes.status,
        401,
        `Unauthenticated ${endpoint.method} ${endpoint.path} must return 401`,
      );
      await unauthRes.body?.cancel();

      const forgedRes = await fetch(`${server.baseUrl}${endpoint.path}`, {
        method: endpoint.method,
        headers: {
          Authorization: "Bearer invalid.jwt.token",
        },
      });
      assert.equal(
        forgedRes.status,
        401,
        `Forged Bearer token on ${endpoint.method} ${endpoint.path} must return 401`,
      );
      await forgedRes.body?.cancel();
    }

    const healthRes = await fetch(`${server.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.match(healthRes.headers.get("cache-control") ?? "", /no-store/);
    const healthJson = await healthRes.json();
    assert.deepEqual(
      Object.keys(healthJson).sort(),
      ["status", "timestamp"],
      "Unauthenticated /api/health must expose only status and timestamp",
    );
    assert.equal(healthJson.status, "ok");
    assert.equal("env" in healthJson, false);
    assert.equal("caches" in healthJson, false);

    const settingsRes = await fetch(`${server.baseUrl}/api/screen/settings`);
    assert.equal(settingsRes.status, 200);
    const settingsJson = await settingsRes.json();
    assert.deepEqual(
      Object.keys(settingsJson).sort(),
      [
        "proofRetentionDays",
        "requireProofForShipping",
        "screenTitle",
        "showNotes",
        "warningMinutes",
      ],
      "/api/screen/settings must return public settings keys only",
    );
    assert.equal("passcodeHash" in settingsJson, false);
    assert.equal("passcode_hash" in settingsJson, false);
  });

  test("4. Origin and payload size guards on POST /api/logs", async () => {
    const crossOriginRes = await fetch(`${server.baseUrl}/api/logs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
        "x-real-ip": "198.51.100.12",
      },
      body: JSON.stringify({ level: "error", scope: "security-check", message: "cross-origin" }),
    });
    assert.equal(crossOriginRes.status, 403);
    const crossOriginJson = await crossOriginRes.json();
    assert.equal(crossOriginJson.error, "Forbidden");

    const basePayload = { level: "error", scope: "security-check", message: "" };
    const overhead = Buffer.byteLength(JSON.stringify(basePayload), "utf8");
    const oversizedPayload = JSON.stringify({
      ...basePayload,
      message: "a".repeat(5000 - overhead),
    });
    assert.equal(Buffer.byteLength(oversizedPayload, "utf8"), 5000);

    const largeRes = await fetch(`${server.baseUrl}/api/logs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "x-real-ip": "198.51.100.13",
      },
      body: oversizedPayload,
    });
    assert.equal(largeRes.status, 413);
    const largeJson = await largeRes.json();
    assert.equal(largeJson.error, "Payload too large");
  });

  test("5. Kiosk passcode brute-force rate limiting on POST /api/screen/unlock", async () => {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await fetch(`${server.baseUrl}/api/screen/unlock`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.10",
        },
        body: JSON.stringify({ passcode: `wrong-passcode-${attempt}` }),
      });
      assert.equal(res.status, 401, `Attempt ${attempt} should return 401`);
      const json = await res.json();
      assert.equal(json.error, "INVALID_PASSCODE");
      assert.equal(json.attemptsRemaining, 5 - attempt);
    }

    const lockedRes = await fetch(`${server.baseUrl}/api/screen/unlock`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "198.51.100.10",
      },
      body: JSON.stringify({ passcode: "wrong-passcode-5" }),
    });
    assert.equal(lockedRes.status, 429);
    const retryAfterHeader = lockedRes.headers.get("retry-after");
    assert.ok(retryAfterHeader && /^\d+$/.test(retryAfterHeader), "Retry-After header must be numeric");
    assert.ok(Number(retryAfterHeader) > 0, "Retry-After must be positive");
    const lockedJson = await lockedRes.json();
    assert.equal(lockedJson.error, "RATE_LIMITED");
    assert.ok(Number(lockedJson.retryAfterSeconds) > 0);

    const validRes = await fetch(`${server.baseUrl}/api/screen/unlock`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "198.51.100.11",
      },
      body: JSON.stringify({ passcode: "check-passcode-9876" }),
    });
    assert.equal(validRes.status, 200);
    const validJson = await validRes.json();
    assert.deepEqual(validJson, { unlocked: true });
  });

  test("6. Security primitives (magic-byte sniffing, validators, login rate limiter)", async () => {
    const security = await import("../../src/lib/security.ts");
    const loginRateLimit = await import("../../src/lib/login-rate-limit.ts");

    const jpegBuf = Buffer.alloc(16, 0);
    jpegBuf[0] = 0xff;
    jpegBuf[1] = 0xd8;
    jpegBuf[2] = 0xff;
    assert.equal(security.detectImageMimeFromBytes(jpegBuf), "image/jpeg");

    const pngBuf = Buffer.alloc(16, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngBuf, 0);
    assert.equal(security.detectImageMimeFromBytes(pngBuf), "image/png");

    const webpBuf = Buffer.alloc(16, 0);
    webpBuf.write("RIFF", 0, "ascii");
    webpBuf.write("WEBP", 8, "ascii");
    assert.equal(security.detectImageMimeFromBytes(webpBuf), "image/webp");

    assert.equal(security.detectImageMimeFromBytes(Buffer.from([0xff, 0xd8, 0xff])), null);
    assert.equal(security.detectImageMimeFromBytes(Buffer.from("<html><script>alert(1)</script></html>")), null);

    assert.equal(security.isValidUuid("00000000-0000-0000-0000-000000000000"), true);
    assert.equal(security.isValidUuid("../etc/passwd"), false);
    assert.equal(security.isValidUuid("' OR 1=1 --"), false);
    assert.equal(security.isValidUuid(""), false);

    assert.equal(security.isValidIsoDate("2026-06-15T13:30:00.000Z"), true);
    assert.equal(security.isValidIsoDate("2026-06-15"), true);
    assert.equal(security.isValidIsoDate("not-a-date"), false);
    assert.equal(security.isValidIsoDate("../../../etc/passwd"), false);
    assert.equal(security.isValidIsoDate("' OR 1=1 --"), false);
    assert.equal(security.isValidIsoDate(""), false);

    const now = 1_700_000_000_000;
    const acctIp = "198.51.100.30";
    const acctEmail = "Employee@Example.com";

    assert.equal(loginRateLimit.checkLoginRateLimit(acctIp, acctEmail, now).allowed, true);
    for (let i = 1; i < loginRateLimit.EMAIL_MAX_ATTEMPTS; i += 1) {
      const res = loginRateLimit.recordLoginFailure(acctIp, acctEmail, now);
      assert.equal(res.locked, false);
      assert.equal(res.attemptsRemaining, loginRateLimit.EMAIL_MAX_ATTEMPTS - i);
    }

    const accountLock = loginRateLimit.recordLoginFailure(acctIp, acctEmail, now);
    assert.equal(accountLock.locked, true);
    assert.equal(accountLock.scope, "account");
    assert.ok(accountLock.retryAfterSeconds > 0);

    const blockedCheck = loginRateLimit.checkLoginRateLimit(acctIp, "employee@example.com", now + 1000);
    assert.equal(blockedCheck.allowed, false);
    assert.equal(blockedCheck.scope, "account");

    loginRateLimit.clearLoginFailures(acctIp, acctEmail);
    assert.equal(loginRateLimit.checkLoginRateLimit(acctIp, acctEmail, now + 1000).allowed, true);

    const sprayIp = "198.51.100.31";
    for (let i = 1; i < loginRateLimit.IP_MAX_ATTEMPTS; i += 1) {
      const res = loginRateLimit.recordLoginFailure(sprayIp, `user${i}@example.com`, now);
      assert.equal(res.locked, false);
    }
    const ipLock = loginRateLimit.recordLoginFailure(sprayIp, "user15@example.com", now);
    assert.equal(ipLock.locked, true);
    assert.equal(ipLock.scope, "ip");
    assert.ok(ipLock.retryAfterSeconds > 0);

    const sprayBlocked = loginRateLimit.checkLoginRateLimit(sprayIp, "fresh-user@example.com", now + 1000);
    assert.equal(sprayBlocked.allowed, false);
    assert.equal(sprayBlocked.scope, "ip");
  });
});
