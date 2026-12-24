import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("invitation onboarding page exposes a secure, mobile-friendly token acceptance flow", async () => {
  const [html, publicScript, bundledScript, worker] = await Promise.all([
    readFile(new URL("../public/invitation.html", import.meta.url), "utf8"),
    readFile(new URL("../public/invitation.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/invitation.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../src/index.ts", import.meta.url), "utf8")
  ]);
  assert.match(html, /name="viewport"/);
  assert.match(html, /id="invitation-accept-form"/);
  assert.match(html, /pattern="\[a-f0-9\]\{64\}"/);
  assert.match(html, /href="\/auth\/github\/start"/);
  assert.match(publicScript, /method: "POST"/);
  assert.match(publicScript, /credentials: "same-origin"/);
  assert.match(publicScript, /invitation_token: token/);
  assert.equal(publicScript, bundledScript);
  assert.match(worker, /pathname === "\/invite"/);
  assert.match(worker, /pathname === "\/invitation\.js"/);
  assert.match(worker, /Location: "\/invite"/);
});
