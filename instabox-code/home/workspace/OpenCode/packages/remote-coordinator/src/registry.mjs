/**
 * Component Registry
 * 
 * A dedicated component registry for all 3,000 components including:
 * - Skills (1,000)
 * - Tools (1,000)
 * - Subagents (1,000)
 * 
 * Supports metadata, categories, tags, sources, versions, licenses,
 * dependencies, permissions, security classifications, and lifecycle state.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';

const ComponentSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['skill', 'tool', 'subagent']),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  source: z.string(),
  license: z.string().optional(),
  categories: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  permissions: z.array(z.string()).optional(),
  dependencies: z.array(z.string()).optional(),
  securityClass: z.enum(['public', 'internal', 'restricted', 'confidential']).optional(),
  lifecycleState: z.enum(['draft', 'validated', 'published', 'deprecated', 'quarantined']).optional(),
  manifest: z.any().optional(),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional()
});

export class ComponentRegistry {
  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS components (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        version TEXT NOT NULL,
        source TEXT NOT NULL,
        license TEXT,
        categories TEXT,
        tags TEXT,
        permissions TEXT,
        dependencies TEXT,
        security_class TEXT DEFAULT 'public',
        lifecycle_state TEXT DEFAULT 'draft',
        manifest TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS component_search_index (
        id TEXT PRIMARY KEY,
        searchable TEXT NOT NULL,
        FOREIGN KEY (id) REFERENCES components(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_components_type ON components(type);
      CREATE INDEX IF NOT EXISTS idx_components_source ON components(source);
      CREATE INDEX IF NOT EXISTS idx_components_state ON components(lifecycle_state);
      CREATE INDEX IF NOT EXISTS idx_search_searchable ON component_search_index(searchable);
    `);
  }

  register(component) {
    const validated = ComponentSchema.parse(component);
    
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO components
      (id, type, name, description, version, source, license, 
       categories, tags, permissions, dependencies, security_class,
       lifecycle_state, manifest, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    const now = Date.now();
    const existing = this.db.prepare('SELECT created_at FROM components WHERE id = ?').get(validated.id);
    
    this.db.transaction(() => {
      stmt.run(
        validated.id,
        validated.type,
        validated.name,
        validated.description,
        validated.version,
        validated.source,
        validated.license,
        JSON.stringify(validated.categories || []),
        JSON.stringify(validated.tags || []),
        JSON.stringify(validated.permissions || []),
        JSON.stringify(validated.dependencies || []),
        validated.securityClass,
        validated.lifecycleState,
        JSON.stringify(validated.manifest),
        existing?.created_at || now,
        now
      );
      
      // Update search index
      this.updateSearchIndex(validated.id, this.buildSearchable(validated));
    })();
    
    return validated.id;
  }

  get(id) {
    const row = this.db.prepare('SELECT * FROM components WHERE id = ?').get(id);
    if (!row) return null;
    
    return {
      id: row.id,
      type: row.type,
      name: row.name,
      description: row.description,
      version: row.version,
      source: row.source,
      license: row.license,
      categories: JSON.parse(row.categories || '[]'),
      tags: JSON.parse(row.tags || '[]'),
      permissions: JSON.parse(row.permissions || '[]'),
      dependencies: JSON.parse(row.dependencies || '[]'),
      securityClass: row.security_class,
      lifecycleState: row.lifecycle_state,
      manifest: JSON.parse(row.manifest || 'null'),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    };
  }

  update(id, updates) {
    const fields = [];
    const values = [];
    
    if (updates.name) { fields.push('name = ?'); values.push(updates.name); }
    if (updates.description) { fields.push('description = ?'); values.push(updates.description); }
    if (updates.version) { fields.push('version = ?'); values.push(updates.version); }
    if (updates.license) { fields.push('license = ?'); values.push(updates.license); }
    if (updates.categories) { fields.push('categories = ?'); values.push(JSON.stringify(updates.categories)); }
    if (updates.tags) { fields.push('tags = ?'); values.push(JSON.stringify(updates.tags)); }
    if (updates.permissions) { fields.push('permissions = ?'); values.push(JSON.stringify(updates.permissions)); }
    if (updates.dependencies) { fields.push('dependencies = ?'); values.push(JSON.stringify(updates.dependencies)); }
    if (updates.securityClass) { fields.push('security_class = ?'); values.push(updates.securityClass); }
    if (updates.lifecycleState) { fields.push('lifecycle_state = ?'); values.push(updates.lifecycleState); }
    if (updates.manifest) { fields.push('manifest = ?'); values.push(JSON.stringify(updates.manifest)); }
    
    fields.push('updated_at = ?');
    values.push(Date.now());
    values.push(id);
    
    const stmt = this.db.prepare(`UPDATE components SET ${fields.join(', ')} WHERE id = ?`);
    const info = stmt.run(...values);
    
    if (info.changes > 0) {
      // Update search index
      const component = this.get(id);
      this.updateSearchIndex(id, this.buildSearchable(component));
    }
    
    return info.changes > 0;
  }

  buildSearchable(component) {
    return [
      component.id,
      component.name,
      component.description,
      ...(component.categories || []),
      ...(component.tags || [])
    ].join(' ').toLowerCase();
  }

  updateSearchIndex(id, searchable) {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO component_search_index (id, searchable)
      VALUES (?, ?)
    `);
    stmt.run(id, searchable);
  }

  search(query, filters = {}, limit = 50, offset = 0) {
    const searchTerm = query.toLowerCase();
    
    let whereParts = [];
    let values = [];
    
    if (filters.type) {
      whereParts.push('type = ?');
      values.push(filters.type);
    }
    if (filters.category) {
      whereParts.push("categories LIKE ?");
      values.push(`%${filters.category}%`);
    }
    if (filters.securityClass) {
      whereParts.push('security_class = ?');
      values.push(filters.securityClass);
    }
    if (filters.lifecycleState) {
      whereParts.push('lifecycle_state = ?');
      values.push(filters.lifecycleState);
    }
    
    const searchQuery = `
      SELECT * FROM components
      WHERE ${whereParts.length > 0 ? whereParts.join(' AND ') + ' AND ' : ''}
            searchable LIKE ?
      ORDER BY 
        CASE WHEN lifecycle_state = 'published' THEN 0 ELSE 1 END,
        name ASC
      LIMIT ? OFFSET ?
    `;
    
    values.unshift(`%${searchTerm}%`);
    values.push(limit, offset);
    
    const rows = this.db.prepare(searchQuery).all(...values);
    return rows.map(row => ({
      id: row.id,
      type: row.type,
      name: row.name,
      description: row.description,
      version: row.version,
      source: row.source,
      license: row.license,
      categories: JSON.parse(row.categories || '[]'),
      tags: JSON.parse(row.tags || '[]'),
      permissions: JSON.parse(row.permissions || '[]'),
      dependencies: JSON.parse(row.dependencies || '[]'),
      securityClass: row.security_class,
      lifecycleState: row.lifecycle_state,
      manifest: JSON.parse(row.manifest || 'null'),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    }));
  }

  count() {
    return this.db.prepare('SELECT COUNT(*) as count FROM components').get().count;
  }

  listByType(type, limit = 100, offset = 0) {
    const rows = this.db.prepare(`
      SELECT * FROM components 
      WHERE type = ? 
      ORDER BY name ASC 
      LIMIT ? OFFSET ?
    `).all(type, limit, offset);
    
    return rows.map(row => ({
      id: row.id,
      type: row.type,
      name: row.name,
      description: row.description,
      version: row.version,
      source: row.source,
      license: row.license,
      categories: JSON.parse(row.categories || '[]'),
      tags: JSON.parse(row.tags || '[]'),
      permissions: JSON.parse(row.permissions || '[]'),
      dependencies: JSON.parse(row.dependencies || '[]'),
      securityClass: row.security_class,
      lifecycleState: row.lifecycle_state,
      manifest: JSON.parse(row.manifest || 'null'),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    }));
  }

  close() {
    this.db.close();
  }
}

export default ComponentRegistry;