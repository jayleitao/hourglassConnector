import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { env } from "cloudflare:workers";
import type { Env } from "./env.js";
import { defaultHandler } from "./app.js";
import { mcpHandler } from "./mcp.js";
import { HourglassAccount } from "./account.js";
import { allSessionUsers } from "./stores.js";

/**
 * hourglass-connector: one Worker that is both the OAuth authorization server for MCP clients and
 * the MCP resource at /mcp. The site, sign-in and consent pages are in app.ts.
 */
const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: mcpHandler as never,
  defaultHandler: defaultHandler as never,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/token",
  clientRegistrationEndpoint: "/register",
  scopesSupported: ["hourglass"],
  resourceMetadata: {
    resource: `${(env as unknown as Env).PUBLIC_URL}/mcp`,
    authorization_servers: [(env as unknown as Env).PUBLIC_URL],
  },
  clientIdMetadataDocumentEnabled: true,
  accessTokenTTL: 3600,
  refreshTokenTTL: 30 * 86_400,
});

export default {
  fetch: (req: Request, e: Env, ctx: ExecutionContext) => provider.fetch(req, e, ctx),
  /** Daily: touch each saved Hourglass session so a sliding session doesn't lapse between uses. */
  async scheduled(_event: ScheduledController, e: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        for (const userId of await allSessionUsers(e.DB)) {
          const result = await new HourglassAccount(e, userId).keepAlive().catch(() => "expired");
          console.log("keep-alive", userId, result);
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
