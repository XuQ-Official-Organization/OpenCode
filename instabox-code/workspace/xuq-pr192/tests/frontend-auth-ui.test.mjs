import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, publicApp, styles, publicStyles, worker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
  readFile(new URL("../public/app.js", import.meta.url), "utf8"),
  readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8"),
  readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
  readFile(new URL("../src/index.ts", import.meta.url), "utf8")
]);

test("workspace authentication controls are visible in the top bar on desktop and mobile", () => {
  assert.match(html, /id="workspace-auth-actions"/);
  assert.match(html, /id="workspace-auth-status"[^>]*role="status"/);
  assert.match(html, /id="cloudflare-sign-in"[^>]*href="\/cloudflare-auth\/session"/);
  assert.match(html, /id="github-sign-in"[^>]*href="\/auth\/github\/start"/);
  assert.match(html, /id="github-sign-out"[^>]*hidden/);
  assert.doesNotMatch(html, /class="sidebar-auth-actions"/);
  assert.match(styles, /\.workspace-auth-actions\{display:flex/);
  assert.match(styles, /@media\s*\(max-width:900px\),\s*\(pointer:coarse\)/);
  assert.match(styles, /\.topbar-actions\{gap:6px;flex-wrap:wrap;width:100%/);
});

test("authentication UI reflects session results and API requests explicitly send same-origin cookies", () => {
  assert.match(app, /const setWorkspaceAuthState = \(status, message = ""\) =>/);
  assert.match(app, /links\.forEach\(\(link\) => \{ link\.hidden = authenticated; \}\)/);
  assert.match(app, /if \(signOut\) signOut\.hidden = !authenticated/);
  assert.match(app, /credentials: "same-origin"/);
  assert.match(app, /response\.status === 401/);
  assert.match(app, /response\.status === 403/);
  assert.match(app, /if \(response\.status === 403\) setWorkspaceAuthState\("authenticated"\)/);
  assert.match(app, /if \(response\.redirected\)/);
  assert.match(app, /let invalidPayload = false/);
  assert.match(app, /if \(!response\.ok \|\| invalidPayload\)/);
});

test("workspace bootstrap exposes fatal browser errors and has a visible startup timeout", () => {
  assert.match(html, /id="frontend-runtime-status"[^>]*role="alert"/);
  assert.match(app, /window\.addEventListener\("error", \(event\) =>/);
  assert.match(app, /event\?\.type === "error" && target !== window/);
  assert.match(app, /window\.addEventListener\("unhandledrejection", \(event\) => report\(event, event\.reason\)\)/);
  assert.match(app, /Workspace startup is taking longer than expected/);
  assert.match(app, /const startupController = new AbortController\(\)/);
  assert.match(app, /signal: startupController\.signal/);
  assert.match(app, /The sign-in check timed out after 12 seconds/);
  assert.match(app, /Workspace API request timed out after 15 seconds/);
  assert.match(app, /reason\?\.message \|\| event\?\.message/);
  assert.match(app, /safePath\(event\?\.filename \|\| target\?\.src/);
  assert.match(app, /setFrontendRuntimeStatus\("Workspace access verified/);
  assert.match(app, /The workspace returned an unreadable status response/);
});

test("workspace bootstrap distinguishes signed-out, restricted, and authenticated responses", () => {
  assert.match(app, /if \(response\.status === 401\)[\s\S]*?setWorkspaceAuthState\("signed-out"\)/);
  assert.match(app, /if \(response\.status === 403\)[\s\S]*?setWorkspaceAuthState\("restricted"\)/);
  assert.match(app, /if \(response\.ok && preview && typeof preview\.status === "string"\) setWorkspaceAuthState\("authenticated"\)/);
  assert.match(app, /if \(response\.redirected\)/);
  assert.match(app, /credentials: "same-origin",[\s\S]*?cache: "no-store"/);
});

test("workspace migration gate preserves sign-in controls and suppresses unrelated top-bar actions", () => {
  assert.match(app, /:not\(\.topbar\):not\(#frontend-runtime-status\)/);
  assert.match(app, /topbar\.dataset\.workspaceGated = "true"/);
  assert.match(app, /topbar\.querySelectorAll\("\.topbar-actions > button:not\(#theme-toggle\)"\)/);
});

test("project loading failure shows the actual error and a retry action instead of a generic Cloudflare-only hint", () => {
  assert.match(app, /Workspace data could not be loaded/);
  assert.match(app, /data-retry-workspace-load/);
  assert.match(app, /grid\.querySelector\("\[data-retry-workspace-load\]"\)/);
  assert.doesNotMatch(app, /Confirm Cloudflare Access is active, then reload/);
});

test("canonical and published frontend assets remain byte-for-byte synchronized", () => {
  assert.equal(publicApp, app);
  assert.equal(publicStyles, styles);
  assert.match(worker, /import appJs from "\.\/assets\/app\.js\.txt"/);
  assert.match(worker, /import stylesCss from "\.\/assets\/styles\.css\.txt"/);
});

test("frontend UI recovery does not add backend, database, or production deployment changes", () => {
  assert.match(html, /XûQ Central Command Center/);
  assert.match(app, /\/api\/organization\/legacy-data-migration\/preview/);
  const bootstrapStart = app.indexOf("const initializeWorkspace =");
  const bootstrapEnd = app.indexOf("\ninitializeWorkspace();", bootstrapStart);
  assert.ok(bootstrapStart >= 0 && bootstrapEnd > bootstrapStart);
  assert.equal(app.slice(bootstrapStart, bootstrapEnd).includes("legacy-data-migration/apply"), false);
  assert.doesNotMatch(worker, /DB\.batch\(/);
});


test("GitHub OAuth callback results are surfaced to the owner instead of silently returning to the sign-in screen", () => {
  for (const code of ["cancelled", "invalid_state", "expired", "upstream_error", "denied", "unavailable"]) {
    assert.match(app, new RegExp("\\b" + code + ":"));
  }
  assert.match(app, /const initialAuthResult = new URLSearchParams\(window\.location\.search\)\.get\("auth"\)/);
  assert.match(app, /if \(initialAuthResult && Object\.hasOwn\(authResultMessages, initialAuthResult\)\)/);
  assert.match(app, /showNotice\(authResultMessages\[initialAuthResult\]\)/);
  assert.match(app, /history\.replaceState\(\{\}, "", window\.location\.pathname \+ window\.location\.hash\)/);
});
