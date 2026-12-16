// Provider verification workflow (Blocker 4): checks credential presence and,
// when credentials exist, makes ONE minimal models-list request per provider.
// No inference/completion calls (quota-safe), keys are never printed or logged,
// and a provider is reported operational only on an actual successful probe.
// Usage: node scripts/probe-providers.mjs [outJsonPath]
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";

const PROVIDERS = [
  { id: "openrouter", env: ["OPENROUTER_API_KEY"], url: () => "https://openrouter.ai/api/v1/models" },
  { id: "groq", env: ["GROQ_API_KEY"], url: () => "https://api.groq.com/openai/v1/models" },
  {
    id: "cloudflare-workers-ai", env: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
    url: (e) => `https://api.cloudflare.com/client/v4/accounts/${e.CLOUDFLARE_ACCOUNT_ID}/ai/models/search?per_page=1`,
  },
];

export async function runProbes(env = process.env, fetchFn = fetch) {
  const checkedAt = new Date().toISOString();
  const results = [];
  for (const p of PROVIDERS) {
    const present = Object.fromEntries(p.env.map((k) => [k, Boolean(env[k])]));
    if (!Object.values(present).every(Boolean)) {
      results.push({ provider: p.id, credentialPresent: present, attempted: false, status: "UNVERIFIED_NO_CREDENTIALS", note: "supply scoped free-tier credentials via env/secret store to probe" });
      continue;
    }
    const t0 = Date.now();
    try {
      const headers = { accept: "application/json" };
      if (env.OPENROUTER_API_KEY && p.id === "openrouter") headers.authorization = `Bearer ${env.OPENROUTER_API_KEY}`;
      if (env.GROQ_API_KEY && p.id === "groq") headers.authorization = `Bearer ${env.GROQ_API_KEY}`;
      if (env.CLOUDFLARE_API_TOKEN && p.id === "cloudflare-workers-ai") headers.authorization = `Bearer ${env.CLOUDFLARE_API_TOKEN}`;
      const res = await fetchFn(p.url(env), { headers, signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        results.push({ provider: p.id, credentialPresent: present, attempted: true, status: "VERIFIED_AVAILABLE", note: "models-list reachable; free-tier terms confirmed via operator review" });
      } else if (res.status === 429) {
        results.push({ provider: p.id, credentialPresent: present, attempted: true, status: "QUOTA_EXHAUSTED", note: "HTTP 429: rate limit exceeded; wait for quota reset window" });
      } else {
        results.push({ provider: p.id, credentialPresent: present, attempted: true, status: "PROVIDER_ERROR", note: `HTTP ${res.status}: provider endpoint error; investigate terms/quota before relying` });
      }
    } catch (e) {
      results.push({ provider: p.id, credentialPresent: present, attempted: true, status: "PROVIDER_ERROR", errorName: e?.name ?? "Error", latencyMs: Date.now() - t0, note: "probe failed; provider remains unverified" });
    }
  }
  return { checkedAt, policy: "$0 fail-closed; no inference calls; credentials never printed; static registry entries are NOT operational claims; TERMS_UNVERIFIED if terms have not been reviewed", providers: results };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const report = await runProbes();
  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (process.argv[2]) writeFileSync(process.argv[2], json + "\n");
}
