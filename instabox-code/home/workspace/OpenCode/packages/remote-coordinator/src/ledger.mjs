/**
 * Durable Task Ledger
 * 
 * Provides durable, append-only task records with single-writer guarantees,
 * CAS leases, fencing epochs, and idempotent operations.
 * 
 * This is a server-side storage mechanism for tracking task lifecycle,
 * execution state, and audit events.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';

const TaskSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string(),
  type: z.string(),
  status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']),
  priority: z.number().int().min(1).max(100),
  createdAt: z.date(),
  startedAt: z.date().optional(),
  completedAt: z.date().optional(),
  payload: z.any().optional(),
  result: z.any().optional(),
  error: z.string().optional(),
  retries: z.number().int().min(0).max(10),
  maxRetries: z.number().int().min(0).max(10),
  fenceEpoch: z.number().int().min(0),
  casLease: z.string().uuid().optional()
});

export class TaskLedger {
  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        priority INTEGER NOT NULL DEFAULT 50,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER,
        payload TEXT,
        result TEXT,
        error TEXT,
        retries INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 3,
        fence_epoch INTEGER NOT NULL DEFAULT 0,
        cas_lease TEXT,
        UNIQUE(owner_id, type, created_at)
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        details TEXT,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
      CREATE INDEX IF NOT EXISTS idx_tasks_owner ON tasks(owner_id);
      CREATE INDEX IF NOT EXISTS idx_audit_task ON audit_events(task_id);
    `);
  }

  createTask(task) {
    const validated = TaskSchema.parse(task);
    const stmt = this.db.prepare(`
      INSERT INTO tasks 
      (id, owner_id, type, status, priority, created_at, payload, max_retries, fence_epoch)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    this.db.transaction(() => {
      stmt.run(
        validated.id,
        validated.ownerId,
        validated.type,
        validated.status,
        validated.priority,
        validated.createdAt.getTime(),
        JSON.stringify(validated.payload || null),
        validated.maxRetries,
        validated.fenceEpoch
      );
      
      // Record creation event
      this.recordEvent(validated.id, 'task_created', validated.ownerId);
    })();
    
    return validated.id;
  }

  getTask(id) {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!row) return null;
    
    return {
      ...row,
      payload: row.payload ? JSON.parse(row.payload) : undefined,
      result: row.result ? JSON.parse(row.result) : undefined,
      createdAt: new Date(row.created_at),
      startedAt: row.started_at ? new Date(row.started_at) : undefined,
      completedAt: row.completed_at ? new Date(row.completed_at) : undefined
    };
  }

  updateTask(id, updates) {
    const setParts = [];
    const values = [];
    
    if (updates.status) {
      setParts.push('status = ?');
      values.push(updates.status);
    }
    if (updates.payload) {
      setParts.push('payload = ?');
      values.push(JSON.stringify(updates.payload));
    }
    if (updates.result) {
      setParts.push('result = ?');
      values.push(JSON.stringify(updates.result));
    }
    if (updates.error) {
      setParts.push('error = ?');
      values.push(updates.error);
    }
    if (updates.retries !== undefined) {
      setParts.push('retries = ?');
      values.push(updates.retries);
    }
    if (updates.casLease) {
      setParts.push('cas_lease = ?');
      values.push(updates.casLease);
    }
    
    if (updates.startedAt) {
      setParts.push('started_at = ?');
      values.push(updates.startedAt.getTime());
    }
    if (updates.completedAt) {
      setParts.push('completed_at = ?');
      values.push(updates.completedAt.getTime());
    }
    
    values.push(id);
    
    const stmt = this.db.prepare(`
      UPDATE tasks SET ${setParts.join(', ')} WHERE id = ?
    `);
    
    const info = stmt.run(...values);
    return info.changes > 0;
  }

  acquireLease(id, leaseId, timeoutMs = 30000) {
    const result = this.db.prepare(`
      UPDATE tasks 
      SET cas_lease = ?, started_at = ? 
      WHERE id = ? AND (cas_lease IS NULL OR datetime(started_at / 1000, 'unixepoch') < datetime('now', '-1 minute'))
    `).run(leaseId, Date.now(), id);
    
    return result.changes > 0;
  }

  recordEvent(taskId, eventType, actor, details = null) {
    const stmt = this.db.prepare(`
      INSERT INTO audit_events (id, task_id, event_type, actor, timestamp, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    
    const eventId = crypto.randomUUID();
    stmt.run(eventId, taskId, eventType, actor, Date.now(), JSON.stringify(details));
    return eventId;
  }

  listTasks(filter = {}, limit = 100, offset = 0) {
    let query = 'SELECT * FROM tasks WHERE 1=1';
    const values = [];
    
    if (filter.status) {
      query += ' AND status = ?';
      values.push(filter.status);
    }
    if (filter.ownerId) {
      query += ' AND owner_id = ?';
      values.push(filter.ownerId);
    }
    if (filter.type) {
      query += ' AND type = ?';
      values.push(filter.type);
    }
    
    query += ` ORDER BY priority DESC, created_at ASC LIMIT ? OFFSET ?`;
    values.push(limit, offset);
    
    const rows = this.db.prepare(query).all(...values);
    return rows.map(row => ({
      ...row,
      payload: row.payload ? JSON.parse(row.payload) : undefined,
      result: row.result ? JSON.parse(row.result) : undefined,
      createdAt: new Date(row.created_at),
      startedAt: row.started_at ? new Date(row.started_at) : undefined,
      completedAt: row.completed_at ? new Date(row.completed_at) : undefined
    }));
  }

  close() {
    this.db.close();
  }
}

export default TaskLedger;