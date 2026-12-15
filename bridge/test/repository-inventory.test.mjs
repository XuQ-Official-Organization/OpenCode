import test from "node:test";
import assert from "node:assert/strict";
import {
  diffRepositoryInventory,
  isRepositoryAuthorized,
  normalizeRepositoryInventory,
  repositoryInventoryFromConfig,
  workspaceRepositoryFromConfig,
} from "../src/repository-inventory.mjs";

const orgRepo = { id: 1496304845, fullName: "XuQ-Official-Organization/OpenCode", ownerType: "Organization" };
const otherOrgRepo = { id: 222, fullName: "Acme-Org/widgets", ownerType: "Organization" };
const personalRepo = { id: 333, fullName: "elianssotero/scripts", ownerType: "User" };

test("normalizes a multi-organization, multi-account inventory and de-duplicates", () => {
  const inventory = normalizeRepositoryInventory([personalRepo, orgRepo, otherOrgRepo, { ...orgRepo }]);
  assert.deepEqual(inventory, [otherOrgRepo, personalRepo, orgRepo]);
});

test("rejects identity conflicts and malformed entries instead of merging them", () => {
  assert.throws(
    () => normalizeRepositoryInventory([orgRepo, { id: 1496304845, fullName: "XuQ-Official-Organization/Renamed" }]),
    /repository_inventory_conflict/,
  );
  assert.throws(
    () => normalizeRepositoryInventory([orgRepo, { id: 999, fullName: "XuQ-Official-Organization/OpenCode" }]),
    /repository_inventory_conflict/,
  );
  for (const bad of [
    { id: 0, fullName: "a/b" },
    { id: -1, fullName: "a/b" },
    { id: 1.5, fullName: "a/b" },
    { id: 1, fullName: "not-a-repo" },
    { id: 1, fullName: "a/b/c" },
    { id: 1, fullName: "a/b", ownerType: "Company" },
    null,
    "a/b",
  ]) {
    assert.throws(() => normalizeRepositoryInventory([bad]), /repository_inventory_entry_invalid/);
  }
});

test("authorizes only repositories present in the inventory, with matching IDs", () => {
  const inventory = [orgRepo, personalRepo];
  assert.equal(isRepositoryAuthorized(inventory, { fullName: "XuQ-Official-Organization/OpenCode" }), true);
  assert.equal(isRepositoryAuthorized(inventory, { id: 333, fullName: "elianssotero/scripts" }), true);
  // Inaccessible / never-discovered repository.
  assert.equal(isRepositoryAuthorized(inventory, { fullName: "someone-else/private-thing" }), false);
  // ID/name substitution must fail even when the name is authorized.
  assert.equal(isRepositoryAuthorized(inventory, { id: 999, fullName: "XuQ-Official-Organization/OpenCode" }), false);
  assert.equal(isRepositoryAuthorized([], { fullName: "XuQ-Official-Organization/OpenCode" }), false);
  assert.equal(isRepositoryAuthorized(inventory, { fullName: "garbage" }), false);
  assert.equal(isRepositoryAuthorized(null, { fullName: "XuQ-Official-Organization/OpenCode" }), false);
});

test("diffs newly discovered and removed repositories by numeric ID", () => {
  const previous = [orgRepo, otherOrgRepo];
  const discovered = [orgRepo, personalRepo];
  const diff = diffRepositoryInventory(previous, discovered);
  assert.deepEqual(diff.added, [personalRepo]);
  assert.deepEqual(diff.removed, [otherOrgRepo]);
  assert.deepEqual(diff.unchanged, [orgRepo]);
  // A removed repository is no longer authorized for new tasks.
  const afterRemoval = normalizeRepositoryInventory(discovered);
  assert.equal(isRepositoryAuthorized(afterRemoval, { fullName: "Acme-Org/widgets" }), false);

  const renamed = diffRepositoryInventory([orgRepo], [{ ...orgRepo, fullName: "XuQ-Official-Organization/NewName" }]);
  assert.deepEqual(renamed.added.map((entry) => entry.fullName), ["XuQ-Official-Organization/NewName"]);
  assert.deepEqual(renamed.removed.map((entry) => entry.fullName), ["XuQ-Official-Organization/OpenCode"]);
  assert.deepEqual(renamed.unchanged, []);
});

test("config resolution prefers the discovered inventory and falls back to the legacy seed", () => {
  assert.deepEqual(
    repositoryInventoryFromConfig({ repositories: [personalRepo], repository: orgRepo.fullName, repositoryId: orgRepo.id }),
    [personalRepo],
  );
  assert.deepEqual(
    repositoryInventoryFromConfig({ repository: orgRepo.fullName, repositoryId: orgRepo.id }),
    [{ id: orgRepo.id, fullName: orgRepo.fullName }],
  );
  assert.deepEqual(repositoryInventoryFromConfig({}), []);
  assert.deepEqual(repositoryInventoryFromConfig({ repositories: [] }), []);
});

test("workspace binding canonicalizes case against the inventory and falls back to legacy", () => {
  const config = {
    github: { repositories: [orgRepo] },
    opencode: { workspaceRepository: "xuq-official-organization/opencode" },
  };
  assert.equal(workspaceRepositoryFromConfig(config), "XuQ-Official-Organization/OpenCode");
  assert.equal(
    workspaceRepositoryFromConfig({ github: { repository: orgRepo.fullName }, opencode: {} }),
    orgRepo.fullName,
  );
  assert.equal(workspaceRepositoryFromConfig({ github: {}, opencode: {} }), null);
});
