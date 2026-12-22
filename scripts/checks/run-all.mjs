import { spawnSync } from "node:child_process";
import path from "node:path";

const checksDir = import.meta.dirname;
const suites = [
  {
    id: "R1 SECURITY",
    file: path.join(checksDir, "security.check.mjs"),
  },
  {
    id: "R2 UI",
    file: path.join(checksDir, "ui.check.mjs"),
  },
  {
    id: "R3 BACKEND",
    file: path.join(checksDir, "backend.check.mjs"),
  },
  {
    id: "R4 CAPACITY",
    file: path.join(checksDir, "capacity.check.mjs"),
    banner: "R4 CAPACITY / 20-USER CAPACITY",
  },
];

const results = [];

for (const suite of suites) {
  const bannerLabel = suite.banner ?? suite.id;
  console.log(`\n==================== [${bannerLabel}] ====================`);
  const res = spawnSync(process.execPath, ["--test", suite.file], {
    stdio: "inherit",
    env: process.env,
  });

  const passed = res.status === 0 && !res.signal;
  results.push({
    id: suite.id,
    passed,
    status: res.status ?? 1,
    signal: res.signal ?? null,
  });
}

console.log("\n==================== [CHECK SUMMARY] ====================");
for (const item of results) {
  const statusLabel = item.passed ? "PASS" : "FAIL";
  const detail = item.signal ? `signal=${item.signal}` : `exit=${item.status}`;
  console.log(`[${item.id}] ${statusLabel} (${detail})`);
}

const allPassed = results.every((item) => item.passed);
process.exit(allPassed ? 0 : 1);
