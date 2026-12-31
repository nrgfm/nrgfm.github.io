/* The playlist in the side panel (computer, every level): one list with what has been played greyed out at the top, the
   one playing big, and what comes under it. The list is kept in this browser and shared with nobody.

   The order in the list: what has been played, the one playing, what comes up. `done` is how many have been played;
   list[done] is the one playing while the playlist is what the player plays (otherwise it's simply the first to come). */
const PL = window.PL = (() => {
  const KEY = "nrgfm-playlist-2", KEY1 = "nrgfm-playlist", MODE = "nrgfm-pl-mode", UNDO_MS = 5000;
  try { const t = localStorage.getItem("nrgfm-pl-test"); if (t) { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, t); localStorage.removeItem("nrgfm-pl-test"); } } catch {} // (the list made while this was being tried out)
  const Q = { id: "queue", kind: "queue", name: "Playlist", tracks: [] }; // (what the player sees as the "thread")
  let S = { list: [], done: 0, rest: [], from: "", src: "", orders: {}, no: {} }; // rest: what follows by itself once the list has run out (the same kind of entries), from: where that comes from;
    // list: {u: its own id here, id: the track's id, gone: when it was removed (can be undone), t: when it was added, src: the tag it was pressed in (none: its thread), p: when it was played}
    // via: a tag pressed at the one playing {key, id, t}: what follows comes from it, until a track is added after that;
    // src: the same for what follows; orders: the lists of those tags {name, ids}; no: what was taken out of what follows, by where it comes from
  let cur = null;     // the entry playing: {u, tr}
  let live = [];      // the entries as on screen (resolved, not removed), in step with Q.tracks
  let byId = new Map(), busy = false, drag = null, reveal = "first", cleared = null, glide = 0, lastAdd = 0, ended = null, swapped = 0; // (swapped: when Clear became Undo, or back: a double click there does only the one)
  const panel = el("aside", { class: "tag-panel pl-panel", hidden: true, "aria-label": "Playlist" });
  floatLayer.append(panel);

  /* ---- the list ---- */
  // (KEY1: where it was before. A tab still open from then keeps writing there, without the tags pressed here; its list is taken over once)
  const load = () => {
    try { const d = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(KEY1) || "null"); if (d && Array.isArray(d.list)) S = { list: d.list, done: Math.max(0, Math.min(d.done || 0, d.list.length)), rest: Array.isArray(d.rest) ? d.rest : [], from: d.from || "", src: d.src || "", orders: d.orders || {}, no: d.no || {}, via: d.via || null }; } catch {}
    if (active()) { // (another tab changed the list: the one playing here keeps its place)
      const k = S.list.findIndex((e) => e.u === cur.u);
      if (k < 0) S.list.splice(S.done, 0, { u: cur.u, id: cur.tr.id }); else S.done = k;
    }
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} stamp(); linkSoon(); };
  /* three hours without playing from it or changing it: it clears itself */
  const IDLE = "nrgfm-pl-at", IDLE_MS = 3 * 3600 * 1000;
  const stamp = () => { try { localStorage.setItem(IDLE, String(Date.now())); } catch {} };
  function idle() {
    if (active() && soundOn) { stamp(); return; }
    let at0 = 0; try { at0 = +localStorage.getItem(IDLE) || 0; } catch { return; }
    if (!at0) { stamp(); return; }
    if (Date.now() - at0 < IDLE_MS || !(S.list.length || S.rest.length)) return;
    if (active()) letGo();
    S = { list: [], done: 0, rest: [], from: "", src: "", orders: {}, no: {} }; cleared = null; sel = null; save(); draw(true);
  }
  setInterval(idle, 60000); document.addEventListener("visibilitychange", () => { if (!document.hidden) idle(); });
  const active = () => !!(playing && playing.thread === Q && cur);
  const at = (u) => S.list.findIndex((e) => e.u === u);
  const trOf = (e) => byId.get(e.id) || (cur && e.u === cur.u ? cur.tr : null);
  const ok = (e) => !e.gone && !!trOf(e);
  const index = () => { byId = new Map(); for (const t of threads) if (t.kind !== "tag") for (const tr of t.tracks) if (tr.platform !== "bandcamp") byId.set(tr.id, tr); };
  const canAdd = (tr) => playable(tr) && tr.platform !== "bandcamp"; // (Bandcamp's player can't be told to play or say when it ends: it plays by itself, outside the playlist)
  /* What follows by itself is decided by the last track in the list: the ones under it in its thread (or the tag it was pressed in),
     then the ones above it; not those in the list, those played since it was added, or those taken out here */
  const lastOf = () => S.list.slice(S.done).filter(ok).pop();
  const viaOn = (last) => !!(S.via && S.orders[S.via.key] && last && (last.t || 0) <= S.via.t);
  function pickTag(g) { // a tag (or a genre) pressed at the one playing; pressed again: as before
    load(); if (!active()) return;
    const genre = byGenre, t = genre ? null : threads.find((x) => x.kind === "tag" && x.name === g), key = (genre ? "genre:" : "tag:") + g;
    if (viaOn(lastOf()) && S.via.key === key) S.via = null;
    else {
      const trs = genre ? genreTracks([g]) : t ? tagPlaylist(t).tracks : []; if (!trs.length) return;
      S.orders[key] = { name: g, ids: trs.filter((tr) => tr.id && canAdd(tr)).map((tr) => tr.id) }; delete S.no[key]; S.via = { key, id: cur.tr.id, t: Date.now() };
    }
    save(); draw();
  }
  function derive() {
    if (!threads.length || !byId.size) return;
    const all = S.list.slice(S.done).filter(ok).reverse(), was = JSON.stringify([S.rest, S.from, S.src]);
    if (!all.length) { if (!S.list.some((e) => e.gone) && !S.rest.some((e) => e.gone)) S.rest = []; }
    else {
      const inList = S.list.slice(S.done).map((e) => e.id), old = new Map(S.rest.map((e) => [e.id, e])); // (one just removed too: it's grey once its Undo is gone)
      let found = false;
      for (const last of all) { // (from a post with only this track, nothing can follow: then what the one before it brings)
        const skip = new Set([...inList, ...S.list.slice(0, S.done).filter((e) => (e.p || 0) >= (last.t || 0)).map((e) => e.id)]);
        const of = (ids, key, id = last.id) => { const i = ids.indexOf(id), no = new Set(S.no[key] || []), seen = new Set(skip); return [...ids.slice(i + 1), ...ids.slice(0, Math.max(0, i))].filter((id) => !seen.has(id) && !no.has(id) && byId.has(id) && seen.add(id)); };
        if (last === all[0] && viaOn(last)) {
          const v = S.via, o = S.orders[v.key]; S.list.slice(0, S.done).forEach((e) => { if ((e.p || 0) >= v.t) skip.add(e.id); }); skip.add(v.id);
          S.src = v.key; S.from = o.name; found = true;
          S.rest = of(o.ids, v.key, v.id).map((id) => old.get(id) || { u: newU(), id }); break;
        }
        const o = last.src && S.orders[last.src], h = homeOf(trOf(last)), home = h ? h.tracks.filter((tr) => tr.id && canAdd(tr)).map((tr) => tr.id) : [], tag = o && o.ids.includes(last.id) && o.ids.length > 1;
        if (!tag && home.length < 2) continue;
        const isTag = !!tag, ids = tag ? of(o.ids, last.src) : of(home, ""); // (all of the tag in the list already: nothing follows, not the thread instead)
        S.src = isTag ? last.src : ""; S.from = isTag ? o.name : "the thread"; found = true;
        S.rest = ids.map((id) => { const e = old.get(id) || { u: newU(), id }; if (e.all) { delete e.all; delete e.gone; } return e; });
        break;
      }
      if (!found) { const on = new Set(inList); S.rest = S.rest.filter((e) => !on.has(e.id)); } // (nor before it: what was there stays)
    }
    if (JSON.stringify([S.rest, S.from, S.src]) !== was) try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  }
  /* where a track was pressed: a tag's list is kept as it was then (order, years) */
  function srcOf(t, id) {
    if (t.shuffle || !(t.kind === "tag" || t.mix)) { if (!t.shuffle) forget("", t); return ""; }
    let l = t; if (!t.mix && threads.includes(t)) { const x = tagPlaylist(t); if (x.tracks.some((tr) => tr.id === id)) l = x; } // (as its page shows it)
    const key = "tag:" + (t.name || ""); S.orders[key] = { name: t.name || "the list", ids: l.tracks.filter((tr) => tr.id && canAdd(tr)).map((tr) => tr.id) }; delete S.no[key];
    const used = new Set([key, S.via && S.via.key, ...S.list.map((e) => e.src)]); for (const k of Object.keys(S.orders)) if (!used.has(k)) { delete S.orders[k]; delete S.no[k]; }
    return key;
  }
  const forget = (key, t) => { const ids = new Set(t.tracks.map((tr) => tr.id)); if (S.no[key]) S.no[key] = S.no[key].filter((id) => !ids.has(id)); }; // (a track pressed there again: what was taken out may come back)
  const purge = (now) => {
    let changed = false;
    S.list = S.list.filter((e, k) => {
      if (!e.gone) return true;
      if (now - e.gone < UNDO_MS) return true;
      if (k < S.done) e.drop = true;
      changed = true; return !!e.drop;
    });
    const m = S.rest.length; for (const e of S.rest) if (e.gone && !e.all && now - e.gone >= UNDO_MS) (S.no[S.src] = S.no[S.src] || []).push(e.id); // (taken out of what follows; all: by Clear)
    S.rest = S.rest.filter((e) => !e.gone || now - e.gone < UNDO_MS); if (S.rest.length !== m) changed = true;
    const n = S.list.filter((e) => e.drop).length;
    if (n) { S.done -= n; S.list = S.list.filter((e) => !e.drop); }
    return changed;
  };
  setInterval(() => {
    if (drag) return;
    let again = false;
    if (S.list.some((e) => e.gone) || S.rest.some((e) => e.gone)) { load(); if (purge(Date.now())) again = true; save(); }
    if (cleared && Date.now() - cleared.ts > UNDO_MS) { cleared = null; again = true; }
    if (again) { draw(); dropped = Date.now(); } // (a click meant for an Undo that just went doesn't play the row that came in its place)
    for (const n of panel.querySelectorAll(".pl-count")) n.textContent = left(+n.dataset.from);
  }, 250);
  const left = (from) => `${Math.max(1, Math.ceil((UNDO_MS - (Date.now() - from)) / 1000))} s`; // (the seconds left to undo)
  const count = (from) => el("span", { class: "pl-count", "data-from": from }, left(from));
  addEventListener("storage", (e) => { if (e.key === KEY) { load(); draw(); } });

  /* plays the entry u: it moves to the place right after what has been played; the ones jumped over stay to come */
  function start(u, turnOn) {
    load(); take(u);
    const k = at(u); if (k < 0) return;
    const was = active();
    if (was && cur.u === u) { S.done = k; } else {
      const [e] = S.list.splice(k, 1);
      if (k < S.done) S.done--;
      if (was) S.done++; // (the one playing until now has been played)
      S.list.splice(S.done, 0, e);
    }
    go(turnOn);
  }
  function autoOn() { if (!autoplay) $("#autoBtn").click(); }
  function go(turnOn) { // list[done] plays
    const e = S.list[S.done], tr = e && trOf(e);
    if (!tr) return;
    delete e.gone; e.p = Date.now();
    cur = { u: e.u, tr }; ended = null;
    save(); rebuild();
    if (turnOn) autoOn();
    reveal = turnOn ? "now" : "auto"; glide = Date.now(); // (now: pressed in the list; auto: Next, Prev or the one before it ended)
    busy = true; try { play(Q, live.findIndex((x) => x.u === e.u)); } finally { busy = false; }
    draw();
  }
  function step(d, auto) { // Next / Prev / the track ended
    load();
    if (d < 0 && !active()) return;
    if (d > 0) {
      let e = S.list.slice(S.done + (active() ? 1 : 0)).find((x) => ok(x) && (!auto || playable(trOf(x))));
      if (!e) e = S.rest.find((x) => ok(x) && playable(trOf(x))); // (the list has run out: on with what follows)
      if (e) start(e.u); else if (auto && cur) ended = cur.u; // (at the end: it stops)
      return;
    }
    let k = S.done - 1; while (k >= 0 && !ok(S.list[k])) k--;
    if (k < 0) return;
    S.done = k; cur = null; // (the one playing goes back to being the next)
    go();
  }
  const pick = (i) => { // (from the player's own list of tracks: play(Q, i))
    if (busy) return false;
    const e = live[i]; if (e) start(e.u, true);
    return true;
  };
  const newU = () => Math.random().toString(36).slice(2, 10);
  function take(u) { // one of those that follow by themselves becomes one of the list's own, at its end
    const k = S.rest.findIndex((e) => e.u === u); if (k < 0) return false;
    const l = lastOf(), e = S.rest.splice(k, 1)[0]; e.t = l ? l.t || 0 : Date.now(); if (S.src) e.src = S.src; // (as the one it followed)
    S.list.push(e); return true;
  }
  function adoptAll(tagged) { // (the shown ones and the rest of them)
    load(); index();
    const many = S.rest.filter((x) => ok(x) && (!tagged || userTagged(trOf(x)))).length;
    if (isLinked() && !sure("rest" + tagged, many)) { const b = document.activeElement; panel.querySelectorAll(".pl-from-btns .pl-word").forEach((x) => { if (x === b || x.textContent === (tagged ? "Add with tags" : "Add all")) x.textContent = `Add ${many}?`; }); setTimeout(() => draw(true), 4000); return; }
    for (const e of S.rest.filter((x) => ok(x) && (!tagged || userTagged(trOf(x))))) take(e.u);
    moved = true; save(); draw();
  }
  function adopt(u) { load(); if (!take(u)) return; moved = true; save(); draw(); }
  /* a track pressed on a page (its title, or anywhere in its box): it's added at the end (another press takes it out again, as + Playlist);
     pressed twice it plays right away, and so it does while nothing plays (or it's paused) */
  let tapped = null;
  function tap(t, i, tr) {
    const twice = again(tr.id), at0 = Date.now(), goesOn = !phone() && left1() && !paused() && S.list.slice(S.done).some(ok), // (outside the playlist, with others waiting in it already)
      k0 = S.done + (active() ? 1 : 0), old = S.list.slice(k0).find((x) => x.id === tr.id && !x.gone);
    click = { id: tr.id, at: at0 };
    const mark = (e) => { const src = srcOf(t, tr.id); e.t = Date.now(); if (src) e.src = src; else delete e.src; };
    if (twice || (!active() && !goesOn) || (active() && ended === cur.u) || paused()) {
      let e = (twice && tapped && S.list.find((x) => x.u === tapped)) || S.list.slice(k0).find((x) => x.id === tr.id); tapped = null; // (the first tap added it, or took it out: it plays either way)
      if (!e) { e = { u: newU(), id: tr.id }; S.list.push(e); }
      delete e.gone; mark(e); save(); start(e.u, true); return;
    }
    if (old) { tapped = old.u; lastAdd = 0; press(tr); return; }
    lastAdd = 0; press(tr, t); const e = S.list.slice(S.done).filter((x) => x.id === tr.id && !x.gone).pop(); tapped = e ? e.u : null;
  }
  /* the same on its picture (Playlist mode): it comes next; with nothing playing from the playlist (or paused), or pressed twice, it plays right away.
     Returns true when it was dealt with here */
  const PICS = ".chip, .thumb, .mini, .side-thumb, .tp-mini, .tp-thumb"; let pic = false;
  document.addEventListener("click", (e) => { pic = !!(e.target.closest && e.target.closest(PICS)); setTimeout(() => { pic = false; }, 0); }, true);
  document.addEventListener("click", (e) => { // (the parts of a track's box that aren't a button: they add it too)
    if (e.defaultPrevented || !document.body.classList.contains("pl-playlist") || !e.target.isConnected) return;
    const n = e.target.closest("#threads .head-row[data-k], #threads .track[data-k]"); if (!n || e.target.closest("button, a, input, textarea, select, label, form, .tag, .edit-wrap, .when-link, .chip")) return;
    if (n.matches(".row-plays") && !e.target.closest(".row-links")) return; // (does so itself)
    const a = trackAt(n.dataset.k); if (a) play(a.t, a.i);
  });
  let click = { id: null, at: 0 };
  const again = (id) => click.id === id && Date.now() - click.at < 450; // (the second press of a double click)
  const paused = () => { const b = $("#playBtn"); return !b.disabled && b.textContent !== "Pause" && !b.classList.contains("loading"); };
  function pressed(t, i) {
    const tr = t.tracks[i];
    if (busy || t.kind === "queue" || !tr || !tr.id || !document.body.classList.contains("pl-playlist")) return false;
    if (tr.platform === "bandcamp") return false;
    if (!playable(tr)) return active(); // (nothing to hear: the music goes on)
    load(); index();
    if (!pic) { tap(t, i, tr); return true; }
    const twice = again(tr.id); click = { id: tr.id, at: Date.now() };
    const goesOn = left1() && !paused() && S.list.slice(S.done).some(ok); // (outside the playlist, with others waiting in it already)
    const on = active(), k0 = S.done + (on ? 1 : 0), old = S.list.findIndex((e, k) => k >= k0 && e.id === tr.id && !e.gone);
    const e = old > -1 ? S.list.splice(old, 1)[0] : { u: newU(), id: tr.id };
    S.list.splice(k0, 0, e);
    const src = srcOf(t, tr.id); e.t = Date.now(); if (src) e.src = src; else delete e.src;
    save();
    if ((!on && !goesOn) || twice || (on && ended === cur.u) || paused()) { start(e.u, true); return true; }
    if (old > -1) moved = true;
    reveal = e.u; draw();
    return true;
  }
  function add(tr, t) {
    load();
    const u = newU();
    const src = t ? srcOf(t, tr.id) : ""; S.list.push({ u, id: tr.id, t: Date.now(), ...(src ? { src } : {}) });
    save(); reveal = u; draw();
  }
  function press(tr, t) { // (t: the tag or thread it's shown in) the button at a track: takes it out if it's still to come, otherwise adds it
    if (Date.now() - lastAdd < 400) return; // (a double click does only the one)
    lastAdd = Date.now();
    load();
    const mine = S.list.slice(S.done + (active() ? 1 : 0)).filter((e) => e.id === tr.id), there = mine.filter((e) => !e.gone);
    if (there.length) for (const e of there) e.gone = Date.now(); // (every time it's in there; Undo is in the list)
    else if (mine.length) delete mine[mine.length - 1].gone; // (just taken out: back to its place)
    else { add(tr, t); return; }
    save(); draw();
  }
  const entry = (u) => S.list[at(u)] || S.rest.find((e) => e.u === u);
  function remove(u) { load(); const e = entry(u); if (!e) return; e.gone = Date.now(); save(); draw(); }
  function undo(u) { load(); const e = entry(u); if (!e || Date.now() - e.gone < 350) return; // (not by a double click on Remove)
    delete e.gone; delete e.all; back(u); save(); draw(); }
  function next(u) { // to the front of what comes
    load();
    const k = at(u); if (k < 0) return;
    const [e] = S.list.splice(k, 1);
    if (k < S.done) S.done--;
    S.list.splice(S.done + (active() ? 1 : 0), 0, e);
    moved = true; save(); draw();
  }
  function moveBefore(u, before) { // dropped somewhere else in what comes
    load();
    const k = at(u); if (k < 0) return;
    const [e] = S.list.splice(k, 1);
    if (k < S.done) S.done--;
    let j = before ? at(before) : S.list.length; if (j < 0) j = S.list.length;
    S.list.splice(Math.max(j, S.done + (active() ? 1 : 0)), 0, e);
    save(); draw(true);
  }
  /* Clear: as Remove pressed at every track (played ones too), but not the one playing, unless it's the only one left: then that goes
     as well (the music goes on in the player, outside the playlist), and what follows with it, as when nothing plays. Each can be kept with its own Undo; the Undo at
     the top brings back all that are still on their way out */
  const alone = () => !active() || !S.list.slice(S.done + 1).some(ok);
  const clearable = () => { const all = alone(); return [...S.list.filter((e, k) => !e.gone && (all || k !== S.done)), ...(all ? S.rest.filter((e) => !e.gone) : [])]; };
  function clear() {
    if (Date.now() - swapped < 400) return; swapped = Date.now();
    load();
    const l = clearable(), now = Date.now(); if (!l.length) return;
    const keep = active() && alone() ? cur : null;
    if (keep) letGo();
    for (const e of l) { e.gone = now; e.all = 1; }
    cleared = { ts: now, us: l.map((e) => e.u), keep };
    save(); draw();
  }
  const L = { id: "queue-left", kind: "queue", name: "", tracks: [] }; // (what the player plays then: that one track)
  const left1 = () => !!(playing && playing.thread === L);
  function letGo() { ended = null; L.tracks = [cur.tr]; playing.thread = L; playing.index = 0; cur = null; }
  function back(u) { // its Undo: it's the one playing again
    const k = cleared && cleared.keep; if (!k || k.u !== u || !left1()) return;
    const i = at(u); if (i < 0) return;
    const [e] = S.list.splice(i, 1); if (i < S.done) S.done--; S.list.splice(S.done, 0, e); cur = k; playing.thread = Q; cleared.keep = null;
  }
  function unclear() {
    if (Date.now() - swapped < 400) return; swapped = Date.now();
    load();
    const us = new Set(cleared.us), k = cleared.keep; if (k) back(k.u); cleared = null;
    for (const e of [...S.list, ...S.rest]) if (us.has(e.u)) { delete e.gone; delete e.all; }
    save(); draw();
  }

  /* ---- the player's view of it ---- */
  function rebuild() {
    index();
    derive();
    live = S.list.filter(ok);
    Q.tracks = live.map(trOf);
    if (left1()) { $("#threadBtn").textContent = ""; $("#prevBtn").disabled = true; $("#nextBtn").disabled = !S.list.slice(S.done).some(ok); }
    if (!active()) return;
    const i = live.findIndex((e) => e.u === cur.u); if (i < 0) return;
    cur.tr = Q.tracks[i]; playing.index = i;
    if (busy) return;
    $("#threadBtn").textContent = `${i + 1} of ${live.length}${phone() ? "" : " in the playlist"}`;
    $("#prevBtn").disabled = i === 0; $("#nextBtn").disabled = i === live.length - 1 && !S.rest.some(ok);
  }
  function marked() { // (the track playing from the playlist is marked on the page too)
    if (active()) for (const r of document.querySelectorAll("#threads [data-k]")) { const a = trackAt(r.dataset.k); if (a && a.tr && a.tr.id === cur.tr.id) r.classList.add("playing"); }
    if (!busy) draw(); // (else go() draws)
  }

  /* ---- Playlist / Edit (level 1; the others always have the playlist) ---- */
  const mode = () => { if (level() !== 1 || phone()) return "playlist"; try { return localStorage.getItem(MODE) === "edit" ? "edit" : "playlist"; } catch { return "playlist"; } };
  const setMode = (m) => { try { localStorage.setItem(MODE, m); } catch {} if (m === "playlist") { autoOn(); reveal = active() ? "now" : "first"; } hold(() => { drawLockOpts(); drawBrowse(); draw(true); }); };
  function hold(change) { // the post on screen stays where it is while things above it come and go
    const top = contentTop(), n = [...document.querySelectorAll("#threads [data-k], #threads .tg-card, #threads > *")].find((x) => { const b = x.getBoundingClientRect(); return b.height && b.top >= top - 2; }), y = n && n.getBoundingClientRect().top;
    change();
    if (n && pageY() > 0) holdAt(n, () => y);
  }
  document.addEventListener("keydown", (e) => { // Tab: between Playlist and Edit mode (not while something is being typed or edited)
    if (e.key !== "Tab" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || level() !== 1 || phone() || innerWidth < 966) return;
    if (e.target.closest && e.target.closest("input:not(#q), textarea, select, [contenteditable], form, .edit-wrap, .add-form, dialog")) return;
    e.preventDefault(); setMode(mode() === "edit" ? "playlist" : "edit");
  });
  const modeBtns = () => { // (one button, saying what it changes to, as Hide / Show tags beside it)
    const m = mode(), to = m === "edit" ? "playlist" : "edit";
    return el("button", { type: "button", class: "btn ghost pl-mode", "aria-label": to === "edit" ? "Edit mode" : "Playlist mode", tabindex: $("#lock").classList.contains("opts-open") ? 0 : -1, onclick: () => setMode(to) },
      el("span", { class: to === "edit" ? "on" : "" }, "Edit mode"), el("span", { class: to === "playlist" ? "on" : "" }, "Playlist mode"));
  };

  /* ---- the button at each track ---- */
  const svg = (d) => { const s = el("span", { class: "pl-i", "aria-hidden": "true" }); s.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; return s; };
  const CHECK = '<path d="m3.5 8.5 3 3 6-7"/>';
  const NAMES = { off: ["+ Playlist", "Add to playlist"], on: ["✓ Playlist", "Remove from the playlist"], now: ["Playing", "Playing, add to the playlist again"], played: ["✓ Played", "Played, add to the playlist again"] };
  const states = () => { // (each track's: on while it's still to come, now while it plays, played after that)
    const m = new Map(), k = S.done + (active() ? 1 : 0);
    S.list.forEach((e, i) => { if (!e.gone && m.get(e.id) !== "on") m.set(e.id, i < k ? "played" : "on"); });
    if (active()) m.set(cur.tr.id, "now"); else if (left1() && !m.has(L.tracks[0].id)) m.set(L.tracks[0].id, "now");
    return m;
  };
  const label = (b, st = "off") => { b.dataset.st = st; b.setAttribute("aria-label", NAMES[st][1]); };
  function addBtn(tr) {
    if (!canAdd(tr)) return null;
    const b = el("button", { type: "button", class: "linkbtn pl-add", "data-tid": tr.id, onclick: (e) => { e.stopPropagation(); const n = b.closest("[data-k]"), a = n && trackAt(n.dataset.k); press(byId.get(tr.id) || tr, a && a.t); } },
      ...Object.keys(NAMES).map((k) => el("span", { "data-is": k }, k === "now" ? el("i", { class: "pl-playing", "aria-hidden": "true" }) : null, NAMES[k][0]))); // (all take their room, so nothing shifts)
    label(b, states().get(tr.id));
    return b;
  }

  /* Tags: + Playlist on a tag's box: all its tracks, in the order (and years) its list has; again: takes them out */
  const inTag = (t) => tagPlaylist(t).tracks.filter((tr) => tr.id && canAdd(tr));
  const tagIn = (t, st) => { const l = inTag(t); return l.length > 0 && l.every((tr) => ["on", "now"].includes(st.get(tr.id))) && l.some((tr) => st.get(tr.id) === "on"); };
  const labelTag = (b, st) => { const t = threads.find((x) => x.kind === "tag" && x.name === b.dataset.tag), on = !!t && tagIn(t, st); b.classList.toggle("on", on); b.textContent = on ? "✓ Playlist" : "+ Playlist"; };
  function tagBtn(t, line) { // (line: on the tag's own page, at the end of the line with Shuffle)
    const b = el("button", { type: "button", class: "linkbtn pl-tag", "data-tag": t.name, "aria-label": "All of " + t.name + " to the playlist", onclick: (e) => {
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - lastAdd < 400) return; lastAdd = Date.now();
      load(); index();
      if (isLinked() && !tagIn(t, states()) && !sure("tag " + t.name, inTag(t).length)) { b.textContent = `Add ${inTag(t).length}?`; setTimeout(() => labelTag(b, states()), 4000); lastAdd = 0; return; }
      const st = states(), l = inTag(t), k0 = S.done + (active() ? 1 : 0);
      if (tagIn(t, st)) { const ids = new Set(l.map((x) => x.id)); S.list.forEach((x, k) => { if (k >= k0 && ids.has(x.id) && !x.gone) x.gone = Date.now(); }); }
      else {
        const ids = new Set(l.filter((x) => !["on", "now"].includes(st.get(x.id))).map((x) => x.id));
        S.list = S.list.filter((x, k) => k < k0 || !x.gone || !ids.has(x.id)); // (just taken out: not twice in there)
        const src = srcOf(tagPlaylist(t)), now = Date.now(); for (const id of ids) S.list.push({ u: newU(), id, t: now, src });
      }
      save(); draw();
    } }, "+ Playlist");
    labelTag(b, states());
    if (line) b.className = b.className.replace("pl-tag", "pl-tag pl-tag-line");
    return b;
  }

  /* ---- the panel ---- */
  const mins = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  let sel = null;
  /* "Playlist" pressed: the genres instead of the tags; back after a minute, and when the playlist opens or closes */
  let byGenre = false, byGenreime = null;
  function flipTags(on) { clearTimeout(byGenreime); if (on) byGenreime = setTimeout(() => { flipTags(false); draw(true); }, 60000); byGenre = on; }
  const genresAt = (tr) => { const x = extra[tr.url] || {}; return x.gm || (x.g || []).map(sameGenre); };
  const heading = () => (level() <= 2 ? el("button", { type: "button", class: "pl-title", "aria-pressed": String(byGenre), "aria-label": "Playlist, genres under the tracks", onclick: () => { flipTags(!byGenre); panel.querySelectorAll(".pl-scr").forEach((n) => { n.scrollLeft = 0; }); draw(true); } }, el("b", {}, "Playlist")) : el("b", {}, "Playlist"));
  const dot = () => el("span", { class: "pl-dot" }, "·");
  const word = (name, fn) => el("button", { type: "button", class: "pl-word", onclick: (e) => { e.stopPropagation(); sel = null; fn(); } }, name);

  function row(e, st, no) { // (st: played, now, next or rest; no: its number among those to come)
    const tr = trOf(e), x = info(tr), u = e.u, ph = phone(), dur = lenOf(tr) ? fmtTime(lenOf(tr)) : "", tags = level() <= 3, names = !tags ? [] : byGenre ? [...new Set(genresAt(tr))] : shownTags(tr).filter((g) => !isPlaylist(g) && !isAutoTag(g)), here = st === "now" && active(), via = here && viaOn(lastOf()) ? S.via.key : "",
      tg = names.map((g) => (here ? el("button", { type: "button", class: "pl-tg", "aria-pressed": String(via === (byGenre ? "genre:" : "tag:") + g), "aria-label": "Then from " + g, onclick: (ev) => { ev.stopPropagation(); pickTag(g); } }, g) : el("span", { class: "pl-tg" }, g))), len = tags ? [el("span", { class: "pl-dur" }, dur), ...tg] : dur, now = st === "now"; // (the length and the tags; without a login no tags are shown anywhere)
    const sub = e.gone ? [el("span", {}, "Removed"), word("Undo", () => undo(u)), count(e.gone)]
      : now ? el("span", { class: "pl-tags" }, el("span", { class: "pl-time pl-dur" }, dur), tg.length ? el("span", { class: "pl-scr" }, tg) : null)
      : [el("span", { class: "pl-len" }, len), el("span", { class: "pl-words" }, st === "rest" ? [word("Add", () => adopt(u)), word("Remove", () => remove(u))] : [word("Play next", () => next(u)), // (a played one can only be played again)
          st === "next" ? [word("Remove", () => remove(u)), el("span", { class: "pl-word pl-move", "data-grip": "" }, "Move")] : null].flat())];
    const press = () => (now ? toggle() : start(u, true)); // (the one playing: pause, and play on)
    return el("div", { class: ["side-row pl-row", st, u === sel && "sel", e.gone && "gone", x.dead && "dead"].filter(Boolean).join(" "), "data-u": u, role: "button", tabindex: "0",
        onclick: (ev) => { // only the picture plays; the rest of the one playing scrolls back to where it's at the top
          if (e.gone || ev.target.closest("button, .pl-words") || Date.now() - dropped < 250) return;
          if (ev.target.closest(".pl-th")) press(); else if (now) toNow(); else if (phone()) select(u); },
        onkeydown: (ev) => { if (ev.key === "Enter" && ev.target === ev.currentTarget && !e.gone) { ev.preventDefault(); press(); } } },
      now ? el("span", { class: "pl-bg" }) : null,
      el("span", { class: "pl-th" }, img(x.thumb, "side-thumb"), no ? el("span", { class: "pl-nth" }, String(no)) : st === "played" && !e.gone ? el("span", { class: "pl-nth" }, svg(CHECK)) : null),
      el("span", { class: "browse-text" }, el("span", { class: "side-name" }, x.title), el("span", { class: "browse-date pl-sub" }, sub), now ? el("span", { class: "pl-prog" }, el("i", {})) : null));
  }
  // sel: (a phone: the row whose words show, after a tap on it; elsewhere the pointer does that)
  function select(u) { sel = sel === u ? null : u; for (const n of panel.querySelectorAll(".pl-row")) n.classList.toggle("sel", n.dataset.u === sel); }
  // where a row is in the list by itself (the one playing may be held at the top or bottom, so: from the row before it)
  const topOf = (n) => { const l = n.parentNode, p = n.previousElementSibling; return l.getBoundingClientRect().top - l.scrollTop + (p && p.offsetHeight ? p.offsetTop - (p.offsetParent === l ? 0 : l.offsetTop) + p.offsetHeight + 2 : 0); }; // (by its place in the page, not where it's drawn: rows may be on the move)
  function toNow() {
    const l = panel.querySelector(".pl-list"), n = l && l.querySelector(".pl-row.now"); if (!n) return;
    l.scrollTo({ top: l.scrollTop + topOf(n) - l.getBoundingClientRect().top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function toggle() { // (a pause or play sign over the picture shows what the press did, and fades)
    const b = $("#playBtn"); if (b.disabled) return;
    const on = b.textContent !== "Pause";
    b.click();
    const th = panel.querySelector(".pl-row.now .pl-th"); if (!th) return;
    th.querySelectorAll(".pl-flash").forEach((n) => n.remove());
    const f = el("span", { class: "pl-flash", "aria-hidden": "true" });
    f.innerHTML = `<svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor">${on ? '<path d="M5 2.8v10.4L13.2 8z"/>' : '<path d="M4 3h2.8v10H4zM9.2 3H12v10H9.2z"/>'}</svg>`;
    th.append(f);
    f.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none", offset: .15 }, { opacity: 1, transform: "none", offset: .5 }, { opacity: 0, transform: "scale(1.15)" }], { duration: 800, easing: "ease-out" }).onfinish = () => f.remove();
  }

  /* While the list is at the track playing (or the first to come) or further down, what has been played is folded away: the
     list really starts there and is only as high as it needs to be, so scrolling up stops there like at any top. A new scroll up from there opens it again. */
  const listOf = () => panel.querySelector(".pl-list"), folded = (l) => l.classList.contains("folded");
  const setTop = (l, y) => { if (Math.abs(l.scrollTop - y) > .5) l.scrollTop = y; };
  const headOf = (l) => l.querySelector(".pl-row.now") || first(l); // (the one playing, or the first to come)
  const ph = () => phone() && open; let touching = false, undrawn = false, ran = 0; // (ran: when it last moved)
  function fold() {
    const l = listOf(), n = l && headOf(l);
    if (!n || panel.hidden || drag || folded(l) || !l.querySelector(".pl-row.played") || touching || !(ph() || matchMedia("(hover: hover)").matches)) return;
    const y = l.scrollTop - (topOf(n) - l.getBoundingClientRect().top + l.scrollTop);
    if (y < -1 || (ph() && y < NEAR)) return; // (looking at what has been played; a phone: see touchstart)
    if (ph()) { // the list gets as much shorter as is hidden. At its end an iPhone would then stand past it, jump and scroll back: so first the same room at the end, and that goes once the list stands in its new place
      const rm = l.querySelector(".pl-room"), h = topOf(n) - l.getBoundingClientRect().top + l.scrollTop + (rm ? rm.offsetHeight + 2 : 0);
      l.append(el("div", { class: "pl-fill", style: `height:${Math.max(0, h - 2)}px` })); emptyFill();
    }
    l.classList.add("folded"); setTop(l, Math.max(0, y));
  }
  let fillT = null;
  function emptyFill() { clearTimeout(fillT); fillT = setTimeout(() => { if (touching || Date.now() - ran < 150) { emptyFill(); return; } panel.querySelectorAll(".pl-fill").forEach((n) => n.remove()); }, 160); }
  function unfold() {
    const l = listOf(); if (!l || !folded(l)) return;
    const y = l.scrollTop; l.querySelectorAll(".pl-fill").forEach((n) => n.remove());
    l.classList.remove("folded");
    setTop(l, y + topOf(headOf(l)) - l.getBoundingClientRect().top + l.scrollTop);
  }
  /* Scrolling up stops at the track playing; a new scroll up from there shows what has been played.
     w: the scroll going on. at: its last event; low: the weakest it's been since its strongest (peak); since: when the
     list came to the top; late: the browser no longer lets it be stopped; top: it began at the top; drive: it's moved from here */
  let settle = null;
  const NEAR = 24; // (this close to the track playing counts as being there: it's held at the top anyway, so it can't be seen)
  const w = { at: 0, peak: 0, low: 0, since: 0, late: false, top: false, drive: false };
  const later = () => { clearTimeout(settle); settle = setTimeout(rest1, phone() ? 90 : 160); }; // (once the list lies still)
  const above = (l) => { const n = headOf(l); return n ? topOf(n) - l.getBoundingClientRect().top : 0; }; // (how much of what has been played shows)
  function rest1() {
    const l = listOf(); if (!l || panel.hidden || drag || touching) return;
    if (undrawn) { undrawn = false; ran = 0; draw(true); return; } // (what changed meanwhile)
    if (folded(l)) { if (ph() && l.scrollTop < NEAR) unfold(); return; }
    const y = above(l);
    if (y > 1 && y <= NEAR && l.querySelector(".pl-row.played") && (ph() || matchMedia("(hover: hover)").matches)) { toNow(); return; } // (only a sliver of the last one played: back, and folded when it's there)
    fold();
  }
  panel.addEventListener("scroll", (e) => { if (e.target.matches && e.target.matches(".pl-list")) ran = Date.now(); later(); }, true);
  panel.addEventListener("wheel", (e) => {
    const l = e.target.closest(".pl-list"); if (!l || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    later();
    const t = performance.now(), dy = e.deltaY * (e.deltaMode ? 16 : 1), d = Math.abs(dy), up = dy < 0;
    // a new scroll: after a pause; when the browser lets it be stopped again (new fingers on the pad); or when it grows again while running out, with the list at the top for a moment
    const fresh = t - w.at > 160 || (w.late && e.cancelable) || (!w.late && w.peak > 25 && w.low < w.peak * .4 && d > w.low * 1.5 + 3 && w.since && t - w.since > 120);
    if (up && !folded(l) && !(w.drive && !fresh && above(l) > -NEAR) && above(l) < 1) { w.drive = w.top = false; fold(); } // (on the way up from further down: the top is where the track playing is, also while an earlier scroll still ran)
    const top = l.scrollTop < 1; if (!top) w.since = 0; else if (!w.since) w.since = t;
    if (fresh) { w.peak = w.low = d; w.top = l.scrollTop < NEAR; w.drive = false; }
    else if (!w.drive && !up) w.top = false;
    w.at = t; w.late = !e.cancelable;
    if (d > w.peak) w.peak = w.low = d; else w.low = Math.min(w.low, d);
    if (up && w.top && folded(l)) { unfold(); w.drive = true; w.since = 0; } // (this scroll began at a top that has just moved: it's moved from here)
    if (!w.drive) return;
    l.scrollTop += dy;
    if (e.cancelable) e.preventDefault(); else w.drive = false; // (can't be stopped: the browser takes it from here)
  }, { passive: false });
  /* fingers: nothing in the list may change while one is down or the list still runs, or the browser drops the scroll. So it's
     done beforehand, once it lies still: at the track playing, what has been played is already there above it (the next swipe goes
     there); further down it's folded away (a swipe up stops at the track playing) */
  panel.addEventListener("touchstart", (e) => { if (!e.target.closest(".pl-list")) return; touching = true; clearTimeout(settle); }, { passive: true });
  for (const ev of ["touchend", "touchcancel"]) addEventListener(ev, (e) => {
    if (!touching || e.touches.length) return; touching = false; later();
  }, { passive: true });
  panel.addEventListener("keydown", (e) => { const l = listOf(); if (["ArrowUp", "PageUp", "Home"].includes(e.key) && l && folded(l) && l.scrollTop < 1) unfold(); });

  function draw(still) {
    if (drag) return;
    if (ph() && (touching || Date.now() - ran < 150)) { undrawn = true; later(); return; } // (not while a finger is down or it still runs: see rest1)
    unfold(); paint(still); fold(); hover();
  }
  /* The rows are made anew each time, and the browser only notices after a moment that the pointer is on one: until then
     that row is told (.hov), or its length would flash where the words are. While rows fly past, none of them reacts */
  let at0 = null, moved = false, still0 = 0; // (at0: where the pointer is; moved: a row was sent somewhere else; still0: when the rows lie still again)
  document.addEventListener("pointermove", (e) => { at0 = e.pointerType === "mouse" ? [e.clientX, e.clientY] : null; panel.querySelectorAll(".hov").forEach((n) => n.classList.remove("hov")); }, true);
  document.documentElement.addEventListener("mouseleave", () => { at0 = null; });
  function hover() {
    const l = listOf(), wait = still0 - Date.now(); if (!l || panel.hidden) return;
    if (wait > 0) { l.classList.add("sliding"); setTimeout(() => l.classList.remove("sliding"), wait + 120); return; }
    const n = at0 && document.elementFromPoint(...at0), row = n && n.closest(".pl-row"); if (!row || !l.contains(row)) return;
    l.classList.add("fresh"); row.classList.add("hov");
    requestAnimationFrame(() => requestAnimationFrame(() => l.classList.remove("fresh")));
    setTimeout(() => row.classList.remove("hov"), 400);
  }
  /* What a row looks like changes softly: greyed out and ticked off while it shrinks to its place (grow), back again on
     its way to what comes, crossed out and back */
  let shown = new Map(); const fading = new Map(); // (each row's state on screen; the changes going on: when they end)
  const FADE = 280;
  function looks(states) { // the rows about to change, as they are now
    const out = new Map(), t = Date.now();
    for (const [u, end] of fading) if (end <= t) fading.delete(u);
    for (const n of panel.querySelectorAll(".pl-list [data-u]")) {
      const u = n.dataset.u, a = shown.get(u), b = states.get(u); if (!a || !b || (a === b && !fading.has(u))) continue;
      const pic = getComputedStyle(n.querySelector(".side-thumb")), text = getComputedStyle(n.querySelector(".browse-text")), name = getComputedStyle(n.querySelector(".side-name"));
      out.set(u, { a, b, bg: getComputedStyle(n).backgroundColor, pic: pic.opacity, filter: pic.filter, text: text.opacity, color: name.color, line: name.textDecorationLine !== "none", badge: n.querySelector(".pl-nth:not(.off)") });
    }
    return out;
  }
  function fade(list, from, flying) { // (offset 0: from how it was, to how it is now)
    const t = Date.now();
    for (const [u, f] of from) {
      const n = list.querySelector(`[data-u="${u}"]`); if (!n) continue;
      if (flying && f.a === "now") continue; // (it fades on its way there)
      if (f.a !== f.b) fading.set(u, t + FADE);
      const o = { duration: Math.max(1, fading.get(u) - t), easing: "ease", fill: "backwards" };
      if (f.a !== f.b && f.bg !== "rgba(0, 0, 0, 0)" && f.b === "next" && f.a === "played") n.animate([{ backgroundColor: f.bg, offset: 0 }], { ...o, duration: SLIDE }); // (the pointer was on it: it leaves that behind)
      const name = n.querySelector(".side-name"), th = n.querySelector(".pl-th"), badge = th.querySelector(".pl-nth"), line = getComputedStyle(name).textDecorationLine !== "none";
      n.querySelector(".side-thumb").animate([{ opacity: f.pic, filter: f.filter, offset: 0 }], o);
      n.querySelector(".browse-text").animate([{ opacity: f.text, offset: 0 }], o);
      name.animate([{ color: f.color, offset: 0 }], o);
      if (line && !f.line) name.animate([{ textDecorationColor: "transparent", offset: 0 }], o);
      if (!line && f.line) name.animate([{ textDecorationLine: "line-through", textDecorationColor: f.color }, { textDecorationLine: "line-through", textDecorationColor: "transparent" }], o);
      if (f.a.includes("gone") !== f.b.includes("gone")) n.querySelector(".pl-sub").animate([{ opacity: 0, offset: 0 }], o);
      if (badge) badge.animate([{ opacity: 0, offset: 0 }], o);
      if (f.badge) { const b = f.badge; b.classList.add("off"); if (f.a.startsWith("played")) b.style.opacity = .75; th.append(b); b.animate([{}, { opacity: 0 }], { ...o, fill: "both" }).onfinish = () => b.remove(); }
    }
  }
  /* A track pressed on the page whose place in the list isn't in sight: the list stays where it is, and the track shows up under the one
     playing (a copy: the row itself is in its place further up), or at the bottom when its place is further down, with time to remove
     it again or play it next, and fades away. The pointer on it holds it */
  let toast = null; // {u, box, t, low} (low: at the bottom)
  const STAY = 3000, AWAY = 600;
  const offToast = () => { if (!toast) return; clearTimeout(toast.t); if (toast.box) toast.box.remove(); toast = null; };
  function away(ms) {
    if (!toast) return; clearTimeout(toast.t); const box = toast.box;
    toast.t = setTimeout(() => { if (box.matches(":hover")) { away(600); return; } const a = box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: AWAY, easing: "ease", fill: "forwards" });
      box.addEventListener("pointerenter", () => { if (toast && toast.box === box) { a.cancel(); away(600); } }, { once: true });
      a.onfinish = () => { if (toast && toast.box === box) offToast(); }; }, ms);
  }
  function showToast(list, fresh) { // (made anew with the list)
    if (!toast) return;
    const e = S.list.find((x) => x.u === toast.u), low = toast.low, now = list.querySelector(".pl-row.now"), k = e ? S.list.indexOf(e) : -1, k0 = S.done + (active() ? 1 : 0);
    if (!e || (!now && !low) || e.gone || k < k0) { // (gone from there: the copy goes too, softly)
      const box = toast.box; offToast(); if (!box) return;
      panel.append(box); box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease", fill: "forwards" }); setTimeout(() => box.remove(), 450); return; // (there a little longer than seen: a double click on Remove doesn't reach the row under it)
    }
    const old = toast.box, n = row(e, "next", S.list.slice(k0, k + 1).filter(ok).length); n.removeAttribute("data-u");
    n.querySelector(".pl-words").replaceChildren(...(low ? [word("Play next", () => { const box = toast && toast.box; if (box) { toast.box = null; offToast(); setTimeout(() => box.remove(), 450); box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease", fill: "forwards" }); } reveal = e.u; next(e.u); if (box) panel.append(box); })] : []),
      word("Remove", () => { load(); const i = at(e.u); if (i >= S.done + (active() ? 1 : 0)) S.list.splice(i, 1); save(); draw(); })); // (at once, without an Undo)
    const box = el("div", { class: "pl-list pl-toast" + (low ? " low" : ""), style: `left:${list.offsetLeft}px;width:${list.clientWidth}px;` + (low ? "" : `top:${list.offsetTop + now.offsetHeight + 2}px`) }, n);
    box.addEventListener("wheel", (ev) => { list.scrollTop += ev.deltaY; }, { passive: true });
    toast.box = box; if (old) old.remove(); panel.append(box);
    if (low) { const held = now && now.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom - 3 ? now.offsetHeight + 2 : 0; box.style.top = list.offsetTop + list.clientHeight - held - box.offsetHeight + "px"; } // (above the one playing, when that's held at the bottom)
    if (fresh) for (const q of [".pl-th", ".browse-text"]) n.querySelector(q).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: "ease-out" });
    if (fresh) n.animate([{ background: "var(--surface-2)" }, { background: "var(--bg)" }], { duration: 900, easing: "ease-out" });
    away(STAY);
  }
  const REST_MAX = 40; // (that many of what follows are shown; the archive can have thousands)
  const first = (l) => l.querySelector(".pl-row.next") || l.querySelector(".pl-row.rest");
  const headBtn = () => { const b = $("#addBtn"), t = document.body.classList.contains("pl-random") ? "Random" : "Add track"; if (b.textContent !== t) b.textContent = t; }; // (Playlist mode: Random in its place)
  function paint(still) {
    if (ended && !active()) { load(); const k = at(ended); ended = null; if (k === S.done) { S.done++; save(); } } // (the last one played to its end, and the player went on to something else or was closed)
    rebuild();
    const st0 = states(); corner();
    const nth = new Map(); S.list.slice(S.done + (active() ? 1 : 0)).filter(ok).forEach((e, k) => { if (!nth.has(e.id)) nth.set(e.id, k + 1); });
    document.querySelectorAll(".pl-add").forEach((b) => {
      label(b, st0.get(b.dataset.tid));
      const h = b.closest(".head-row"), n = h ? h.querySelector(".thumb") : b.closest(".track"); if (n) n.dataset.nth = nth.get(b.dataset.tid) || ""; // (a phone: its number in the playlist, on its picture)
    });
    document.querySelectorAll(".pl-tag").forEach((b) => labelTag(b, st0));
    const ph = phone(), wide = ph || innerWidth >= 966, m = mode();
    document.body.classList.toggle("pl-playlist", wide && m === "playlist");
    const act = active(), rows = S.list.filter((e) => trOf(e));
    const follows = S.rest.filter((e) => trOf(e)), rest = follows.slice(0, REST_MAX), withTags = level() <= 3 ? follows.filter((e) => userTagged(trOf(e))).length : 0, some = withTags > 0 && withTags < follows.length; // (some: only when it makes a difference)
    document.body.classList.toggle("pl-random", wide && !ph && m === "playlist"); headBtn();
    const empty = !rows.length && !rest.length && !cleared;
    if (!wide || m !== "playlist" || (ph ? !open : empty)) { if (!panel.hidden) flipTags(false); panel.hidden = true; offToast(); swap(); return; }
    const old = panel.querySelector(".pl-list"), y = old ? old.scrollTop : 0, was = new Map();
    if (!panel.hidden && !still) for (const r of panel.querySelectorAll("[data-u]")) was.set(r.dataset.u, r.getBoundingClientRect().top);
    const leaving = old && !panel.hidden && !still && Date.now() - glide < 100 // (another track plays: what the rows looked like just before)
      ? { clip: old.getBoundingClientRect(), now: old.querySelector(".pl-row.now"), shape: new Map([...old.querySelectorAll(".pl-row")].filter((n) => n.matches(".now") || n.dataset.u === cur.u).map((n) => [n.dataset.u, shape(n)])) } : null;
    const st = (e) => { const k = S.list.indexOf(e); return k < S.done ? "played" : k === S.done && act ? "now" : "next"; };
    const coming = rows.filter((e) => st(e) === "next" && !e.gone);
    const sum = coming.length || cleared || !act ? coming : [S.list[S.done]]; // (nothing to come: the one playing)
    let no = 0; const lb = linkBtn();
    const states1 = new Map([...rows.map((e) => [e.u, st(e) + (e.gone ? " gone" : "")]), ...rest.map((e) => [e.u, "rest" + (e.gone ? " gone" : "")])]), soft = !panel.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const before = soft ? looks(states1) : new Map(); shown = states1;
    const list = el("div", { class: "pl-list" }, rows.map((e) => { const s = st(e); return row(e, s, s === "next" && !e.gone ? ++no : 0); }),
      rest.length ? [el("div", { class: "pl-from pl-from-head" }, el("span", {}, "Then from " + S.from), el("span", { class: "pl-from-btns" }, word("Add all", () => adoptAll(false)), some ? word("Add with tags", () => adoptAll(true)) : null)), ...rest.map((e) => row(e, "rest", 0)), follows.length > rest.length ? el("div", { class: "pl-from" }, `and ${(follows.length - rest.length).toLocaleString("en")} more`) : null] : null, empty ? el("p", { class: "pl-empty" }, "Nothing here yet. Tap a track to add it, tap it twice to play it.") : null);
    const was0 = panel.querySelector(".pl-row.now"), at1 = was0 && was0.querySelector(".pl-scr"), at1Left = at1 ? at1.scrollLeft : 0; // (its tags stay where they were moved to)
    panel.replaceChildren(el("div", { class: "pl-head" }, heading(), el("span", { class: "pl-sum" },
      sum.length ? [`${sum.length} ${sum.length === 1 ? "track" : "tracks"}`, dot(), mins(sum.reduce((a, e) => a + (lenOf(trOf(e)) || 0), 0)), lb || cleared || clearable().length ? dot() : null] : cleared ? ["Playlist cleared", dot()] : null, ...(cleared && !coming.length ? [] : [lb, lb && (cleared || clearable().length) ? dot() : null]),
      cleared ? [count(cleared.ts), word("Undo", unclear)] : clearable().length ? word("Clear", clear) : null)), el("p", { class: "pl-note", hidden: !note }, note), list); // (Undo comes where Clear was)
    panel.hidden = false;
    const scr = list.querySelector(".pl-row.now .pl-scr"); if (scr && at1Left && was0.dataset.u === scr.closest(".pl-row").dataset.u) scr.scrollLeft = at1Left;
    placeSidePanel(panel);
    if (list.scrollHeight > list.clientHeight + 1 || (ph && list.querySelector(".pl-row.played"))) { // (room below, so the one playing, or the first to come, can be at the top)
      const n = headOf(list);
      const more = n ? list.clientHeight - (list.lastElementChild.getBoundingClientRect().bottom + parseFloat(getComputedStyle(list).paddingBottom) - topOf(n)) - 2 : 0; // (from its top to the end of the last row)
      if (more > 0) {
        const room = el("div", { class: "pl-room", style: `height:${more}px` }); list.append(room);
        const short = topOf(n) - list.getBoundingClientRect().top + list.scrollTop - (list.scrollHeight - list.clientHeight); if (short > 0) room.style.height = more + Math.ceil(short) + "px";
      }
    }
    list.scrollTop = y;
    swap();
    if (cur && real.u === cur.u && real.dur > 0) time(real.t, real.dur); else time(lastTime, expectDur); // (as it was shown last)
    fade(list, before, !!leaving);
    const sent = moved; moved = false;
    const r = reveal, over = list.getBoundingClientRect(); let popped = false; reveal = null;
    if (r === "first") { // (the page just opened, or the playlist came back: past what has been played)
      const n = first(list);
      if (n) list.scrollTop += topOf(n) - over.top; else list.scrollTop = list.scrollHeight;
    } else if (r === "now" || r === "auto") { // the one playing at the top. (Further down the list stays: the one playing is held at the top anyway; the same when a track ends while the pointer is on the list)
      const n = list.querySelector(".pl-row.now"), d = n ? topOf(n) - over.top : 0;
      if (d > 0 && !(r === "auto" && panel.matches(":hover") && d > 60)) list.scrollTop += d;
    } else if (r) { // (one just added)
      const n = list.querySelector(`[data-u="${r}"]`);
      if (n) { // (added at the end: the list stays where it is; pressed on a page: not behind the one playing)
        const head = headOf(list), y = topOf(head) - over.top; let low = false;
        if (y > 1 && !panel.matches(":hover")) list.scrollTop += y; // (it was at what has been played: back to the one playing)
        const b = n.getBoundingClientRect(), held = act && head !== n ? head.getBoundingClientRect() : null, up = held && held.top < over.top + 3 ? held.bottom : over.top, down = held && held.bottom > over.bottom - 3 ? held.top : over.bottom, mid = b.top + b.height / 2;
        if (n !== head && ((low = mid > down) || (held && mid < up))) { offToast(); toast = { u: r, box: null, t: 0, low }; popped = true; } // (its place isn't in sight)
        n.animate([{ background: "var(--surface-2)" }, { background: "transparent" }], { duration: 900, easing: "ease-out" }); }
    }
    showToast(list, popped);
    if (!was.size || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (leaving || sent) still0 = Date.now() + (leaving ? GROW : SLIDE);
    if (leaving) grow(list, was, leaving); else slide(list, was, null, { duration: SLIDE, easing: "ease-out" });
  }
  function slide(list, was, not, o) { // the rows slide to their new places
    for (const n of list.querySelectorAll("[data-u]")) {
      if (not && not.includes(n)) continue;
      const a = was.get(n.dataset.u), b = n.getBoundingClientRect().top;
      if (a === undefined || Math.abs(a - b) <= 1) continue;
      n.animate(not && Math.abs(a - b) > list.clientHeight * .6 ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${a - b}px)` }, { transform: "none" }], o);
    }
  }
  /* another track plays: the new one grows on its way up, and the old one shrinks as it goes up and out, both at
     the same pace, so the one seems to push the other away. The rows themselves move, from how they were to how they are,
     and only by transform and opacity: nothing is swapped or redrawn at the end, so they come to rest without a jump */
  const GROW = 520, SLIDE = 220;
  const shape = (n) => { const b = n.getBoundingClientRect(), p = (q) => { const m = n.querySelector(q); if (!m) return null; const c = m.getBoundingClientRect(); return { x: c.left - b.left, y: c.top - b.top, w: c.width, h: c.height }; }; return { top: b.top, h: b.height, pic: p(".pl-th"), text: p(".browse-text"), name: p(".side-name") }; };
  function morph(n, own, a, b, y0, y1, o) { // (own: its real shape; a, b: the shapes it goes between; y0, y1: how far from its place)
    const pic = (s) => ({ transform: `translate(${s.pic.x - own.pic.x}px, ${s.pic.y - own.pic.y}px) scale(${s.pic.w / own.pic.w})` }), text = (s) => ({ transform: `translate(${s.text.x - own.text.x}px, ${s.text.y - own.text.y}px)` });
    n.animate([{ transform: `translateY(${y0}px)` }, { transform: `translateY(${y1}px)` }], o);
    n.querySelector(".pl-th").animate([pic(a), pic(b)], o);
    n.querySelector(".browse-text").animate([text(a), text(b)], o);
    const bg = n.querySelector(".pl-bg"); if (bg) bg.animate([{ transform: `scaleY(${a.h / own.h})` }, { transform: `scaleY(${b.h / own.h})` }], o);
  }
  function grow(list, was, from) {
    const now = list.querySelector(".pl-row.now"); if (!now) return;
    const o = { duration: GROW, easing: "cubic-bezier(.35, 0, .15, 1)", fill: "both" }, soft = { duration: GROW, easing: "ease", fill: "both" }, clip = from.clip;
    const gone = [{ opacity: 1 }, { opacity: 0, offset: .4 }, { opacity: 0 }], comes = [{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }];
    const oldNow = from.now && from.now.dataset.u !== now.dataset.u ? from.now.cloneNode(true) : null, big = shape(now), small = from.shape.get(now.dataset.u);
    const old = oldNow && from.shape.get(oldNow.dataset.u), place = oldNow && list.querySelector(`[data-u="${oldNow.dataset.u}"]`), end = place && shape(place);
    if (oldNow && place && end.top + end.h > clip.top && end.top < clip.bottom) { // its place is in sight: the row there comes from where it was
      const bg = el("span", { class: "pl-bg", style: `height:${old.h}px` }), text = place.querySelector(".browse-text"), before = oldNow.querySelector(".browse-text"), wraps = old.name.h > end.name.h + 2;
      place.prepend(bg); place.classList.add("moving");
      before.className = "browse-text pl-before"; before.style.width = old.text.w + "px"; // (its old text lies over the new one and fades: the time, the bar, and a title on two lines)
      if (!wraps) before.querySelector(".side-name").style.visibility = "hidden"; else place.querySelector(".side-name").animate(comes, o);
      text.append(before); before.animate(gone, o); place.querySelector(".pl-sub").animate(comes, o);
      morph(place, end, old, end, old.top - end.top, 0, o);
      bg.animate([{ transform: "none" }, { transform: `scaleY(${end.h / old.h})` }], o); bg.animate([{ opacity: 1 }, { opacity: 0 }], soft);
      const th = place.querySelector(".side-thumb"), badge = place.querySelector(".pl-nth");
      th.animate([{ opacity: 1, offset: 0 }], { ...soft, fill: "backwards" }); text.animate([{ opacity: 1, offset: 0 }], { ...soft, fill: "backwards" });
      if (badge) badge.animate([{ opacity: 0, offset: 0 }], { ...soft, fill: "backwards" });
      setTimeout(() => { bg.remove(); before.remove(); }, GROW + 200); // (long invisible by then)
    } else if (oldNow) { // its place is out of sight: what it looked like goes there, or fades where it was held at the bottom
      const to = end || small || old, far = old.top - big.top > clip.height * .4, box = panel.getBoundingClientRect();
      const layer = el("div", { class: "pl-ghosts", "aria-hidden": "true", style: `left:${clip.left - box.left - panel.clientLeft}px;top:${clip.top - box.top - panel.clientTop}px;width:${clip.width}px;height:${clip.height}px` });
      oldNow.removeAttribute("data-u"); oldNow.style.top = old.top - clip.top + "px"; layer.append(oldNow); panel.append(layer);
      morph(oldNow, old, old, to, 0, far ? 0 : clip.top - to.h - 2 - old.top, o);
      oldNow.animate([{ opacity: 1 }, { opacity: far ? 0 : .42 }], soft);
      oldNow.querySelectorAll(".pl-sub, .pl-prog").forEach((n) => n.animate(gone, o));
      setTimeout(() => layer.remove(), GROW + 200);
    }
    if (small && small.top < clip.bottom && small.top > clip.top - small.h && !(old && small.top < old.top && old.top - big.top < 4)) up(small.top);
    else if (small && small.top >= clip.bottom) up(clip.bottom); // (from below what shows)
    else if (!from.now || oldNow) now.animate([{ opacity: 0 }, { opacity: 1 }], o);
    function up(y) { morph(now, big, small, big, y - big.top, 0, o); now.querySelectorAll(".pl-sub, .pl-prog").forEach((n) => n.animate(comes, o)); }
    slide(list, was, [now, place], { ...o, fill: "backwards" }); // (the rest close up)
  }
  let real = {}; // (the time and length shown last: the length the player gives is a second off from the one in the list now and then)
  function time(t, dur) { // (how far the one playing is)
    if (!active() || busy) return; // (busy: the row there is still the one before)
    real = { u: cur.u, t, dur };
    const n = panel.querySelector(".pl-row.now"); if (!n) return;
    const all = dur > 0 ? fmtTime(dur) : "", q = n.querySelector(".pl-time"); if (q) // (the time gone has room for as much as the whole length: what's after it stays put)
    q.replaceChildren(...(all ? [el("span", { class: "pl-at", "data-all": all }, fmtTime(t || 0)), ` / ${all}`] : []));
    n.querySelector(".pl-prog i").style.width = (dur > 0 ? Math.min(100, (t / dur) * 100) : 0) + "%";
  }

  /* ---- Link (only with the key): the playlist is mirrored to an unlisted YouTube playlist (worker/src/youtube.js), so another
     computer can play it at tiny.cc/nrgcc. A press asks first, on and off. It goes off by itself after six hours ---- */
  const LINK = "nrgfm-yt", BIG = 30; // (BIG: that many tracks at once are asked about, YouTube allows about 200 changes a day)
  let link = {}; try { link = JSON.parse(localStorage.getItem(LINK) || "{}"); } catch {} // {connected, until, ids: what was sent last}
  let asked = null, note = "", syncT = null, syncing = false, waiting = null; // (asked: Link pressed once; note: what's wrong or going on)
  const isLinked = () => phone() && level() === 1 && link.until > Date.now() / 1000;
  const keep = () => { try { localStorage.setItem(LINK, JSON.stringify(link)); } catch {} };
  let sureOf = null; const sure = (k, n) => { if (n <= BIG || (sureOf && sureOf.k === k && Date.now() - sureOf.at < 4000)) { sureOf = null; return true; } sureOf = { k, at: Date.now() }; return false; };
  const ytIds = () => S.list.slice(S.done).map((e) => trOf(e)).filter((tr) => tr && tr.yt && playable(tr)).map((tr) => tr.yt); // (from the one playing on; one just removed stays in until its Undo is gone)
  async function ytApi(path, body) {
    for (let k = 0; !ACT_URL && k < 40; k++) await new Promise((r) => setTimeout(r, 250));
    const r = await fetch(ACT_URL + "/youtube/" + path + (body ? "" : "?who=" + encodeURIComponent(DEVICE_ID)), { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + getToken(), "Content-Type": "text/plain" }, body: body && JSON.stringify({ who: DEVICE_ID, ...body }) });
    const d = await r.json().catch(() => ({})); if (!r.ok && !d.error) d.error = String(r.status); return d;
  }
  const linkLabel = () => (syncing === "first" ? "Linking…" : waiting ? "Waiting for Google…" : asked ? (ytIds().length > BIG && !isLinked() ? `Confirm ${ytIds().length} tracks` : "Confirm") : isLinked() ? "Linked" : "Link");
  function linkBtn() {
    if (level() !== 1 || !phone()) return null; // (only on the phone)
    return el("button", { type: "button", class: "pl-word pl-link" + (isLinked() ? " on" : "") + (asked ? " ask" : ""), onclick: (e) => { e.stopPropagation(); pressLink(); } }, linkLabel());
  }
  const showLink = () => { panel.querySelectorAll(".pl-link").forEach((b) => b.replaceWith(linkBtn() || "")); panel.querySelectorAll(".pl-note").forEach((n) => { n.textContent = note; n.hidden = !note; }); };
  const WHY = { youtubeSignupRequired: "The Google account you chose has no YouTube channel. Press Link again and choose the one with your channel, or make a channel on youtube.com first.", accessNotConfigured: "YouTube Data API v3 isn't enabled in the Google project.", insufficientPermissions: "The YouTube box wasn't ticked. Press Link again." };
  function pressLink() {
    if (waiting) { clearInterval(waiting); waiting = null; showLink(); return; }
    if (!asked) { note = ""; asked = setTimeout(() => { asked = null; showLink(); }, 4000); showLink(); return; }
    clearTimeout(asked); asked = null;
    if (isLinked()) { link.until = 0; link.ids = ""; keep(); showLink(); ytApi("link", { on: false }).catch(() => {}); return; }
    if (link.connected) linkOn(); else connect();
  }
  async function connect() { // (once: Google asks whether nrgfm may change the playlist; the page for it is opened at once, or the browser would stop it)
    const w = window.open("about:blank", "_blank");
    const end = (t) => { clearInterval(waiting); waiting = null; note = t || ""; showLink(); };
    waiting = -1; showLink();
    try {
      const d = await ytApi("connect", {}); if (!d.url) { if (w) w.close(); end(d.error === "secrets" ? "The Google keys are missing" : "Link failed"); return; }
      if (w) w.location.href = d.url; else location.href = d.url;
      const t0 = Date.now();
      waiting = setInterval(async () => {
        if (Date.now() - t0 > 600000) { end(); return; }
        const s = await ytApi("status").catch(() => ({})); if (s.connected && waiting) { end(); link.connected = true; keep(); linkOn(); }
      }, 3000);
    } catch { if (w) w.close(); end("No connection"); }
  }
  async function linkOn() {
    syncing = "first"; note = ""; showLink();
    try {
      const d = await ytApi("link", { on: true });
      if (d.need) { link.connected = false; note = "Press again to sign in"; } // (the access was taken back)
      else if (d.on) { link.until = d.until; link.ids = ""; } else note = "Link failed";
    } catch { note = "No connection"; }
    keep();
    if (!isLinked()) { syncing = false; showLink(); return; }
    await linkSync();
  }
  function linkSoon() { if (!isLinked()) return; clearTimeout(syncT); syncT = setTimeout(linkSync, 2500); }
  async function linkSync() { // (a few changes at a time, until there are none left)
    clearTimeout(syncT); if (syncing === true) { linkSoon(); return; }
    if (!isLinked()) { syncing = false; showLink(); return; }
    if (!threads.length) { linkSoon(); return; }
    index(); const first = syncing === "first"; if (!first) syncing = true;
    let fails = 0;
    try {
      while (isLinked()) {
        const ids = ytIds(), key = ids.join(" "); if (key === link.ids) break;
        let d; try { d = await ytApi("sync", { ids }); } catch { d = { error: "net" }; }
        if (d.off) { link.until = 0; link.ids = ""; keep(); break; } // (linked from another browser since, or six hours have passed)
        if (d.need) { link.until = 0; link.connected = false; note = "Press again to sign in"; keep(); break; }
        if (d.full) { note = "YouTube's limit for today is reached. tiny.cc/nrgcc still works, with up to 50 tracks."; break; }
        if (d.stop) { note = WHY[d.error] || "YouTube says: " + (d.text || d.error); link.until = 0; if (/Signup|Permissions/.test(d.error)) link.connected = false; keep(); ytApi("link", { on: false }).catch(() => {}); break; }
        if (d.busy || d.error) { if (++fails > 2) { note = d.busy ? "" : "YouTube doesn't take the tracks (" + (d.text || d.error) + "). Trying again in a minute."; clearTimeout(syncT); syncT = setTimeout(linkSync, 60000); break; } await new Promise((r) => setTimeout(r, 2000 * fails)); continue; }
        fails = 0; note = ""; if (!d.left) { link.ids = key; keep(); }
      }
    } finally { syncing = false; showLink(); }
  }
  setInterval(() => { if (link.until && !isLinked()) { link.until = 0; link.ids = ""; note = ""; keep(); showLink(); } }, 30000);
  addEventListener("storage", (e) => { if (e.key === LINK) { try { link = JSON.parse(e.newValue || "{}"); } catch {} showLink(); } });
  setTimeout(() => { if (level() === 1) ytApi("status").then((d) => { if (d.connected === undefined) return; if (!phone()) { if (d.mine) ytApi("link", { on: false }).catch(() => {}); return; } link.connected = d.connected; link.until = d.mine ? d.until : 0; if (!d.mine) link.ids = ""; keep(); showLink(); linkSoon(); }).catch(() => {}); }, 1500);

  /* ---- drag a row (by its grip) to another place in what comes ---- */
  let dropped = 0;
  panel.addEventListener("pointerdown", (e) => {
    const g = e.target.closest("[data-grip]"), r = g && g.closest(".pl-row"), list = r && r.closest(".pl-list");
    if (!list || e.button !== 0) return;
    e.preventDefault();
    offToast();
    const rows = [...list.children].filter((n) => n.matches(".pl-row.next")), k = rows.indexOf(r);
    const off = list.getBoundingClientRect().top - list.scrollTop;
    const pos = rows.map((n) => { const b = n.getBoundingClientRect(); return { top: b.top - off, h: b.height }; });
    const gap = rows.length > 1 ? Math.max(0, pos[1].top - pos[0].top - pos[0].h) : 2, size = pos[k].h + gap;
    const inList = (y) => y - list.getBoundingClientRect().top + list.scrollTop, y0 = inList(e.clientY);
    const d = drag = { moved: false, to: k };
    let y = e.clientY, raf = 0;
    const place = () => {
      const min = pos[0].top, max = pos[pos.length - 1].top + pos[pos.length - 1].h - pos[k].h;
      const top = Math.max(min, Math.min(max, pos[k].top + inList(y) - y0)), mid = top + pos[k].h / 2;
      r.style.transform = `translateY(${top - pos[k].top}px)`;
      d.to = pos.reduce((n, p, j) => n + (j !== k && (j < k ? p.top + p.h / 2 : p.top + p.h / 2 - 0) < mid ? 1 : 0), 0);
      rows.forEach((n, j) => { if (j !== k) n.style.transform = j > k && j <= d.to ? `translateY(${-size}px)` : j < k && j >= d.to ? `translateY(${size}px)` : ""; });
    };
    const edge = () => { // (near the top or bottom: the list scrolls along)
      const b = list.getBoundingClientRect(), n = list.querySelector(".pl-row.now"), h = n && n.getBoundingClientRect();
      const up = h && h.top - b.top < 4 ? h.bottom : b.top, down = h && b.bottom - h.bottom < 4 ? h.top : b.bottom, v = y < up + 28 ? -7 : y > down - 28 ? 7 : 0; // (from the one playing, where it's held)
      if (v && d.moved) { list.scrollTop += v; place(); }
      raf = requestAnimationFrame(edge);
    };
    const move = (ev) => {
      y = ev.clientY;
      if (!d.moved) { if (Math.abs(y - e.clientY) < 4) return; d.moved = true; panel.classList.add("dragging"); r.classList.add("drag"); }
      place();
    };
    const end = (keep) => {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel); removeEventListener("keydown", esc, true);
      panel.classList.remove("dragging"); drag = null;
      if (!d.moved) return;
      dropped = Date.now();
      const rest = rows.filter((n) => n !== r), before = rest[d.to];
      if (keep && d.to !== k) moveBefore(r.dataset.u, before ? before.dataset.u : null); else draw(true);
    };
    const up = () => end(true), cancel = () => end(false), esc = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", cancel); addEventListener("keydown", esc, true);
    raf = requestAnimationFrame(edge);
  });

  /* ---- Tags and History: their own panel takes the playlist's place while the pointer is on a tag (or post) or that panel ---- */
  let want = false, wantT = null;
  const setWant = (on, ms) => { clearTimeout(wantT); if (on === want) return; wantT = setTimeout(() => { want = on; swap(); }, ms); };
  document.addEventListener("mouseover", (e) => {
    if (view !== "tags" && view !== "tagsrows" && view !== "history") return;
    setWant(!!e.target.closest(".tg-card, .tp-row, .month-row, .tag-panel:not(.pl-panel)"), e.target.closest(".tg-card, .tp-row, .month-row, .tag-panel:not(.pl-panel)") ? 90 : 300); // (90: when the other panel has the new tag in it)
  });
  document.documentElement.addEventListener("mouseleave", () => setWant(false, 300));
  function swap() {
    const other = [tagPanel.box, histPanel].find((b) => !b.hidden);
    const theirs = !!other && (want || !!document.querySelector(".tg-card.kb-on") || !!other.querySelector(".tp-desc-edit, input:focus"));
    document.body.classList.toggle("pl-front", !panel.hidden && !theirs); // (style: one of the two is invisible)
    document.body.classList.toggle("pl-back", !panel.hidden && theirs);
  }
  /* ---- a phone: the button in the corner changes between the page and the playlist, which lies over everything under the header ---- */
  let open = false;
  const pauseMark = () => document.body.classList.toggle("pl-paused", paused()); // (the mark at the one playing: a play or a pause sign)
  new MutationObserver(() => { corner(); pauseMark(); }).observe($("#playBtn"), { attributes: true, attributeFilter: ["aria-pressed", "class", "disabled"] });
  let had = null, lit = null; // (how many it said last)
  function corner() { // (how many are to come, in a dot; it lights up when tracks are added)
    const b = $("#plBtn"), n = S.list.filter((e, k) => k >= S.done + (active() ? 1 : 0) && ok(e)).length;
    if (!b.firstChild) b.innerHTML = '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 6.5h12M3 11.5h10M3 16.5h9"/></svg><span class="pl-n"></span>';
    b.setAttribute("aria-pressed", String(open)); b.setAttribute("aria-label", open ? "Back to the page" : `Playlist, ${n} to come`);
    const d = b.lastChild, one = !n && active(), what = n ? String(n) : one ? (soundOn ? "play" : "pause") : "";
    if (d.dataset.is !== what) { d.dataset.is = what; d.innerHTML = one ? `<svg viewBox="0 0 16 16" width="9" height="9" fill="currentColor" aria-hidden="true">${what === "play" ? '<path d="M4 2v12l10-6z"/>' : '<path d="M3 2h3.6v12H3zM9.400 2H13v12H9.400z"/>'}</svg>` : what; }
    d.hidden = !what; // (nothing to come: whether the one playing plays or is paused)
    if (had !== null && n > had && phone()) { b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash"); clearTimeout(lit); lit = setTimeout(() => b.classList.remove("flash"), 720); }
    if (byId.size) had = n;
  }
  function setOpen(on) {
    if (on === open) return; open = on; sel = null; flipTags(false);
    if (on) { toggleMenu(false); reveal = active() ? "now" : "first"; }
    document.body.classList.toggle("pl-open", on); liftBar(on); draw(true);
  }
  /* Under the open playlist: the player's bar, and only that. It's lifted out of the player for as long; the video stays where it is,
     behind the playlist (not over it, unseen: an iPhone gives the swipes to it all the same) */
  const dock = $("#dock"), bar = dock.querySelector(".bar"), room = el("div", { class: "bar-room" }), under = el("section", { class: "dock pl-dock", hidden: true, "aria-label": "Player" });
  floatLayer.append(under);
  const same = () => { under.className = dock.className + " pl-dock"; under.hidden = !open || dock.hidden; };
  new MutationObserver(same).observe(dock, { attributes: true, attributeFilter: ["class", "hidden"] });
  new ResizeObserver(() => { document.body.style.setProperty("--bar-h", bar.offsetHeight + "px"); room.style.height = bar.offsetHeight + "px"; }).observe(bar, { box: "border-box" });
  function liftBar(on) { if (on) { room.style.height = bar.offsetHeight + "px"; bar.replaceWith(room); under.append(bar); } else if (room.isConnected) room.replaceWith(bar); same(); }
  $("#sourceBtn").addEventListener("click", () => setOpen(false), true); // (to the post: out of the playlist first)
  $("#plBtn").onclick = () => setOpen(!open);
  $("#menu").addEventListener("click", (e) => { if (e.target.closest("[data-view], .menu-word.on, #lockOpts")) setOpen(false); });
  $("#q").addEventListener("focus", () => setOpen(false));
  addEventListener("hashchange", () => setOpen(false));
  addEventListener("resize", () => { if (open && !phone()) setOpen(false); draw(true); });
  load(); purge(Date.now()); try { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  const upNext = () => { load(); index(); const e = S.list.slice(S.done).find((x) => ok(x) && trOf(x).yt && playable(trOf(x))); return e ? trOf(e) : null; };
  const api = { upNext, pressed, again, tagBtn, panel, mode, modeBtns, addBtn, pick, step, marked, draw, swap, time };
  if (mode() === "playlist") autoOn(); // (Playlist mode: on from the start)
  setTimeout(idle, 0);
  setTimeout(() => { corner(); drawLock(); if (threads.length) runSearch(); }, 0);
  return api;
})();
