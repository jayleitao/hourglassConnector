import { describe, expect, it } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { HourglassClient, SessionExpiredError, XSRF, mergeSetCookies, type Address } from "../src/hourglass.js";
import { humanize, registerTools } from "../src/tools.js";

const ME = 10;
function address(id: number, territoryId: number, extra: Partial<Address> = {}): Address {
  return {
    id, territoryId, sortOrder: id, line1: `${id} Main St`, line2: null, city: "Riverside", state: "NJ", postalcode: "08075",
    notes: null, name: null, phone: null, lastWorked: "2026-03-28", lastWorkedBy: null, dnc: false, lang: "pt", status: "worked",
    locationType: null, location: { x: -74.9, y: 40.03 }, hideOnMap: false, e2e_iv: null, tags: [], visits: null, ...extra,
  };
}

function fakeHourglass() {
  const addresses: Record<number, Address[]> = { 1: [address(100, 1), address(101, 1)], 2: [address(200, 2)] };
  const territories = [
    { id: 1, number: "NJ01", locality: "Riverside Park", business: false, boundaries: "", disabled: false, addresses: [], tags: [] },
    { id: 2, number: "PA170", locality: "Lansdale", business: false, boundaries: "", disabled: false, addresses: [], tags: [] },
  ];
  const records = [
    { id: 1, territory_id: 1, user_id: ME, start: "2026-11-24", end: null, tags: [] },
    { id: 2, territory_id: 2, user_id: 11, start: "2026-10-01", end: null, tags: [] },
  ];
  const calls: Array<{ method: string; path: string; body?: unknown; headers: Record<string, string> }> = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    const path = url.replace("https://app.hourglass-app.com/api/v0.2", "");
    const headers = init?.headers as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", path, body, headers });
    const send = (d: unknown, h: HeadersInit = {}) => new Response(JSON.stringify(d), { status: 200, headers: h });
    if (!headers.Cookie.includes("hgsession=ok")) return new Response("Unauthorized", { status: 401 });
    if (path === "/fsreport/startup")
      return send(
        {
          whoami: {
            user: { id: ME, firstname: "Jason", lastname: "Leitão", congregations_id: 5 },
            congregation: { id: 5, name: "Test Cong" },
            permissions: ["view addresses"],
            assignments: [{ date: "2099-01-01", notification: { assignee: ME, type: "mm" } }],
            territories: [],
          },
          users: [{ id: ME, firstname: "Jason", lastname: "Leitão" }, { id: 11, firstname: "Ana", lastname: "Silva", birth: "1990-01-01" }],
        },
        { "Set-Cookie": "hgsession=ok; Path=/; HttpOnly" },
      );
    if (path === "/scheduling/territory") return send(territories);
    if (path.startsWith("/scheduling/territory/records")) return send(records);
    if (path === "/scheduling/territory/my/territories")
      return send(records.filter((r) => r.user_id === ME).map((r) => ({ ...r, territory: territories.find((t) => t.id === r.territory_id) })));
    const m = path.match(/^\/scheduling\/territory\/addresses\/(\d+)$/);
    if (m) return send(addresses[Number(m[1])] ?? []);
    if (path === "/scheduling/territory/addresses" && init?.method === "PUT") return send(body);
    if (path.startsWith("/scheduling/mm/")) return send([{ date: "2026-12-02", chairman: 11, tgw: [{ assignee: ME, assistant: 0 }] }]);
    return new Response("not found", { status: 404 });
  };
  return { fetcher, calls };
}

async function connect() {
  const hg = fakeHourglass();
  const server = new McpServer({ name: "t", version: "0" });
  registerTools(server, async () => new HourglassClient({ hgsession: "ok", [XSRF]: "abc%3D" }, hg.fetcher));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    const text = r.content[0]!.text;
    return { isError: !!r.isError, text, data: r.isError ? null : JSON.parse(text) };
  };
  return { call, hg };
}

describe("cookies", () => {
  it("merges, updates and deletes", () => {
    const jar: Record<string, string> = { a: "1", b: "2" };
    expect(mergeSetCookies(jar, ["a=9; Path=/", "b=; Max-Age=0", "c=3; Expires=Wed, 01 Jan 2099 00:00:00 GMT"])).toBe(true);
    expect(jar).toEqual({ a: "9", c: "3" });
    expect(mergeSetCookies(jar, ["a=9"])).toBe(false);
  });

  it("sends the XSRF cookie as a header and reports expiry", async () => {
    const hg = fakeHourglass();
    const c = new HourglassClient({ hgsession: "ok", [XSRF]: "abc%3D" }, hg.fetcher);
    await c.territories();
    expect(hg.calls[0]!.headers[XSRF]).toBe("abc=");
    const expired = new HourglassClient({ hgsession: "old" }, hg.fetcher);
    await expect(expired.territories()).rejects.toBeInstanceOf(SessionExpiredError);
  });
});

describe("tools", () => {
  it("names people and drops private fields", () => {
    const people = new Map([[11, "Ana Silva"]]);
    expect(humanize({ chairman: 11, e2e_firstname: null, uuid: "x", nested: [{ assignee: 11, assistant: 0 }] }, people)).toEqual({
      chairman: 11,
      chairman_name: "Ana Silva",
      nested: [{ assignee: 11, assignee_name: "Ana Silva", assistant: 0 }],
    });
  });

  it("whoami and my territories", async () => {
    const { call } = await connect();
    const me = await call("hourglass_whoami");
    expect(me.data.name).toBe("Jason Leitão");
    const mine = await call("hourglass_list_territories", { filter: "mine" });
    expect(mine.data.territories.map((t: { number: string }) => t.number)).toEqual(["NJ01"]);
    const avail = await call("hourglass_list_territories", { filter: "assigned" });
    expect(avail.data.territories.find((t: { number: string }) => t.number === "PA170").checkedOutTo).toBe("Ana Silva");
  });

  it("territory details", async () => {
    const { call } = await connect();
    const t = await call("hourglass_get_territory", { territory: "nj01" });
    expect(t.data.isMine).toBe(true);
    expect(t.data.addresses).toHaveLength(2);
    expect(t.data.addresses[0].status).toBe("worked");
  });

  it("schedules name the people", async () => {
    const { call } = await connect();
    const s = await call("hourglass_get_schedule", { kind: "midweek", from: "2026-12-01", to: "2026-12-07" });
    expect(s.data.schedule.assignments[0].chairman_name).toBe("Ana Silva");
    expect(s.data.schedule.assignments[0].tgw[0].assignee_name).toBe("Jason Leitão");
    expect(JSON.stringify(s.data)).not.toContain("1990-01-01");
  });

  it("updates only my territory, and only with confirm", async () => {
    const { call, hg } = await connect();
    const refused = await call("hourglass_update_address", { territory: "PA170", addressId: 200, status: "nh", confirm: true });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("isn't checked out to you");

    const preview = await call("hourglass_update_address", { territory: "NJ01", addressId: 100, status: "rv", notes: "Come back Saturday" });
    expect(preview.data.preview).toBe(true);
    expect(preview.data.after.status).toBe("return visit");
    expect(hg.calls.some((c) => c.method === "PUT")).toBe(false);

    const saved = await call("hourglass_update_address", { territory: "NJ01", addressId: 100, status: "rv", lastWorked: "2026-12-02", confirm: true });
    expect(saved.data.saved).toBe(true);
    const put = hg.calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ id: 100, territoryId: 1, status: "rv", lastWorked: "2026-12-02", line1: "100 Main St" });

    const wrongAddr = await call("hourglass_update_address", { territory: "NJ01", addressId: 200, status: "nh", confirm: true });
    expect(wrongAddr.isError).toBe(true);
  });
});
