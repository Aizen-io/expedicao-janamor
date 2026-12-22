import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
const MAX_LOG_CHARS = 8000;
const HEALTH_POLL_INTERVAL_MS = 150;
const HEALTH_TIMEOUT_MS = 20_000;
const STOP_GRACE_MS = 2_000;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to resolve ephemeral port.")));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function appendLog(buffer, chunk, secretValues) {
  let text = chunk.toString("utf8");
  for (const secret of secretValues) {
    if (secret && text.includes(secret)) {
      text = text.split(secret).join("[REDACTED]");
    }
  }
  const combined = buffer + text;
  if (combined.length > MAX_LOG_CHARS) {
    return combined.slice(combined.length - MAX_LOG_CHARS);
  }
  return combined;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function startIsolatedServer() {
  const buildIdPath = path.join(repoRoot, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdPath)) {
    throw new Error(
      `Missing production build at ${buildIdPath}. Run "npm run build" before running checks.`,
    );
  }

  const nextBinPath = path.join(repoRoot, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBinPath)) {
    throw new Error(`Next.js CLI binary not found at ${nextBinPath}. Run "npm install" first.`);
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const env = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "check-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "check-service-role-key",
    STORE_SCREEN_PASSCODE: "check-passcode-9876",
  };

  const secretValues = [
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.STORE_SCREEN_PASSCODE,
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.STORE_SCREEN_PASSCODE,
  ].filter(Boolean);

  let logs = "";
  let exited = false;
  let exitCode = null;
  let exitSignal = null;

  const child = spawn(process.execPath, [nextBinPath, "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: repoRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout?.on("data", (chunk) => {
    logs = appendLog(logs, chunk, secretValues);
  });

  child.stderr?.on("data", (chunk) => {
    logs = appendLog(logs, chunk, secretValues);
  });

  const exitPromise = new Promise((resolve) => {
    child.once("exit", (code, signal) => {
      exited = true;
      exitCode = code;
      exitSignal = signal;
      resolve({ code, signal });
    });
    child.once("error", () => {
      exited = true;
      resolve({ code: -1, signal: null });
    });
  });

  let stopPromise = null;

  async function stop() {
    if (stopPromise) return stopPromise;

    stopPromise = (async () => {
      if (exited) {
        await exitPromise;
        return;
      }

      try {
        child.kill("SIGTERM");
      } catch {
        // Process may already have exited.
      }

      const graceful = await Promise.race([
        exitPromise.then(() => true),
        delay(STOP_GRACE_MS).then(() => false),
      ]);

      if (!graceful && !exited) {
        try {
          child.kill("SIGKILL");
        } catch {
          // Process may already have exited.
        }
        await exitPromise;
      }
    })();

    return stopPromise;
  }

  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastError = null;

  while (Date.now() < deadline) {
    if (exited) {
      await stop();
      throw new Error(
        `Isolated Next.js server exited prematurely (code=${exitCode}, signal=${exitSignal}).\nCaptured logs:\n${logs || "(no output)"}`,
      );
    }

    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.status === 200) {
        return { baseUrl, port, stop };
      }
      lastError = new Error(`Unexpected health status ${response.status}`);
    } catch (err) {
      lastError = err;
    }

    await delay(HEALTH_POLL_INTERVAL_MS);
  }

  await stop();
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Timed out after ${HEALTH_TIMEOUT_MS}ms waiting for ${baseUrl}/api/health (${reason}).\nCaptured logs:\n${logs || "(no output)"}`,
  );
}
