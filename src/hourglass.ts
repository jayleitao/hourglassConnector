/**
 * A small client for the private JSON API that Hourglass's own web app uses
 * (https://app.hourglass-app.com/api/v0.2/...). There is no public API: this mirrors what the
 * browser does, with the person's own session, so Hourglass decides what they may see and change.
 *
 * The session is a set of cookies. Every request sends them, plus the XSRF cookie's value echoed
 * as the X-Hourglass-XSRF-Token header (the double-submit check the web app does). Cookies the
 * server sets or clears are merged back so a sliding session keeps sliding.
 */

export const HOURGLASS_ORIGIN = "https://app.hourglass-app.com";
const API = `${HOURGLASS_ORIGIN}/api/v0.2`;
export const XSRF = "X-Hourglass-XSRF-Token";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type CookieJar = Record<string, string>;

export class SessionExpiredError extends Error {
  constructor() {
    super("Your Hourglass sign-in has expired.");
  }
}

export class HourglassError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Applies Set-Cookie headers to the jar. Returns true when anything changed. */
export function mergeSetCookies(jar: CookieJar, setCookies: string[], now = Date.now()): boolean {
  let changed = false;
  for (const line of setCookies) {
    const [pair, ...attrs] = line.split(";");
    const eq = pair!.indexOf("=");
    if (eq < 1) continue;
    const name = pair!.slice(0, eq).trim();
    const value = pair!.slice(eq + 1).trim();
    let expired = value === "";
    for (const a of attrs) {
      const [k, v = ""] = a.split("=");
      const key = k!.trim().toLowerCase();
      if (key === "max-age" && Number(v) <= 0) expired = true;
      if (key === "expires") {
        const t = Date.parse(v.trim());
        if (!Number.isNaN(t) && t <= now) expired = true;
      }
    }
    if (expired) {
      if (name in jar) {
        delete jar[name];
        changed = true;
      }
    } else if (jar[name] !== value) {
      jar[name] = value;
      changed = true;
    }
  }
  return changed;
}

export function cookieHeader(jar: CookieJar): string {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

export interface Fetcher {
  (input: string, init?: RequestInit): Promise<Response>;
}

export class HourglassClient {
  /** Set when the server changed a cookie; the caller saves the jar afterwards. */
  dirty = false;

  constructor(private readonly jar: CookieJar, private readonly fetcher: Fetcher = (input, init) => fetch(input, init)) {}

  get cookies(): CookieJar {
    return this.jar;
  }

  async request<T>(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      Cookie: cookieHeader(this.jar),
      Origin: HOURGLASS_ORIGIN,
      Referer: `${HOURGLASS_ORIGIN}/v2/page/app`,
    };
    const xsrf = this.jar[XSRF];
    if (xsrf) headers[XSRF] = decodeURIComponent(xsrf);
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await this.fetcher(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    if (set.length && mergeSetCookies(this.jar, set)) this.dirty = true;
    if (res.status === 401) throw new SessionExpiredError();
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 403) throw new HourglassError(403, "Hourglass says your account isn't allowed to do that.");
      if (res.status === 404) throw new HourglassError(404, "Hourglass couldn't find that.");
      throw new HourglassError(res.status, `Hourglass answered ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
    }
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HourglassError(res.status, "Hourglass answered with something that isn't JSON. Its web app may have changed.");
    }
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>("GET", path);
  }

  // ---- What the web app calls -------------------------------------------------------------

  startup(): Promise<Startup> {
    return this.get("/fsreport/startup");
  }

  territories(): Promise<Territory[]> {
    return this.get("/scheduling/territory");
  }

  territory(id: number): Promise<Territory> {
    return this.get(`/scheduling/territory/${id}`);
  }

  territoryRecords(latestOnly: boolean): Promise<TerritoryRecord[]> {
    return this.get(`/scheduling/territory/records${latestOnly ? "?latest_only=true" : ""}`);
  }

  myTerritories(): Promise<MyTerritory[]> {
    return this.get("/scheduling/territory/my/territories");
  }

  addresses(territoryId: number): Promise<Address[]> {
    return this.get(`/scheduling/territory/addresses/${territoryId}`);
  }

  saveAddress(address: Address): Promise<Address> {
    return this.request("PUT", "/scheduling/territory/addresses", address);
  }
}

// ---- Shapes (only the fields this connector uses are typed) -----------------------------------

export interface User {
  id: number;
  firstname: string | null;
  lastname: string | null;
  middlename?: string | null;
  suffix?: string | null;
  status?: string;
  e2e_firstname?: unknown;
}

export interface Startup {
  whoami: {
    user: User & { congregations_id: number };
    congregation: { id: number; name: string; timezone?: { name: string } };
    permissions: string[];
    assignments: Array<Record<string, unknown> & { date: string }>;
    territories: MyTerritory[];
    language_groups?: Array<{ id: number; name: string }>;
  };
  users: User[];
}

export interface Tag {
  id: number;
  name: string;
  category?: string;
}

export interface Address {
  id: number;
  territoryId: number;
  sortOrder: number;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postalcode: string | null;
  notes: string | null;
  name: string | null;
  phone: string | null;
  lastWorked: string | null;
  lastWorkedBy: number | null;
  dnc: boolean;
  lang: string | null;
  status: AddressStatus | null;
  locationType: string | null;
  location: { x: number; y: number } | null;
  hideOnMap: boolean;
  e2e_iv: string | null;
  tags: Tag[];
  visits: unknown;
  [k: string]: unknown;
}

export const ADDRESS_STATUSES = ["nh", "rv", "ni", "worked"] as const;
export type AddressStatus = (typeof ADDRESS_STATUSES)[number];
export const STATUS_LABELS: Record<AddressStatus, string> = {
  nh: "not home",
  rv: "return visit",
  ni: "not interested",
  worked: "worked",
};

export interface Territory {
  id: number;
  number: string;
  locality: string;
  business: boolean;
  boundaries: string;
  disabled: boolean;
  addresses: Address[];
  tags: Tag[];
}

export interface TerritoryRecord {
  id: number;
  territory_id: number;
  user_id: number;
  start: string;
  end: string | null;
  tags: Tag[];
}

export interface MyTerritory extends TerritoryRecord {
  territory: Territory;
}
