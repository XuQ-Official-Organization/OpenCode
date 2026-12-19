// target-fixtures.mjs — synthetic fixture helpers (auth, sessions, tasks, workers).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openV1Store, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { createDevice, createPairing, redeemPairing, authenticateToken, revokeDevice, revokeSession } from "../src/v1-auth.mjs";
import { syntheticPinManifest } from "../src/v1-compat.mjs";

export const OWNER = "principal-owner";
export const T0 = 1_800_000_000_000;

export function freshStore({ path = ":memory:" } = {}) {
  const store = openV1Store({ path });
  seedOwnerPrincipal(store.db, { principalId: OWNER, now: T0 });
  return store;
}
export function freshMemoryStore() { return freshStore(); }

export function tempDir() { return mkdtempSync(join(tmpdir(), "ioais-tc-")); }
export function rmTemp(dir) { try { rmSync(dir, { recursive: true, force: true }); } catch {} }

export function authFixture(db, { now = T0, deviceId = "dev-valid" } = {}) {
  const device = createDevice(db, { id: deviceId, ownerScope: "owner", name: "synthetic-device", now });
  const pairing = createPairing(db, { deviceId: device.id, ownerScope: "owner", now, ttlMs: 600_000 });
  const redeemed = redeemPairing(db, { pairingId: pairing.pairingId, code: pairing.code, now });
  const ctx = authenticateToken(db, { token: redeemed.token, now });
  return { device, pairing, redeemed, ctx, token: redeemed.token };
}

export function expiredPairing(db, { now = T0 + 1_000_000 } = {}) {
  const device = createDevice(db, { id: "dev-exp", ownerScope: "owner", name: "exp", now: T0 });
  return createPairing(db, { deviceId: device.id, ownerScope: "owner", now: T0, ttlMs: 1 });
}

export function validHandshakeRequest(pinned) {
  return {
    client_package: pinned.client_package,
    client_version: pinned.client_version,
    client_build: pinned.client_build,
    channel: pinned.channel,
    api_schema_digest: pinned.api_schema_digest,
    contract_versions: ["v1"],
    capabilities: pinned.capabilities,
  };
}

export function incompatibleHandshakeRequest(pinned, { digest = false, version = false, cap = false } = {}) {
  const r = validHandshakeRequest(pinned);
  if (digest) r.api_schema_digest = "deadbeef";
  if (version) r.client_version = "9.9.9";
  if (cap) r.capabilities = [...r.capabilities, "totally_unknown_cap"];
  return r;
}

// Session fixtures.
export function authSession(db, { now = T0 } = {}) {
  const f = authFixture(db);
  return { device: f.device.id, pairing: f.pairing.pairingId, token: f.token };
}

export function createSession(db, { ownerScope = "owner", opencodeSessionId = "synthetic-sess" } = {}) {
  const id = newId("ses");
  db.prepare("INSERT INTO ioais_v1_sessions(id,owner_scope,project_id,parent_session_id,opencode_session_id,native_state,archive_state,status,created_at,updated_at,native_version,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(id, ownerScope, null, null, opencodeSessionId, "active", "active", "active", now, now, "synthetic-1", 1);
  return { id, createdAt: now };
}
