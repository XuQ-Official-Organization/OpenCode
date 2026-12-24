# XûQ Central Command Center — Access Policy Requirements (2026-12-08)

## Owner-confirmed policy direction

The workspace owner clarified the intended access model:

1. **Cloudflare account members:** a person may access the Command Center when they are a current, accepted member of the intended XûQ Cloudflare account. Membership must be checked dynamically against account ID `f21caef01c1871c0b0212b04a58a0cc0`, not the unrelated Elianssotero11 account currently referenced by the production Access policy.
2. **GitHub Organization Owners:** a person may also access when they are a current member of GitHub organization `XuQ-Official-Organization` and GitHub reports their organization role as **Owner**.
3. **Combined rule:** working interpretation is **Cloudflare-current-member OR GitHub-organization-Owner**. The person does not need to satisfy both conditions. This OR interpretation must be confirmed by the owner before any production policy change if there is ambiguity.
4. **Dynamic revocation:** removal from the XûQ Cloudflare account or loss of GitHub Organization Owner role must revoke eligibility at the next successful identity revalidation. Do not rely on a static email allowlist or cached role indefinitely.
5. **Least privilege:** GitHub organization membership alone is insufficient; Members, outside collaborators, and other non-Owner roles must be denied by the GitHub path.
6. **Identity binding:** bind the Cloudflare Access subject to a verified GitHub account identity through a trusted sign-in/linking flow. Do not trust a browser-supplied GitHub username, email, organization role, or owner flag.
7. **Fail closed:** if either provider is unavailable, the identity link is ambiguous, role data is stale, or current membership cannot be proven, deny the GitHub-based access path. Cloudflare eligibility may independently succeed under the OR rule.
8. **Application authorization:** successful edge authentication does not automatically grant access to every user's data. Preserve existing owner-scoped data isolation until the canonical single-workspace identity and sharing model, legacy data mapping, and route-wide authorization are implemented and tested.

## Current production finding

The 2026-12-08 read-only audit found that the production Cloudflare Access allow policy references the Elianssotero11 Cloudflare account ID `a1f8eb2d2aa4d7d575b614b1f23b1236`, rather than the intended XûQ account ID `f21caef01c1871c0b0212b04a58a0cc0`. This is a release-blocking mismatch. No Access policy was changed.

## Required implementation and acceptance

- [ ] Confirm the OR rule with the owner before production mutation.
- [ ] Correct the Cloudflare account-member condition to the intended XûQ account, only after explicit production-settings approval.
- [ ] Implement or verify a trusted GitHub OAuth/App identity link for the signed-in Access subject.
- [ ] Query GitHub's authoritative organization membership endpoint and require `role = owner`; do not infer owner role from repository permissions.
- [ ] Define token scopes/installation permissions minimally; do not expose GitHub tokens to browser code.
- [ ] Define short-lived membership/role cache with bounded TTL and revocation behavior; document outage behavior.
- [ ] Test current XûQ Cloudflare member allowed; removed Cloudflare member denied.
- [ ] Test GitHub Organization Owner allowed; GitHub Member denied; outside collaborator denied; removed org member denied; demoted Owner denied.
- [ ] Test an identity eligible through either path when the other provider is unavailable.
- [ ] Test subject/account linking, account substitution, email mismatch, stale role cache, replay, and session revocation.
- [ ] Verify both edge Access and application APIs; do not treat website admission as tenant-wide data authorization.
- [ ] Complete authenticated Android and desktop acceptance.

## Approval boundary

This document records policy requirements and a design direction only. It does not authorize changing Cloudflare Access policies, GitHub App settings, production Worker settings, secrets, databases, migrations, deployment, or traffic. Obtain separate explicit owner approval for each protected production mutation.
