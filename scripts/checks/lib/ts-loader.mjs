import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
const srcRoot = path.join(repoRoot, "src");
const srcRootUrl = pathToFileURL(srcRoot + path.sep).href;

const PROBE_EXTENSIONS = [
  ".ts",
  ".tsx",
  "/index.ts",
  "/index.tsx",
  ".mts",
  ".mjs",
  ".js",
];

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function resolveWithExtensions(basePath) {
  if (isFile(basePath)) {
    return basePath;
  }
  for (const ext of PROBE_EXTENSIONS) {
    const candidate = `${basePath}${ext}`;
    if (isFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        url: "data:text/javascript,",
        shortCircuit: true,
      };
    }

    if (specifier === "next/headers") {
      return {
        url: "data:text/javascript,export async function cookies(){return{getAll(){return[]},setAll(){}}}",
        shortCircuit: true,
      };
    }

    if (specifier.startsWith("@/")) {
      const targetBase = path.join(srcRoot, specifier.slice(2));
      const resolved = resolveWithExtensions(targetBase);
      if (resolved) {
        return {
          url: pathToFileURL(resolved).href,
          shortCircuit: true,
        };
      }
    }

    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith(srcRootUrl)
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const targetBase = path.resolve(parentDir, specifier);
      const resolved = resolveWithExtensions(targetBase);
      if (resolved) {
        return {
          url: pathToFileURL(resolved).href,
          shortCircuit: true,
        };
      }
    }

    return nextResolve(specifier, context);
  },
});
