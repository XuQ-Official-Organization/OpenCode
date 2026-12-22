-- Module 8: Add columns for shared-provider/infrastructure detection.
ALTER TABLE ioais_independence_domains ADD COLUMN provider_id TEXT;
ALTER TABLE ioais_independence_domains ADD COLUMN upstream_vendor TEXT;
ALTER TABLE ioais_independence_domains ADD COLUMN infra_region TEXT;
ALTER TABLE ioais_independence_domains ADD COLUMN parent_org TEXT;
