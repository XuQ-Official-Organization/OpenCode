#!/usr/bin/env node
// Isolated Workerd/Miniflare qualification for the native Cloudflare D1 adapter.
// Installs Miniflare only into a temporary directory; the coordinator remains zero-dependency.
// This is a local runtime test, NOT a live Cloudflare account or staging write.
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const temporary = await mkdtemp(join(process.cwd(), ".opencode-d1-workerd-"));
const tools = join(temporary, "tools");
const worker = join(temporary, "worker");
const miniflareVersion = "4.20260730.0";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: "pipe", ...options });
  if (result.status !== 0) {
    throw new Error(command + " " + args.join(" ") + " failed (" + result.status + "):\n" + result.stdout + "\n" + result.stderr);
  }
  return result.stdout;
}

try {
  await mkdir(tools, { recursive: true });
  await mkdir(join(worker, "src", "adapters"), { recursive: true });
  await writeFile(join(tools, "package.json"), JSON.stringify({ private: true, type: "module" }));
  run("npm", [
    "install", "--prefix", tools, "--no-save", "--no-package-lock",
    "--no-audit", "--no-fund", "miniflare@" + miniflareVersion,
  ]);

  for (const [source, destination] of [
    ["src/adapters/d1-ledger.mjs", "src/adapters/d1-ledger.mjs"],
    ["src/adapters/cloudflare-d1-binding.mjs", "src/adapters/cloudflare-d1-binding.mjs"],
    ["src/ledger-schema.mjs", "src/adapters/ledger-schema.mjs"],
  ]) {
    await cp(join(root, "packages/remote-coordinator", source), join(worker, destination));
  }

  const d1LedgerPath = join(worker, "src/adapters/d1-ledger.mjs");
  const d1LedgerSource = await readFile(d1LedgerPath, "utf8");
  assert.ok(d1LedgerSource.includes('"../ledger-schema.mjs"'));
  await writeFile(d1LedgerPath, d1LedgerSource.replace('"../ledger-schema.mjs"', '"./ledger-schema.mjs"'));

  await writeFile(join(worker, "worker.mjs"), String.raw`import { D1Ledger } from "./src/adapters/d1-ledger.mjs";
import { createCloudflareD1BindingAdapter } from "./src/adapters/cloudflare-d1-binding.mjs";

export default {
  async fetch(_request, env) {
    const adapter = createCloudflareD1BindingAdapter(env.DB);
    const ledger = new D1Ledger(adapter);
    await ledger.init();

    await ledger.enrollWorker({
      workerId: "d1-worker",
      providerId: "cloudflare-local",
      kind: "primary",
      arch: "x64",
      now: 100,
    });

    const task = {
      taskId: "d1-task",
      idempotencyKey: "d1-idempotency",
      repoOwner: "owner",
      repoName: "repo",
      branch: "main",
      baseCommit: "0123456789abcdef",
      operation: "push",
    };
    const firstCreate = await ledger.createTask(task, 200);
    const duplicateCreate = await ledger.createTask({ ...task, taskId: "duplicate-task" }, 201);
    const firstValidate = await ledger.validateAndAuthorize("d1-task", 300);
    const duplicateValidate = await ledger.validateAndAuthorize("d1-task", 301);

    const firstRevoke = await ledger.revokeWorker("d1-worker", 400);
    const duplicateRevoke = await ledger.revokeWorker("d1-worker", 401);

    const audit = await adapter.query(
      "SELECT event, COUNT(*) AS n FROM audit_log GROUP BY event ORDER BY event",
    );
    const auditCounts = Object.fromEntries(audit.results.map((row) => [row.event, row.n]));

    let rollbackRejected = false;
    try {
      await adapter.batch([
        { sql: "INSERT INTO workers (worker_id, provider_id, kind, arch, enrolled_at) VALUES (?,?,?,?,?)",
          params: ["rollback-probe", "probe", "worker", "x64", 500] },
        { sql: "INSERT INTO workers (worker_id, provider_id, kind, arch, enrolled_at) VALUES (?,?,?,?,?)",
          params: ["d1-worker", "duplicate", "worker", "x64", 501] },
      ]);
    } catch {
      rollbackRejected = true;
    }
    const rollbackProbe = await adapter.query(
      "SELECT worker_id FROM workers WHERE worker_id='rollback-probe'",
    );

    return Response.json({
      firstCreate,
      duplicateCreate,
      firstValidate,
      duplicateValidate,
      firstRevoke,
      duplicateRevoke,
      auditCounts,
      rollbackRejected,
      rollbackProbeCount: rollbackProbe.results.length,
    });
  },
};
`);

  const require = createRequire(join(tools, "package.json"));
  const miniflareEntry = require.resolve("miniflare");
  const { Miniflare } = await import(pathToFileURL(miniflareEntry).href);
  const mf = new Miniflare({
    name: "opencode-d1-ledger-qualification",
    scriptPath: join(worker, "worker.mjs"),
    modules: true,
    compatibilityDate: "2026-08-06",
    d1Databases: { DB: "opencode-d1-ledger-qualification" },
  });

  try {
    const response = await mf.dispatchFetch("http://d1-qualification.local/");
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.firstCreate.created, true);
    assert.equal(body.duplicateCreate.created, false);
    assert.equal(body.duplicateCreate.taskId, "d1-task");
    assert.equal(body.firstValidate.ok, true);
    assert.equal(body.firstValidate.state, "PENDING_APPROVAL");
    assert.equal(body.duplicateValidate.ok, false);
    assert.equal(body.firstRevoke.ok, true);
    assert.equal(body.duplicateRevoke.ok, false);
    assert.equal(body.auditCounts["task.create"], 1);
    assert.equal(body.auditCounts["task.pending_approval"], 1);
    assert.equal(body.auditCounts["worker.revoke"], 1);
    assert.equal(body.rollbackRejected, true);
    assert.equal(body.rollbackProbeCount, 0);
    console.log("PASS: native D1 binding adapter in Workerd/Miniflare; schema, ordered batch changes(), idempotency, guarded audit, and rollback");
  } finally {
    await mf.dispose();
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
