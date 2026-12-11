export interface D1RunResult {
  success: boolean;
  meta?: Record<string, unknown>;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1RunResult>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface KVNamespace {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
}

export interface R2ObjectBody {
  body: ReadableStream;
  httpEtag: string;
  writeHttpMetadata(headers: Headers): void;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
}

export interface AssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CloudflareEnv {
  ASSETS?: AssetsFetcher;
  /** Cloudflare Worker Service Binding to `vzaccounts` (accounts.vz.gay) */
  VZACCOUNTS?: AssetsFetcher;
  DB?: D1Database;
  MENFESS_KV?: KVNamespace;
  PORTAL_KV?: KVNamespace;
  ASSETS_BUCKET?: R2Bucket;
  APP_DOMAIN?: string;
  PARENT_PORTAL_DOMAIN?: string;
  /** Canonical VZ Accounts OIDC issuer URL (e.g. https://accounts.vz.gay) */
  VZ_ACCOUNTS_URL?: string;
  /** OIDC public client_id registered in vzaccounts (default: vzmenfess) */
  VZ_CLIENT_ID?: string;
  /** Shared secret for internal Service Binding RPC from vzdashboard (myaccount.vz.gay) */
  INTERNAL_RPC_SECRET?: string;
  /** Optional legacy env fallbacks kept only for seamless transition */
  AUTH0_DOMAIN?: string;
  AUTH0_CLIENT_ID?: string;
  AUTH0_AUDIENCE?: string;
  ACCOUNT_DASHBOARD_URL?: string;
  SPONSOR_DOMAIN?: string;
  SENDER_HASH_SALT?: string;
}

export interface PagesContext {
  request: Request;
  env: CloudflareEnv;
  params: Record<string, string | string[]>;
  next: () => Promise<Response>;
}

export type PagesFunction = (context: PagesContext) => Promise<Response>;
