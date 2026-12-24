/**
 * Quota Management
 * 
 * Provides resource quotas and limits for component execution.
 * Tracks usage, enforces limits, and provides rate limiting.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';

const QuotaSchema = z.object({
  resourceId: z.string(),
  type: z.enum(['user', 'organization', 'system']),
  limit: z.number().int().min(0),
  period: z.enum(['minute', 'hour', 'day', 'month']),
  createdAt: z.date().optional()
});

export class QuotaManager {
  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS quotas (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL,
        type TEXT NOT NULL,
        limit_value INTEGER NOT NULL,
        period TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_records (
        id TEXT PRIMARY KEY,
        quota_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        count INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (quota_id) REFERENCES quotas(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_usage_quota ON usage_records(quota_id);
      CREATE INDEX IF NOT EXISTS idx_usage_timestamp ON usage_records(timestamp);
    `);
  }

  createQuota(resourceId, type, limit, period) {
    const quotaId = crypto.randomUUID();
    const now = Date.now();
    
    const stmt = this.db.prepare(`
      INSERT INTO quotas (id, resource_id, type, limit_value, period, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(quotaId, resourceId, type, limit, period, now);
    
    return quotaId;
  }

  checkQuota(resourceId, type = 'user', period = 'hour') {
    const quotaId = `${resourceId}-${type}-${period}`;
    
    const quota = this.db.prepare(`
      SELECT * FROM quotas WHERE id = ?
    `).get(quotaId);
    
    if (!quota) {
      return { allowed: true, remaining: 0, limit: 0 };
    }
    
    // Calculate the period start (beginning of current hour/day/etc.)
    const now = Date.now();
    const periodStart = this.getPeriodStart(now, period);
    
    const usage = this.db.prepare(`
      SELECT COALESCE(SUM(count), 0) as total 
      FROM usage_records 
      WHERE quota_id = ? AND timestamp >= ?
    `).get(quotaId, periodStart);
    
    const totalUsed = usage.total;
    const remaining = Math.max(0, quota.limit_value - totalUsed);
    
    return {
      allowed: totalUsed < quota.limit_value,
      used: totalUsed,
      remaining,
      limit: quota.limit_value,
      period
    };
  }

  async consume(resourceId, type = 'user', amount = 1, period = 'hour') {
    const quotaId = `${resourceId}-${type}-${period}`;
    
    // Check if quota exists
    let quota = this.db.prepare(`
      SELECT * FROM quotas WHERE id = ?
    `).get(quotaId);
    
    if (!quota) {
      return { allowed: false, reason: 'quota_not_found' };
    }
    
    const check = this.checkQuota(resourceId, type, period);
    
    if (!check.allowed) {
      return { allowed: false, reason: 'quota_exceeded', remaining: check.remaining };
    }
    
    // Record the usage
    const recordId = crypto.randomUUID();
    const now = Date.now();
    
    const stmt = this.db.prepare(`
      INSERT INTO usage_records (id, quota_id, timestamp, count)
      VALUES (?, ?, ?, ?)
    `);
    
    stmt.run(recordId, quotaId, now, amount);
    
    return {
      allowed: true,
      used: check.used + amount,
      remaining: check.remaining - amount
    };
  }

  getPeriodStart(timestamp, period) {
    const date = new Date(timestamp);
    
    switch (period) {
      case 'minute':
        return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()).getTime();
      case 'hour':
        return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()).getTime();
      case 'day':
        return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
      case 'month':
        return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
      default:
        return timestamp;
    }
  }

  resetPeriod(resourceId, type, period) {
    const quotaId = `${resourceId}-${type}-${period}`;
    
    const periodStart = this.getPeriodStart(Date.now(), period);
    
    const stmt = this.db.prepare(`
      DELETE FROM usage_records 
      WHERE quota_id = ? AND timestamp < ?
    `);
    
    return stmt.run(quotaId, periodStart).changes;
  }

  listQuotas() {
    const rows = this.db.prepare(`
      SELECT * FROM quotas ORDER BY created_at DESC
    `).all();
    
    return rows.map(row => ({
      id: row.id,
      resourceId: row.resource_id,
      type: row.type,
      limit: row.limit_value,
      period: row.period,
      createdAt: new Date(row.created_at)
    }));
  }

  close() {
    this.db.close();
  }
}

export default QuotaManager;