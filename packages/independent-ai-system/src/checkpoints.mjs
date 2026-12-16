// Ed25519 checkpoint signing with local key custody (no cloud dependency).
import { generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonical, sha256 } from "./db.mjs";
import { headHash } from "./audit.mjs";

export function ensureKeyPair(keysDir) {
  mkdirSync(keysDir, { recursive: true });
  const privPath = join(keysDir, "checkpoint_ed25519_private.pem");
  const pubPath = join(keysDir, "checkpoint_ed25519_public.pem");
  if (!existsSync(privPath)) {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(privPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    try { chmodSync(privPath, 0o600); } catch {}
    writeFileSync(pubPath, publicKey.export({ type: "spki", format: "pem" }), { mode: 0o644 });
  }
  const privateKey = readFileSync(privPath, "utf8");
  const publicKey = readFileSync(pubPath, "utf8");
  const keyId = sha256(publicKey).slice(0, 16);
  return { privateKey, publicKey, keyId, privPath, pubPath };
}

export function checkpointPayload(db) {
  const head = headHash(db);
  const count = db.prepare("SELECT COUNT(*) AS n FROM ioais_audit_log").get().n;
  const taskStates = db.prepare("SELECT id,status,fencing_epoch FROM ioais_tasks ORDER BY id").all();
  const stateHash = sha256(canonical(taskStates.map((t) => [t.id, t.status, t.fencing_epoch])));
  return { seqHead: head, stateHash, eventCount: Number(count) };
}

export function signCheckpoint(db, keys, { id, scope = "global", taskId = null, now = Date.now() }) {
  const p = checkpointPayload(db);
  const message = canonical({ ...p, scope, taskId, createdAt: now, keyId: keys.keyId });
  const signature = cryptoSign(null, Buffer.from(message), keys.privateKey).toString("base64");
  db.prepare("INSERT INTO ioais_checkpoints(id,scope,task_id,seq_head,state_hash,event_count,signing_key_id,signature,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, scope, taskId, p.seqHead, p.stateHash, p.eventCount, keys.keyId, signature, now);
  return { id, ...p, signature, keyId: keys.keyId, createdAt: now, message };
}

export function assertCheckpoint(row, publicKeyPem) {
  if (!row || !verifyCheckpoint(row, publicKeyPem)) {
    const e = new Error(`checkpoint ${row?.id ?? "(missing)"} failed signature/state verification`);
    e.code = "CHECKPOINT_CORRUPT"; throw e;
  }
  return true;
}
export function verifyCheckpoint(row, publicKeyPem) {
  const message = canonical({ seqHead: row.seq_head, stateHash: row.state_hash, eventCount: Number(row.event_count), scope: row.scope, taskId: row.task_id, createdAt: row.created_at, keyId: row.signing_key_id });
  try {
    return cryptoVerify(null, Buffer.from(message), publicKeyPem, Buffer.from(row.signature, "base64"));
  } catch { return false; }
}
export { createHash };
export { dirname as _dirname };
