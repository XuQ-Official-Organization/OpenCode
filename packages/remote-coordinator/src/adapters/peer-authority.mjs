// Durable peer-side fencing authority and checkpoint manifest CAS.
// This module deliberately keeps the authority watermark and the latest
// manifest in the SAME SQLite database. It is a local transactional
// primitive; callers must still advance it from independently verified D1
// authority before enabling a new worker. It does not claim a D1+peer
// distributed transaction.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";

function validWriter(writerWorkerId) {
  return typeof writerWorkerId === "string" &&
    writerWorkerId.length > 0 && writerWorkerId.length <= 256 &&
    writerWorkerId.trim() === writerWorkerId;
}
function validEpoch(fencingEpoch) {
  return Number.isSafeInteger(fencingEpoch) && fencingEpoch >= 0;
}
function etagFor(bytes) {
  return `"${createHash("sha256").update(bytes).digest("hex")}"`;
}

export class PeerAuthorityError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "PeerAuthorityError";
    this.code = code;
  }
}

export class PeerAuthorityStore {
  constructor({ databasePath } = {}) {
    if (typeof databasePath !== "string" || databasePath.length === 0) {
      throw new TypeError("PeerAuthorityStore requires databasePath");
    }
    mkdirSync(dirname(databasePath), { recursive: true });
    this.db = new DatabaseSync(databasePath);
    this.db.exec("PRAGMA busy_timeout=5000");
    this.db.exec("PRAGMA journal_mode=WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS peer_writer_authority (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        writer_worker_id TEXT NOT NULL,
        fencing_epoch INTEGER NOT NULL CHECK (fencing_epoch >= 0),
        advanced_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS peer_checkpoint_manifest (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        body BLOB NOT NULL,
        etag TEXT NOT NULL
      );
    `);
  }

  getAuthority() {
    const row = this.db.prepare(
      "SELECT writer_worker_id, fencing_epoch, advanced_at FROM peer_writer_authority WHERE id=1"
    ).get();
    return row ? {
      writerWorkerId: row.writer_worker_id,
      fencingEpoch: row.fencing_epoch,
      advancedAt: row.advanced_at,
    } : null;
  }

  advanceAuthority({ writerWorkerId, fencingEpoch, now = Date.now() } = {}) {
    if (!validWriter(writerWorkerId)) throw new TypeError("writerWorkerId must be a bounded non-empty string");
    if (!validEpoch(fencingEpoch)) throw new TypeError("fencingEpoch must be a non-negative safe integer");
    if (!Number.isSafeInteger(now) || now < 0) throw new TypeError("now must be a non-negative safe integer");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.getAuthority();
      if (!current) {
        this.db.prepare(
          "INSERT INTO peer_writer_authority (id, writer_worker_id, fencing_epoch, advanced_at) VALUES (1,?,?,?)"
        ).run(writerWorkerId, fencingEpoch, now);
        this.db.exec("COMMIT");
        return { ok: true, advanced: true, authority: { writerWorkerId, fencingEpoch, advancedAt: now } };
      }
      if (fencingEpoch < current.fencingEpoch) {
        throw new PeerAuthorityError("peer authority cannot move backwards", "authority-epoch-regression");
      }
      if (fencingEpoch === current.fencingEpoch && writerWorkerId !== current.writerWorkerId) {
        throw new PeerAuthorityError("a fencing epoch cannot be reused by another writer", "authority-epoch-conflict");
      }
      if (fencingEpoch === current.fencingEpoch) {
        this.db.exec("COMMIT");
        return { ok: true, advanced: false, authority: current };
      }
      this.db.prepare(
        "UPDATE peer_writer_authority SET writer_worker_id=?, fencing_epoch=?, advanced_at=? WHERE id=1"
      ).run(writerWorkerId, fencingEpoch, now);
      this.db.exec("COMMIT");
      return { ok: true, advanced: true, authority: { writerWorkerId, fencingEpoch, advancedAt: now } };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* transaction may already be closed */ }
      throw error;
    }
  }

  getManifest() {
    const row = this.db.prepare(
      "SELECT body, etag FROM peer_checkpoint_manifest WHERE id=1"
    ).get();
    if (!row) return null;
    return { body: Buffer.from(row.body), etag: row.etag };
  }

  publishManifest({ manifest, expectedEtag = null } = {}) {
    if (!manifest || typeof manifest !== "object" ||
        !validWriter(manifest.writerWorkerId) || !validEpoch(manifest.fencingEpoch)) {
      throw new TypeError("manifest requires valid writerWorkerId and fencingEpoch");
    }
    if (expectedEtag !== null && (typeof expectedEtag !== "string" ||
        !/^"[0-9a-f]{64}"$/.test(expectedEtag))) {
      throw new TypeError("expectedEtag must be a strong SHA-256 ETag or null");
    }
    const body = Buffer.from(JSON.stringify(manifest), "utf8");
    const etag = etagFor(body);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const authority = this.getAuthority();
      if (!authority) throw new PeerAuthorityError("peer authority watermark is missing", "authority-missing");
      if (authority.writerWorkerId !== manifest.writerWorkerId ||
          authority.fencingEpoch !== manifest.fencingEpoch) {
        throw new PeerAuthorityError("manifest writer does not match current peer authority", "authority-mismatch");
      }
      const current = this.getManifest();
      const currentEtag = current?.etag ?? null;
      if (currentEtag !== expectedEtag) {
        throw new PeerAuthorityError("checkpoint manifest compare-and-swap conflict", "manifest-cas-conflict");
      }
      this.db.prepare(`
        INSERT INTO peer_checkpoint_manifest (id, body, etag) VALUES (1,?,?)
        ON CONFLICT(id) DO UPDATE SET body=excluded.body, etag=excluded.etag
      `).run(body, etag);
      this.db.exec("COMMIT");
      return { ok: true, etag };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* transaction may already be closed */ }
      throw error;
    }
  }

  close() {
    this.db.close();
  }
}
