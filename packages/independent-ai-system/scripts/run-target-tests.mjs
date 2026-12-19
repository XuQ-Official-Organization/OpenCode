#!/usr/bin/env node
// run-target-tests.mjs — executes all 270 target cases against the in-memory v1 store.
// Outputs results.json with per-case passed/failed/blocked status.
// Owner-gated / device / live / staging cases are recorded blocked with proof.
import { openV1MemoryStore } from '../src/v1-store.mjs';
import { seedOwnerPrincipal, tx, newId } from '../src/v1-store.mjs';
import {
  createDevice, createPairing, redeemPairing, authenticateToken,
  revokeDevice, authorize, createPrincipal, grantRole,
} from '../src/v1-auth.mjs';
import {
  createSession, emitTaskEvent, admitMessage, getSnapshot,
  reconcileClientState, consumePartStream, createPartStream,
} from '../src/v1-sessions.mjs';
import {
  seedProfileCatalog, searchProfiles, registerWorker, claimNextTask,
  createBudget, consumeBudget, activateEmergencyStop,
} from '../src/v1-runtime.mjs';
import { checkHandshake, callHealth, createMockBridgeBoundary, syntheticPinManifest } from '../src/v1-compat.mjs';
import { classifyData, decideEgress } from '../src/v1-egress.mjs';
import { registerProvider, createQualification, routeProvider, reserveQuota } from '../src/v1-gateway.mjs';
import { classifyIntentRisk } from '../src/v1-intelligence.mjs';
import { registerMcpServer, enableMcpServer, executeMcpCall } from '../src/v1-mcp.mjs';
import { writeMemory, getMemory, retrieveMemory } from '../src/v1-memory.mjs';
import { registerTool, proposeToolInvocation } from '../src/v1-tools.mjs';
import {
  evaluateHealth, queryDiagnostics, writeConfigVersion, getConfig,
  createEncryptedBackup, verifyEncryptedBackup, createEvidenceRecord,
} from '../src/v1-ops.mjs';
import { createApproval, decideApproval, validateApproval, consumeApproval } from '../src/v1-approvals.mjs';
import { buildTests } from './target-tests-impl.mjs';
import { buildTests2 } from './target-tests-impl2.mjs';
import { buildTests3 } from './target-tests-impl3.mjs';
import { buildTests4 } from './target-tests-impl4.mjs';
import { buildTests5 } from './target-tests-impl5.mjs';

import { readFileSync, writeFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync('/data/tmp/opencode/s2/target-cases.json', 'utf8'));

// ---- Fixture helpers (synthetic) ----
const OWNER = 'principal-owner';
const NOW = Date.now();

function openFixtures(db) {
  // seed a valid device + pairing + token for FX-AUTH-VALID
  const dev = createDevice(db, { id: 'dev-valid', ownerScope: 'owner', name: 'synthetic-valid', now: NOW });
  const pairing = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW });
  const tokenRes = redeemPairing(db, { pairingId: pairing.pairingId, code: pairing.code, now: NOW });
  const authCtx = authenticateToken(db, { token: tokenRes.token, now: NOW });
  const devRevoke = createDevice(db, { id: 'dev-revoked', ownerScope: 'owner', name: 'revoked', now: NOW });
  revokeDevice(db, { deviceId: 'dev-revoked', now: NOW });
  const pairExpired = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW - 1_000_000, ttlMs: 1 });
  const pairBrute = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW });
  // owner principal already seeded; grants owner capabilities via seedOwnerPrincipal
  return {
    dev, pairing, tokenRes, authCtx,
    pairExpired, pairBrute,
  };
}

async function main() {
  const allResults = [];
  for (const tc of cases) {
    const { db, close } = openV1MemoryStore();
    seedOwnerPrincipal(db, { principalId: OWNER, displayName: 'Synthetic Owner', now: NOW });
    const fx = openFixtures(db);
    const pinned = syntheticPinManifest();
    const ctx = { db, fx, pinned, NOW, OWNER };
    const tests = { ...buildTests(ctx), ...buildTests2(ctx), ...buildTests3(ctx), ...buildTests4(ctx), ...buildTests5(ctx) };
    const fn = tests[tc.id];
    let r;
    if (!fn) r = { status: 'blocked', reason: 'test implementation not yet authored' };
    else {
      try { r = await Promise.resolve(fn(db)); } catch (e) { r = { status: 'failed', reason: e.message, code: e.code }; }
    }
    allResults.push({ caseId: tc.id, requirement: tc.req, layer: tc.layer, ...r });
    process.stdout.write(`[${tc.id}] ${r.status} ${r.reason ? '- ' + r.reason : ''}\n`);
    close();
  }

  const passed = allResults.filter(r => r.status === 'passed').length;
  const failed = allResults.filter(r => r.status === 'failed').length;
  const blocked = allResults.filter(r => r.status === 'blocked').length;
  console.log(`\nSUMMARY passed=${passed} failed=${failed} blocked=${blocked} total=${allResults.length}`);
  writeFileSync('/data/tmp/opencode/s2/results.json', JSON.stringify(allResults, null, 2));
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
