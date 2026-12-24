# Workspace Route Authorization

## Request boundary

Every `/api/*` request is authenticated by the Worker before it reaches `handleApi`. The Worker resolves the current workspace identity and role, then calls `authorizeWorkspaceRoute(method, path, role)`.

This route policy is a coarse role gate. It does not replace service-level checks for workspace ownership, resource IDs, membership state, or transaction-time actor revalidation.

## Decision order

1. `OPTIONS` is permitted for preflight and does not perform an application mutation.
2. `owner` may access all routes, subject to service-level checks and explicit feature/approval gates.
3. Owner-only routes are denied to every other role.
4. Administrator-only routes are available to `administrator` and `owner`.
5. Read methods (`GET`, `HEAD`) and the two explicit viewer-safe POST operations (import preview and invitation acceptance) are available to all authenticated roles.
6. Other writes are available to `operator` and `administrator` only when the method/path pair is present in the explicit operator mutation allowlist.
7. Every unclassified mutation fails closed with `owner_required`.

## Role boundaries

| Role | Access |
|---|---|
| Owner | All route classes, subject to service-level authorization and approval gates |
| Administrator | Read routes, explicitly allowed operator workflows, and administrator-only membership/admin operations |
| Operator | Read routes and explicitly listed operational workflows |
| Viewer | Read routes and explicitly viewer-safe invitation acceptance/import preview |

Sensitive credentials, GitHub installation administration, provider connections, MCP configuration, AI model/routing configuration, AI Workforce governance, backup restore, workspace bootstrap, and legacy data migration remain owner-only.

Organization membership administration, audit exports, Knowledge index maintenance, and administrative settings remain administrator-only.

## Adding a route

For every new API mutation:

1. Add its exact method/path pattern to the correct owner-only, administrator-only, or operator allowlist.
2. Add a route case to `tests/workspace-route-policy.test.mjs`.
3. Add a negative test for roles that must not perform the operation.
4. Verify that the API handler also enforces resource ownership and actor authorization.
5. For state-changing multi-step operations, revalidate the actor at the database transaction boundary.
6. Run the complete CI, security, and Worker build checks on the exact commit.

Do not rely on the previous behavior where any unclassified mutation was implicitly allowed to operators and administrators.

## Security limitations

- RBAC does not prove that a resource belongs to the current workspace. Service queries must scope by the authenticated workspace identifier.
- A role captured at request start can become stale. Sensitive transactions must revalidate current membership/role in the same transaction or atomic batch as the write.
- External provider actions, paid AI, backup restore, and MCP execution require their own capability, target, approval, and audit controls.
- Passing route-policy tests does not establish authenticated browser or production runtime acceptance.
