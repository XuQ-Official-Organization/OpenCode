# Recovery and Backup (Modules 20, 22)

Hash-chain: SHA-256 over canonical JSON (sorted keys, UTF-8, defined fields);
compaction finalizes batches into signed checkpoints, head hash chained
forward. Signing: Ed25519 (`node:crypto`); private key file mode 0600 outside
DB backups, optional passphrase; rotation = new verify-capable key + signed
rotation event; loss ⇒ chain still hash-verifiable, authenticity downgrades
explicitly, Owner-attested re-anchor checkpoint. Guarantees: continuity ✓,
tamper-evidence ✓, authenticity only with valid signature+known key,
external anchoring ✘ (local profile), absolute immutability ✘ (not claimed).

Backup generations carry ledger watermark; restore = quarantine → replay
deletions → verify chains/absence → serve. Ledger unavailable ⇒ restricted
read-only. Process-kill recovery via lease sweeper + `recover()`; old leases
never silently revived. Phase 2 core, Phase 3 device drills.
