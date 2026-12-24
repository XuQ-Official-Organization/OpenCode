import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Organization UI exposes member administration and audit panels with the canonical tenant ID", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8")
  ]);
  for (const id of [
    "organization-id",
    "organization-context-select",
    "load-organization-context",
    "organization-context-notice",
    "load-organization-members",
    "organization-tenant-members",
    "organization-audit-events"
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /id="organization-id"[^>]*readonly/);
  assert.match(html, /for="organization-context-select"/);
  assert.match(app, /const loadOrganizationMembers = async/);
  assert.match(app, /const loadOrganizationTenantContext = async/);
  assert.match(app, /const activateOrganizationContext = async/);
  assert.match(app, /\/api\/organization-memberships/);
  assert.match(app, /\/api\/organization-context\?organization_id=/);
  assert.match(app, /Choose one of your /);
  assert.match(app, /organization-context-select.*addEventListener\("change"/s);
  assert.match(app, /\/api\/organizations\/.*\/members/);
  assert.match(app, /\/api\/organizations\/.*\/audit-events/);
  assert.match(app, /data-save-organization-member/);
  assert.match(app, /method: "PATCH"/);
  assert.match(app, /subject_id: row\.dataset\.organizationMember/);
  assert.match(app, /escapeHtml\(subject\)/);
  assert.match(app, /server enforces organization roles and last-owner protection/);
  assert.match(app, /window\.confirm\("Revoke this organization membership/);
  assert.match(app, /await loadOrganizationMembers\(\)/);
});

test("Organization browser JavaScript and deployed Worker text asset stay byte-identical", async () => {
  const [app, workerAsset] = await Promise.all([
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8")
  ]);
  assert.equal(workerAsset, app);
});


test("Organization member controls remain responsive and Worker CSS stays synchronized", async () => {
  const [styles, workerStyles] = await Promise.all([
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.equal(workerStyles, styles);
  assert.match(styles, /\.organization-member-controls/);
  assert.match(styles, /@media\(max-width:640px\).*organization-member-controls/s);
});


test("Organization member and invitation empty states guide users to the organization selector instead of a read-only ID field", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8")
  ]);
  assert.match(html, /Load your organizations above, select an active organization, then load members and audit events/);
  assert.match(html, /Select an active organization above to load invitations/);
  assert.match(html, /id="organization-id"[^>]*readonly/);
  assert.match(app, /Load your organizations above and select an active organization before loading members/);
  assert.match(app, /Select an active organization above before loading invitations/);
  assert.doesNotMatch(html + app, /Enter (?:the )?(?:owner-provisioned|canonical) organization ID/);
});


test("Organization overview clearly distinguishes the legacy read-only summary from canonical tenant management", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /LEGACY MEMBERSHIP SUMMARY/);
  assert.match(app, /read-only legacy owner-scoped summary/);
  assert.match(app, /Use the active organization selector above to manage canonical tenant members, roles, invitations and audit history/);
  assert.doesNotMatch(app, /Invitation APIs remain unavailable until the canonical organization and owner membership are provisioned/);
  assert.doesNotMatch(app, /This is not yet a shared multi-member organization/);
});
