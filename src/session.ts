import { type Env, isLocal } from "./env.js";
import { randomToken, sha256url, sign, verify } from "./crypto.js";
import { upsertUser } from "./stores.js";

const SESSION_COOKIE = "__Host-hg_session";
const LOGIN_COOKIE = "__Host-hg_login";
const SESSION_DAYS = 30;
const LOGIN_TTL_S = 600;

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

function setCookie(name: string, value: string, maxAgeS: number): string {
  // __Host- cookies must be Secure with Path=/ and no Domain. Browsers accept Secure on http://localhost.
  return `${name}=${encodeURIComponent(value)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}`;
}

/** Returns the signed-in user's id, or null. Cookie format: userId.expiresAtMs.signature */
export async function sessionUser(req: Request, env: Env): Promise<string | null> {
  const raw = cookie(req, SESSION_COOKIE);
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, sig] = parts as [string, string, string];
  if (!(Number(exp) > Date.now())) return null;
  return (await verify(env.SESSION_SECRET, `${userId}.${exp}`, sig)) ? userId : null;
}

export async function sessionCookie(env: Env, userId: string): Promise<string> {
  const exp = String(Date.now() + SESSION_DAYS * 86_400_000);
  const sig = await sign(env.SESSION_SECRET, `${userId}.${exp}`);
  return setCookie(SESSION_COOKIE, `${userId}.${exp}.${sig}`, SESSION_DAYS * 86_400);
}

export function clearSessionCookie(): string {
  return setCookie(SESSION_COOKIE, "", 0);
}

/** Only same-site relative paths; anything else goes home. Stops open redirects through ?next=. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

export function redirect(to: string, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set("Location", to);
  h.set("Cache-Control", "no-store");
  return new Response(null, { status: 302, headers: h });
}

function emailAllowed(env: Env, email: string): boolean {
  const list = (env.ALLOWED_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(email.toLowerCase());
}

/** GET /login: sends the browser to Google to say who they are (openid email only). */
export async function startLogin(req: Request, env: Env): Promise<Response> {
  const next = safeNext(new URL(req.url).searchParams.get("next"));

  // Local testing without Google: only when the whole deployment is on localhost.
  if (env.DEV_LOGIN_EMAIL && isLocal(env)) {
    const id = `dev-${(await sha256url(env.DEV_LOGIN_EMAIL)).slice(0, 16)}`;
    await upsertUser(env.DB, id, env.DEV_LOGIN_EMAIL);
    return redirect(next, { "Set-Cookie": await sessionCookie(env, id) });
  }

  const state = randomToken();
  const verifier = randomToken(32);
  await env.OAUTH_KV.put(`login:${state}`, JSON.stringify({ verifier, next }), { expirationTtl: LOGIN_TTL_S });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${env.PUBLIC_URL}/login/callback`);
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await sha256url(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  // Binds this sign-in to this browser, so a stolen callback URL is useless elsewhere.
  return redirect(url.toString(), { "Set-Cookie": setCookie(LOGIN_COOKIE, state, LOGIN_TTL_S) });
}

export class LoginError extends Error {}

/** GET /login/callback: finishes the Google sign-in and starts a session. */
export async function finishLogin(req: Request, env: Env): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const state = params.get("state") ?? "";
  if (!state || cookie(req, LOGIN_COOKIE) !== state) throw new LoginError("That sign-in didn't start in this browser. Try again.");
  const saved = await env.OAUTH_KV.get<{ verifier: string; next: string }>(`login:${state}`, "json");
  await env.OAUTH_KV.delete(`login:${state}`);
  if (!saved) throw new LoginError("That sign-in link expired. Try again.");
  const code = params.get("code");
  if (!code) throw new LoginError(`Google sign-in was cancelled${params.get("error") ? ` (${params.get("error")})` : ""}.`);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${env.PUBLIC_URL}/login/callback`,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code_verifier: saved.verifier,
    }),
  });
  if (!tokenRes.ok) throw new LoginError(`Google sign-in failed (${tokenRes.status}).`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };
  // Asking Google directly over TLS is as good as verifying the id_token signature.
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
  if (!infoRes.ok) throw new LoginError(`Couldn't read your Google profile (${infoRes.status}).`);
  const info = (await infoRes.json()) as { sub: string; email?: string; email_verified?: boolean };
  if (!info.email || !info.email_verified) throw new LoginError("Your Google account needs a verified email.");
  if (!emailAllowed(env, info.email)) throw new LoginError(`${info.email} isn't on the list of people who can use this yet.`);

  const userId = `g-${info.sub}`;
  await upsertUser(env.DB, userId, info.email);
  const headers = new Headers();
  headers.append("Set-Cookie", await sessionCookie(env, userId));
  headers.append("Set-Cookie", setCookie(LOGIN_COOKIE, "", 0));
  return redirect(safeNext(saved.next), headers);
}
