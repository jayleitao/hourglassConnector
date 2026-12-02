import { open, seal } from "./crypto.js";
import type { CookieJar } from "./hourglass.js";

export interface SessionInfo {
  name: string | null;
  congregation: string | null;
  status: "ok" | "expired";
  checkedAt: number;
  updatedAt: number;
}

/** One person's Hourglass session in D1. The cookies are encrypted; the name and status are not. */
export class SessionStore {
  constructor(private readonly db: D1Database, private readonly userId: string, private readonly key: string) {}

  private aad(): string {
    return `hourglass/${this.userId}`;
  }

  async info(): Promise<SessionInfo | null> {
    const row = await this.db
      .prepare("SELECT hourglass_name, congregation, status, checked_at, updated_at FROM hourglass_sessions WHERE user_id = ?")
      .bind(this.userId)
      .first<{ hourglass_name: string | null; congregation: string | null; status: "ok" | "expired"; checked_at: number; updated_at: number }>();
    if (!row) return null;
    return { name: row.hourglass_name, congregation: row.congregation, status: row.status, checkedAt: row.checked_at, updatedAt: row.updated_at };
  }

  async cookies(): Promise<CookieJar | null> {
    const row = await this.db.prepare("SELECT iv, ciphertext FROM hourglass_sessions WHERE user_id = ?").bind(this.userId).first<{ iv: string; ciphertext: string }>();
    if (!row) return null;
    return JSON.parse(await open(this.key, row, this.aad())) as CookieJar;
  }

  async save(jar: CookieJar, who: { name: string | null; congregation: string | null }): Promise<void> {
    const sealed = await seal(this.key, JSON.stringify(jar), this.aad());
    const now = Date.now();
    await this.db
      .prepare(
        `INSERT INTO hourglass_sessions (user_id, iv, ciphertext, hourglass_name, congregation, status, checked_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ok', ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET iv = excluded.iv, ciphertext = excluded.ciphertext, hourglass_name = excluded.hourglass_name,
           congregation = excluded.congregation, status = 'ok', checked_at = excluded.checked_at, updated_at = excluded.updated_at`,
      )
      .bind(this.userId, sealed.iv, sealed.ciphertext, who.name, who.congregation, now, now)
      .run();
  }

  /** Keeps the name; only the cookies change (the server refreshed them). */
  async updateCookies(jar: CookieJar): Promise<void> {
    const sealed = await seal(this.key, JSON.stringify(jar), this.aad());
    const now = Date.now();
    await this.db
      .prepare("UPDATE hourglass_sessions SET iv = ?, ciphertext = ?, status = 'ok', checked_at = ?, updated_at = ? WHERE user_id = ?")
      .bind(sealed.iv, sealed.ciphertext, now, now, this.userId)
      .run();
  }

  async mark(status: "ok" | "expired"): Promise<void> {
    await this.db.prepare("UPDATE hourglass_sessions SET status = ?, checked_at = ? WHERE user_id = ?").bind(status, Date.now(), this.userId).run();
  }

  async delete(): Promise<void> {
    await this.db.prepare("DELETE FROM hourglass_sessions WHERE user_id = ?").bind(this.userId).run();
  }
}

export async function upsertUser(db: D1Database, id: string, email: string): Promise<void> {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO users (id, email, created_at, last_login_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET email = excluded.email, last_login_at = excluded.last_login_at`,
    )
    .bind(id, email, now, now)
    .run();
}

export async function getUser(db: D1Database, id: string): Promise<{ id: string; email: string } | null> {
  return db.prepare("SELECT id, email FROM users WHERE id = ?").bind(id).first<{ id: string; email: string }>();
}

export async function deleteUserData(db: D1Database, id: string): Promise<void> {
  await db.batch([db.prepare("DELETE FROM hourglass_sessions WHERE user_id = ?").bind(id), db.prepare("DELETE FROM users WHERE id = ?").bind(id)]);
}

/** Everyone with a saved session, for the daily keep-alive. */
export async function allSessionUsers(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare("SELECT user_id FROM hourglass_sessions WHERE status = 'ok'").all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}
