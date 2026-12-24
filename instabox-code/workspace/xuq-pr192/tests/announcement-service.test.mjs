import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


let instance = 0;
const loadService = async () => {
  const source = await readFile(new URL("../src/operations/announcement-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("announcement-service", instance, compiled);
};

const makeEnv = (changes = [1, 1]) => {
  const calls = [];
  const batches = [];
  const announcement = {
    id: "announcement-1", owner_id: "workspace-1", title: "Release", body: "Workspace update",
    status: "draft", created_by: "owner-a", published_by: null,
    created_at: "2026-12-10T00:00:00.000Z", updated_at: "2026-12-10T00:00:00.000Z", published_at: null
  };
  const env = {
    DB: {
      prepare(sql) {
        return {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return announcement; },
          async all() { calls.push({ kind: "all", sql: this.sql, values: this.values }); return { results: [announcement] }; }
        };
      },
      async batch(statements) {
        batches.push(statements);
        return statements.map((statement, index) => ({ meta: { changes: changes[index] ?? 1 } }));
      }
    }
  };
  return { env, calls, batches, announcement };
};

test("announcement creation writes a draft and append-only creation event atomically", async () => {
  const { createAnnouncement } = await loadService();
  const { env, batches } = makeEnv();
  const result = await createAnnouncement(env, "workspace-1", "owner-a", "  Release  ", "  Workspace update  ");
  assert.equal(result.id, "announcement-1");
  assert.equal(batches[0].length, 2);
  assert.match(batches[0][0].sql, /INSERT INTO organization_announcements/);
  assert.match(batches[0][0].sql, /'draft'/);
  assert.match(batches[0][1].sql, /organization_announcement_events/);
  assert.match(batches[0][1].sql, /changes\(\) = 1/);
});

test("announcement content can be updated only while draft", async () => {
  const { updateAnnouncement } = await loadService();
  const { env, batches } = makeEnv();
  const result = await updateAnnouncement(env, "workspace-1", "owner-a", "announcement-1", "Updated", "Updated body");
  assert.equal(result.status, "draft");
  assert.match(batches[0][0].sql, /status = 'draft'/);
  assert.equal(batches[0][1].values[4], "updated");
});

test("publishing records the active publisher and immutable publication event", async () => {
  const { publishAnnouncement } = await loadService();
  const { env, batches } = makeEnv();
  const result = await publishAnnouncement(env, "workspace-1", "owner-a", "announcement-1");
  assert.equal(result.id, "announcement-1");
  assert.match(batches[0][0].sql, /status = 'published'/);
  assert.match(batches[0][0].sql, /published_by = \?/);
  assert.equal(batches[0][1].values[4], "published");
});

test("archive transition is bounded to draft or published announcements", async () => {
  const { archiveAnnouncement } = await loadService();
  const { env, batches } = makeEnv();
  await archiveAnnouncement(env, "workspace-1", "owner-a", "announcement-1");
  assert.match(batches[0][0].sql, /status IN \('draft','published'\)/);
  assert.equal(batches[0][1].values[4], "archived");
});

test("announcement feed exposes published records to members and drafts only to managers", async () => {
  const { listAnnouncements } = await loadService();
  const { env, calls } = makeEnv();
  await listAnnouncements(env, "workspace-1", false);
  await listAnnouncements(env, "workspace-1", true);
  assert.match(calls[0].sql, /status = 'published' OR \? = 1/);
  assert.deepEqual(calls[0].values, ["workspace-1", 0]);
  assert.deepEqual(calls[1].values, ["workspace-1", 1]);
});

test("announcement events are read only inside the workspace and return parsed details", async () => {
  const { listAnnouncementEvents } = await loadService();
  const { env, calls } = makeEnv();
  await listAnnouncementEvents(env, "workspace-1", "announcement-1");
  assert.match(calls[0].sql, /owner_id = \? AND announcement_id = \?/);
  assert.deepEqual(calls[0].values, ["workspace-1", "announcement-1"]);
});

test("announcement schema enforces membership, publication, immutable content and append-only events", async () => {
  const migration = await readFile(new URL("../migrations/0037_organization_announcements.sql", import.meta.url), "utf8");
  assert.match(migration, /in_app_announcements/);
  assert.match(migration, /organization_announcements_author_guard/);
  assert.match(migration, /organization_announcements_publisher_guard/);
  assert.match(migration, /organization_announcements_draft_content_guard/);
  assert.match(migration, /organization_announcements_status_guard/);
  assert.match(migration, /organization_announcements_no_delete/);
  assert.match(migration, /organization_announcement_events_no_update/);
  assert.match(migration, /organization_announcement_events_no_delete/);
});
