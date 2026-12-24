// Playwright browser acceptance for capability #44 Infrastructure Dependency
// Mapping (master prompt §5): rendered Dependency Map, form submission,
// duplicate/cycle errors, removal, refresh, and mobile layout.
// Requires: wrangler dev on $BASE, owner session, seeded probe fixtures
// (probe-res-worker-1 / probe-res-d1-1 / probe-res-kv-1), /usr/bin/chromium.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const env = Object.fromEntries(readFileSync(new URL("./.session.env", import.meta.url), "utf8")
  .split("\n").filter(Boolean).map((l) => [l.split("=")[0], l.split("=").slice(1).join("=")]));
const BASE = env.base || "http://127.0.0.1:8791";
const OUT = "/data/tmp/opencode/ui-evidence";
mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};

// Clean slate: remove any leftover edges via the API before the browser flow.
// The CSRF boundary requires Origin + JSON content type on mutations.
{
  const res = await fetch(`${BASE}/api/infrastructure/dependencies`, {
    headers: { Cookie: `xuq_cloudflare_session=${env.owner_session}` }
  });
  const graph = await res.json();
  for (const edge of graph.edges || []) {
    const del = await fetch(`${BASE}/api/infrastructure/dependencies/${edge.id}`, {
      method: "DELETE",
      headers: {
        Cookie: `xuq_cloudflare_session=${env.owner_session}`,
        Origin: BASE,
        "Content-Type": "application/json"
      }
    });
    if (!del.ok) console.log(`cleanup warning: DELETE ${edge.id} -> ${del.status}`);
  }
}

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
try {
  const ctx = await browser.newContext();
  await ctx.addCookies([{
    name: "xuq_cloudflare_session", value: env.owner_session,
    url: BASE, httpOnly: true, secure: false, sameSite: "Lax"
  }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 160)));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.locator('[data-view="integrations"]').first().click();
  await page.waitForTimeout(1500);

  // 1. Rendered Dependency Map.
  check("dependency map section renders", await page.locator("#infra-dependencies-title").isVisible());
  check("edge form renders with resource selects",
    (await page.locator("#infra-dependency-form [data-infra-source] option").count()) > 1);
  await page.screenshot({ path: `${OUT}/10-infra-deps-map.png` });

  const submitEdge = async (source, target, type, note) => {
    await page.locator("#infra-dependency-form [data-infra-source]").selectOption(source);
    await page.locator("#infra-dependency-form [data-infra-target]").selectOption(target);
    if (type) await page.locator("#infra-dependency-form [name='dependency_type']").selectOption(type);
    if (note !== undefined) await page.locator("#infra-dependency-form [name='note']").fill(note);
    await page.locator("#infra-dependency-form button[type='submit']").click();
    await page.waitForTimeout(1100);
  };
  const visibleNotice = async () => {
    const el = page.locator("#infra-dependency-notice");
    return (await el.isVisible()) ? await el.innerText() : "";
  };

  // 2. Build the chain worker→d1→kv via the form.
  await submitEdge("probe-res-worker-1", "probe-res-d1-1", "binds", "Playwright probe binding.");
  let listText = await page.locator("#infra-dependency-list").innerText();
  check("submitted edge appears in register", /Probe Worker → Probe D1/.test(listText), listText.slice(0, 120));
  await submitEdge("probe-res-d1-1", "probe-res-kv-1", "depends_on", undefined);
  listText = await page.locator("#infra-dependency-list").innerText();
  check("second edge appears in register", /Probe D1 → Probe KV/.test(listText), listText.slice(0, 120));
  await page.screenshot({ path: `${OUT}/11-infra-deps-edge-created.png` });

  // 3. Duplicate submission surfaces the conflict error.
  await submitEdge("probe-res-worker-1", "probe-res-d1-1", "binds", undefined);
  let notice = await visibleNotice();
  check("duplicate edge shows conflict error", /already exists/i.test(notice), notice.slice(0, 120));

  // 4. Cycle-creating submission surfaces the cycle error (worker→d1→kv exists).
  await submitEdge("probe-res-kv-1", "probe-res-worker-1", "depends_on", undefined);
  notice = await visibleNotice();
  check("cycle edge shows cycle error", /cycle/i.test(notice), notice.slice(0, 120));
  await page.screenshot({ path: `${OUT}/12-infra-deps-cycle-error.png` });

  // 5. Removal works from the register: remove edges until the register empties.
  let removalsOk = true;
  for (let i = 0; i < 3; i++) {
    const buttons = await page.locator("#infra-dependency-list [data-infra-dependency-remove]").count();
    if (!buttons) break;
    const before = await page.locator("#infra-dependency-list").innerText();
    await page.locator("#infra-dependency-list [data-infra-dependency-remove]").first().click();
    await page.waitForFunction(
      (previous) => document.querySelector("#infra-dependency-list")?.innerText !== previous,
      before, { timeout: 8000 }
    ).catch(() => { removalsOk = false; });
    await page.waitForTimeout(300);
  }
  const finalList = await page.locator("#infra-dependency-list").innerText();
  const emptyNotice = await visibleNotice();
  check("removal empties the register", removalsOk && /No dependency edges/i.test(finalList + emptyNotice),
    (finalList + " | " + emptyNotice).slice(0, 140));

  // 6. Refresh control reloads the integrations view (and the map) cleanly.
  await page.locator("#refresh-integrations").click();
  await page.waitForTimeout(1200);
  check("refresh keeps the dependency map rendered", await page.locator("#infra-dependencies-title").isVisible());

  // 7. Mobile layout renders the map.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  check("mobile viewport renders dependency map", await page.locator("#infra-dependencies-title").isVisible());
  await page.screenshot({ path: `${OUT}/13-infra-deps-mobile.png` });

  await ctx.close();
} finally {
  await browser.close();
}
console.log(`ui-infra-deps: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);