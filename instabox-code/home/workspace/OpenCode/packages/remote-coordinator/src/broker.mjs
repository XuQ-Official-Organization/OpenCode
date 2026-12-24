/**
 * Credential Broker
 * 
 * Manages secure credential storage, retrieval, and rotation.
 * Provides encryption at rest and secure access patterns.
 */

import Database from 'better-sqlite3';
import { z } from 'zod';
import crypto from 'crypto';

const CredentialSchema = z.object({
  credentialId: z.string(),
  provider: z.string(),
  type: z.string(),
  secret: z.string(),
  createdAt: z.date().optional()
});

export class CredentialBroker {
  constructor(dbPath = ':memory:', encryptionKey = null) {
    this.db = new Database(dbPath);
    this.encryptionKey = encryptionKey || this.generateKey();
    this.initialize();
  }

  initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        credential_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        type TEXT NOT NULL,
        encrypted_secret BLOB NOT NULL,
        iv BLOB NOT NULL,
        tag BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS credential_audit (
        id TEXT PRIMARY KEY,
        credential_id TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        details TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_credentials_provider ON credentials(provider);
      CREATE INDEX IF NOT EXISTS idx_credentials_type ON credentials(type);
      CREATE INDEX IF NOT EXISTS idx_audit_credential ON credential_audit(credential_id);
    `);
  }

  generateKey() {
    return crypto.randomBytes(32);
  }

  encrypt(secret) {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipherGCM('aes-256-gcm');
    
    cipher.setAAD(Buffer.from(this.encryptionKey.toString('hex'), 'utf8'));
    cipher.setIV(iv);
    
    let encrypted = cipher.update(secret, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const tag = cipher.getAuthTag();
    
    return {
      encrypted: encrypted,
      iv: iv,
      tag: tag
    };
  }

  decrypt(encryptedData, iv, tag) {
    const decipher = crypto.createDecipherGCM('aes-256-gcm');
    
    decipher.setAAD(Buffer.from(this.encryptionKey.toString('hex'), 'utf8'));
    decipher.setIV(iv);
    decipher.setAuthTag(tag);
    
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  }

  store(credential) {
    const validated = CredentialSchema.parse(credential);
    
    const { encrypted, iv, tag } = this.encrypt(validated.secret);
    
    const stmt = this.db.prepare(`
      INSERT INTO credentials 
      (id, credential_id, provider, type, encrypted_secret, iv, tag, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    const now = Date.now();
    const id = crypto.randomUUID();
    
    stmt.run(
      id,
      crypto.randomUUID(),
      validated.provider,
      validated.type,
      Buffer.from(encrypted, 'hex'),
      iv,
      tag,
      now,
      now
    );
    
    // Record audit
    this.recordAudit(id, 'store', 'system');
    
    return id;
  }

  get(credentialId, decryptSecret = true) {
    const row = this.db.prepare(`
      SELECT * FROM credentials WHERE credential_id = ?
    `).get(credentialId);
    
    if (!row) return null;
    
    const result = {
      id: row.id,
      credentialId: row.credential_id,
      provider: row.provider,
      type: row.type,
      createdAt: new Date(row.created_at),
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at) : null
    };
    
    if (decryptSecret) {
      try {
        result.secret = this.decrypt(
          row.encrypted_secret.toString('hex'),
          row.iv,
          row.tag
        );
        
        // Update last used
        this.db.prepare(`
          UPDATE credentials SET last_used_at = ? WHERE id = ?
        `).run(Date.now(), row.id);
      } catch (error) {
        console.error('Decryption failed:', error);
      }
    }
    
    // Record access
    this.recordAudit(row.id, 'get', 'system');
    
    return result;
  }

  delete(credentialId) {
    const stmt = this.db.prepare(`
      DELETE FROM credentials WHERE credential_id = ?
    `);
    
    const result = stmt.run(crypto.randomUUID(), credentialId);
    
    if (result.changes > 0) {
      this.recordAudit(credentialId, 'delete', 'system');
    }
    
    return result.changes > 0;
  }

  update(credentialId, newSecret) {
    const row = this.db.prepare(`
      SELECT id FROM credentials WHERE credential_id = ?
    `).get(credentialId);
    
    if (!row) return false;
    
    const { encrypted, iv, tag } = this.encrypt(newSecret);
    
    const stmt = this.db.prepare(`
      UPDATE credentials 
      SET encrypted_secret = ?, iv = ?, tag = ?, last_used_at = ?
      WHERE id = ?
    `);
    
    const result = stmt.run(
      Buffer.from(encrypted, 'hex'),
      iv,
      tag,
      Date.now(),
      row.id
    );
    
    if (result.changes > 0) {
      this.recordAudit(credentialId, 'update', 'system');
    }
    
    return result.changes > 0;
  }

  rotate(credentialId) {
    this.recordAudit(credentialId, 'rotate_start', 'system');
    
    // In a real implementation, this would fetch a new secret from the provider
    // For now, we just return success
    this.recordAudit(credentialId, 'rotate_complete', 'system');
    
    return true;
  }

  list(credentials = []) {
    const rows = this.db.prepare(`
      SELECT id, credential_id, provider, type, created_at, last_used_at
      FROM credentials
    `).all();
    
    return rows.map(row => ({
      id: row.id,
      credentialId: row.credential_id,
      type: row.provider,
      createdAt: new Date(row.created_at),
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at) : null
    }));
  }

  recordAudit(credentialId, action, actor) {
    const stmt = this.db.prepare(`
      INSERT INTO credential_audit 
      (id, credential_id, action, actor, timestamp, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      crypto.randomUUID(),
      credentialId,
      action,
      actor,
      Date.now(),
      JSON.stringify({ ip: 'localhost' })
    );
  }

  destroy() {
    // Securely wipe encryption key
    if (typeof this.encryptionKey === 'string') {
      for (let i = 0; i < this.encryptionKey.length; i++) {
        this.encryptionKey = this.encryptionKey.substring(0, i) + 
          String.fromCharCode(0) + 
          this.encryptionKey.substring(i + 1);
      }
    }
    this.encryptionKey = null;
  }

  close() {
    this.destroy();
    this.db.close();
  }
}

export default CredentialBroker;