import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import "./lib/ts-loader.mjs";
import { startIsolatedServer } from "./lib/server-harness.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

const { copy, labelFor } = await import("@/lib/i18n");
const { backToHomeLabel, homeRouteForRole, roleDisplayName } = await import("@/lib/roles");
const {
  deliveryTypes,
  paymentMethods,
  requestStatuses,
  transportPhases,
} = await import("@/lib/types");

describe("R2 UI Check", () => {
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

  describe("Live SSR routes, redirects, metadata & 404", () => {
    it("redirects GET / to /login", async () => {
      const response = await fetch(`${server.baseUrl}/`, { redirect: "manual" });
      assert.ok(
        response.status === 307 || response.status === 303,
        `Expected 307 or 303 from GET /, got ${response.status}`,
      );
      const location = response.headers.get("location") ?? "";
      assert.ok(
        location.endsWith("/login"),
        `Expected Location header to end with /login, got ${JSON.stringify(location)}`,
      );
    });

    it("redirects GET /admin to /administracao", async () => {
      const response = await fetch(`${server.baseUrl}/admin`, { redirect: "manual" });
      assert.ok(
        response.status === 307 || response.status === 308,
        `Expected 307 or 308 from GET /admin, got ${response.status}`,
      );
      const location = response.headers.get("location") ?? "";
      assert.ok(
        location.endsWith("/administracao"),
        `Expected Location header to end with /administracao, got ${JSON.stringify(location)}`,
      );
    });

    it("renders GET /login with required HTML metadata and main landmark", async () => {
      const response = await fetch(`${server.baseUrl}/login`);
      assert.equal(response.status, 200);
      const contentType = response.headers.get("content-type") ?? "";
      assert.ok(
        contentType.includes("text/html"),
        `Expected text/html content-type on /login, got ${contentType}`,
      );

      const html = await response.text();
      assert.ok(html.includes('lang="pt-BR"'), "Missing lang=\"pt-BR\" attribute");
      assert.ok(html.includes('translate="no"'), "Missing translate=\"no\" attribute");
      assert.ok(html.includes('<meta name="viewport"'), "Missing viewport meta tag");
      assert.ok(
        html.includes("<title>Expedição | Janamor</title>"),
        "Missing expected <title>Expedição | Janamor</title>",
      );
      assert.ok(html.includes("<main"), "Missing <main landmark on /login");
      assert.ok(!html.includes("Application error:"), "Unexpected error boundary on /login");
    });

    const protectedRoutes = [
      "/painel",
      "/administracao",
      "/funcionario",
      "/entregador",
      "/comprovante/00000000-0000-0000-0000-000000000000",
      "/etiqueta/00000000-0000-0000-0000-000000000000",
    ];

    for (const route of protectedRoutes) {
      it(`renders SSR loading skeleton cleanly for ${route}`, async () => {
        const response = await fetch(`${server.baseUrl}${route}`);
        assert.equal(response.status, 200, `Expected 200 for ${route}`);
        const contentType = response.headers.get("content-type") ?? "";
        assert.ok(
          contentType.includes("text/html"),
          `Expected text/html content-type on ${route}, got ${contentType}`,
        );

        const html = await response.text();
        assert.match(
          html,
          /<main[^>]*aria-busy="true"/,
          `Expected <main with aria-busy="true" skeleton on ${route}`,
        );
        assert.ok(
          !html.includes("Application error:"),
          `Unexpected error boundary on ${route}`,
        );
      });
    }

    it("renders custom 404 page with navigation links", async () => {
      const response = await fetch(`${server.baseUrl}/nonexistent-ui-check-404`);
      assert.equal(response.status, 404);
      const contentType = response.headers.get("content-type") ?? "";
      assert.ok(
        contentType.includes("text/html"),
        `Expected text/html content-type on 404 page, got ${contentType}`,
      );

      const html = await response.text();
      assert.ok(
        html.includes("404 · Página não encontrada"),
        "Missing custom 404 heading copy",
      );
      assert.ok(html.includes('href="/login"'), "Missing href=\"/login\" link on 404 page");
      assert.ok(html.includes('href="/painel"'), "Missing href=\"/painel\" link on 404 page");
    });
  });

  describe("PWA manifest and static public assets", () => {
    it("serves valid manifest.webmanifest and every referenced icon asset", async () => {
      const response = await fetch(`${server.baseUrl}/manifest.webmanifest`);
      assert.equal(response.status, 200);
      const manifest = await response.json();

      assert.equal(manifest.name, "Expedição");
      assert.equal(manifest.display, "standalone");
      assert.equal(manifest.start_url, "/");
      assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, "Manifest icons must be non-empty");

      const iconSrcs = [...new Set(manifest.icons.map((icon) => icon.src))];
      for (const expectedIcon of ["/icon-192.png", "/icon-512.png", "/icon.svg"]) {
        assert.ok(
          iconSrcs.includes(expectedIcon),
          `Expected manifest icons to include ${expectedIcon}`,
        );
      }

      for (const iconSrc of iconSrcs) {
        assert.equal(typeof iconSrc, "string");
        assert.ok(iconSrc.startsWith("/"), `Expected root-relative icon src, got ${iconSrc}`);

        const assetRes = await fetch(`${server.baseUrl}${iconSrc}`);
        assert.equal(assetRes.status, 200, `Expected HTTP 200 for ${iconSrc}`);
        const contentType = assetRes.headers.get("content-type") ?? "";
        assert.ok(
          contentType.startsWith("image/"),
          `Expected image/* content-type for ${iconSrc}, got ${contentType}`,
        );

        const body = await assetRes.arrayBuffer();
        assert.ok(body.byteLength > 0, `Expected non-empty bytes for ${iconSrc}`);

        const publicFilePath = path.join(repoRoot, "public", iconSrc.slice(1));
        assert.ok(
          fs.existsSync(publicFilePath),
          `Expected public asset file at ${publicFilePath}`,
        );
        const stat = fs.statSync(publicFilePath);
        assert.ok(stat.isFile() && stat.size > 0, `Expected non-empty file at ${publicFilePath}`);
      }
    });
  });

  describe("Design system, responsive breakpoints & accessibility CSS audit", () => {
    const cssPath = path.join(repoRoot, "src", "app", "globals.css");
    const css = fs.readFileSync(cssPath, "utf8");

    it("defines core design tokens in src/app/globals.css", () => {
      const requiredTokens = [
        "--bg-canvas",
        "--bg-surface",
        "--text-primary",
        "--accent",
        "--status-danger",
        "--sidebar",
      ];

      for (const token of requiredTokens) {
        assert.ok(
          css.includes(`${token}:`),
          `Expected CSS custom property ${token} in src/app/globals.css`,
        );
      }
    });

    it("includes responsive breakpoints, print media query, and accessibility media queries", () => {
      const requiredQueries = [
        "max-width: 1200px",
        "max-width: 1024px",
        "max-width: 960px",
        "max-width: 680px",
        "max-width: 480px",
        "@media print",
        "prefers-reduced-motion: reduce",
        "prefers-contrast: more",
      ];

      for (const query of requiredQueries) {
        assert.ok(
          css.includes(query),
          `Expected media query ${query} in src/app/globals.css`,
        );
      }
    });
  });

  describe("Localization and role navigation parity", () => {
    it("maintains identical non-empty copy keys between PT and EN", () => {
      const ptKeys = Object.keys(copy.pt).sort();
      const enKeys = Object.keys(copy.en).sort();

      assert.deepEqual(enKeys, ptKeys, "copy.pt and copy.en must have identical key sets");

      for (const key of ptKeys) {
        const ptValue = copy.pt[key];
        const enValue = copy.en[key];
        assert.equal(typeof ptValue, "string", `copy.pt.${key} must be a string`);
        assert.equal(typeof enValue, "string", `copy.en.${key} must be a string`);
        assert.ok(ptValue.trim().length > 0, `copy.pt.${key} must be non-empty`);
        assert.ok(enValue.trim().length > 0, `copy.en.${key} must be non-empty`);
      }
    });

    it("provides non-empty labels in PT and EN for all domain enums", () => {
      const allLabelValues = [
        ...deliveryTypes,
        ...paymentMethods,
        ...requestStatuses,
        ...transportPhases,
      ];

      for (const value of allLabelValues) {
        const ptLabel = labelFor("pt", value);
        const enLabel = labelFor("en", value);
        assert.equal(typeof ptLabel, "string", `labelFor("pt", ${value}) must be a string`);
        assert.equal(typeof enLabel, "string", `labelFor("en", ${value}) must be a string`);
        assert.ok(ptLabel.trim().length > 0, `labelFor("pt", ${value}) must be non-empty`);
        assert.ok(enLabel.trim().length > 0, `labelFor("en", ${value}) must be non-empty`);
      }
    });

    it("maps all 4 user roles to expected home routes and localized labels", () => {
      const expectedRoutes = [
        ["admin", "/administracao"],
        ["delivery", "/entregador"],
        ["screen", "/painel"],
        ["employee", "/funcionario"],
      ];

      for (const [role, expectedRoute] of expectedRoutes) {
        assert.equal(homeRouteForRole(role), expectedRoute);

        for (const language of ["pt", "en"]) {
          const displayName = roleDisplayName(role, language);
          const backLabel = backToHomeLabel(role, language);
          assert.equal(typeof displayName, "string");
          assert.equal(typeof backLabel, "string");
          assert.ok(displayName.trim().length > 0, `roleDisplayName(${role}, ${language}) must be non-empty`);
          assert.ok(backLabel.trim().length > 0, `backToHomeLabel(${role}, ${language}) must be non-empty`);
        }
      }
    });
  });
});
