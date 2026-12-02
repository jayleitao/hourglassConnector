import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker-provider.js";
import type { Env, GrantProps } from "./env.js";
import { HourglassAccount } from "./account.js";
import { INSTRUCTIONS, registerTools } from "./tools.js";

export const VERSION = "0.1.0";

/** /mcp: the Hourglass tools for the person the OAuth grant belongs to. Stateless, one server per request. */
export const mcpHandler = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext & { props?: GrantProps }): Promise<Response> {
    const userId = ctx.props?.userId;
    if (!userId) return new Response("Unauthorized", { status: 401 });
    const server = new McpServer(
      { name: "hourglass-connector", version: VERSION },
      { jsonSchemaValidator: new CfWorkerJsonSchemaValidator(), instructions: INSTRUCTIONS },
    );
    const account = new HourglassAccount(env, userId);
    registerTools(server, () => account.client());
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      ctx.waitUntil(server.close());
    }
  },
};
