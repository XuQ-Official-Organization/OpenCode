import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");

test("keyboard users can skip repeated navigation to the main landmark", () => {
  assert.match(html, /<a class="skip-link" href="#main-content">Skip to main content<\/a>/);
  assert.match(html, /<main id="main-content" class="main-content" tabindex="-1">/);
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1);
  assert.equal((html.match(/id="main-content"/g) || []).length, 1);
});

test("skip navigation is visible on keyboard focus and respects reduced motion", () => {
  assert.match(css, /\.skip-link:focus,\.skip-link:focus-visible\s*\{/);
  assert.match(css, /\.skip-link:focus-visible\s*\{[^}]*outline:/s);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.skip-link\s*\{\s*transition:\s*none/s);
});

test("touch-first navigation retains a minimum 48px target height", () => {
  assert.match(css, /\.mobile-nav-item\s*\{[^}]*min-height:\s*48px/s);
});




test("every native dialog has a valid accessible heading and named close controls", () => {
  const dialogs = [...html.matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/gi)];
  assert.equal(dialogs.length, 9, "all nine workspace dialogs must be covered");
  for (const [, attributes, content] of dialogs) {
    const id = attributes.match(/\bid="([^"]+)"/)?.[1];
    const labelId = attributes.match(/\baria-labelledby="([^"]+)"/)?.[1];
    assert.ok(id, "each dialog must have a stable id");
    assert.ok(labelId, id + " must reference its accessible heading");
    assert.match(html, new RegExp("<h[1-6][^>]*id=\"" + labelId + "\""), id + " heading target must exist");
    const closeButtons = [...content.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)]
      .filter(([, buttonAttributes]) => /\bclose-dialog\b/.test(buttonAttributes) || /mobile-more-close/.test(buttonAttributes));
    assert.ok(closeButtons.length >= 1, id + " must provide a close control");
    for (const [, buttonAttributes, buttonContent] of closeButtons) {
      const accessibleName = buttonAttributes.match(/\baria-label=["']([^"']+)["']/)?.[1]
        || buttonContent.replace(/<[^>]*>/g, "").trim();
      assert.ok(accessibleName, id + " close control must have an accessible name");
    }
  }
});

test("interactive controls retain a visible keyboard focus indicator", () => {
  assert.match(css, /button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible\s*\{[^}]*outline:\s*2px/s);
  assert.match(css, /\.mobile-module-link:focus-visible,\.mobile-nav-item:focus-visible\s*\{[^}]*outline:\s*2px/s);
});

test("analytics chart SVG templates expose accessible titles and descriptions", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const charts = [...app.matchAll(/<svg\b([^>]*)>/gi)];
  assert.equal(charts.length, 5, "all five dynamic analytics chart templates must be covered");
  for (const [, attributes] of charts) {
    assert.match(attributes, /\brole=["']img["']/);
    const labelledBy = attributes.match(/\baria-labelledby=["']([^"']+)["']/)?.[1];
    assert.ok(labelledBy, "each chart must reference accessible title and description elements");
    const [titleId, descriptionId] = labelledBy.split(/\s+/);
    assert.ok(titleId && descriptionId, "each chart must reference both a title and a description");
    assert.match(app, new RegExp("<title id=\"" + titleId + "\">"));
    assert.match(app, new RegExp("<desc id=\"" + descriptionId + "\">"));
  }
});

test("coarse-pointer layouts preserve mobile navigation and dialog safe areas", () => {
  assert.match(css, /@media\s*\(max-width:\s*900px\)\s*,\s*\(pointer:\s*coarse\)/);
  assert.match(css, /\.mobile-nav-item\s*\{[^}]*min-height:\s*48px/s);
  assert.match(css, /\.main-content\s*\{[^}]*calc\(100px\s*\+\s*env\(safe-area-inset-bottom\)\)/s);
  assert.match(css, /\.mobile-more-dialog\s*\{[^}]*max-height:\s*min\(84dvh,\s*760px\)/s);
  assert.match(css, /\.mobile-more-dialog\s*\{[^}]*overscroll-behavior:\s*contain/s);
});
