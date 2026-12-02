import { AuthorizationError } from "@cloudflare/workers-oauth-provider";
import { type Env, runnerConfigured } from "./env.js";
import { LoginError, clearSessionCookie, finishLogin, redirect, safeNext, sessionUser, startLogin } from "./session.js";
import { deleteUserData, getUser } from "./stores.js";
import { HourglassAccount } from "./account.js";
import { HourglassError, SessionExpiredError } from "./hourglass.js";
import { RunnerError, signInWindow, type Frame, type WindowInput } from "./runner.js";
import { PAGE_CSP, consentPage, dashboardPage, escapeHtml, landingPage, simplePage } from "./page.js";

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function html(body: string, status = 200, extra: HeadersInit = {}): Response {
  const h = new Headers(extra);
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Cache-Control", "no-store");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  if (!h.has("Content-Security-Policy")) h.set("Content-Security-Policy", PAGE_CSP);
  if (!h.has("X-Frame-Options")) h.set("X-Frame-Options", "DENY");
  return new Response(body, { status, headers: h });
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

function errorPage(message: string, status = 400): Response {
  return html(simplePage("Something went wrong", `<h1>Something went wrong</h1><p>${escapeHtml(message)}</p><p><a class="btn" href="/">Back</a></p>`), status);
}

async function currentUser(req: Request, env: Env): Promise<{ id: string; email: string } | null> {
  const id = await sessionUser(req, env);
  return id ? getUser(env.DB, id) : null;
}

function sameOrigin(req: Request, env: Env): boolean {
  const origin = req.headers.get("origin");
  return !!origin && origin === new URL(env.PUBLIC_URL).origin;
}

async function revokeAllGrants(env: Env, userId: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.OAUTH_PROVIDER.listUserGrants(userId, cursor ? { cursor } : undefined);
    for (const g of page.items) await env.OAUTH_PROVIDER.revokeGrant(g.id, userId);
    cursor = page.cursor;
  } while (cursor);
}

const INPUT_KEYS = new Set(["Enter", "Tab", "Backspace", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Shift+Tab"]);

function parseInput(body: unknown): WindowInput {
  const b = (body ?? {}) as Record<string, unknown>;
  switch (b.type) {
    case "click":
      if (typeof b.x === "number" && typeof b.y === "number") return { type: "click", x: b.x, y: b.y };
      break;
    case "text":
      if (typeof b.text === "string" && b.text.length > 0 && b.text.length <= 500) return { type: "text", text: b.text };
      break;
    case "key":
      if (typeof b.key === "string" && INPUT_KEYS.has(b.key)) return { type: "key", key: b.key };
      break;
    case "scroll":
      if (typeof b.dy === "number") return { type: "scroll", dy: Math.max(-2000, Math.min(2000, b.dy)) };
      break;
    case "back":
    case "home":
    case "done":
      return { type: b.type };
  }
  throw new HttpError(400, "Bad input.");
}

/** When the window reports a signed-in Hourglass, copy the session here once. */
async function afterFrame(env: Env, userId: string, frame: Frame): Promise<Frame & { saved?: { name: string | null; congregation: string | null } }> {
  if (frame.state !== "connected") return frame;
  const jar = await signInWindow.cookies(env, userId);
  if (!jar) return frame;
  let who: { name: string | null; congregation: string | null };
  try {
    who = await new HourglassAccount(env, userId).adopt(jar);
  } catch (e) {
    console.error("adopt failed", e instanceof Error ? `${e.name}: ${e.message}` : e);
    const why =
      e instanceof SessionExpiredError
        ? "Hourglass didn't accept the copied sign-in (it answered 401)."
        : e instanceof HourglassError
          ? e.message
          : `Saving the sign-in failed: ${e instanceof Error ? e.message : String(e)}`;
    throw new HttpError(502, `Signed in, but this connector couldn't use the session. ${why}`);
  }
  await signInWindow.close(env, userId).catch(() => undefined);
  return { ...frame, state: "closed", saved: who };
}

async function api(req: Request, env: Env, path: string): Promise<Response> {
  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, "Sign in again.");
  if (req.method !== "GET" && !sameOrigin(req, env)) throw new HttpError(403, "Cross-site request refused.");
  const account = new HourglassAccount(env, user.id);

  if (path === "/api/status" && req.method === "GET") {
    return json(200, {
      email: user.email,
      hourglass: await account.store.info(),
      canSignIn: runnerConfigured(env),
      connectorUrl: `${env.PUBLIC_URL}/mcp`,
    });
  }
  if (path === "/api/check" && req.method === "POST") {
    return json(200, { result: await account.keepAlive(), hourglass: await account.store.info() });
  }
  if (path === "/api/window/open" && req.method === "POST") return json(200, await afterFrame(env, user.id, await signInWindow.open(env, user.id)));
  if (path === "/api/window/frame" && req.method === "GET") return json(200, await afterFrame(env, user.id, await signInWindow.frame(env, user.id)));
  if (path === "/api/window/input" && req.method === "POST") {
    return json(200, await afterFrame(env, user.id, await signInWindow.input(env, user.id, parseInput(await req.json().catch(() => null)))));
  }
  if (path === "/api/window/close" && req.method === "POST") return json(200, await signInWindow.close(env, user.id));
  if (path === "/api/forget" && req.method === "POST") {
    await account.store.delete();
    if (runnerConfigured(env)) await signInWindow.forget(env, user.id).catch(() => undefined);
    return json(200, { ok: true });
  }
  if (path === "/api/delete-everything" && req.method === "POST") {
    if (runnerConfigured(env)) await signInWindow.forget(env, user.id).catch(() => undefined);
    await revokeAllGrants(env, user.id);
    await deleteUserData(env.DB, user.id);
    return json(200, { ok: true });
  }
  throw new HttpError(404, "Not found");
}

/** /authorize: Claude (or another MCP client) asks to use this person's Hourglass. */
async function authorize(req: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const user = await currentUser(req, env);
  try {
    if (req.method === "GET") {
      if (!user) {
        const url = new URL(req.url);
        return redirect(`/login?next=${encodeURIComponent(safeNext(url.pathname + url.search))}`);
      }
      const authRequest = await oauth.parseAuthRequest(req);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return html(consentPage(details, consent.handle), 200, consent.headers);
    }
    if (req.method === "POST") {
      if (!user) throw new HttpError(401, "Sign in again, then retry from Claude.");
      const form = await req.formData();
      const handle = String(form.get("handle") ?? "");
      if (form.get("action") !== "allow") {
        const denied = await oauth.denyConsent(req, handle);
        denied.headers.set("Location", denied.redirectTo);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(req, handle);
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: user.id,
        metadata: { email: user.email },
        scope: approved.request.scope,
        props: { userId: user.id },
      });
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    throw new HttpError(405, "Method not allowed");
  } catch (e) {
    if (e instanceof AuthorizationError) {
      if (e.redirectTo) return redirect(e.redirectTo);
      return errorPage(e.description || e.message);
    }
    throw e;
  }
}

export const defaultHandler = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    try {
      if (path === "/" && req.method === "GET") {
        const user = await currentUser(req, env);
        if (!user) {
          const res = html(landingPage());
          if (await sessionUser(req, env)) res.headers.append("Set-Cookie", clearSessionCookie());
          return res;
        }
        return html(dashboardPage());
      }
      if (path === "/login" && req.method === "GET") return await startLogin(req, env);
      if (path === "/login/callback" && req.method === "GET") return await finishLogin(req, env);
      if (path === "/logout" && req.method === "GET") return redirect("/", { "Set-Cookie": clearSessionCookie() });
      if (path === "/authorize") return await authorize(req, env);
      if (path.startsWith("/api/")) return await api(req, env, path);
      throw new HttpError(404, "Not found");
    } catch (e) {
      if (e instanceof LoginError) return errorPage(e.message);
      const status = e instanceof HttpError ? e.status : e instanceof RunnerError ? 400 : 500;
      const message =
        e instanceof HttpError ? e.message : status >= 500 ? "Something went wrong on our side. Try again in a moment." : (e as Error).message;
      if (status >= 500) console.error("request failed", path, e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ""}` : e);
      if (path.startsWith("/api/")) return json(status, { error: message });
      return errorPage(message, status);
    }
  },
};
