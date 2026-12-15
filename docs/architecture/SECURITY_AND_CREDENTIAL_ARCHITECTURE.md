# Security and Credential Architecture

**Document:** `docs/architecture/SECURITY_AND_CREDENTIAL_ARCHITECTURE.md` (Supporting Document 13)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** Design completed · Tests specified, NOT RUN (suite SC-*)
**Non-negotiables:** no unrestricted credentials on workers · no secrets in logs/docs · no public OpenCode port without validated design (this design provides none — ingress+auth only) · no external execution/GitHub writes without authorization **and** recorded approval for sensitive operations.

---

## 1. Security boundaries

```mermaid
flowchart TB
  subgraph B1["Android client (untrusted network side)"]
    APP["Official App<br/>pairing + password"]
  end
  subgraph B2["Ingress (semi-trusted relay)"]
    RELAY["OpenTunnel blind relay / CF Tunnel<br/>sees ciphertext or edge TLS; holds no node credentials"]
  end
  subgraph B3["Server node (trusted iff guard healthy)"]
    GUARD["Fencing guard<br/>epoch check · traffic gate"]
    SVC["OpenCode daemon<br/>loopback bind only"]
    AGENT["Node agent<br/>health · snapshot · revoke-aware"]
  end
  subgraph B4["Control plane (trusted)"]
    COORD["Coordinator/scheduler"]
    BROKER["Credential broker<br/>GitHub App key lives HERE only"]
    LEDGER[("Ledger<br/>metadata only")]
  end
  subgraph B5["Workers (least-trusted compute)"]
    WRK["Worker<br/>short-lived scoped token · isolated worktree"]
  end
  subgraph B6["Storage (untrusted for plaintext)"]
    OBJ[("R2/B2<br/>ciphertext only")]
  end
  APP --> RELAY --> GUARD --> SVC
  GUARD --> COORD
  AGENT --> COORD
  COORD --> LEDGER & BROKER
  BROKER -->|"minutes-TTL repo-scoped token"| WRK
  WRK --> COORD
  SVC -->|"encrypted snapshots"| OBJ
  WRK -->|"encrypted checkpoints"| OBJ
```

Boundary rules: B1↔B2 crosses the public internet (TLS + pairing + password); B2 must learn no credentials (blind TLS) and grants nothing by route possession; B3's daemon is reachable *only* through the guard and node-local binds; B4↔B5 crosses the private mesh with per-node revocable enrolment; B6 stores ciphertext whose keys never enter B6.

## 2. Authentication & authorization

- **Server auth:** Basic auth (`opencode` / injected `OPENCODE_PASSWORD`) on every API route; pairing one-time links bootstrap the app (Compatibility Matrix). Stable-injected password is mandatory (generated-per-start fallback is a staging-verified behaviour to disable, RT-03).
- **Node auth:** per-node enrolment credential (mesh identity + coordinator API key), revocable independently (revocation ⇒ guard fences node, broker stops minting, mesh drops node).
- **Worker authz:** tasks carry repo owner/name + branch + base commit; authorization re-checked at claim; approval table gates sensitive operations (Ledger Spec Op-7).
- **TLS:** app-facing TLS per ingress design (Doc 11 §2); node-local daemon plaintext stays on loopback behind the guard. Certificate/private-key material for tunnel termination lives on the node only.

## 3. Credential broker (normative)

Holds GitHub App private key(s) centrally in the secret store (never on workers/nodes beyond the broker's own host). Mints **installation tokens scoped to one installation + one repository + short TTL** per task; multiple installations (personal + org) supported by selecting the App installation matching `repo_owner`. Logs: token *metadata* only (installation id, repo, scopes, expiry, task id, requesting worker) into `audit_log.detail_json` under an allowlist. Negative rule: any code path logging a token value, App key, server password, or backup key is a release-blocking defect (SC-03 audit).

## 4. Worker isolation & egress

One worktree + one checkout per task; worker identity/disk namespace per node; no broker key, no other tasks' data, no mesh-admin rights. Egress: allowlist by default (GitHub API/git, ledger/broker endpoints, object storage for checkpoints, package registries only if a task class requires them — recorded per task); deny-by-default elsewhere. Workers never receive the server password (they talk to the coordinator, not the daemon's app API) — see Doc 1 §6 flow: tasks originate from the app/server side, execution is ledger-mediated.

## 5. Secret storage, rotation, revocation, access recovery

- **Storage:** values live in the deployment secret store (platform/KMS-class where free, else OS keyring/file perms on the trusted node — decision recorded at G1 with the node). Repo/docs/logs: names only.
- **Rotation:** server password (breaks pairings — user-present), App key (broker restarts, zero worker impact), mesh enrolment (re-enrol), backup key (new snapshots new key; old key retained until old snapshots expire — key-loss = data-loss, BK-05). Every rotation is an audited event executed from a runbook, never improvised.
- **Revocation:** single-action per credential class (node revoke, token stop-minting + TTL lapse, pairing invalidation via password rotation). Revoked-node drill = SC-05.
- **Access recovery:** if the user loses the server password: guard/mesh path (not the app API) resets the daemon secret from the secret store; app re-pairs. If the backup key is lost: snapshots are unrecoverable **by design** (acknowledged risk; custody = user-held copy + secret store copy, never co-located with ciphertext).
- **Supply chain:** pinned versions + `SHA256SUMS` verification for OpenCode/OpenTunnel binaries; container images (if used) pinned by digest; dependency changes only via reviewed PRs; CPU-feature check (AVX class) at node enrolment prevents SIGILL-class surprises and wrong-arch builds.

## 6. Audit & redaction

Append-only `audit_log` (Ledger Spec): approvals, token mints (metadata), lease/fencing/promotion events, backup/restore outcomes, auth failures, fencing rejections, revocations. Redaction is by construction (allowlisted fields) plus a pre-commit/CI secret-pattern scan over this repo and staging evidence. Heap dumps / debug bundles are treated as secret-bearing (official troubleshooting warns they "can contain prompts, file contents, and credentials") — handled as incident artefacts, never shipped to issues.

## 7. Acceptance tests (specified, NOT RUN)

SC-01 External unauthenticated scan: only ingress reachable; :4096 unreachable. SC-02 Wrong-password / expired-pairing-link rejection. SC-03 Log/evidence secret sweep (zero values). SC-04 Worker token-scope violation attempts (other repo/branch/expired) all rejected. SC-05 Node revocation propagation ≤ one heartbeat cycle. SC-06 Egress deny-by-default probe from worker. SC-07 Approval-bypass attempt (sensitive op without APPROVED row) rejected+audited. SC-08 Supply-chain: tampered checksum aborts install. SC-09 Guard-bypass attempt on fenced node (direct loopback path) fails. SC-10 Rotation drills: password (re-pair), App key (zero worker breakage), backup key (old snapshots still restorable).

*Implementation and deployment have NOT started.*
