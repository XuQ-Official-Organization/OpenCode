// Deployment-plan generator (§8G deployment parity, code-side only).
// Pure function: returns the ordered, explicitly-gated step sequence for
// staging/production plus rollback steps. It performs NO live writes —
// every step carries the exact item-specific approval phrase required
// before a human/operator may execute it, and protected resource names
// from unrelated projects are refused outright.

import { buildDnsPlan } from "./tunnel-config.mjs";

export const TARGET_ACCOUNT_ID = "70b7e76c34c4b61ce0a861be747ddb43";

export const PROTECTED_RESOURCE_NAMES = new Set([
  "auxqent-ai-office",
  "auxqent-ai-studio",
  "auxqent-ai-office-preview-db",
  "xuq-nexus-db",
]);

export const ENVIRONMENT_APPROVALS = {
  staging: "staging approved",
  production: "production approved",
};

const ACCOUNT_ID_RE = /^[0-9a-f]{32}$/;
const RESOURCE_NAME_RE = /^[a-z0-9][a-z0-9-]{2,62}[a-z0-9]$/;

/**
 * Build a gated deployment plan.
 * @param {object} opts
 * @param {"staging"|"production"} opts.environment
 * @param {string} opts.accountId 32-hex Cloudflare account id (must be the target account)
 * @param {string} opts.workerName environment-isolated Worker name
 * @param {string} opts.d1Name environment-isolated D1 database name
 * @param {string} [opts.r2Bucket] OPTIONAL legacy R2 bucket name. R2 is NOT
 *   required (account owner cannot enable it without a payment card) and is
 *   never a staging/production prerequisite: when supplied it is validated
 *   and emitted only as an explicitly optional, disabled-by-default step.
 *   Backups use the no-card node-local + peer-node encrypted-copy design.
 * @param {string} opts.hostname ingress hostname (DNS plan generated from it)
 * @param {string} opts.tunnelId Cloudflare tunnel id for the DNS CNAME
 */
export function buildDeploymentPlan({
  environment,
  accountId,
  workerName,
  d1Name,
  r2Bucket,
  hostname,
  tunnelId,
} = {}) {
  const errors = [];
  if (!Object.hasOwn(ENVIRONMENT_APPROVALS, environment ?? "")) {
    errors.push(`environment must be "staging" or "production" (got ${environment})`);
  }
  if (!accountId || typeof accountId !== "string" || !ACCOUNT_ID_RE.test(accountId)) {
    errors.push("accountId must be a 32-hex Cloudflare account id");
  } else if (accountId !== TARGET_ACCOUNT_ID) {
    errors.push(`accountId ${accountId} is not the authorized target account — refusing to generate a plan for another account`);
  }
  const envToken = environment === "production" ? "prod" : "staging";
  const resourceFields = [["workerName", workerName], ["d1Name", d1Name]];
  // R2 is optional/disabled legacy only — validate it when supplied, never require it.
  if (r2Bucket !== undefined) resourceFields.push(["r2Bucket", r2Bucket]);
  for (const [field, value] of resourceFields) {
    if (!value || typeof value !== "string" || !RESOURCE_NAME_RE.test(value)) {
      errors.push(`${field} must be a valid resource name (got ${value})`);
      continue;
    }
    if (PROTECTED_RESOURCE_NAMES.has(value)) {
      errors.push(`${field} ${value} is a protected resource of an unrelated project — refused`);
    }
    if (!value.includes(envToken)) {
      errors.push(`${field} ${value} must contain "${envToken}" — staging/production resources are isolated by name`);
    }
  }
  const dns = buildDnsPlan({ hostname, tunnelId });
  if (!dns.ok) errors.push(...dns.errors);
  if (errors.length > 0) return { ok: false, errors };

  const approval = ENVIRONMENT_APPROVALS[environment];
  const step = (id, action, detail, rollback) => ({ id, action, detail, gated: true, approval, rollback });
  const steps = [
    step(
      "create-d1",
      `Create D1 database ${d1Name} in target account`,
      "wrangler d1 create; record the returned database_id into the environment wrangler config (never commit secrets)",
      `Delete only ${d1Name} (exact name) if it was created by this plan and holds no promoted data`,
    ),
    step(
      "apply-d1-migration",
      "Apply migrations/d1/0001_init.sql to the new D1 database",
      "Migration file is generated from canonical SCHEMA_STATEMENTS; never hand-edit",
      "Forward-fix migration only; do not drop audit/task tables in place (ledger is append/audit-oriented)",
    ),
    ...(r2Bucket === undefined ? [] : [{
      ...step(
        "create-r2-bucket-optional",
        `OPTIONAL (disabled by default): create R2 bucket ${r2Bucket}`,
        "NOT part of the required release path and never a staging/production prerequisite. The account owner cannot enable R2 (payment card required); backups use no-card node-local + peer-node encrypted copies instead. Execute only under a separate explicit item-specific approval if ever enabled.",
        `Delete only ${r2Bucket} objects by exact key, with approval; bucket deletion is destructive`,
      ),
      optional: true,
    }]),
    step(
      "deploy-worker",
      `Deploy Worker ${workerName} from workers/ingress with environment config`,
      "Secrets (INGRESS_TOKEN / OPENCODE_BASIC_PASSWORD) set via wrangler secret put; values never in git",
      "Redeploy the previous Worker version (wrangler rollback / deployments list)",
    ),
    step(
      "route-tunnel-dns",
      `Route ${hostname} to the tunnel endpoint (proxied CNAME ${dns.record.content})`,
      "Tunnel origin is the authenticated local ingress on :8080, never the daemon :4096; hostname is not authentication",
      `Delete the exact DNS record ${hostname} CNAME ${dns.record.content}; never touch other zone records`,
    ),
    step(
      "bind-and-smoke-test",
      "Bind D1 id into environment config and run staging smoke probes",
      "L4 evidence only after real probes pass: D1 parity flow, node-local + peer-node encrypted backup/restore roundtrip (no R2), Worker auth/401 + /healthz, ingress WS handshake",
      "Unbind by redeploying the previous Worker version; record evidence honestly (no L4/L5 claim until probes pass)",
    ),
  ];

  return {
    ok: true,
    environment,
    accountId,
    approvalPhrase: approval,
    gated: true,
    storage: "no-card: encrypted node-local snapshots + authenticated peer-node copies (R2 not required; optional-disabled legacy path only when explicitly supplied)",
    note: "Generated plan only — no resource was created. Execute a step solely after the user supplies the exact approval phrase for that environment.",
    steps,
    dns: dns.record,
  };
}
