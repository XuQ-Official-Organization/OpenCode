// Authenticated Playwright UI smoke for the Phase 3 capability blocks.
// Evidence layer for #72, #149-152, #155-158, #161-164, #183, #188-189,
// #195, #197, #199-201, #205, #213, #219, #223: every new block renders in
// its view, register lists show real probe data from probe-batch20, and no
// view raises an uncaught JS error.
// Requires: wrangler dev on $BASE, owner session in .session.env (fresh —
// run scripts/local-runtime/touch.sh first), playwright-core and /usr/bin/chromium.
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

const VIEW_BLOCKS = {
  analytics: {
    title: /Analytics/i,
    blocks: ["#risk-indicators-list", "#performance-benchmark-form", "#resource-utilization-list", "#custom-report-form"],
    data: [/Risk indicators/i, /Performance benchmarks/i, /Resource utilization/i, /Custom reports/i]
  },
  monitoring: {
    title: /Monitoring/i,
    blocks: ["#application-performance-form", "#infrastructure-watch-form", "#error-tracking-form", "#root-cause-form", "#reliability-objective-form", "#regression-alert-form", "#post-release-verification-form"],
    data: [/Application performance/i, /Infrastructure watch/i, /Error tracking/i, /Root cause investigations/i, /Reliability objectives/i, /Regression alerts/i, /Post-release verification/i]
  },
  integrations: {
    title: /Integrations/i,
    blocks: ["#release-readiness-form", "#deployment-history-form", "#post-deployment-assessment-form", "#webhook-endpoint-form", "#platform-version-form"],
    data: [/Release readiness/i, /Deployment history/i, /Post-deployment assessments/i, /Webhook endpoints/i, /Platform versions/i]
  },
  admin: {
    title: /Administration/i,
    blocks: ["#retention-policy-form", "#recovery-plan-form", "#business-continuity-form", "#critical-resource-priority-form", "#incident-recovery-form", "#dashboard-widget-form", "#contextual-help-form"],
    data: [/Data retention policies/i, /Recovery plans/i, /Business continuity plans/i, /Critical resource priorities/i, /Incident recovery coordination/i, /Dashboard widgets/i, /Contextual help/i]
  },
  "central-agent": {
    title: /Central Agent/i,
    blocks: ["#execution-budget-form"],
    data: [/Execution budgets/i]
  }
};

// Registers that must show real data recorded by probe-batch20 (scratch D1 persists).
const DATA_CHECKS = {
  monitoring: [/ProbeTimeout/],
  integrations: [/probe_worker/]
};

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
  const jsErrors = [];
  page.on("pageerror", (err) => jsErrors.push(String(err)));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  check("authenticated app shell loads", /XûQ|Command/i.test(await page.title()));

  for (const [view, spec] of Object.entries(VIEW_BLOCKS)) {
    const nav = page.locator(`[data-view="${view}"]`).first();
    if (!(await nav.count())) { check(`${view} navigation destination`, false, "not found"); continue; }
    await nav.click();
    await page.waitForTimeout(1500);
    const body = await page.locator("body").innerText();
    check(`${view} view renders`, spec.title.test(body));
    for (const sel of spec.blocks) {
      check(`${view} block ${sel} present`, (await page.locator(sel).count()) > 0);
    }
    for (const re of spec.data) {
      check(`${view} block heading ${re}`, re.test(body));
    }
    for (const re of (DATA_CHECKS[view] || [])) {
      check(`${view} probe data rendered (${re})`, re.test(body));
    }
    await page.screenshot({ path: `${OUT}/phase3-${view}.png`, fullPage: false });
  }

  check("no uncaught JS errors across all Phase 3 views", jsErrors.length === 0, jsErrors.slice(0, 3).join(" | "));
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`ui-phase3-smoke: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);