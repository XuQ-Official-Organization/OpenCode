export interface Env {
  DB: D1Database;
  APP_NAME?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Cloudflare account ID used for live Access-account membership verification. */
  CLOUDFLARE_ACCOUNT_ID?: string;
  /** Least-privilege Account Settings Read token; store only as a Worker secret. */
  CLOUDFLARE_MEMBERSHIP_API_TOKEN?: string;
  /** Base64url-encoded 32-byte AES-256 key stored only as a Worker secret. */
  PROVIDER_CREDENTIAL_ENCRYPTION_KEY?: string;
  /** Optional versioned keyring for controlled credential-key rotation. V1 falls back to the legacy binding. */
  PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V1?: string;
  PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V2?: string;
  /** Active credential key version ("1" or "2"); defaults to "1". */
  PROVIDER_CREDENTIAL_ENCRYPTION_KEY_VERSION?: string;
  /** GitHub OAuth App credentials; keep both bindings as Worker secrets. */
  GITHUB_OAUTH_CLIENT_ID?: string;
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  /** GitHub App credentials; configure only as Worker secrets after owner approval. */
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  /** GitHub App slug used to construct the owner-authorized installation URL. */
  GITHUB_APP_SLUG?: string;
  /** Default-off gate for owner-approved portable backup restore execution. */
  BACKUP_V2_RESTORE_ENABLED?: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  notes: string;
  icon: string;
  color: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  kind: 'business' | 'project' | 'system';
  parent_id: string | null;
  status: 'active' | 'paused' | 'archived';
  shortcuts?: Shortcut[];
}

export interface Shortcut {
  id: string;
  project_id: string;
  title: string;
  url: string;
  category: string;
  description: string;
  environment: 'production' | 'staging' | 'development' | 'administration' | 'documentation' | 'other';
  provider: string;
  favorite: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type WorkspaceRole = "owner" | "administrator" | "operator" | "viewer";

export interface AccessIdentity {
  sub: string;
  email?: string;
  name?: string;
}
