/** Inline scripts and styles only, nothing from elsewhere, never framed. */
export const PAGE_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const CSS = `
:root { --bg:#f7f6f3; --surface:#fff; --surface-2:#f0eee9; --text:#1c1a17; --muted:#6b665d; --border:#e2ded6;
  --accent:#8f7346; --accent-text:#fff; --ok:#1d7a46; --ok-bg:#e5f4ec; --warn:#8a5a00; --warn-bg:#fff4db; --err:#b42318; --err-bg:#fdecea; }
@media (prefers-color-scheme: dark) { :root { --bg:#141311; --surface:#1d1b18; --surface-2:#27241f; --text:#ece8e1; --muted:#a39d92;
  --border:#35312a; --accent:#c9a66b; --accent-text:#141311; --ok:#5fd08f; --ok-bg:#16301f; --warn:#f3c056; --warn-bg:#33290f; --err:#ff8a80; --err-bg:#3a1714; } }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin:0; background:var(--bg); color:var(--text); font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 0 0 8px; }
p { margin: 0 0 12px; } .muted { color: var(--muted); } .small { font-size: 13px; }
code { font-family: ui-monospace,SFMono-Regular,Menlo,monospace; font-size: 13px; background: var(--surface-2); padding: 2px 6px; border-radius: 6px; word-break: break-all; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 18px; margin-top: 16px; }
.badge { display:inline-block; font-size:12px; font-weight:600; padding:2px 8px; border-radius:999px; background:var(--surface-2); color:var(--muted); }
.badge.ok { background: var(--ok-bg); color: var(--ok); } .badge.warn { background: var(--warn-bg); color: var(--warn); }
button, .btn { display:inline-flex; align-items:center; gap:6px; padding:7px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--text); font:inherit; font-size:14px; cursor:pointer; text-decoration:none; }
button:hover, .btn:hover { background: var(--surface-2); }
button.primary, .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
button.danger { color: var(--err); } button:disabled { opacity: .55; cursor: default; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.flash { border-radius: 10px; padding: 10px 14px; margin-top: 16px; }
.flash.ok { background: var(--ok-bg); color: var(--ok); } .flash.err { background: var(--err-bg); color: var(--err); }
header { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
dialog { border: 1px solid var(--border); border-radius: 12px; padding: 16px; width: min(980px, 96vw); background: var(--surface); color: var(--text); }
dialog::backdrop { background: rgba(0,0,0,.45); }
#rbScreen { margin-top: 8px; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: #fff; aspect-ratio: 1280 / 900; cursor: pointer; }
#rbScreen:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
#rbImage { display: block; width: 100%; height: 100%; }
`;

export function simplePage(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`;
}

export function landingPage(): string {
  return simplePage(
    "Hourglass Connect",
    `<h1>Hourglass Connect</h1>
<p class="muted">Lets Claude read your Hourglass schedules and territories, and update addresses in the territories checked out to you, with your own Hourglass account.</p>
<p><a class="btn primary" href="/login">Sign in with Google</a></p>
<p class="small muted">Google only tells this site who you are. You sign in to Hourglass separately, once, in a browser window on the next page.</p>`,
  );
}

export function consentPage(d: { clientName: string; redirectHost: string; redirectIsLoopback: boolean }, handle: string): string {
  const client = escapeHtml(d.clientName || "An app");
  return simplePage(
    `Allow ${d.clientName || "an app"}?`,
    `<h1>Allow ${client} to use your Hourglass?</h1>
<p><strong>${client}</strong> will be able to read your schedules and territories, and update addresses in territories checked out to you.</p>
<p class="small muted">${d.redirectIsLoopback ? "It runs on this computer." : `It will send you back to ${escapeHtml(d.redirectHost)}.`}</p>
<form method="post" action="/authorize" class="actions">
  <input type="hidden" name="handle" value="${escapeHtml(handle)}">
  <button type="submit" name="action" value="allow" class="primary">Allow</button>
  <button type="submit" name="action" value="deny">Deny</button>
</form>`,
  );
}

export function dashboardPage(): string {
  return simplePage(
    "Hourglass Connect",
    `<header><div><h1>Hourglass Connect</h1><p class="muted small" id="who"></p></div><a class="btn" href="/logout">Sign out</a></header>
<div id="flash" hidden></div>

<section class="card">
  <h2>1. Your Hourglass sign-in <span id="badge" class="badge">…</span></h2>
  <p id="state" class="muted">Loading…</p>
  <div class="actions">
    <button id="signin" class="primary" hidden>Sign in to Hourglass</button>
    <button id="check" hidden>Check it now</button>
    <button id="forget" class="danger" hidden>Forget this sign-in</button>
  </div>
  <p class="small muted" style="margin-top:12px">A browser window opens on the connector's server. Sign in there the way you always do (Apple, Google, passkey or password); it closes by itself once Hourglass shows you're in. Passwords and codes go straight to Hourglass and aren't kept.</p>
</section>

<section class="card">
  <h2>2. Add it to Claude</h2>
  <p>In Claude, go to <strong>Settings → Connectors → Add custom connector</strong> and paste:</p>
  <p><code id="url"></code> <button id="copy">Copy</button></p>
  <p class="small muted">Claude Code: <code id="cmd"></code></p>
</section>

<section class="card">
  <h2>Delete everything</h2>
  <p class="small muted">Removes your Hourglass sign-in, disconnects Claude and deletes your account on this site.</p>
  <button id="nuke" class="danger">Delete everything</button>
</section>

<dialog id="rbDialog">
  <header><h2 style="margin:0">Sign in to Hourglass</h2>
    <div class="actions" style="margin:0"><button id="rbBack">Back</button><button id="rbHome">Start over</button><button id="rbDone">Close</button></div></header>
  <p id="rbStatus" class="small muted" style="margin:8px 0 0">Starting the browser…</p>
  <div id="rbDesk" hidden style="margin-top:12px">
    <p>A normal Chrome window opened on your Mac. Sign in to Hourglass there (Apple, Google, passkey or password) until you see your Hourglass home page, then come back and click the button.</p>
    <div class="actions"><button id="rbSigned" class="primary">I've signed in</button></div>
  </div>
  <div id="rbScreen" tabindex="0" role="application" aria-label="Remote browser: click and type here"><img id="rbImage" alt=""></div>
</dialog>

<script>
const $ = (id) => document.getElementById(id);
async function api(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ("Error " + r.status));
  return data;
}
function flash(kind, text) { const f = $("flash"); f.className = "flash " + kind; f.textContent = text; f.hidden = false; }
async function guard(fn) { try { await fn(); } catch (e) { flash("err", e.message); } }
function ago(ms) { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }

async function load() {
  const s = await api("GET", "/api/status");
  $("who").textContent = "Signed in to this site as " + s.email;
  $("url").textContent = s.connectorUrl;
  $("cmd").textContent = "claude mcp add --transport http hourglass " + s.connectorUrl;
  const h = s.hourglass;
  const badge = $("badge");
  if (!h) { badge.className = "badge"; badge.textContent = "Not signed in"; $("state").textContent = "Claude can't reach Hourglass until you sign in once."; }
  else if (h.status === "ok") { badge.className = "badge ok"; badge.textContent = "Connected"; $("state").textContent = "Signed in as " + (h.name || "?") + (h.congregation ? ", " + h.congregation : "") + ". Last checked " + ago(h.checkedAt) + "."; }
  else { badge.className = "badge warn"; badge.textContent = "Needs you"; $("state").textContent = "Hourglass ended the session (" + (h.name || "") + "). Sign in again."; }
  $("signin").hidden = !s.canSignIn;
  $("signin").textContent = h ? "Sign in again" : "Sign in to Hourglass";
  $("check").hidden = !h; $("forget").hidden = !h;
  if (!s.canSignIn) $("state").textContent += " (The sign-in window isn't set up on this server yet.)";
}

let rb = null;
function rbShow(f) {
  if (!rb) return;
  if (f.saved) { closeRemote(); flash("ok", "Connected to Hourglass as " + (f.saved.name || "you") + ". Claude can use it now."); return; }
  const desk = !!f.desktop;
  $("rbDesk").hidden = !(desk && f.state === "desktop");
  $("rbScreen").hidden = desk; $("rbBack").hidden = desk; $("rbHome").hidden = desk;
  if (desk && f.state === "desktop") { $("rbStatus").textContent = "Waiting for you to sign in in the Chrome window on your Mac."; return; }
  if (desk && f.state === "checking") { $("rbStatus").textContent = "Checking your Hourglass sign-in…"; return; }
  if (f.state === "closed") { $("rbStatus").textContent = f.message || "The window closed. Click Start over or Close."; return; }
  if (f.image) $("rbImage").src = f.image;
  $("rbStatus").textContent = f.message || ("On " + (f.host || "…") + ". Click into the picture and type as usual.");
}
function rbSend(input) {
  if (!rb) return;
  rb.queue = rb.queue.then(async () => { if (rb) { try { rbShow(await api("POST", "/api/window/input", input)); } catch (e) { $("rbStatus").textContent = e.message; } } });
}
function closeRemote() {
  if (!rb) return;
  clearInterval(rb.timer); rb = null;
  api("POST", "/api/window/close").catch(() => {});
  if ($("rbDialog").open) $("rbDialog").close();
  guard(load);
}
function openRemote() {
  $("rbImage").removeAttribute("src");
  $("rbStatus").textContent = "Starting the browser…";
  rb = { queue: Promise.resolve(), timer: null };
  $("rbDialog").showModal(); $("rbScreen").focus();
  guard(async () => {
    rbShow(await api("POST", "/api/window/open"));
    if (!rb) return;
    rb.timer = setInterval(() => { if (rb) rb.queue = rb.queue.then(async () => { if (rb) { try { rbShow(await api("GET", "/api/window/frame")); } catch {} } }); }, 1200);
  });
}
function setupRemote() {
  const screen = $("rbScreen"), img = $("rbImage");
  img.addEventListener("click", (ev) => { const r = img.getBoundingClientRect(); if (!img.naturalWidth) return;
    rbSend({ type: "click", x: Math.round((ev.clientX - r.left) * (1280 / r.width)), y: Math.round((ev.clientY - r.top) * (900 / r.height)) }); screen.focus(); });
  screen.addEventListener("wheel", (ev) => { ev.preventDefault(); rbSend({ type: "scroll", dy: Math.max(-2000, Math.min(2000, Math.round(ev.deltaY))) }); }, { passive: false });
  const keys = ["Enter", "Tab", "Backspace", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete"];
  let typed = "", flushT = null;
  const sendTyped = () => { clearTimeout(flushT); flushT = null; if (typed) { const text = typed; typed = ""; rbSend({ type: "text", text }); } };
  screen.addEventListener("keydown", (ev) => {
    if (!rb || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (keys.includes(ev.key)) { ev.preventDefault(); ev.stopPropagation(); sendTyped(); rbSend({ type: "key", key: ev.key === "Tab" && ev.shiftKey ? "Shift+Tab" : ev.key }); return; }
    if (ev.key.length === 1) { ev.preventDefault(); typed += ev.key; clearTimeout(flushT); flushT = setTimeout(sendTyped, 250); }
  });
  screen.addEventListener("paste", (ev) => { ev.preventDefault(); const text = (ev.clipboardData.getData("text") || "").slice(0, 500); if (text) { sendTyped(); rbSend({ type: "text", text }); } });
  $("rbBack").addEventListener("click", () => { rbSend({ type: "back" }); screen.focus(); });
  $("rbHome").addEventListener("click", () => { rbSend({ type: "home" }); screen.focus(); });
  $("rbDone").addEventListener("click", closeRemote);
  $("rbSigned").addEventListener("click", () => { $("rbStatus").textContent = "Checking your Hourglass sign-in…"; $("rbDesk").hidden = true; rbSend({ type: "done" }); });
  $("rbDialog").addEventListener("cancel", (ev) => ev.preventDefault());
}

setupRemote();
$("signin").addEventListener("click", openRemote);
$("check").addEventListener("click", () => guard(async () => { const r = await api("POST", "/api/check"); flash(r.result === "ok" ? "ok" : "err", r.result === "ok" ? "Hourglass still has you signed in." : "Hourglass ended the session. Sign in again."); await load(); }));
$("forget").addEventListener("click", () => guard(async () => { if (!confirm("Forget your Hourglass sign-in? Claude won't reach Hourglass until you sign in again.")) return; await api("POST", "/api/forget"); flash("ok", "Forgotten."); await load(); }));
$("nuke").addEventListener("click", () => guard(async () => { if (!confirm("Delete everything? This can't be undone.")) return; await api("POST", "/api/delete-everything"); location.href = "/logout"; }));
$("copy").addEventListener("click", () => navigator.clipboard.writeText($("url").textContent).then(() => flash("ok", "Copied.")));
guard(load);
</script>`,
  );
}
