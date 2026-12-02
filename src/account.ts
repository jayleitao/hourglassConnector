import { HourglassClient, SessionExpiredError, type CookieJar } from "./hourglass.js";
import { fullName } from "./tools.js";
import type { Env } from "./env.js";
import { runnerConfigured } from "./env.js";
import { SessionStore } from "./stores.js";
import { signInWindow } from "./runner.js";

/** A client whose cookie changes get saved, and which tries one silent re-sign-in on expiry. */
export class HourglassAccount {
  readonly store: SessionStore;

  constructor(private readonly env: Env, private readonly userId: string) {
    this.store = new SessionStore(env.DB, userId, env.TOKEN_KEY);
  }

  private signInMessage(): string {
    return `Hourglass isn't signed in for this connector. Ask the user to open ${this.env.PUBLIC_URL} and click "Sign in to Hourglass".`;
  }

  /** Checks a cookie jar against Hourglass and saves it with who it belongs to. */
  async adopt(jar: CookieJar): Promise<{ name: string | null; congregation: string | null }> {
    const c = new HourglassClient(jar);
    const s = await c.startup();
    const who = { name: fullName(s.whoami.user), congregation: s.whoami.congregation?.name ?? null };
    await this.store.save(c.cookies, who);
    return who;
  }

  private async tryRefresh(): Promise<HourglassClient | null> {
    if (!runnerConfigured(this.env)) return null;
    const jar = await signInWindow.refresh(this.env, this.userId).catch(() => null);
    if (!jar) return null;
    try {
      await this.adopt(jar);
      return this.tracked(jar);
    } catch {
      return null;
    }
  }

  private tracked(jar: CookieJar): HourglassClient {
    const store = this.store;
    const account = this;
    let refreshed = false;
    const client = new HourglassClient(jar);
    const request = client.request.bind(client);
    client.request = async function <T>(...args: Parameters<HourglassClient["request"]>): Promise<T> {
      try {
        const out = await request<T>(...args);
        if (client.dirty) {
          client.dirty = false;
          await store.updateCookies(client.cookies);
        }
        return out;
      } catch (e) {
        if (!(e instanceof SessionExpiredError) || refreshed) {
          if (e instanceof SessionExpiredError) await store.mark("expired");
          throw e instanceof SessionExpiredError ? new Error(account.signInMessage()) : e;
        }
        refreshed = true;
        const fresh = await account.tryRefresh();
        if (!fresh) {
          await store.mark("expired");
          throw new Error(account.signInMessage());
        }
        for (const k of Object.keys(client.cookies)) delete client.cookies[k];
        Object.assign(client.cookies, fresh.cookies);
        return request<T>(...args);
      }
    } as HourglassClient["request"];
    return client;
  }

  async client(): Promise<HourglassClient> {
    const jar = await this.store.cookies();
    if (!jar) throw new Error(this.signInMessage());
    return this.tracked(jar);
  }

  /** Daily: one light call keeps a sliding session alive and notices an expired one. */
  async keepAlive(): Promise<"ok" | "expired" | "none"> {
    const jar = await this.store.cookies();
    if (!jar) return "none";
    try {
      await (await this.client()).startup();
      await this.store.mark("ok");
      return "ok";
    } catch {
      return "expired";
    }
  }
}
