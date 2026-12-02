/**
 * The sign-in window: a real browser on the runner on your Mac, behind the tunnel (the same one Social Connect
 * uses, endpoint /v1/site). The person signs in to Hourglass there themselves, with Apple, Google,
 * a passkey or a password; the runner only shows them the page and passes on their clicks and keys.
 * Once Hourglass says who is signed in, this site takes a copy of the session cookies.
 */
import type { CookieJar } from "./hourglass.js";
import { type Env, runnerConfigured } from "./env.js";

export class RunnerError extends Error {}

export interface Frame {
  /** desktop/checking: an ordinary Chrome window on the Mac is open / being checked after "I've signed in". */
  state: "open" | "connected" | "closed" | "desktop" | "checking";
  desktop?: boolean;
  image?: string;
  host?: string;
  who?: string;
  message?: string;
  width?: number;
  height?: number;
}

export type WindowInput =
  | { type: "click"; x: number; y: number }
  | { type: "text"; text: string }
  | { type: "key"; key: string }
  | { type: "scroll"; dy: number }
  | { type: "back" }
  | { type: "home" }
  | { type: "done" };

async function call<T>(env: Env, user: string, op: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!runnerConfigured(env)) throw new RunnerError("The sign-in window isn't set up on this site (RUNNER_URL / RUNNER_SECRET).");
  let res: Response;
  try {
    res = await fetch(`${env.RUNNER_URL!.replace(/\/+$/, "")}/v1/site`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RUNNER_SECRET}` },
      body: JSON.stringify({ user, site: "hourglass", op, args }),
    });
  } catch {
    throw new RunnerError("The sign-in window's server isn't reachable right now. Try again in a minute.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 400 && data.error) throw new RunnerError(data.error);
    console.error("runner call failed", op, res.status);
    throw new RunnerError("The sign-in window's server had a problem. Try again in a minute.");
  }
  return data as T;
}

export const signInWindow = {
  open: (env: Env, user: string) => call<Frame>(env, user, "open"),
  frame: (env: Env, user: string) => call<Frame>(env, user, "frame"),
  input: (env: Env, user: string, input: WindowInput) => call<Frame>(env, user, "input", input as unknown as Record<string, unknown>),
  close: (env: Env, user: string) => call<{ ok: true }>(env, user, "close"),
  /** The window's Hourglass cookies, once it's signed in. Null when it isn't. */
  cookies: async (env: Env, user: string) => (await call<{ cookies: CookieJar | null }>(env, user, "cookies")).cookies,
  /**
   * Opens the saved browser profile without anyone watching and returns fresh cookies if Hourglass
   * still considers it signed in (Apple and Google often re-sign in silently). Null otherwise.
   */
  refresh: async (env: Env, user: string) => (await call<{ cookies: CookieJar | null }>(env, user, "refresh")).cookies,
  forget: (env: Env, user: string) => call<{ ok: true }>(env, user, "forget"),
};
