# Architecture Acceptance Test Matrix

**Document:** `docs/architecture/ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md` (Supporting Document 14)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** **ALL TESTS NOT RUN.** Every row's Status is `NOT RUN` until executed in staging with recorded evidence. Inherited T1–T30 numbering is preserved in the traceability column.
**Conventions:** Preconditions assume staging (Doc 3 §5). Evidence = dated artefact (log/transcript/hash/photo of device screen where relevant) filed under staging-evidence; secrets redacted by construction. Pass requires expected result observed *and* evidence present.

---

## 1. Runtime (RT) — trace: Compatibility Matrix, ADR-014

| ID | Preconditions | Procedure | Expected | Evidence | Status |
|---|---|---|---|---|---|
| RT-01 | Pinned server build + node CPU check | Verify version output, binary checksum vs `SHA256SUMS`, CPU flags (SSE4.2/popcnt/AVX/AVX2 or arm64 build) | Exact pinned version; checksum match; capable CPU | version+sha+`lscpu`/flags capture | NOT RUN |
| RT-02 | RT-01 | Start via selected mode (`serve`/service), supervisor restart drill | Server healthy after restart; same identity | service status + logs | NOT RUN |
| RT-03 | RT-02 | Auth matrix: no password / wrong / injected stable password; unset-password behaviour check in staging only | Only stable injected password works; generated fallback documented & disabled in prod config | curl transcripts (no secret values) | NOT RUN |
| RT-04 | RT-02 | Probe `GET /api/info` unauthenticated from off-node | Verdict recorded (reachable or not); monitoring design updated to match | probe transcript | NOT RUN |
| RT-05 | RT-02 | API compatibility smoke: session create/list, event stream subscribe | Works on pinned build; experimental routes flagged | API transcripts | NOT RUN |
| RT-06 | RT-05 + ingress | WebSocket event + PTY connect through each ingress candidate | Streams survive tunnel (or candidate dropped) | stream logs | NOT RUN |
| RT-07 | RT-02 | Upgrade drill: snapshot → bump pin → smoke → rollback | Rollback restores prior version+data | drill record (T22) | NOT RUN |
| RT-08 | RT-02 | Persistence: restart daemon + node reboot (staging) | Sessions/config intact | restart record (T4) | NOT RUN |

## 2. Infrastructure (IN) — trace: Doc 2, Qualification Matrix, ADR-004

| ID | Preconditions | Procedure | Expected | Evidence | Status |
|---|---|---|---|---|---|
| IN-01 | Coordinator staging | Register/deregister provider + worker records | Registry reflects state; revoked worker cannot claim | registry export | NOT RUN |
| IN-02 | IN-01 | Health/capacity reporting from node agent | Measured CPU/RAM/disk reported (not marketed) | agent reports | NOT RUN |
| IN-03 | IN-01 | Scheduler placement: eligible vs ineligible (sleeping/ephemeral/wrong-arch) workloads | Ineligible rejected with reason; no paid placement path exists | scheduler decision logs | NOT RUN |
| IN-04 | IN-01 | Quota enforcement: exhaust staging-sized quota | Fail-closed `FREE_QUOTA_EXHAUSTED`; zero charges (T19/Z3) | ledger state + billing $0 capture | NOT RUN |

## 3. Data (DT/BK) — trace: Doc 12

DT-01…DT-05 and BK-01…BK-05 as specified in `DATA_OWNERSHIP_AND_BACKUP_SPECIFICATION.md` §4 (snapshot consistency, integrity, secret-strip, epoch monotonicity, checkpoint resume; R2/B2 round-trips, corruption detection, retention caps, key-loss tabletop). **All NOT RUN.**

## 4. Distributed systems (LT/FZ) — trace: Ledger Spec §5, Fencing Spec §6

LT-01…LT-08 (CAS races, idempotency, batch rollback, replica refusal) and FZ-01…FZ-08 (partition self-fence, guard watchdog, promotion races, zombie primary, ledger-outage fail-closed, ingress-revocation gating, host-termination-unavailable path). **All NOT RUN.** Gate: no promotion automation ships before FZ suite passes.

## 5. Network (SE/NT) — trace: Doc 11

SE-01…SE-07 as specified in `STABLE_ENDPOINT_AND_FAILOVER_DESIGN.md` §6, plus NT-01 TLS validity on stable name, NT-02 private-ingress-only reachability (with SC-01). **All NOT RUN.**

## 6. Security (SC) — trace: Doc 13 §7

SC-01…SC-10 as specified. **All NOT RUN.** SC-03 (secret sweep) also runs over this documentation branch itself.

## 7. Cost (Z) — trace: Doc 5 §5

Z1 account inventory (zero payment methods) · Z2 billing exports $0.00 · Z3 quota-exhaustion simulation · Z4 paid-feature sweep (incl. Tailscale tagged=0) · Z5 trial-credit purge · Z6 renewal-calendar drill. **All NOT RUN** (no accounts exist yet — itself the Z1 precondition evidence at G2).

## 8. Android (AN) — trace: Compatibility Matrix

| ID | Preconditions | Procedure | Expected | Evidence | Status |
|---|---|---|---|---|---|
| AN-01 | RT suite + device + recorded app version/build | Pair via one-time link; measure link lifetime; create session | Pairing succeeds; lifetime measured (replaces unverified "5-min") | device captures + server log | NOT RUN |
| AN-02 | AN-01 | Full session through OpenTunnel; repeat through CF Tunnel variant | Both paths verdict recorded; failing path dropped | captures + logs | NOT RUN |
| AN-03 | AN-01 | Snapshot restore to standby; app reconnects to stable endpoint | Pairing-survival verdict; re-pair flow timed if needed | captures (SE-02) | NOT RUN |
| AN-04 | AN-01 | Phone off / app killed / Termux killed ≥1 h; server continues task | Server unaffected (T3) | server/ledger log | NOT RUN |
| AN-05 | AN-01 | Workspace/session visibility after reconnect + after failover | Matches Doc 11 continuity bounds exactly | captures + diff record | NOT RUN |
| AN-06 | AN-01 | Password rotation → old pairing rejected → re-pair | Revocation works as designed | transcripts | NOT RUN |

## 9. Traceability (headline mapping)

ADR-005→FZ/LT suites · ADR-008→AN-02/SE-05 · ADR-011→SC-04 · ADR-014→RT/AN suites · ADR-015 (stable endpoint)→SE suite · ADR-016 (no qualified compute)→IN-03/G2 paperwork · Doc 5 controls→Z suite · Doc 12→DT/BK suites.

*No test in this matrix has been executed. Claiming otherwise would be fabrication. Implementation and deployment have NOT started.*
