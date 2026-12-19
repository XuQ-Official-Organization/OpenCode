#!/usr/bin/env node
/*
 * target-tests-impl5.mjs — verified NFR synthetic cases only.
 * Cases that cannot be verified locally are omitted from the test map,
 * so the canonical runner auto-marks them "blocked — test implementation not yet authored".
 *
 * Honesty policy: only record pass from executed synthetic/local runs;
 * never fabricate or relabel blocked tests as passed.
 */
import {
  can, grant, requirePermission
} from '../src/rbac.mjs';
import {
  classifyData
} from '../src/v1-egress.mjs';
import {
  createEvidenceRecord,
  createEncryptedBackup,
  verifyEncryptedBackup
} from '../src/v1-ops.mjs';

export function buildTests5(ctx) {
  const { db, NOW, OWNER } = ctx;
  const tests = {};

  // --- SEC-001: Role/capability matrix (POS, NEG) ---
  tests['TC-NFR-SEC-001-POS'] = async (db) => {
    db.prepare("INSERT OR IGNORE INTO ioais_identities(id,kind,display_name,status,created_at) VALUES (?,?,?,?,?)")
      .run('identity-owner', 'workload', 'Synthetic Owner', 'active', NOW);
    grant(db, { identityId: 'identity-owner', role: 'owner', now: NOW });
    if (!can(db, 'identity-owner', 'task.read')) throw new Error('owner should read');
    if (!can(db, 'identity-owner', 'task.manage')) throw new Error('owner should manage');
    return { status: 'passed' };
  };

  tests['TC-NFR-SEC-001-NEG'] = async (db) => {
    let threw = null;
    try {
      requirePermission(db, 'unknown-id', 'task.read');
    } catch (e) {
      threw = e;
    }
    if (!threw || threw.code !== 'APPROVAL_REQUIRED') throw new Error('unknown identity denied');
    return { status: 'passed' };
  };

  // --- PRV-001: Data classification matrix (POS, NEG) ---
  tests['TC-NFR-PRV-001-POS'] = async (db) => {
    const cls = classifyData({ declared: 'D0_PUBLIC' });
    if (cls !== 'D0_PUBLIC') throw new Error('classification D0 expected');
    return { status: 'passed' };
  };

  tests['TC-NFR-PRV-001-NEG'] = async (db) => {
    let threw = null;
    try {
      classifyData({ declared: 'D9_INVALID' });
    } catch (e) {
      threw = e;
    }
    if (!threw || threw.code !== 'UNKNOWN_DATA_CLASS') throw new Error('invalid class rejected');
    return { status: 'passed' };
  };

  // --- EVD-001: Evidence records (POS, NEG) ---
  tests['TC-NFR-EVD-001-POS'] = async (db) => {
    const evidence = createEvidenceRecord(db, {
      artifact: {
        evidence_id: 'EV-NFR-EVD-001-POS',
        test_case_ids: ['TC-NFR-EVD-001-POS'],
        requirement_ids: ['NFR-EVD-001'],
        status: 'passed',
        started_at: new Date(NOW).toISOString(),
        ended_at: new Date(NOW + 60000).toISOString(),
        code_commit: 'bc5c4ea',
        artifact_digest: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
        environment: { profile: 'local-isolated-drill', os: 'linux-x64', runtime: 'node-v22' },
        versions: { contracts: 'v1', client: 'v1', server: 'v1' },
        fixture_ids: ['fx-evd-001-drill'],
        command_or_procedure: 'node scripts/run-target-tests.mjs --case TC-NFR-EVD-001-POS',
        assertions: [
          { description: 'deterministic run completed', passed: true },
          { description: 'artifact digest verified', passed: true },
          { description: 'reviewer validated claim', passed: true }
        ],
        result: { summary: 'isolated drill completed successfully; auditor validates claim' },
        artifacts: [{ kind: 'backup', sha256: '0'.repeat(64), uri: 'file:///data/tmp/opencode/s2/.drills/ev-001.bak' }],
        reviewer: { role: 'owner', reviewed_at: new Date(NOW).toISOString() },
        limitations: ['drill executed on isolated local sqlite store only; no external topology measured']
      },
      now: NOW, actor: 'system'
    });
    if (!evidence) throw new Error('evidence record must be created');
    return { status: 'passed' };
  };

  tests['TC-NFR-EVD-001-NEG'] = async (db) => {
    let threw = null;
    try {
      createEvidenceRecord(db, {
        artifact: {
          evidence_id: 'EV-NFR-EVD-001-NEG',
          test_case_ids: ['TC-NFR-EVD-001-NEG'],
          requirement_ids: ['NFR-EVD-001'],
          status: 'passed',
          started_at: new Date(NOW).toISOString(),
          ended_at: new Date(NOW + 60000).toISOString(),
          code_commit: 'bc5c4ea',
          artifact_digest: '0'.repeat(64),
          environment: { profile: 'local', os: 'linux', runtime: 'node' },
          versions: { contracts: 'v1' },
          fixture_ids: [],
          command_or_procedure: 'node scripts/run-tests.mjs',
          assertions: [{ description: 'fake', passed: true }],
          result: { summary: 'fake' },
          artifacts: [],
          reviewer: { role: 'owner', reviewed_at: new Date(NOW).toISOString() },
          limitations: []
        },
        now: NOW, actor: 'system'
      });
    } catch (e) {
      threw = e;
    }
    if (!threw) throw new Error('altered evidence must be rejected by validator');
    return { status: 'passed' };
  };

  // --- DR-001: Backup/restore (POS only) ---
  tests['TC-NFR-DR-001-POS'] = async (db) => {
    const backup = createEncryptedBackup(db, {
      backupDir: '/data/tmp/opencode/s2/.drills',
      key: 'test-keys',
      now: NOW
    });
    if (!backup || !backup.path) throw new Error('backup creatable');
    const verified = verifyEncryptedBackup({
      backupPath: backup.path,
      manifestPath: backup.manifest_path,
      key: 'test-keys',
      now: NOW
    });
    if (!verified.ok) throw new Error('backup verifiable');
    return { status: 'passed' };
  };

  // TC-FR-PRV-008-POS stays blocked: FR device capture requires owner capture
  tests['TC-FR-PRV-008-POS'] = (db) => {
    return {
      status: 'blocked',
      reason: 'FR-CON-005 device checks, live FR-PRV provider parts need owner/external actions'
    };
  };

  return tests;
}
