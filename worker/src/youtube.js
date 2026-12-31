/* The playlist's Link: the site's playlist mirrored to one unlisted YouTube playlist on the owner's channel.
   GET  /youtube/status   (key)  {connected, on, mine, until, list} (?who=)
   POST /youtube/connect  (key)  {url}: Google's page to give access (once)
   GET  /youtube/callback (Google sends the owner back here, with the state made by /connect)
   POST /youtube/link     (key)  {who, on}: this browser's playlist is the one mirrored, for six hours at most; or off
   POST /youtube/sync     (key)  {who, ids}: the YouTube videos in the playlist, in order. A few changes are made at a time:
                          {left: how many are still to be made} → asked again until 0
   GET  /cc               (anyone) on to the YouTube playlist (nrgfm.github.io/cc and tiny.cc/nrgcc lead here)
   The access (a refresh token) is kept encrypted in the settings table. Everything else about the account stays with Google. */
const API = "https://www.googleapis.com/youtube/v3/", HOURS = 6, STEP = 10; // (STEP: a Worker may make 50 requests per call)
const now = () => Math.floor(Date.now() / 1000);
const get = async (env, k) => { const r = await env.DB.prepare("SELECT v FROM settings WHERE k = ?1").bind(k).first(); return r ? r.v : null; };
const set = (env, k, v) => env.DB.prepare("INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(k, v).run();
const del = (env, k) => env.DB.prepare("DELETE FROM settings WHERE k = ?1").bind(k).run();
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));
const cryptKey = async (env) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nrgfm yt " + env.YT_SECRET)), "AES-GCM", false, ["encrypt", "decrypt"]);
async function seal(env, s) { const iv = crypto.getRandomValues(new Uint8Array(12)); return hex(iv) + "." + hex(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptKey(env), new TextEncoder().encode(s))); }
async function open(env, s) { try { const [iv, d] = s.split("."); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unhex(iv) }, await cryptKey(env), unhex(d))); } catch { return null; } }

let access = null; // {t, exp}
async function token(env) {
  if (access && access.exp > now() + 60) return access.t;
  const sealed = await get(env, "yt_token"), refresh = sealed && await open(env, sealed);
  if (!refresh) throw { need: true };
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: env.YT_ID, client_secret: env.YT_SECRET, refresh_token: refresh, grant_type: "refresh_token" }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (d.error === "invalid_grant") { await del(env, "yt_token"); throw { need: true }; } // (access taken back, or run out)
    throw { error: "Google answered " + (d.error || r.status) };
  }
  access = { t: d.access_token, exp: now() + (d.expires_in || 3600) };
  return access.t;
}
/* the units used today (YouTube's day begins at midnight in California) */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
async function units(env) { const u = parse(await get(env, "yt_units"), {}); return u.day === today() ? u : { n: 0 }; }
class Quota { constructor(env, u) { this.env = env; this.n = u.n; this.over = !!u.over; this.day = today(); } add(c) { this.n += c; } full() { return this.over; } /* (only once YouTube has said so: this count is a guess) */ save() { return set(this.env, "yt_units", JSON.stringify({ day: this.day, n: this.n, over: this.over })); } }
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function yt(env, q, method, path, body) {
  const t = await token(env);
  for (let k = 0; ; k++) {
    const r = await fetch(API + path, { method, headers: { Authorization: "Bearer " + t, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    q.add(method === "GET" ? 1 : 50);
    if (r.ok) return r.status === 204 ? {} : r.json();
    const d = await r.json().catch(() => ({})), e = (d.error && d.error.errors && d.error.errors[0] && d.error.errors[0].reason) || String(r.status);
    if (/quotaExceeded|dailyLimitExceeded/.test(e)) { q.over = true; throw { full: true }; }
    const text = String((d.error && d.error.message) || "").replace(/<[^>]+>/g, "").slice(0, 200);
    await set(env, "yt_err", JSON.stringify({ ts: now(), what: method + " " + path.split("?")[0], status: r.status, reason: e, text })); // (the last thing that went wrong)
    if (/youtubeSignupRequired|insufficientPermissions/.test(e)) { await del(env, "yt_token"); await del(env, "yt_link"); access = null; } // (an account without a channel: Google asks again which one)
    if (/youtubeSignupRequired|accessNotConfigured|insufficientPermissions|channelClosed|channelSuspended|accountClosed|forbidden$/i.test(e) && path.startsWith("playlists") || /youtubeSignupRequired|accessNotConfigured|insufficientPermissions/.test(e)) throw { error: e, text, stop: true }; // (trying again doesn't help)
    if (r.status === 401) { access = null; throw { error: "YouTube refused the access", text, stop: k > 0 }; }
    if ((r.status === 409 || r.status >= 500 || /rateLimit/i.test(e)) && k < 1) { await wait(800); continue; } // (it says so now and then when changes come quickly)
    throw { status: r.status, reason: e };
  }
}
async function listItems(env, q, list) { // what's in the YouTube playlist: [{i: the entry, v: the video}]
  const out = []; let page = "";
  do {
    const d = await yt(env, q, "GET", `playlistItems?part=contentDetails&maxResults=50&playlistId=${list}${page ? "&pageToken=" + page : ""}`);
    for (const x of d.items || []) out.push({ i: x.id, v: x.contentDetails.videoId });
    page = d.nextPageToken || "";
  } while (page && out.length < 1000);
  return out;
}

/* the changes that make `have` into `want`, as few as possible: what's no longer there goes, the longest run already
   in order stays where it is, the others move or come in after the one before them */
export function plan(have, want) {
  const pool = new Map(); have.forEach((x, k) => { if (!pool.has(x.v)) pool.set(x.v, []); pool.get(x.v).push(k); });
  const at = want.map((v) => { const p = pool.get(v); return p && p.length ? p.shift() : -1; }), used = new Set(at.filter((k) => k >= 0));
  const ops = have.filter((_, k) => !used.has(k)).map((x) => ({ op: "del", i: x.i }));
  const seq = at.map((k, w) => [k, w]).filter(([k]) => k >= 0), tails = [], prev = new Map(); // (longest rising run)
  for (const [k, w] of seq) {
    let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m][0] < k) lo = m + 1; else hi = m; }
    prev.set(w, lo ? tails[lo - 1][1] : -1); tails[lo] = [k, w];
  }
  const stay = new Set(); for (let w = tails.length ? tails[tails.length - 1][1] : -1; w >= 0; w = prev.get(w)) stay.add(w);
  const arr = have.filter((_, k) => used.has(k)).map((x) => x.i); let before = null;
  want.forEach((v, w) => {
    const id = at[w] >= 0 ? have[at[w]].i : "new" + w;
    if (!stay.has(w)) {
      const k = arr.indexOf(id); if (k >= 0) arr.splice(k, 1);
      const pos = before === null ? 0 : arr.indexOf(before) + 1; arr.splice(pos, 0, id);
      ops.push(k >= 0 ? { op: "move", i: id, v, pos } : { op: "add", v, pos });
    }
    before = id;
  });
  return ops;
}
function apply(have, o, i) { // (the same change here)
  if (o.op === "del") return have.filter((x) => x.i !== o.i);
  const l = have.filter((x) => x.i !== o.i); l.splice(o.pos, 0, { i: i || o.i, v: o.v }); return l;
}
async function change(env, q, list, o) {
  const pos = (p) => ({ snippet: { playlistId: list, ...(p === null ? {} : { position: p }), resourceId: { kind: "youtube#video", videoId: o.v } } });
  if (o.op === "del") { try { await yt(env, q, "DELETE", "playlistItems?id=" + encodeURIComponent(o.i)); } catch (e) { if (e.status !== 404) throw e; } return null; }
  if (o.op === "move") { await yt(env, q, "PUT", "playlistItems?part=snippet", { id: o.i, ...pos(o.pos) }); return o.i; }
  return (await yt(env, q, "POST", "playlistItems?part=snippet", pos(o.pos))).id;
}
async function locked(env, fn) { // one at a time
  const t = now();
  await env.DB.prepare("INSERT OR IGNORE INTO settings (k, v) VALUES ('yt_lock', '0')").run();
  const r = await env.DB.prepare("UPDATE settings SET v = ?1 WHERE k = 'yt_lock' AND CAST(v AS INTEGER) < ?2").bind(String(t), t - 60).run();
  if (!r.meta.changes) return { busy: true };
  try { return await fn(); } finally { await set(env, "yt_lock", "0"); }
}
const linkOf = async (env) => { const l = parse(await get(env, "yt_link"), null); return l && l.until > now() ? l : null; };

async function create(env, q) {
  const list = (await yt(env, q, "POST", "playlists?part=snippet,status", { snippet: { title: "nrgfm" }, status: { privacyStatus: "unlisted" } })).id;
  await set(env, "yt_list", list); await set(env, "yt_made", String(now())); await set(env, "yt_items", "[]"); await del(env, "yt_now"); await wait(1500);
  return list;
}
async function sync(env, who, ids) {
  const l = await linkOf(env); if (!l || l.who !== who) return { off: true };
  await set(env, "yt_want", JSON.stringify(ids)); // (for /cc, also when the limit is reached)
  if (!ids.length) return { left: 0 }; // (cleared: nothing is taken out one by one, the next tracks make it right)
  return locked(env, async () => {
    const q = new Quota(env, await units(env)); let have = null, left = 0, list = await get(env, "yt_list");
    try {
      if (!list) {
        if (q.full()) return { full: true };
        list = await create(env, q);
      }
      have = parse(await get(env, "yt_items"), null);
      if (!have) {
        try { have = await listItems(env, q, list); } catch (e) { if (e.status !== 404) throw e; if (+(await get(env, "yt_made")) > now() - 300) return { error: "playlistNotFound" }; await del(env, "yt_list"); return { left: 1 }; } // (deleted on YouTube: a new one is made)
      }
      const skip = new Set(parse(await get(env, "yt_skip"), [])), want = ids.filter((v) => !skip.has(v)), was = await get(env, "yt_now");
      // what has been played since it was linked stays in there, before the one playing (each change counts towards the day's limit)
      const inWant = new Set(want), played = was ? have.slice(0, have.findIndex((x) => x.v === was) + 1).map((x) => x.v).filter((v) => !inWant.has(v)) : [];
      let ops = plan(have, [...played, ...want]);
      if (ops.filter((o) => o.op === "del").length > 3 && want.length + 2 < ops.length) { // (nearly everything is another: a new playlist takes fewer changes than emptying this one)
        const old = list; if (q.full()) return { full: true, left: ops.length };
        list = await create(env, q); have = [];
        try { await yt(env, q, "DELETE", "playlists?id=" + old); } catch (e) { if (e.full) throw e; }
        ops = plan(have, want);
      }
      left = ops.length;
      for (const o of ops.slice(0, STEP)) {
        if (q.full()) return { full: true, left };
        try { have = apply(have, o, await change(env, q, list, o)); left--; } catch (e) {
          if (e.full || e.need || e.error) throw e;
          if (o.op === "add" && (e.status === 404 || e.status === 403 || e.status === 400) && e.reason !== "playlistNotFound") { skip.add(o.v); await set(env, "yt_skip", JSON.stringify([...skip].slice(-500))); } // (gone, or can't be in a playlist)
          else { have = null; return { error: e.reason, left }; } // (it isn't as thought: read again next time)
          return { left: Math.max(1, left) };
        }
      }
      if (!left && want.length) await set(env, "yt_now", want[0]);
      return { left };
    } catch (e) {
      if (e.full) return { full: true, left };
      throw e;
    } finally {
      if (have) await set(env, "yt_items", JSON.stringify(have)); else await del(env, "yt_items");
      await q.save();
    }
  });
}

const page = (t, status = 200) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>nrgfm</title><body style="background:#161d26;color:#d5dde5;font:17px/1.5 -apple-system,system-ui,sans-serif;display:grid;place-items:center;height:90vh;text-align:center"><p>${t}</p>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

/* → a Response, or null when the path isn't one of these */
export async function youtube(req, env, url, path, isOwner, json, rand) {
  if (path === "/cc") {
    const list = await get(env, "yt_list");
    const go = (u) => new Response(null, { status: 302, headers: { Location: "https://www.youtube.com/" + u, "Cache-Control": "no-store" } });
    const skip = new Set(parse(await get(env, "yt_skip"), [])), want = (parse(await get(env, "yt_want"), null) || []).filter((v) => !skip.has(v)), have = (parse(await get(env, "yt_items"), null) || []).map((x) => x.v), k = have.indexOf(want[0]);
    if (want.length && list && k >= 0 && want.every((v, n) => have[k + n] === v)) return go(`watch?v=${want[0]}&list=${list}&index=${k + 1}`); // (straight to the track playing on nrgfm)
    if (want.length) return go("watch_videos?video_ids=" + want.slice(0, 50).join(",")); // (not all in it, as when the day's limit is reached: a list YouTube makes on the spot, 50 at most)
    return list ? go("playlist?list=" + list) : page("No playlist has been linked yet.", 404);
  }
  if (!path.startsWith("/youtube/")) return null;
  const back = url.origin + "/youtube/callback";
  if (path === "/youtube/callback") {
    const s = parse(await get(env, "yt_state"), null);
    if (!s || s.exp < now() || s.s !== url.searchParams.get("state")) return page("This link has expired. Press Link on nrgfm again.", 400);
    await del(env, "yt_state");
    if (!url.searchParams.get("code")) return page("No access was given. You can close this page.", 400);
    const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ code: url.searchParams.get("code"), client_id: env.YT_ID, client_secret: env.YT_SECRET, redirect_uri: back, grant_type: "authorization_code" }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.refresh_token) return page("Google didn't give access (" + String(d.error || r.status).replace(/[^\w ]/g, "") + "). Press Link on nrgfm again.", 400);
    if (!/auth\/youtube(\s|$)/.test(d.scope || "")) return page("The box for YouTube wasn't ticked. Press Link on nrgfm again, and tick it.", 400);
    await set(env, "yt_token", await seal(env, d.refresh_token)); access = null;
    await del(env, "yt_list"); await del(env, "yt_items"); await del(env, "yt_skip"); // (perhaps another channel than before)
    return page("Connected. You can close this page and go back to nrgfm.");
  }
  if (!(await isOwner(req))) return json(req, { error: "key" }, 401);
  if (!env.YT_ID || !env.YT_SECRET) return json(req, { error: "secrets" }, 503);
  const b = req.method === "POST" ? await req.json().catch(() => ({})) : {}, who = String(b.who || url.searchParams.get("who") || "").slice(0, 64);
  try {
    if (path === "/youtube/status") { const l = await linkOf(env); return json(req, { connected: !!(await get(env, "yt_token")), on: !!l, mine: !!l && l.who === who, until: l ? l.until : 0, list: await get(env, "yt_list") }); }
    if (path === "/youtube/connect" && req.method === "POST") {
      const s = rand(24); await set(env, "yt_state", JSON.stringify({ s, exp: now() + 900 }));
      return json(req, { url: "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: env.YT_ID, redirect_uri: back, response_type: "code", scope: "https://www.googleapis.com/auth/youtube", access_type: "offline", prompt: "select_account consent", state: s }) });
    }
    if (path === "/youtube/link" && req.method === "POST") {
      if (!who) return json(req, { error: "who" }, 400);
      if (!b.on) { const l = await linkOf(env); if (l && l.who === who) await del(env, "yt_link"); return json(req, { on: false }); }
      await token(env);
      const until = now() + HOURS * 3600; await set(env, "yt_link", JSON.stringify({ who, until })); await del(env, "yt_items"); await del(env, "yt_now"); // (what's in it is read again, and what has been played goes)
      return json(req, { on: true, until });
    }
    if (path === "/youtube/sync" && req.method === "POST") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter((v) => typeof v === "string" && /^[\w-]{11}$/.test(v)).slice(0, 500);
      return json(req, await sync(env, who, ids));
    }
  } catch (e) {
    if (e && e.need) return json(req, { need: true });
    if (e && (e.error || e.reason)) return json(req, { error: e.error || e.reason, text: e.text, stop: !!e.stop }, 502);
    await set(env, "yt_err", JSON.stringify({ ts: now(), what: path, reason: "bug", text: String((e && e.message) || e).slice(0, 200) }));
    throw e;
  }
  return json(req, { error: "not found" }, 404);
}
