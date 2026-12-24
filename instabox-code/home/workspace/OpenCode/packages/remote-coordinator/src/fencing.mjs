/**
 * Fencing Mechanism
 * 
 * Provides distributed mutual exclusion and fence epoch management
 * to prevent concurrent execution conflicts across distributed nodes.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';

const ResourceLockSchema = z.object({
  resourceId: z.string(),
  leaseId: z.string().uuid(),
  ownerId: z.string(),
  acquiredAt: z.date(),
  expiresAt: z.date(),
  fenceEpoch: z.number().int().min(0)
});

export class Fencing {
  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS resource_locks (
        resource_id TEXT PRIMARY KEY,
        lease_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        acquired_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        fence_epoch INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS fence_epochs (
        resource_id TEXT PRIMARY KEY,
        epoch INTEGER NOT NULL,
        reason TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_locks_expires ON resource_locks(expires_at);
    `);
  }

  async acquireLock(resourceId, ownerId, leaseId, timeoutSeconds = 30) {
    const now = Date.now();
    const expiresAt = now + (timeoutSeconds * 1000);
    
    const upsertStmt = this.db.prepare(`
      INSERT INTO resource_locks 
      (resource_id, lease_id, owner_id, acquired_at, expires_at, fence_epoch)
      VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT(resource_id) DO UPDATE SET
        lease_id = excluded.lease_id,
        owner_id = excluded.owner_id,
        acquired_at = excluded.acquired_at,
        expires_at = excluded.expires_at,
        fence_epoch = resource_locks.fence_epoch + 1
    `);
    
    try {
      upsertStmt.run(resourceId, leaseId, ownerId, now, expiresAt);
      
      // Record the fence epoch change
      const epoch = this.db.prepare(`
        SELECT fence_epoch FROM resource_locks WHERE resource_id = ?
      `).get(resourceId);
      
      if (epoch) {
        this.db.prepare(`
          INSERT INTO fence_epochs (resource_id, epoch, reason, created_at)
          VALUES (?, ?, 'lock_acquired', ?)
        `).run(resourceId, epoch.fence_epoch, now);
      }
      
      return {
        success: true,
        fenceEpoch: epoch.fence_epoch,
        expiresAt: new Date(expiresAt)
      };
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  releaseLock(resourceId, leaseId) {
    const stmt = this.db.prepare(`
      DELETE FROM resource_locks 
      WHERE resource_id = ? AND lease_id = ?
    `);
    
    return stmt.run(resourceId, leaseId).changes > 0;
  }

  getLock(resourceId) {
    const row = this.db.prepare(`
      SELECT * FROM resource_locks WHERE resource_id = ?
    `).get(resourceId);
    
    if (!row) return null;
    
    return {
      resourceId: row.resource_id,
      leaseId: row.lease_id,
      ownerId: row.owner_id,
      acquiredAt: new Date(row.acquired_at),
      expiresAt: new Date(row.expires_at),
      fenceEpoch: row.fence_epoch,
      valid: row.expires_at > Date.now()
    };
  }

  validateLock(resourceId, leaseId) {
    const lock = this.getLock(resourceId);
    
    if (!lock || !lock.valid) {
      return { valid: false, reason: 'lock_expired_or_missing' };
    }
    
    if (lock.leaseId !== leaseId) {
      return { valid: false, reason: 'lease_mismatch' };
    }
    
    return {
      valid: true,
      fenceEpoch: lock.fenceEpoch,
      expiresAt: lock.expiresAt
    };
  }

  async heartbeatLock(resourceId, leaseId, extendSeconds = 60) {
    const lock = this.getLock(resourceId);
    
    if (!lock || lock.leaseId !== leaseId || !lock.valid) {
      return { success: false, reason: 'invalid_lock' };
    }
    
    const newExpiresAt = Date.now() + (extendSeconds * 1000);
    
    const stmt = this.db.prepare(`
      UPDATE resource_locks 
      SET expires_at = ? 
      WHERE resource_id = ? AND lease_id = ?
    `);
    
    const result = stmt.run(newExpiresAt, resourceId, leaseId);
    
    return {
      success: result.changes > 0,
      newExpiresAt: new Date(newExpiresAt)
    };
  }

  getEpoch(resourceId) {
    const row = this.db.prepare(`
      SELECT fence_epoch FROM resource_locks WHERE resource_id = ?
    `).get(resourceId);
    
    return row ? row.fence_epoch : 0;
  }

  forceBreak(resourceId) {
    const stmt = this.db.prepare(`
      UPDATE resource_locks 
      SET fence_epoch = fence_epoch + 1,
          lease_id = '',
          owner_id = 'system',
          expires_at = 0
      WHERE resource_id = ?
    `);
    
    stmt.run(resourceId);
    
    // Return the new epoch
    return this.getEpoch(resourceId);
  }

  cleanupExpired() {
    const now = Date.now();
    const stmt = this.db.prepare(`
      DELETE FROM resource_locks WHERE expires_at < ?
    `);
    
    return stmt.run(now).changes;
  }

  close() {
    this.db.close();
  }
}

export default Fencing;