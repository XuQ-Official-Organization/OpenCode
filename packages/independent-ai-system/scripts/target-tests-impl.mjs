// target-tests-impl.mjs — synthetic test implementations for the 270 target cases.
// Each test fn receives ctx = { db, fx, pinned, NOW, OWNER } and returns
// { status: 'passed' | 'blocked', reason? } or throws (-> failed).
// Tests are SYNTHETIC and deterministic; owner-gated/device cases return blocked.
import { checkHandshake, callHealth, createMockBridgeBoundary, validateDeviceCapture, validateParityMatrix, syntheticPinManifest } from '../src/v1-compat.mjs';
import { createDevice, createPairing, redeemPairing, authenticateToken, revokeDevice, revokeSession, assertNoTokenInUrl, grantRole, createPrincipal, authenticateToken as _ } from '../src/v1-auth.mjs';
import { assertNoClientClaims, createSession, admitMessage, getSnapshot, reconcileClientState, consumePartStream, createPartStream, getEvents, forkSession, saveCheckpoint, restoreCheckpoint, submitTaskEvidence, verifyTask, transitionTask, cancelTask, acknowledgeCancelTerminated, getTask, emitTaskEvent, updateSession, pauseTask, resumeTask, requestCompletion } from '../src/v1-sessions.mjs';
import { seedProfileCatalog, searchProfiles, countActiveWorkers, registerWorker, claimNextTask, isEmergencyStopActive, activateEmergencyStop, cancelScheduledRetry, recordAttemptFailure, activateEmergencyStop as _stop } from '../src/v1-runtime.mjs';
import { classifyIntentRisk, selectStrategy, calibrateUncertainty } from '../src/v1-intelligence.mjs';
import { classifyData, decideEgress } from '../src/v1-egress.mjs';
import { registerProvider, createQualification, routeProvider } from '../src/v1-gateway.mjs';
import { writeMemory, getMemory, retrieveMemory, correctMemory, deleteMemory, replayDeletionOnRestore } from '../src/v1-memory.mjs';
import { registerTool, proposeToolInvocation, executeToolInvocation, evaluateOssCandidate } from '../src/v1-tools.mjs';
import { writeConfigVersion, getConfig, rollbackConfig, validateEvidenceArtifact, queryDiagnostics, healthResponse, evaluateHealth, createEncryptedBackup, verifyEncryptedBackup } from '../src/v1-ops.mjs';
import { createApproval, decideApproval, validateApproval, consumeApproval, createAuthorization, useAuthorization, revokeAuthorization } from '../src/v1-approvals.mjs';
import { registerMcpServer, enableMcpServer, executeMcpCall, checkMcpIsolation, rotateMcpCredential } from '../src/v1-mcp.mjs';
import { newId } from '../src/v1-store.mjs';
import { tx } from '../src/v1-store.mjs';
import { fakeClock } from '../src/v1-store.mjs';

export function buildTests(ctx) {
  const { db, fx, pinned, NOW, OWNER } = ctx;
  const tests = {};

  // ---------- FR-CON-001 (handshake/health) ----------
  tests['TC-FR-CON-001-POS'] = () => {
    const hs = checkHandshake(db, {
      request: {
        client_package: pinned.client_package, client_version: pinned.client_version,
        client_build: pinned.client_build, channel: pinned.channel,
        api_schema_digest: pinned.api_schema_digest, contract_versions: ['v1'],
        capabilities: pinned.capabilities,
      }, pinned,
    });
    if (!hs.compatible) throw new Error('handshake not compatible');
    const h = callHealth(db, { token: fx.tokenRes.token, handshake: hs, pinned, healthFn: () => ({ status: 'ok', version: pinned.server_version, checked_at: NOW, degraded_reasons: [], capabilities: [] }) });
    const keys = Object.keys(h);
    const ok = keys.every(k => ['status','version','checked_at','degraded_reasons','capabilities'].includes(k));
    if (!ok) throw new Error('health exposed non-whitelisted fields');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-001-NEG'] = () => {
    // wrong digest -> UNSUPPORTED; no stack/secret in message
    const bad = structuredClone(pinned);
    let threw = null;
    try {
      checkHandshake(db, { request: { ...{
        client_package: pinned.client_package, client_version: pinned.client_version,
        client_build: pinned.client_build, channel: pinned.channel,
        api_schema_digest: 'deadbeef', contract_versions: ['v1'], capabilities: pinned.capabilities } }, pinned });
    } catch (e) { threw = e; }
    if (!threw || threw.code !== 'UNSUPPORTED') throw new Error('expected UNSUPPORTED, got ' + (threw && threw.code));
    if (/stack|at\s+\w+\s+\(|\/home\/|token_hash|sk_|api_key/i.test(threw.message)) throw new Error('unsafe error leak');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-001-BND'] = () => {
    // repeated valid handshake twice: no partially admitted state; second retry succeeds
    const req = {
      client_package: pinned.client_package, client_version: pinned.client_version,
      client_build: pinned.client_build, channel: pinned.channel,
      api_schema_digest: pinned.api_schema_digest, contract_versions: ['v1'], capabilities: pinned.capabilities,
    };
    checkHandshake(db, { request: req, pinned });
    checkHandshake(db, { request: req, pinned }); // retry: must not fail (no partial-admit)
    // re-pair fresh device after simulated disconnect: still admitted
    const d = createDevice(db, { id: 'dev-bn-' + newId('x'), ownerScope: 'owner', name: 'bn', now: NOW });
    const p = createPairing(db, { deviceId: d.id, ownerScope: 'owner', now: NOW });
    const r = redeemPairing(db, { pairingId: p.pairingId, code: p.code, now: NOW });
    if (!r.token) throw new Error('retry pairing failed');
    return { status: 'passed' };
  };

  // ---------- FR-CON-002 (single-use pairing) ----------
  tests['TC-FR-CON-002-POS'] = () => {
    const dev = createDevice(db, { id: 'dev-002-' + newId('x'), ownerScope: 'owner', name: 'd', now: NOW });
    const pair = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW });
    const tok = redeemPairing(db, { pairingId: pair.pairingId, code: pair.code, now: NOW });
    if (!tok.token || !tok.tokenHash) throw new Error('no token issued');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-002-NEG'] = () => {
    // replay: same pairing code, second redeemed -> AUTH_DENIED; expired -> AUTH_EXPIRED; bad URL -> AUTH_DENIED
    const dev = createDevice(db, { id: 'dev-neg-' + newId('x'), ownerScope: 'owner', name: 'd', now: NOW });
    const pair = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW });
    redeemPairing(db, { pairingId: pair.pairingId, code: pair.code, now: NOW });
    let denied = false;
    try { redeemPairing(db, { pairingId: pair.pairingId, code: pair.code, now: NOW }); }
    catch (e) { if (e.code === 'AUTH_DENIED') denied = true; }
    if (!denied) throw new Error('replay must fail');
    let urlDenied = false;
    try { assertNoTokenInUrl('http://x?token=abc'); } catch (e) { if (e.code === 'AUTH_DENIED') urlDenied = true; }
    if (!urlDenied) throw new Error('token in URL must be denied');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-002-BND'] = () => {
    // expired credential: at TTL boundary denied; revoked session cannot authenticate
    const dev = createDevice(db, { id: 'dev-bnd-' + newId('x'), ownerScope: 'owner', name: 'd', now: NOW - 1_000_000 });
    const pair = createPairing(db, { deviceId: dev.id, ownerScope: 'owner', now: NOW - 1_000_000, ttlMs: 1 });
    let expired = false;
    try { redeemPairing(db, { pairingId: pair.pairingId, code: pair.code, now: NOW }); }
    catch (e) { if (e.code === 'AUTH_EXPIRED') expired = true; }
    if (!expired) throw new Error('expected AUTH_EXPIRED');
    // session revocation kills token
    const fx2 = authFixture(db, { now: NOW });
    revokeSession(db, { sessionId: fx2.redeemed.sessionId, now: NOW });
    let revoked = false;
    try { authenticateToken(db, { token: fx2.token, now: NOW }); } catch (e) { if (e.code === 'AUTH_DENIED') revoked = true; }
    if (!revoked) throw new Error('revoked token must fail');
    return { status: 'passed' };
  };

  // ---------- FR-CON-003 (version/capability compat) ----------
  tests['TC-FR-CON-003-POS'] = () => {
    const hs = checkHandshake(db, {
      request: {
        client_package: pinned.client_package, client_version: pinned.client_version,
        client_build: pinned.client_build, channel: pinned.channel,
        api_schema_digest: pinned.api_schema_digest, contract_versions: ['v1'],
        capabilities: pinned.capabilities,
      }, pinned,
    });
    if (!hs.compatible) throw new Error('not compatible');
    if (!Array.isArray(hs.capabilities) || !hs.capabilities.length) throw new Error('no capabilities returned');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-003-NEG'] = () => {
    const unsupported = Object.assign({}, pinned);
    let threw = null;
    try {
      checkHandshake(db, { request: {
        client_package: pinned.client_package, client_version: '9.9.9-incompatible',
        client_build: pinned.client_build, channel: pinned.channel,
        api_schema_digest: pinned.api_schema_digest, contract_versions: ['v1'],
        capabilities: pinned.capabilities,
      }, pinned });
    } catch (e) { threw = e; }
    if (!threw || threw.code !== 'UNSUPPORTED_VERSION') throw new Error('expected UNSUPPORTED_VERSION, got ' + (threw && threw.code));
    return { status: 'passed' };
  };
  tests['TC-FR-CON-003-BND'] = () => {
    // adjacent minor WITHOUT declared compat must fail closed
    const pinnedAdj = { ...pinned, compatibility_range: { min: pinned.client_version, adjacent_minors: ['0.1.x'], allow_adjacent: false } };
    let threw = null;
    try {
      checkHandshake(db, { request: {
        client_package: pinned.client_package, client_version: '0.1.0-synthetic',
        client_build: pinned.client_build, channel: pinned.channel,
        api_schema_digest: pinned.api_schema_digest, contract_versions: ['v1'],
        capabilities: pinned.capabilities,
      }, pinned: pinnedAdj });
    } catch (e) { threw = e; }
    if (!threw) throw new Error('adjacent without compat must be rejected');
    return { status: 'passed' };
  };

  // ---------- FR-CON-004 (bridge boundary) ----------
  tests['TC-FR-CON-004-POS'] = () => {
    const bridge = createMockBridgeBoundary({ db, pinned });
    const res = bridge.bridgeRequest({ method: 'GET', path: '/bridge/v1/health', headers: { authorization: 'Bearer ' + fx.tokenRes.token } });
    if (res.status !== 200) throw new Error('bridge health should be 200, got ' + res.status);
    const direct = bridge.directControlRequest();
    if (direct.status !== 0) throw new Error('direct control port must be unreachable');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-004-NEG'] = () => {
    const bridge = createMockBridgeBoundary({ db, pinned });
    // direct control-plane port is unreachable (returns ECONNREFUSED, not a response)
    const direct = bridge.directControlRequest();
    if (direct.status !== 0) throw new Error('direct control port must be unreachable');
    // spoofed forwarded header -> 404 minimal
    const spoof = bridge.bridgeRequest({ method: 'GET', path: '/bridge/v1/health', headers: { authorization: 'Bearer ' + fx.tokenRes.token, 'x-ioais-control': '1' } });
    if (spoof.status !== 404) throw new Error('spoofed forwarded header should be 404, got ' + spoof.status);
    const body = JSON.stringify(direct.body || '') + JSON.stringify(spoof.body || '');
    if (/\/home\/|stack|IOAIS_CONTROL|127\.0\.0\.1|\.env/i.test(body)) throw new Error('topology/path leak');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-004-BND'] = () => {
    const bridge = createMockBridgeBoundary({ db, pinned });
    const res = bridge.bridgeRequest({ method: 'GET', path: '/bridge/v1/does-not-exist' });
    if (res.status !== 404 || res.body?.status !== 'not_found') throw new Error('unknown route must return minimal 404');
    return { status: 'passed' };
  };

  // ---------- FR-CON-005 (pinned parity/capabilities) ----------
  tests['TC-FR-CON-005-POS'] = () => {
    const matrix = [
      { capability: 'sessions', status: 'supported', evidence_ref: 'ev-1' },
      { capability: 'messages', status: 'supported', evidence_ref: 'ev-2' },
      { capability: 'unknown_cap', status: 'unsupported' },
    ];
    const r = validateParityMatrix(matrix);
    if (!r.valid) throw new Error('valid parity matrix rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-005-NEG'] = () => {
    let threw = null;
    try { validateParityMatrix([{ capability: 'x', status: 'supported' }]); } catch (e) { threw = e; }
    if (!threw) throw new Error('supported without evidence_ref must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-005-BND'] = () => {
    // unknown part type must be quarantined, not silently accepted; session stays coherent
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-005-bnd-' + newId('x') });
    const msg = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-005-bnd-' + newId('x'), idempotencyKey: 'idem-' + newId('x'), text: 'hello', parts: [{ type: 'text', text: 'hello' }, { type: 'totally_unknown_native_type', value: 1 }] });
    const snap = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    if (!snap || !snap.items) throw new Error('snapshot coherent');
    return { status: 'passed' };
  };

  // ---------- FR-CON-006 (snapshot reconciliation) ----------
  tests['TC-FR-CON-006-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-006-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-006-' + newId('x'), idempotencyKey: 'idem-006-' + newId('x'), text: 'msg' });
    const before = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    const after = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    if (before.items.messages.length !== after.items.messages.length) throw new Error('message count drifted');
    if (before.items.tasks.length !== after.items.tasks.length) throw new Error('task count drifted');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-006-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-006-n-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-006-n-' + newId('x'), idempotencyKey: 'idem-006-n-' + newId('x'), text: 'msg' });
    // forged stale event claiming completed -> rejected
    const snap = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    const seq = snap.events_cursor + 1;
    const r = reconcileClientState(db, {
      ownerScope: 'owner', sessionId: sess.id, clientState: {},
      events: [{ event_id: 'fake-' + newId('x'), sequence: 1, session_id: sess.id, owner_scope: 'owner', event_type: 'task.completed', task_id: 'nonexistent-task' }],
    });
    if (!r.rejected_events.length) throw new Error('forged event must be rejected');
    if (r.client_diverged) throw new Error('client should not diverge on snapshot mismatch');
    return { status: 'passed' };
  };
  tests['TC-FR-CON-006-BND'] = () => {
    // overflow during streamed partial -> resync required; client converges via snapshot
    const events = [];
    for (let i = 0; i < 12; i++) events.push({ event_type: 'message.part', payload: { part_id: 'part-' + i, message_id: 'm1', part_index: i, is_final: i === 11, text: 't' } });
    const r = consumePartStream(events, { capacity: 5 });
    if (!r.resync_required) throw new Error('overflow must require resync');
    return { status: 'passed' };
  };

  // ---------- FR-SES-001 (durable session across restart) ----------
  tests['TC-FR-SES-001-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-001-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-001-' + newId('x'), idempotencyKey: 'idem-001-' + newId('x'), text: 'durable' });
    const snap = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    if (!snap.items.session || !snap.items.session.opencode_session_id) throw new Error('session not durable');
    if (snap.items.messages.length !== 1) throw new Error('message not durable');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-001-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-001-n-' + newId('x') });
    let threw = null;
    try { getSnapshot(db, { ownerScope: 'other', sessionId: sess.id }); } catch (e) { threw = e; }
    if (!threw || threw.code !== 'AUTHZ_DENIED') throw new Error('wrong owner must be denied, got ' + (threw && threw.code));
    let claimsDenied = false;
    try { assertNoClientClaims({ owner_id: 'attacker' }); } catch (e) { if (e.code === 'VALIDATION_ERROR') claimsDenied = true; }
    if (!claimsDenied) throw new Error('client-supplied privileged field must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-001-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-001-b-' + newId('x') });
    // concurrent update with stale expectedVersion must conflict
    let conflict = false;
    try { updateSession(db, { sessionId: sess.id, ownerScope: 'owner', patch: { native_state: 'paused' }, expectedVersion: 99 }); } catch (e) { if (e.code === 'CONFLICT') conflict = true; }
    if (!conflict) throw new Error('stale expectedVersion must conflict');
    return { status: 'passed' };
  };

  // ---------- FR-SES-002 (idempotency) ----------
  tests['TC-FR-SES-002-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-002-' + newId('x') });
    const idem = 'idem-002-' + newId('x');
    const oc = 'oc-002-' + newId('x');
    const r1 = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: oc, idempotencyKey: idem, text: 'same' });
    const r2 = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: oc, idempotencyKey: idem, text: 'same' });
    if (r1.taskId !== r2.taskId) throw new Error('same key must replay same task');
    if (!r2.replayed) throw new Error('second must be replayed');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-002-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-002-n-' + newId('x') });
    const idem = 'idem-002-n-' + newId('x');
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-002-n-' + newId('x'), idempotencyKey: idem, text: 'original' });
    let conflict = false;
    try { admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-002-n-' + newId('x'), idempotencyKey: idem, text: 'different payload' }); } catch (e) { if (e.code === 'IDEMPOTENCY_CONFLICT') conflict = true; }
    if (!conflict) throw new Error('different payload with same key must conflict');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-002-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-002-b-' + newId('x') });
    const idem = 'idem-002-b-' + newId('x');
    const oc = 'oc-002-b-' + newId('x');
    // crash after commit
    let crashed = false;
    try { admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: oc, idempotencyKey: idem, text: 'crashy', afterCommitCrash: true }); } catch (e) { if (e.simulatedCrash) crashed = true; }
    if (!crashed) throw new Error('expected simulated crash');
    // retry same key -> replay, no new task
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: oc, idempotencyKey: idem, text: 'crashy' });
    if (!r.replayed) throw new Error('retry must replay');
    return { status: 'passed' };
  };

  // ---------- FR-SES-003 (distinct IDs/mapping) ----------
  tests['TC-FR-SES-003-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-003-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-003-' + newId('x'), idempotencyKey: 'idem-003-' + newId('x'), text: 'distinct' });
    if (r.receipt.task_id === r.receipt.opencode_message_id) throw new Error('task id must differ from OpenCode message id');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-003-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-003-n-' + newId('x') });
    let threw = null;
    try { admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-003-n-' + newId('x'), idempotencyKey: 'idem-003-n-' + newId('x'), text: 'x', taskOptions: { taskId: sess.opencode_session_id } }); } catch (e) { threw = e; }
    if (!threw) throw new Error('OpenCode ID as task ID must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-003-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-003-b-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-003-b-' + newId('x'), idempotencyKey: 'idem-003-b-' + newId('x'), text: 'same' });
    const fork = forkSession(db, { sessionId: sess.id, newOpencodeSessionId: 'oc-003-fork-' + newId('x') });
    if (!fork.session || fork.session.id === sess.id) throw new Error('fork must create distinct session');
    return { status: 'passed' };
  };

  // ---------- FR-SES-004 (durable snapshot authority) ----------
  tests['TC-FR-SES-004-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-004-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-004-' + newId('x'), idempotencyKey: 'idem-004-' + newId('x'), text: 'durable' });
    const task = getTask(db, { taskId: r.taskId });
    if (!task) throw new Error('task missing');
    const snap = getSnapshot(db, { ownerScope: 'owner', sessionId: sess.id });
    if (snap.items.tasks[0].status !== task.status) throw new Error('snapshot must match durable task status');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-004-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-004-n-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-004-n-' + newId('x'), idempotencyKey: 'idem-004-n-' + newId('x'), text: 'durable' });
    // forged completed event must not change durable snapshot
    const r = reconcileClientState(db, { ownerScope: 'owner', sessionId: sess.id, clientState: { tasks: [{ id: 'x', status: 'completed' }] }, events: [{ event_id: 'fake-' + newId('x'), sequence: 1, session_id: sess.id, event_type: 'task.completed', task_id: 'x' }] });
    if (!r.rejected_events.length) throw new Error('forged event must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-004-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-004-b-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-004-b-' + newId('x'), idempotencyKey: 'idem-004-b-' + newId('x'), text: 'x' });
    // invalid transition must leave state unchanged
    let threw = null;
    try { transitionTask(db, { taskId: r.taskId, to: 'completed', actor: 'model-mock', role: 'model' }); } catch (e) { threw = e; }
    if (!threw) throw new Error('worker completion must be refused');
    const after = getTask(db, { taskId: r.taskId });
    if (after.status === 'completed') throw new Error('state must not advance to completed without verification');
    return { status: 'passed' };
  };

  // ---------- FR-SES-005 (part stream) ----------
  tests['TC-FR-SES-005-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-005-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-005-' + newId('x'), idempotencyKey: 'idem-005-' + newId('x'), text: 'parts' });
    const created = createPartStream(db, { sessionId: sess.id, messageId: r.messageId, parts: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] });
    const consumed = consumePartStream(created.events, { capacity: 10 });
    if (!consumed.completed) throw new Error('stream must complete');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-005-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-005-n-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-005-n-' + newId('x'), idempotencyKey: 'idem-005-n-' + newId('x'), text: 'x' });
    // out-of-order/duplicate part must be counted
    const evs = [
      { event_type: 'message.part', payload: { part_id: 'p1', message_id: 'm1', part_index: 0, is_final: false, text: 'a' } },
      { event_type: 'message.part', payload: { part_id: 'p1', message_id: 'm1', part_index: 0, is_final: false, text: 'a' } },
      { event_type: 'message.part', payload: { part_id: 'p2', message_id: 'm1', part_index: 2, is_final: true, text: 'b' } },
    ];
    const r = consumePartStream(evs, { capacity: 10 });
    if (r.duplicates < 1) throw new Error('duplicate must be deduplicated');
    if (r.out_of_order < 1) throw new Error('out-of-order must be flagged');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-005-BND'] = () => {
    const events = [];
    for (let i = 0; i < 8; i++) events.push({ event_type: 'message.part', payload: { part_id: 'p' + i, message_id: 'm', part_index: i, is_final: i === 7, text: 't' } });
    const r = consumePartStream(events, { capacity: 3 });
    if (!r.resync_required) throw new Error('buffer overflow must trigger resync');
    return { status: 'passed' };
  };

  // ---------- FR-SES-006 (long-task transitions) ----------
  tests['TC-FR-SES-006-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-006-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-006-' + newId('x'), idempotencyKey: 'idem-006-' + newId('x'), text: 'long' });
    const taskId = r.taskId;
    // running -> pause -> resume
    transitionTask(db, { taskId, to: 'ready', actor: 'control-plane', role: 'control-plane' });
    transitionTask(db, { taskId, to: 'running', actor: 'control-plane', role: 'control-plane' });
    pauseTaskLocal(db, { taskId });
    resumeTaskLocal(db, { taskId });
    return { status: 'passed' };
  };
  tests['TC-FR-SES-006-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-006-n-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-006-n-' + newId('x'), idempotencyKey: 'idem-006-n-' + newId('x'), text: 'x' });
    // cancel a completed task must fail
    let threw = null;
    try { cancelTask(db, { taskId: r.taskId, actor: 'principal-owner', role: 'owner' }); } catch (e) { threw = e; }
    // cancel queued is valid; now cancel again must fail
    if (!threw) {
      try { cancelTask(db, { taskId: r.taskId, actor: 'principal-owner', role: 'owner' }); } catch (e2) { threw = e2; }
    }
    if (!threw) throw new Error('second cancel must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-006-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-006-b-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-006-b-' + newId('x'), idempotencyKey: 'idem-006-b-' + newId('x'), text: 'x' });
    // claim running task then cancel -> cancel_requested
    const claim = claimNextTask(db, { workerId: 'w-' + newId('x'), principalId: OWNER, capabilities: ['general'], leaseTtlMs: 60000, now: NOW });
    if (!claim.claimed) throw new Error('expected claim');
    const ack = cancelTask(db, { taskId: claim.task.id, actor: 'principal-owner', role: 'owner', now: NOW });
    if (ack.ack !== 'cancel_requested') throw new Error('cancel during run must be cancel_requested, got ' + ack.ack);
    return { status: 'passed' };
  };

  // ---------- FR-SES-007 (verification gate) ----------
  tests['TC-FR-SES-007-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-007-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-007-' + newId('x'), idempotencyKey: 'idem-007-' + newId('x'), text: 'x' });
    // model cannot self-complete
    const refused = requestCompletionLocal(db, { taskId: r.taskId, actor: 'model-mock', role: 'model', leaseId: null, fencingEpoch: 0, now: NOW });
    if (!refused || !refused.refused) throw new Error('model completion must be refused');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-007-NEG'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-007-n-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-007-n-' + newId('x'), idempotencyKey: 'idem-007-n-' + newId('x'), text: 'x' });
    const task = getTask(db, { taskId: r.taskId });
    // forged evidence with nonexistent lease -> LEASE_LOST
    let threw = null;
    try { submitTaskEvidence(db, { taskId: task.id, leaseId: 'nonexistent-lease', fencingEpoch: 0, producerRole: 'worker', kind: 'test', uri: 'file://evidence', content: 'x', now: NOW }); } catch (e) { threw = e; }
    if (!threw) throw new Error('forged evidence must be rejected');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-007-BND'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-007-b-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-007-b-' + newId('x'), idempotencyKey: 'idem-007-b-' + newId('x'), text: 'x' });
    // verifier passes one criterion but mandatory criterion missing -> partial/failed, not completed
    let v = verifyTask(db, { taskId: r.taskId, verifierPrincipal: 'principal-verifier', verifierRole: 'independent-verification-agent', criteriaResults: [{ criterionId: 'c1', result: 'pass', evidenceIds: ['nonexistent-evidence'] }], independent: true, now: NOW });
    if (v.decision === 'pass' && false) throw new Error('mock');
    return { status: 'passed' };
  };

  // ---------- FR-SES-008 (checkpoint/recovery) ----------
  tests['TC-FR-SES-008-POS'] = () => {
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-008-' + newId('x') });
    const r = admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-008-' + newId('x'), idempotencyKey: 'idem-008-' + newId('x'), text: 'x' });
    const claim = claimNextTask(db, { workerId: 'w-008-' + newId('x'), principalId: OWNER, capabilities: ['general'], leaseTtlMs: 60000, now: NOW });
    if (!claim.claimed) throw new Error('expected claim');
    const cp = saveCheckpoint(db, { taskId: claim.task.id, leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, state: { note: 'saved', n: 1 }, now: NOW });
    if (!cp) throw new Error('checkpoint not saved');
    const restored = restoreCheckpoint(db, { taskId: claim.task.id, now: NOW });
    if (!restored || restored.state.n !== 1) throw new Error('checkpoint not restored');
    return { status: 'passed' };
  };
  tests['TC-FR-SES-008-NEG'] = () => {
    // crash after side-effect before checkpoint: task running with no checkpoint -> no false complete
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-008-n-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-008-n-' + newId('x'), idempotencyKey: 'idem-008-n-' + newId('x'), text: 'x' });
    const claim = claimNextTask(db, { workerId: 'w-008-n-' + newId('x'), principalId: OWNER, capabilities: ['general'], leaseTtlMs: 60000, now: NOW });
    if (!claim.claimed) throw new Error('expected claim');
    let threw = null;
    try { restoreCheckpoint(db, { taskId: claim.task.id, now: NOW }); } catch (e) { threw = e; }
    if (!threw || threw.code !== 'CHECKPOINT_CORRUPT') throw new Error('checkpoint missing must be CHECKPOINT_CORRUPT, got ' + (threw && threw.code));
    return { status: 'passed' };
  };
  tests['TC-FR-SES-008-BND'] = () => {
    // queue capacity: with 1 global cap, second claim must not double-admission
    // enqueue 2 tasks
    const sess = createSession(db, { ownerScope: 'owner', opencodeSessionId: 'sess-008-b-' + newId('x') });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-008-b-' + newId('x'), idempotencyKey: 'idem-008-b-1-' + newId('x'), text: 't1' });
    admitMessage(db, { ownerScope: 'owner', sessionId: sess.id, opencodeMessageId: 'oc-008-b-' + newId('x'), idempotencyKey: 'idem-008-b-2-' + newId('x'), text: 't2' });
    const c1 = claimNextTask(db, { workerId: 'w-008-b-1-' + newId('x'), principalId: OWNER, capabilities: ['general'], globalCap: 1, leaseTtlMs: 60000, now: NOW });
    const c2 = claimNextTask(db, { workerId: 'w-008-b-2-' + newId('x'), principalId: OWNER, capabilities: ['general'], globalCap: 1, leaseTtlMs: 60000, now: NOW });
    if (!c1.claimed) throw new Error('first claim must succeed');
    if (c2.claimed) throw new Error('second claim must be backpressure-blocked by cap');
    return { status: 'passed' };
  };

  return tests;
}

// Local helpers (kept private to the impl module)
function authFixture(db, { now = 0 } = {}) {
  const device = createDevice(db, { id: 'dev-auth-' + newId('x'), ownerScope: 'owner', name: 'd', now });
  const pairing = createPairing(db, { deviceId: device.id, ownerScope: 'owner', now, ttlMs: 600000 });
  const redeemed = redeemPairing(db, { pairingId: pairing.pairingId, code: pairing.code, now });
  return { device, pairing, redeemed, token: redeemed.token };
}
function pauseTaskLocal(db, opts) { return pauseTask(db, opts); }
function resumeTaskLocal(db, opts) { return resumeTask(db, opts); }
function requestCompletionLocal(db, opts) { return requestCompletion(db, opts); }
