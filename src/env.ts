import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  /** Injected by OAuthProvider for the default handler. */
  OAUTH_PROVIDER: OAuthHelpers;

  /** https://hourglass.jasonleitao.com, or http://localhost:8787 in dev. */
  PUBLIC_URL: string;
  /** Signs the site session cookie (32+ characters). */
  SESSION_SECRET: string;
  /** Base64 key (32 bytes) that encrypts the stored Hourglass session. */
  TOKEN_KEY: string;

  /** Google sign-in to this site (who you are), not to Hourglass. */
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;

  /** The runner on your Mac (behind the tunnel) whose browser window you sign in to Hourglass with; shared with Social Connect. */
  RUNNER_URL?: string;
  RUNNER_SECRET?: string;

  /** Optional comma-separated allowlist of emails that may sign in. */
  ALLOWED_EMAILS?: string;
  /** Local testing only; ignored unless PUBLIC_URL is localhost. */
  DEV_LOGIN_EMAIL?: string;
}

/** Props stored with each MCP grant, available to /mcp as ctx.props. */
export interface GrantProps {
  userId: string;
}

export function isLocal(env: Env): boolean {
  const host = new URL(env.PUBLIC_URL).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function runnerConfigured(env: Env): boolean {
  return !!env.RUNNER_URL?.trim() && !!env.RUNNER_SECRET?.trim();
}
