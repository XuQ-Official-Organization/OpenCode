import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const canonicalApp = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");

test("fallback navigation maps every non-portfolio view to an existing section", () => {
  const match = app.match(/const sections\s*=\s*\{([\s\S]*?)\n\s*\};/);
  assert.ok(match, "early navigation recovery section map must exist");
  const mapped = new Map(
    [...match[1].matchAll(/["']?([\w-]+)["']?\s*:\s*["']#([\w-]+)["']/g)]
      .map((entry) => [entry[1], entry[2]])
  );
  const views = [...new Set([...html.matchAll(/data-view="([^"]+)"/g)].map((entry) => entry[1]))];
  const portfolioViews = new Set(["all", "favorites", "recent"]);
  for (const view of views) {
    if (portfolioViews.has(view)) continue;
    assert.ok(mapped.has(view), `fallback map is missing the "${view}" view`);
    assert.match(html, new RegExp(`id=["']${mapped.get(view)}["']`), `section for "${view}" must exist`);
  }
});

test("notifications recovery target remains explicitly mapped", () => {
  assert.match(app, /notifications:\s*["']#notifications-section["']/);
});

test("public and canonical application assets remain synchronized", () => {
  assert.equal(canonicalApp, app);
});
