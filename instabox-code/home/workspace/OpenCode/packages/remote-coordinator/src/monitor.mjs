/**
 * Monitoring Module
 * 
 * Provides system monitoring, health metrics collection,
 * and issue tracking with incident lifecycle management.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';

const MetricSchema = z.object({
  resourceId: z.string(),
  name: z.string(),
  value: z.number(),
  timestamp: z.date(),
  labels: z.record(z.string()).optional()
});

const IncidentSchema = z.object({
  id: z.string().uuid(),
  resourceId: z.string(),
  severity: z.enum(['info', 'warning', 'critical']),
  status: z.enum(['open', 'acknowledged', 'resolved', 'dismissed']),
  title: z.string(),
  description: z.string().optional(),
  createdAt: z.date(),
  acknowledgedAt: z.date().optional(),
  resolvedAt: z.date().optional(),
  assignee: z.string().optional()
});

export class Monitor {
  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.initialize();
    this.metricBuckets = new Map();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS metrics (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL,
        name TEXT NOT NULL,
        value REAL NOT NULL,
        timestamp INTEGER NOT NULL,
        labels TEXT
      );

      CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        title TEXT NOT NULL,
        description TEXT,
        created_at INTEGER NOT NULL,
        acknowledged_at INTEGER,
        resolved_at INTEGER,
        assignee TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_metrics_resource ON metrics(resource_id);
      CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(name);
      CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
      CREATE INDEX IF NOT EXISTS idx_incidents_resource ON incidents(resource_id);
    `);
  }

  recordMetric(metric) {
    const validated = MetricSchema.parse(metric);
    
    const stmt = this.db.prepare(`
      INSERT INTO metrics 
      (id, resource_id, name, value, timestamp, labels)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      crypto.randomUUID(),
      validated.resourceId,
      validated.name,
      validated.value,
      validated.timestamp.getTime(),
      JSON.stringify(validated.labels || {})
    );
    
    // Store in bucket for quick access
    const bucketKey = `${validated.resourceId}:${validated.name}`;
    if (!this.metricBuckets.has(bucketKey)) {
      this.metricBuckets.set(bucketKey, []);
    }
    this.metricBuckets.get(bucketKey).push(validated);
  }

  getMetrics(resourceId, name = null, limit = 100) {
    let query = 'SELECT * FROM metrics WHERE resource_id = ?';
    let values = [resourceId];
    
    if (name) {
      query += ' AND name = ?';
      values.push(name);
    }
    
    query += ' ORDER BY timestamp DESC LIMIT ?';
    values.push(limit);
    
    const rows = this.db.prepare(query).all(...values);
    
    return rows.map(row => ({
      id: row.id,
      resourceId: row.resource_id,
      name: row.name,
      value: row.value,
      timestamp: new Date(row.timestamp),
      labels: JSON.parse(row.labels || '{}')
    }));
  }

  getMetricStats(resourceId, name, windowMs = 300000) {
    const since = Date.now() - windowMs;
    
    const stats = this.db.prepare(`
      SELECT 
        COUNT(*) as count,
        AVG(value) as avg,
        MIN(value) as min,
        MAX(value) as max,
        SUM(value) as sum
      FROM metrics 
      WHERE resource_id = ? AND name = ? AND timestamp >= ?
    `).get(resourceId, name, since);
    
    return stats || { count: 0, avg: 0, min: 0, max: 0, sum: 0 };
  }

  createIncident(incident) {
    const validated = IncidentSchema.parse({
      ...incident,
      createdAt: incident.createdAt || new Date()
    });
    
    const stmt = this.db.prepare(`
      INSERT INTO incidents 
      (id, resource_id, severity, status, title, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      validated.id || crypto.randomUUID(),
      validated.resourceId,
      validated.severity,
      validated.status,
      validated.title,
      validated.description,
      validated.createdAt.getTime()
    );
    
    return validated.id;
  }

  updateIncident(id, updates) {
    const fields = [];
    const values = [];
    
    if (updates.status) fields.push('status = ?');
    if (updates.acknowledgedAt) {
      if (updates.status === 'acknowledged') {
        fields.push('acknowledged_at = ?');
      }
    }
    if (updates.resolvedAt) {
      if (updates.status === 'resolved') {
        fields.push('resolved_at = ?');
      }
    }
    if (updates.assignee) {
      fields.push('assignee = ?');
      values.push(updates.assignee);
    }
    
    if (fields.length === 0) return false;
    
    const setParts = fields.map(f => {
      if (f.includes('?')) {
        values.push(f.split(' = ?')[1]);
        return f;
      }
      return f;
    });
    
    values.push(id);
    
    const stmt = this.db.prepare(`
      UPDATE incidents SET ${setParts.join(', ')} WHERE id = ?
    `);
    
    const info = stmt.run(...values);
    return info.changes > 0;
  }

  getIncidents(filter = {}, limit = 100) {
    let query = 'SELECT * FROM incidents WHERE 1=1';
    const values = [];
    
    if (filter.resourceId) {
      query += ' AND resource_id = ?';
      values.push(filter.resourceId);
    }
    if (filter.status) {
      query += ' AND status = ?';
      values.push(filter.status);
    }
    if (filter.severity) {
      query += ' AND severity = ?';
      values.push(filter.severity);
    }
    
    query += ' ORDER BY created_at DESC LIMIT ?';
    values.push(limit);
    
    const rows = this.db.prepare(query).all(...values);
    
    return rows.map(row => ({
      id: row.id,
      resourceId: row.resource_id,
      severity: row.severity,
      status: row.status,
      title: row.title,
      description: row.description,
      createdAt: new Date(row.created_at),
      acknowledgedAt: row.acknowledged_at ? new Date(row.acknowledged_at) : null,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
      assignee: row.assignee
    }));
  }

  getHealthSummary() {
    const stats = this.db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as open,
        SUM(CASE WHEN status = 'acknowledged' THEN 1 ELSE 0 END) as acknowledged,
        SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved
      FROM incidents
    `).get();
    
    return {
      totalIncidents: stats.total,
      openIncidents: stats.open,
      acknowledgedIncidents: stats.acknowledged,
      resolvedIncidents: stats.resolved
    };
  }

  close() {
    this.db.close();
  }
}

export default Monitor;