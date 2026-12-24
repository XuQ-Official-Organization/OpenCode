import type { NormalizedResource, ProviderAdapter, ProviderConnectionContext } from "./contracts";
import type { ProviderDefinition } from "./contracts";

const API = "https://api.cloudflare.com/client/v4";
const PAGE_SIZE = 50;
const MAX_ACCOUNT_PAGES = 1000;

interface CloudflareEnvelope<T> {
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: T;
  result_info?: { page?: number; per_page?: number; total_pages?: number; count?: number; total_count?: number; cursor?: string };
}
export interface CloudflareAccount {
  id: string;
  name: string;
}
export interface CloudflareVerification {
  tokenId: string;
  accounts: CloudflareAccount[];
}

const safeJson = async <T>(response: Response): Promise<CloudflareEnvelope<T>> => {
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "cloudflare_authorization_failed" : "cloudflare_request_failed");
  const body = await response.json() as CloudflareEnvelope<T>;
  if (body.success !== true || body.result === undefined) {
    const code = body.errors?.[0]?.code;
    throw new Error(code === 10000 ? "cloudflare_authorization_failed" : "cloudflare_response_invalid");
  }
  return body;
};

const request = async <T>(token: string, path: string): Promise<CloudflareEnvelope<T>> => {
  const response = await fetch(API + path, {
    method: "GET",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000)
  });
  return safeJson<T>(response);
};

export async function verifyCloudflareToken(tokenValue: unknown, includeAccounts = true): Promise<CloudflareVerification> {
  const token = typeof tokenValue === "string" ? tokenValue.trim() : "";
  if (token.length < 20 || token.length > 4096 || /\s/.test(token)) {
    throw new Error("cloudflare_token_invalid");
  }
  const verification = await request<{ id: string; status: string }>(token, "/user/tokens/verify");
  if (verification.result?.status !== "active" || !verification.result.id) {
    throw new Error("cloudflare_token_inactive");
  }

  if (!includeAccounts) return { tokenId: verification.result.id.slice(0, 128), accounts: [] };

  const firstPage = await request<CloudflareAccount[]>(token, "/accounts?per_page=" + PAGE_SIZE + "&page=1");
  const totalPages = Number(firstPage.result_info?.total_pages ?? 1);
  if (!Number.isSafeInteger(totalPages) || totalPages < 1 || totalPages > MAX_ACCOUNT_PAGES) {
    throw new Error("cloudflare_account_pagination_invalid");
  }
  const pages = [firstPage];
  for (let page = 2; page <= totalPages; page++) {
    pages.push(await request<CloudflareAccount[]>(token, "/accounts?per_page=" + PAGE_SIZE + "&page=" + page));
  }
  const normalized = pages.flatMap((response) => Array.isArray(response.result) ? response.result : [])
    .filter((account) => typeof account?.id === "string" && typeof account?.name === "string")
    .map((account) => ({ id: account.id.slice(0, 128), name: account.name.slice(0, 120) }));
  return { tokenId: verification.result.id.slice(0, 128), accounts: normalized };
}

export async function discoverCloudflareResources(
  tokenValue: unknown,
  accountId: string,
  resourceType: string,
  cursor: string | null
): Promise<{ resources: NormalizedResource[]; nextCursor: string | null; complete: boolean }> {
  const token = typeof tokenValue === "string" ? tokenValue : "";
  if (!token || !/^[A-Za-z0-9_-]{1,128}$/.test(accountId)) throw new Error("cloudflare_connection_invalid");
  const isR2 = resourceType === "r2_bucket";
  const isKV = resourceType === "kv_namespace";
  if (isR2) {
    if (cursor !== null && (!cursor.startsWith("r2:") || cursor.length > 2050 || /[\u0000-\u001f]/.test(cursor))) {
      throw new Error("cloudflare_cursor_invalid");
    }
  } else if (cursor !== null && !/^\d{1,6}$/.test(cursor)) {
    throw new Error("cloudflare_cursor_invalid");
  }
  const page = cursor === null || isR2 ? 1 : Number(cursor);
  if (!isR2 && (!Number.isSafeInteger(page) || page < 1 || page > 10000)) throw new Error("cloudflare_cursor_invalid");

  let path: string;
  if (resourceType === "worker") path = `/accounts/${encodeURIComponent(accountId)}/workers/scripts?page=${page}&per_page=${PAGE_SIZE}`;
  else if (resourceType === "d1_database") path = `/accounts/${encodeURIComponent(accountId)}/d1/database?page=${page}&per_page=${PAGE_SIZE}`;
  else if (isKV) path = `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces?page=${page}&per_page=${PAGE_SIZE}`;
  else if (isR2) {
    const params = new URLSearchParams();
    params.set("per_page", String(PAGE_SIZE));
    if (cursor) params.set("cursor", cursor.slice(3));
    path = `/accounts/${encodeURIComponent(accountId)}/r2/buckets?${params.toString()}`;
  } else throw new Error("cloudflare_resource_type_unsupported");

  const envelope = await request<unknown>(token, path);
  const r2Result = isR2 && typeof envelope.result === "object" && envelope.result !== null
    ? envelope.result as Record<string, unknown> : null;
  const rows: Array<Record<string, unknown>> = isR2
    ? (Array.isArray(r2Result?.buckets) ? r2Result.buckets as Array<Record<string, unknown>> : [])
    : (Array.isArray(envelope.result) ? envelope.result as Array<Record<string, unknown>> : []);
  const resources: NormalizedResource[] = rows.slice(0, PAGE_SIZE).flatMap((row: Record<string, unknown>): NormalizedResource[] => {
    if (resourceType === "worker") {
      const name = typeof row.id === "string" ? row.id.slice(0, 160) : "";
      if (!name) return [];
      const observabilityEnabled = typeof row.observability === "object"
        && row.observability !== null
        && typeof (row.observability as Record<string, unknown>).enabled === "boolean"
        ? (row.observability as Record<string, unknown>).enabled === true
        : undefined;
      return [{
        providerKey: "cloudflare",
        resourceType: "worker",
        externalResourceId: name,
        displayName: name,
        description: "Cloudflare Worker script",
        canonicalUrl: null,
        environment: "production",
        status: "unknown",
        capabilities: ["read", "inspect"],
        metadata: {
          ...(typeof row.created_on === "string" ? { created_on: row.created_on.slice(0, 40) } : {}),
          ...(typeof row.modified_on === "string" ? { modified_on: row.modified_on.slice(0, 40) } : {}),
          ...(typeof row.usage_model === "string" ? { usage_model: row.usage_model.slice(0, 40) } : {}),
          ...(typeof row.compatibility_date === "string" ? { compatibility_date: row.compatibility_date.slice(0, 20) } : {}),
          ...(Array.isArray(row.compatibility_flags) ? { compatibility_flags: row.compatibility_flags.filter((value): value is string => typeof value === "string").slice(0, 16).map((value) => value.slice(0, 60)).join(",") } : {}),
          ...(Array.isArray(row.handlers) ? { handlers: row.handlers.filter((value): value is string => typeof value === "string").slice(0, 12).map((value) => value.slice(0, 40)).join(",") } : {}),
          ...(typeof row.has_assets === "boolean" ? { has_assets: row.has_assets } : {}),
          ...(typeof row.has_modules === "boolean" ? { has_modules: row.has_modules } : {}),
          ...(typeof row.logpush === "boolean" ? { logpush: row.logpush } : {}),
          ...(typeof row.last_deployed_from === "string" ? { last_deployed_from: row.last_deployed_from.slice(0, 40) } : {}),
          ...(typeof observabilityEnabled === "boolean" ? { observability_enabled: observabilityEnabled } : {})
        }
      }];
    }
    if (isR2) {
      const name = typeof row.name === "string" ? row.name.slice(0, 160) : "";
      if (!name) return [];
      return [{
        providerKey: "cloudflare", resourceType: "r2_bucket", externalResourceId: name,
        displayName: name, description: "Cloudflare R2 object-storage bucket",
        canonicalUrl: null, environment: "production", status: "unknown",
        capabilities: ["read", "inspect"],
        metadata: {
          ...(typeof row.creation_date === "string" ? { creation_date: row.creation_date.slice(0, 40) } : {}),
          ...(typeof row.location === "string" ? { location: row.location.slice(0, 40) } : {}),
          ...(typeof row.storage_class === "string" ? { storage_class: row.storage_class.slice(0, 40) } : {}),
          ...(typeof row.jurisdiction === "string" ? { jurisdiction: row.jurisdiction.slice(0, 40) } : {})
        }
      }];
    }
    if (isKV) {
      const id = typeof row.id === "string" ? row.id.slice(0, 160) : "";
      const title = typeof row.title === "string" ? row.title.slice(0, 160) : "";
      if (!id || !title) return [];
      return [{
        providerKey: "cloudflare", resourceType: "kv_namespace", externalResourceId: id,
        displayName: title, description: "Cloudflare Workers KV namespace",
        canonicalUrl: null, environment: "production", status: "unknown",
        capabilities: ["read", "inspect"],
        metadata: {
          ...(typeof row.supports_url_encoding === "boolean" ? { supports_url_encoding: row.supports_url_encoding } : {})
        }
      }];
    }
    const id = typeof row.uuid === "string" ? row.uuid.slice(0, 160) : "";
    const name = typeof row.name === "string" ? row.name.slice(0, 160) : "";
    if (!id || !name) return [];
    return [{
      providerKey: "cloudflare",
      resourceType: "d1_database",
      externalResourceId: id,
      displayName: name,
      description: "Cloudflare D1 database",
      canonicalUrl: null,
      environment: "production",
      status: "unknown",
      capabilities: ["read", "inspect"],
      metadata: {
        ...(typeof row.version === "string" ? { version: row.version.slice(0, 40) } : {}),
        ...(typeof row.created_at === "string" ? { created_at: row.created_at.slice(0, 40) } : {}),
        ...(typeof row.jurisdiction === "string" ? { jurisdiction: row.jurisdiction.slice(0, 40) } : {}),
        ...(typeof row.num_tables === "number" && Number.isFinite(row.num_tables) ? { num_tables: row.num_tables } : {}),
        ...(typeof row.file_size === "number" && Number.isFinite(row.file_size) ? { file_size: row.file_size } : {})
      }
    }];
  });
  if (isR2) {
    const next = typeof envelope.result_info?.cursor === "string" && envelope.result_info.cursor.length <= 2048
      ? envelope.result_info.cursor : null;
    return { resources, nextCursor: next ? "r2:" + next : null, complete: !next };
  }
  const totalPages = Number(envelope.result_info?.total_pages ?? page);
  const hasMore = Number.isFinite(totalPages) && totalPages > page;
  return { resources, nextCursor: hasMore ? String(page + 1) : null, complete: !hasMore };
}


export function createCloudflareAdapter(
  resolveToken: (context: ProviderConnectionContext) => Promise<string | null>,
  definition: ProviderDefinition
): ProviderAdapter {
  if (definition.key !== "cloudflare") throw new Error("Cloudflare provider definition is invalid.");
  return {
    definition,
    async checkHealth(context) {
      const checkedAt = new Date().toISOString();
      try {
        const token = await resolveToken(context);
        if (!token) return { status: "needs_reauthorization", checkedAt, messageCode: "credential_unavailable" };
        await verifyCloudflareToken(token, false);
        return { status: "connected", checkedAt };
      } catch {
        return { status: "needs_reauthorization", checkedAt, messageCode: "provider_verification_failed" };
      }
    },
    async discoverResources(context, resourceType, cursor) {
      const token = await resolveToken(context);
      if (!token) throw new Error("cloudflare_credential_unavailable");
      const page = await discoverCloudflareResources(token, context.externalAccountId, resourceType, cursor);
      return { resources: page.resources, nextCursor: page.nextCursor, complete: page.complete };
    }
  };
}
