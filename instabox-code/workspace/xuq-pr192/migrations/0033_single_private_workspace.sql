-- XûQ Central Command Center is a single private workspace.
-- Fail closed if legacy or manually-created organization rows violate the
-- one-workspace product invariant; this migration never deletes or merges data.
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_single_workspace
  ON organizations((1));
