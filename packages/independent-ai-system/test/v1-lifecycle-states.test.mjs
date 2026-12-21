// P3 (Batch 1, owner-approved 2026-12-21): lifecycle v2 states (additive
// over v1), migration 0020 populated-DB upgrade, contract versioning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STATES, STATES_V1, LEGAL, LEGAL_V1, LIFECYCLE_VERSION, canTransition, assertTransition, statesForVersion } from "../src/state-machine.mjs";
import { openDatabase, runMigrations, integrityReport, MIGRATIONS_DIR } from "../src/db.mjs";

test("P3 state machine: v2 is additive over v1 (every v1 edge remains legal)", () => {
  assert.equal(LIFECYCLE_VERSION, 2);
  assert.equal(STATES_V1.length, 11);
  assert.equal(STATES.length, 17);
  for (const e of LEGAL_V1) assert.ok(LEGAL.has(e), `v1 edge preserved: ${e}`);
  assert.deepEqual(statesForVersion(1), STATES_V1);
  assert.deepEqual(statesForVersion(2), STATES);
});

test("P3 state machine: front-of-lifecycle and merge-tail paths; illegal shortcuts refused", () => {
  // SCOPING → PLANNING → CRITIC → QUEUED (+ critic revise loop)
  assert.equal(canTransition("PROPOSED", "SCOPING"), true);
  assert.equal(canTransition("SCOPING", "PLANNING"), true);
  assert.equal(canTransition("PLANNING", "CRITIC"), true);
  assert.equal(canTransition("CRITIC", "QUEUED"), true);
  assert.equal(canTransition("CRITIC", "SCOPING"), true);
  assert.equal(canTransition("PLANNING", "QUEUED"), false, "planning must pass the critic");
  // Merge tail
  assert.equal(canTransition("AWAITING_VERIFICATION", "QUEUED_FOR_MERGE"), true);
  assert.equal(canTransition("QUEUED_FOR_MERGE", "MERGED"), true);
  assert.equal(canTransition("MERGED", "FINALIZING"), true);
  assert.equal(canTransition("FINALIZING", "COMPLETED"), true);
  assert.equal(canTransition("MERGED", "COMPLETED"), false, "merged must finalize first");
  assert.equal(canTransition("QUEUED_FOR_MERGE", "COMPLETED"), false);
  assert.equal(canTransition("QUEUE_FOR_MERGE", "MERGED"), false, "typo states are not states");
  // v1 mode does not know the new states
  assert.equal(canTransition("PROPOSED", "SCOPING", 1), false);
  assert.equal(canTransition("PROPOSED", "QUEUED", 1), true);
  // Terminals stay terminal; assertTransition throws coded errors
  assert.equal(canTransition("COMPLETED", "QUEUED"), false);
  assert.throws(() => assertTransition("MERGED", "COMPLETED"), { code: "INVALID_TRANSITION" });
  assert.doesNotThrow(() => assertTransition("FINALIZING", "COMPLETED"));
});

test("P3 migration 0020: populated DB upgrades without losing tasks/steps; new states persist; old rows are lifecycle_version 1", () => {
  const root = mkdtempSync(join(tmpdir(), "ioais-p3-"));
  try {
    // Stage migrations 0001..0019 only, populate, then apply the real dir.
    const partialDir = join(root, "migrations-partial");
    mkdirSync(partialDir, { recursive: true });
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => Number(x.slice(0, x.indexOf("_"))) < 20)) {
      writeFileSync(join(partialDir, f), readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
    }
    const dbPath = join(root, "upgrade.db");
    const db1 = openDatabase(dbPath);
    runMigrations(db1, partialDir);
    db1.prepare(`INSERT INTO ioais_tasks(id,idempotency_key,title,role,capability,status,criteria_json,data_class,verification_class,created_at,updated_at)
      VALUES ('t-old','k-old','Old task','backend','general','QUEUED','[]','INTERNAL','standard',1,1)`).run();
    db1.prepare("INSERT INTO ioais_task_steps(id,task_id,step_index,kind) VALUES ('s-old','t-old',0,'WORK')").run();
    db1.close();

    const db = openDatabase(dbPath);
    runMigrations(db); // applies 0020 (and verifies 0001..0019 checksums)
    const old = db.prepare("SELECT status,lifecycle_version FROM ioais_tasks WHERE id='t-old'").get();
    assert.equal(old.status, "QUEUED", "existing row preserved");
    assert.equal(old.lifecycle_version, 1, "pre-existing rows are lifecycle v1");
    const step = db.prepare("SELECT id FROM ioais_task_steps WHERE id='s-old'").get();
    assert.ok(step, "child step row survived the rebuild (no cascade loss)");
    db.prepare(`INSERT INTO ioais_tasks(id,idempotency_key,title,role,capability,status,criteria_json,data_class,verification_class,created_at,updated_at)
      VALUES ('t-new','k-new','New task','backend','general','SCOPING','[]','INTERNAL','standard',2,2)`).run();
    const nw = db.prepare("SELECT lifecycle_version FROM ioais_tasks WHERE id='t-new'").get();
    assert.equal(nw.lifecycle_version, 2, "new rows default to lifecycle v2");
    assert.equal(integrityReport(db).ok, true);
    db.close();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
