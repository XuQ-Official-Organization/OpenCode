import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const canonical = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");

test("external URL helper permits only credential-free HTTP(S) URLs", () => {
  const match = app.match(/const safeHttpUrl = \(value\) => \{[\s\S]*?\n\};/);
  assert.ok(match, "safeHttpUrl helper must exist");
  const safeHttpUrl = vm.runInNewContext(match[0] + "; safeHttpUrl", { URL });

  assert.equal(safeHttpUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(safeHttpUrl("http://example.com"), "http://example.com/");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,unsafe"), null);
  assert.equal(safeHttpUrl("//example.com/path"), null);
  assert.equal(safeHttpUrl("https://user:pass@example.com"), null);
  assert.equal(safeHttpUrl("not a URL"), null);
});

test("shortcut and provider links are protocol-validated before HTML insertion", () => {
  assert.match(app, /const href = safeHttpUrl\(shortcut\.url\)/);
  assert.match(app, /const href = safeHttpUrl\(s\.url\)/);
  assert.match(app, /const resourceHref = safeHttpUrl\(item\.canonical_url\)/);
  assert.ok(app.includes('href="\'+escapeHtml(href)+\'"'));
  assert.ok(app.includes('href="\'+escapeHtml(resourceHref)+\'"'));
});

test("dynamic search and navigation values are HTML-escaped", () => {
  assert.match(app, /escapeHtml\(index\.unavailable\)/);
  assert.ok(app.includes('data-command-view="\'+escapeHtml(item.view)+\'"'));
  assert.ok(app.includes('data-security-view="\'+escapeHtml(item.view)+\'"'));
  assert.ok(!app.includes('data-security-view="\'+item.view+\'"'));
});

test("canonical source and served browser bundle stay synchronized", () => {
  assert.equal(canonical, app);
});
