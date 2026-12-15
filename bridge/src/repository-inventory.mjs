/**
 * Dynamic multi-repository inventory for the bridge.
 *
 * The bridge no longer assumes one hardcoded GitHub repository. After
 * Device Flow enrollment (which is deliberately NOT repository-scoped), the
 * repositories actually accessible through the authorized GitHub App
 * installations are discovered and stored as an inventory of
 * `{ id, fullName, ownerType }` entries. Every later decision — polling,
 * task admission, queueing — checks a task's repository against this
 * inventory: a task can never target a repository outside it.
 *
 * Identity is the numeric GitHub repository ID paired with its canonical
 * `owner/repo` full name. Entries that pair the same ID with different
 * names (or the same name with different IDs) are conflicts and are
 * rejected rather than silently merged.
 */

export const REPOSITORY_FULL_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const MAX_INVENTORY_ENTRIES = 500;

function validateEntry(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
      !Number.isSafeInteger(entry.id) || entry.id <= 0 ||
      typeof entry.fullName !== "string" || !REPOSITORY_FULL_NAME_RE.test(entry.fullName)) {
    throw new Error("repository_inventory_entry_invalid");
  }
  if (entry.ownerType !== undefined &&
      entry.ownerType !== null &&
      entry.ownerType !== "Organization" &&
      entry.ownerType !== "User") {
    throw new Error("repository_inventory_entry_invalid");
  }
  return {
    id: entry.id,
    fullName: entry.fullName,
    ...(entry.ownerType ? { ownerType: entry.ownerType } : {}),
  };
}

/**
 * Validate, de-duplicate, and sort an inventory. Throws on malformed
 * entries or identity conflicts; never silently drops or renames entries.
 */
export function normalizeRepositoryInventory(entries) {
  if (!Array.isArray(entries)) throw new Error("repository_inventory_entry_invalid");
  if (entries.length > MAX_INVENTORY_ENTRIES) {
    throw new Error("repository_inventory_too_large");
  }
  const byId = new Map();
  const byName = new Map();
  for (const raw of entries) {
    const entry = validateEntry(raw);
    const nameKey = entry.fullName.toLowerCase();
    const sameId = byId.get(entry.id);
    const sameName = byName.get(nameKey);
    if ((sameId && sameId.fullName !== entry.fullName) ||
        (sameName && sameName.id !== entry.id)) {
      throw new Error("repository_inventory_conflict");
    }
    if (!sameId) {
      byId.set(entry.id, entry);
      byName.set(nameKey, entry);
    }
  }
  return [...byId.values()].sort((a, b) =>
    a.fullName.toLowerCase().localeCompare(b.fullName.toLowerCase()));
}

/** Shape/storage form persisted in bridge config (ownerType only if known). */
export function serializeRepositoryInventory(entries) {
  return normalizeRepositoryInventory(entries).map((entry) => ({ ...entry }));
}

/**
 * Diff a previously stored inventory against a newly discovered one.
 * Identity is the numeric ID; a rename (same ID, different fullName)
 * appears in both `removed` (old name) and `added` (new name).
 */
export function diffRepositoryInventory(previousEntries, discoveredEntries) {
  const previous = normalizeRepositoryInventory(previousEntries ?? []);
  const discovered = normalizeRepositoryInventory(discoveredEntries ?? []);
  const previousById = new Map(previous.map((entry) => [entry.id, entry]));
  const discoveredById = new Map(discovered.map((entry) => [entry.id, entry]));
  const added = [];
  const removed = [];
  const unchanged = [];
  for (const entry of discovered) {
    const before = previousById.get(entry.id);
    if (!before) added.push(entry);
    else if (before.fullName !== entry.fullName) {
      removed.push(before);
      added.push(entry);
    } else unchanged.push(entry);
  }
  for (const entry of previous) {
    if (!discoveredById.has(entry.id)) removed.push(entry);
  }
  const byName = (a, b) => a.fullName.toLowerCase().localeCompare(b.fullName.toLowerCase());
  return { added: added.sort(byName), removed: removed.sort(byName), unchanged: unchanged.sort(byName) };
}

/**
 * Strict per-task authorization: the task's repository must be present in
 * the inventory. When a numeric ID is also supplied it must match the
 * inventory entry for that name (defense against ID/name substitution).
 * Never throws; malformed input is simply not authorized.
 */
export function isRepositoryAuthorized(inventory, candidate) {
  if (!Array.isArray(inventory) || !candidate || typeof candidate !== "object") return false;
  const { id, fullName } = candidate;
  if (typeof fullName !== "string" || !REPOSITORY_FULL_NAME_RE.test(fullName)) return false;
  if (id !== undefined && (!Number.isSafeInteger(id) || id <= 0)) return false;
  let normalized;
  try {
    normalized = normalizeRepositoryInventory(inventory);
  } catch {
    return false;
  }
  const entry = normalized.find((item) => item.fullName === fullName);
  if (!entry) return false;
  return id === undefined || entry.id === id;
}

export function inventoryFullNames(inventory) {
  return normalizeRepositoryInventory(inventory ?? []).map((entry) => entry.fullName);
}

/**
 * Resolve the effective inventory from a bridge github config section:
 * a discovered `repositories` inventory wins; the legacy singular
 * `repository`/`repositoryId` pair (pre-multi-repo configs) is honored as
 * a one-entry seed so existing configs keep working until re-enrollment
 * discovers the full inventory. Returns [] when neither is present.
 */
export function repositoryInventoryFromConfig(github = {}) {
  if (Array.isArray(github?.repositories) && github.repositories.length > 0) {
    return normalizeRepositoryInventory(github.repositories);
  }
  if (typeof github?.repository === "string" && REPOSITORY_FULL_NAME_RE.test(github.repository) &&
      Number.isSafeInteger(github?.repositoryId) && github.repositoryId > 0) {
    return [{ id: github.repositoryId, fullName: github.repository }];
  }
  return [];
}

/** The repository the local OpenCode workspace is bound to, if any. */
export function workspaceRepositoryFromConfig(config = {}) {
  const bound = config?.opencode?.workspaceRepository;
  if (typeof bound === "string" && REPOSITORY_FULL_NAME_RE.test(bound)) {
    // Canonicalize casing against the inventory when possible: Git origins
    // are normalized to lowercase, while GitHub reports canonical case.
    const inventory = Array.isArray(config?.github?.repositories) ? config.github.repositories : [];
    const match = inventory.find((entry) =>
      typeof entry?.fullName === "string" && entry.fullName.toLowerCase() === bound.toLowerCase());
    return match ? match.fullName : bound;
  }
  const github = config?.github ?? {};
  if (typeof github.repository === "string" && REPOSITORY_FULL_NAME_RE.test(github.repository)) {
    return github.repository;
  }
  return null;
}
