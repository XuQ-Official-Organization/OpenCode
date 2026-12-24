# Security incident assignment guards

Security incident assignment is tenant- and workspace-state constrained at the database boundary.

## Assignment requirements

- The assigned subject must be an active member of the owning workspace.
- The owning organization must be active.
- The incident identity remains immutable: its ID, owner, and issue code cannot be reassigned or rewritten after creation.
- Assignment changes are validated by a database trigger, not only by the API or UI.
- If a member is suspended or the organization becomes inactive, later assignment changes fail closed.

## Enforcement and regression coverage

Migration `0038_security_incident_assignment.sql` adds insert/update guards for active membership and organization state. Existing immutable-identity triggers also prevent changing the incident owner or issue code to bypass tenant checks.

The regression suite covers:
- active-member assignment;
- rejected assignment for inactive/missing membership;
- rejected assignment when the organization is inactive;
- reassignment after workspace suspension;
- immutable incident identity and cross-workspace bypass attempts.

No production migration has been applied by this candidate. The migration must be reviewed and separately approved before any staging or production write.
