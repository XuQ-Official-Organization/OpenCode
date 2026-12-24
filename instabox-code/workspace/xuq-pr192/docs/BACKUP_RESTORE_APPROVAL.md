# Atomic backup restore approval

Backup restore approval consumption and restore writes are executed in one D1 batch.

## Transaction order

1. Conditionally consume the exact approved action using owner, requester, independent approver, action, target type, target fingerprint, risk, environment, expiry, unused state, and active Owner membership.
2. Insert a restore receipt only when the approval update changed exactly one row.
3. Gate every subsequent data, settings, membership, and audit insert on the existence of that receipt.
4. Read back the receipt after the batch and verify its target fingerprint before reporting success.

D1 batch rollback is relied upon to roll back approval consumption, the receipt, and all restore writes if a later statement fails. A concurrent restore cannot reuse an approval after the first transaction consumes it.

## Failure behavior

- Missing, mismatched, expired, already-consumed, or non-owner approvals fail closed.
- If the conditional consume affects no row, no receipt or restore writes are allowed.
- If any restore statement fails, the batch must roll back as a unit.
- A missing or mismatched post-commit receipt is treated as failure; it is not reported as a successful restore.

## Verification boundary

Automated tests cover statement order, approval predicates, receipt gating, concurrent consumption, and batch rollback behavior. These tests do not constitute a live restore drill. No production restore or database write was performed by this candidate.
