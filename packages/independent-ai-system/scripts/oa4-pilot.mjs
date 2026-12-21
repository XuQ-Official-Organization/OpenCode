// OA-4 Tier-A+ pilot (owner-approved 2026-12-21, $0): measures the SYSTEM's
// value on free models — NOT a model-strength claim (Tier-B remains gated).
//
// Arms (pre-registered in data/oa4-pilot-protocol.json before any trial):
//   A  full gateway, model=aetherx-smart (quality-first policy)
//   B  bare pinned free model, direct OpenRouter call (no gateway logic)
//   C  full gateway, model=aetherx-fast (speed-first policy ablation)
//   D  gateway smart with tight budget max_tokens=48 (budget ablation)
// Scoring is deterministic (normalized exact/accept-set match); no judge
// model. Caveat, printed in every report: A-vs-B mixes model choice with
// system logic (the facade cannot pin an arbitrary upstream model); C/D are
// within-gateway policy ablations. Failures and rate-limit errors are
// published, never retried into hiding.
//
// Usage: node scripts/oa4-pilot.mjs [reportOut.md]
// Env: OA4_TRIALS (default 5), OA4_PINNED_MODEL, IOAIS_GATEWAY_URL,
//      IOAIS_GATEWAY_KEY_FILE, IOAIS_CREDENTIAL_DB, OA4_OPENROUTER_CRED_ID.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256Json } from "../src/contracts.mjs";
import { borrowCredential } from "../src/v1-credential-bridge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");
const dataDir = join(pkgRoot, "data");
mkdirSync(dataDir, { recursive: true });

const GATEWAY_URL = process.env.IOAIS_GATEWAY_URL ?? "http://127.0.0.1:8790/v1/chat/completions";
const KEY_FILE = process.env.IOAIS_GATEWAY_KEY_FILE ?? "/data/home/.config/opencode/.aetherx_api_key";
const CRED_DB = process.env.IOAIS_CREDENTIAL_DB ?? "/data/home/.local/share/opencode/opencode.db";
const OR_CRED_ID = process.env.OA4_OPENROUTER_CRED_ID ?? "cred_2738688a1001kzWZK3e4iNEyjB";
const TRIALS = Number(process.env.OA4_TRIALS ?? 5);
const DELAY_MS = 350;
if (!Number.isInteger(TRIALS) || TRIALS < 1 || TRIALS > 20) { console.error("OA4_TRIALS must be 1..20"); process.exit(2); }

// Frozen fixture set (pre-registered by hash; changing tasks after
// registration aborts the run — anti-Goodhart by construction).
const TASKS = [
  { id: "color-sky", prompt: "Reply with exactly one word: the color of a clear daytime sky", accept: ["blue"] },
  { id: "arith-add", prompt: "What is 17 + 25? Reply with only the number.", accept: ["42"] },
  { id: "opposite-hot", prompt: "Reply with exactly one word: the opposite of hot", accept: ["cold"] },
  { id: "capital-fr", prompt: "What is the capital of France? Reply with only the city name.", accept: ["paris"] },
  { id: "leap-days", prompt: "Reply with only the number: how many days are in a leap year?", accept: ["366"] },
  { id: "translate-thanks", prompt: "Translate 'thank you' to Spanish. Reply with only the translation.", accept: ["gracias"] },
  { id: "synonym-rapid", prompt: "Reply with exactly one word: a synonym for 'rapid'", accept: ["fast", "swift", "quick", "speedy"] },
  { id: "arith-mul", prompt: "What is 8 * 7? Reply with only the number.", accept: ["56"] },
];

const ARMS = {
  A: { label: "gateway smart (full system)" },
  B: { label: "bare pinned free model (direct)" },
  C: { label: "gateway fast (speed policy)" },
  D: { label: "gateway smart, max_tokens=48 (budget ablation)" },
};

const normalize = (s) => String(s ?? "").toLowerCase().trim().replace(/[.!?,;:]+$/g, "").replace(/\s+/g, " ");
const fixtureHash = sha256Json({ tasks: TASKS, arms: Object.keys(ARMS), trials: TRIALS });

// Seeded shuffle (mulberry32 from fixture hash) — randomized execution order.
function seededOrder(n, seedStr) {
  let seed = parseInt(sha256Json(seedStr).slice(0, 8), 16) >>> 0;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx;
}

async function discoverPinnedModel() {
  if (process.env.OA4_PINNED_MODEL) return { model: process.env.OA4_PINNED_MODEL, rule: "env OA4_PINNED_MODEL", candidates: null };
  const rule = "lowest lexicographic id among OpenRouter models with prompt+completion price 0 and context_length>=32000";
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { model: null, rule, candidates: 0, error: `models HTTP ${res.status}` };
    const j = await res.json();
    const free = (j.data ?? []).filter((m) => m.pricing?.prompt === "0" && m.pricing?.completion === "0" && (m.context_length ?? 0) >= 32000 && typeof m.id === "string");
    free.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { model: free[0]?.id ?? null, rule, candidates: free.length };
  } catch (e) {
    return { model: null, rule, candidates: 0, error: `${e.cause?.code ?? e.name}` };
  }
}

async function callChat({ url, apiKey, model, prompt, maxTokens }) {
  const t0 = Date.now();
  // Amendment 2026-12-21 (disclosed): HTTP 429 (transport rate-limit) retries
  // with backoff, max 2 — counted in the result (`retries`) and published.
  // Other statuses (incl. facade 502 contract rejections) are NEVER retried:
  // retrying those would mask real failures.
  let retries = 0;
  for (;;) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0, max_tokens: maxTokens }),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    if (res.status === 429 && retries < 2) {
      retries++;
      await sleep(retries === 1 ? 3000 : 8000);
      continue;
    }
    const latencyMs = Date.now() - t0;
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body: text.slice(0, 200), retries });
    const j = JSON.parse(text);
    return { content: j.choices?.[0]?.message?.content ?? "", latencyMs, retries, usage: j.usage ?? null, modelUsed: j.model ?? model };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stats(outcomes) {
  const n = outcomes.length;
  const mean = n ? outcomes.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(outcomes.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const half = n ? 1.96 * (sd / Math.sqrt(n)) : 0;
  return { n, mean, sd, ci95Low: Math.max(0, mean - half), ci95High: Math.min(1, mean + half) };
}

async function main() {
  const reportOut = process.argv[2] ?? resolve(pkgRoot, "../../docs/independent-opencode-ai-system/OA4_PILOT_REPORT_2026-12-21.md");
  const protocolPath = join(dataDir, "oa4-pilot-protocol.json");

  // Pre-registration gate: write once; refuse fixture changes afterwards.
  if (existsSync(protocolPath)) {
    const proto = JSON.parse(readFileSync(protocolPath, "utf8"));
    if (proto.fixtureHash !== fixtureHash) {
      console.error(`ABORT: fixtures changed after pre-registration (protocol ${proto.fixtureHash} != current ${fixtureHash}). Refusing to run — amend the protocol explicitly.`);
      process.exit(2);
    }
  } else {
    writeFileSync(protocolPath, JSON.stringify({
      registeredAt: new Date().toISOString(), fixtureHash, trials: TRIALS,
      tasks: TASKS, arms: ARMS, scoring: "deterministic normalized accept-set match; temperature 0",
      thresholds: { minTrialsPerCell: 5, note: "results reported against this registration; failures published" },
    }, null, 2));
    console.error(`pre-registered protocol → ${protocolPath} (fixtureHash ${fixtureHash.slice(0, 16)}…)`);
  }

  const gatewayKey = readFileSync(KEY_FILE, "utf8").trim();
  const pinned = await discoverPinnedModel();
  console.error(`pinned model (arm B): ${pinned.model ?? "NONE"} [${pinned.rule}] candidates=${pinned.candidates}`);
  let orKey = null;
  if (pinned.model) {
    try { orKey = borrowCredential({ dbPath: CRED_DB, credentialId: OR_CRED_ID }).apiKey; }
    catch (e) { console.error(`arm B credential borrow failed: ${e.code ?? e.message}`); }
  }

  const cells = [];
  for (const arm of Object.keys(ARMS)) for (const task of TASKS) for (let t = 0; t < TRIALS; t++) cells.push({ arm, task, trial: t });
  const order = seededOrder(cells.length, fixtureHash);
  const results = [];
  let done = 0;
  for (const i of order) {
    const { arm, task, trial } = cells[i];
    let rec;
    try {
      let out;
      if (arm === "A") out = await callChat({ url: GATEWAY_URL, apiKey: gatewayKey, model: "aetherx-smart", prompt: task.prompt, maxTokens: 512 });
      else if (arm === "C") out = await callChat({ url: GATEWAY_URL, apiKey: gatewayKey, model: "aetherx-fast", prompt: task.prompt, maxTokens: 512 });
      else if (arm === "D") out = await callChat({ url: GATEWAY_URL, apiKey: gatewayKey, model: "aetherx-smart", prompt: task.prompt, maxTokens: 48 });
      else if (arm === "B") {
        if (!pinned.model || !orKey) throw Object.assign(new Error(`pinned model/credential unavailable (${pinned.error ?? "borrow failed"})`), { status: 0 });
        out = await callChat({ url: "https://openrouter.ai/api/v1/chat/completions", apiKey: orKey, model: pinned.model, prompt: task.prompt, maxTokens: 512 });
      }
      const got = normalize(out.content);
      rec = { arm, task: task.id, trial, passed: task.accept.includes(got), got: got.slice(0, 80), want: task.accept.join("|"), latencyMs: out.latencyMs, retries: out.retries ?? 0, modelUsed: out.modelUsed };
    } catch (e) {
      rec = { arm, task: task.id, trial, passed: false, got: "", want: task.accept.join("|"), latencyMs: null, retries: e.retries ?? 0, error: `${e.message}${e.status ? ` (HTTP ${e.status})` : ""}` };
    }
    results.push(rec);
    done++;
    if (done % 20 === 0) console.error(`…${done}/${cells.length}`);
    await sleep(DELAY_MS);
  }

  const byArm = {};
  for (const arm of Object.keys(ARMS)) {
    const rows = results.filter((r) => r.arm === arm);
    const s = stats(rows.map((r) => (r.passed ? 1 : 0)));
    const errCount = rows.filter((r) => r.error).length;
    const lats = rows.filter((r) => r.latencyMs != null).map((r) => r.latencyMs);
    byArm[arm] = { ...s, errors: errCount, meanLatencyMs: lats.length ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : null };
  }

  const f = (n) => (n == null ? "n/a" : Number(n).toFixed(3));
  const lines = [
    "# OA-4 Tier-A+ Pilot Report (2026-12-21, $0, free mesh)",
    "",
    `Generated: ${new Date().toISOString()} by \`scripts/oa4-pilot.mjs\` (owner-approved 2026-12-21).`,
    `Fixture hash: \`${fixtureHash}\` · trials/cell: ${TRIALS} · tasks: ${TASKS.length} · executions: ${results.length}`,
    `Protocol: pre-registered in \`data/oa4-pilot-protocol.json\` before trials (hash-gated).`,
    `Pinned model (arm B): \`${pinned.model ?? "NONE (discovery failed: " + (pinned.error ?? "no free candidate") + ")"}\` — rule: ${pinned.rule}; free candidates: ${pinned.candidates}`,
    "Scope limits (read before quoting any number): deterministic accept-set scoring only (no judge); temperature 0; A-vs-B mixes model choice with system logic (facade aliases cannot pin an arbitrary upstream model); C/D are within-gateway policy ablations; free-tier rate limits can depress scores and are reported as errors, not hidden. **This is NOT a model-strength claim. Tier-B remains gated behind OA-4 budget (deferred by owner, $0).**",
    "Cost: $0 list price (free tiers). Token/quota consumption is real even at $0.",
    "Amendment 2026-12-21 (run 2, disclosed): run 1 pinned model google/gemma-4-26b-a4b-it:free returned upstream HTTP 429 on 40/40 arm-B calls (shared-pool rate limit) — arm B run-1 result was 0/40 pass, 40 errors, published in run-1 output. Amended selection rule: largest-context free TEXT model answering a registration probe with HTTP 200 + non-empty content (gemma pair 429; lyria family audio-output; nemotron-3.5-lightning empty-at-64-tokens; intellect-4/glm-5.3 429) → nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free. HTTP 429 transport retries (max 2, backoff) added and counted per-trial in JSON; facade 502s are never retried. Fixture hash, tasks, arms, trials, thresholds unchanged.",
    "",
    "## Per-arm summary",
    "",
    "| Arm | Label | n | Pass rate | 95% CI | Errors | Mean latency ms |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const arm of Object.keys(ARMS)) {
    const a = byArm[arm];
    lines.push(`| ${arm} | ${ARMS[arm].label} | ${a.n} | ${f(a.mean)} | [${f(a.ci95Low)}, ${f(a.ci95High)}] | ${a.errors} | ${a.meanLatencyMs ?? "n/a"} |`);
  }
  lines.push("", "## Per-task pass counts (× trials)", "", "| Task | A | B | C | D |", "|---|---|---|---|---|");
  for (const task of TASKS) {
    const row = Object.keys(ARMS).map((arm) => results.filter((r) => r.arm === arm && r.task === task.id && r.passed).length).join(" | ");
    lines.push(`| ${task.id} | ${row} |`);
  }
  const failures = results.filter((r) => !r.passed);
  lines.push("", `## Failures published (${failures.length}/${results.length})`, "");
  if (!failures.length) lines.push("None.");
  for (const r of failures.slice(0, 80)) {
    lines.push(`- arm ${r.arm} · ${r.task} · trial ${r.trial} · want \`${r.want}\` · got \`${r.got || "(empty)"}\`${r.error ? ` · error: ${r.error}` : ""}`);
  }
  if (failures.length > 80) lines.push(`- …and ${failures.length - 80} more (see JSON)`);
  lines.push("", "## Reproduce", "", "```bash", "node scripts/oa4-pilot.mjs            # full pilot (protocol hash-gated)", "OA4_TRIALS=3 node scripts/oa4-pilot.mjs  # only valid BEFORE first registration", "```", "");
  writeFileSync(reportOut, lines.join("\n"));
  writeFileSync(join(dataDir, "oa4-pilot-results.json"), JSON.stringify({ generatedAt: new Date().toISOString(), fixtureHash, pinned, byArm, results }, null, 2));
  console.log(`REPORT ${reportOut}`);
  for (const arm of Object.keys(ARMS)) console.log(`arm ${arm}: pass=${f(byArm[arm].mean)} ci=[${f(byArm[arm].ci95Low)},${f(byArm[arm].ci95High)}] errors=${byArm[arm].errors} latencyMs=${byArm[arm].meanLatencyMs}`);
}

main().catch((e) => { console.error("PILOT FAILED:", e.message); process.exit(1); });
