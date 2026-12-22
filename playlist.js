/* The playlist in the side panel: the test versions, only loaded with ?pl=A … ?pl=P in the address (G: D's sections with C's numbers and square thumbnails and E's words; H to N: G with the numbers in other places, without them, and with tabs; O: C's one list with J's numbers, and Move as a word; P: O, but the list stays where it is when another track is pressed; Q, R, S: P with other ways from one track to the next).
   Computer, every level. The list is kept in this browser (the same one for all of them).

   The order in the list: what has been played, the one playing, what comes up. `done` is how many have been played;
   list[done] is the one playing while the playlist is what the player plays (otherwise it's simply the first to come). */
const PL = window.PL = (() => {
  const V = (location.search.match(/[?&]pl=([A-S])\b/) || [])[1];
  const KEY = "nrgfm-pl-test", MODE = "nrgfm-pl-mode", UNDO_MS = 10000;
  const like = V >= "G"; // (G and its variations)
  const numbered = "BCG".includes(V), numAt = { H: "right", I: "sub", J: "thumb", O: "thumb", P: "thumb", Q: "thumb", R: "thumb", S: "thumb", K: "title" }[V] || "", tabs = V === "M" || V === "N";
  const thumbGrip = "EF".includes(V), rightGrip = "HIKLMN".includes(V), gripOnThumb = thumbGrip || V === "J", words = thumbGrip || like, one = V >= "O", sections = V === "D" || (like && !one), counts = like;
  let tab = "next"; // (M, N: the tab open)
  const Q = { id: "queue", kind: "queue", name: "Playlist", tracks: [] }; // (what the player sees as the "thread")
  let S = { list: [], done: 0 }; // list: {u: its own id here, id: the track's id, gone: when it was removed (can be undone)}
  let cur = null;     // the entry playing: {u, tr}
  let live = [];      // the entries as on screen (resolved, not removed), in step with Q.tracks
  let byId = new Map(), busy = false, drag = null, reveal = "first", showAll = false, cleared = null, glide = 0, lastAdd = 0, ended = null;
  document.body.classList.add("pl", "pl-" + V, ...(like ? ["pl-G"] : []), ...(tabs ? ["pl-tabbed"] : []), ...(one ? ["pl-O"] : []));
  const panel = el("aside", { class: "tag-panel pl-panel", hidden: true, "aria-label": "Playlist" });
  floatLayer.append(panel);

  /* ---- the list ---- */
  const load = () => {
    try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d && Array.isArray(d.list)) S = { list: d.list, done: Math.max(0, Math.min(d.done || 0, d.list.length)) }; } catch {}
    if (active()) { // (another tab changed the list: the one playing here keeps its place)
      const k = S.list.findIndex((e) => e.u === cur.u);
      if (k < 0) S.list.splice(S.done, 0, { u: cur.u, id: cur.tr.id }); else S.done = k;
    }
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
  const active = () => !!(playing && playing.thread === Q && cur);
  const at = (u) => S.list.findIndex((e) => e.u === u);
  const trOf = (e) => byId.get(e.id) || (cur && e.u === cur.u ? cur.tr : null);
  const ok = (e) => !e.gone && !!trOf(e);
  const index = () => { byId = new Map(); for (const t of threads) if (t.kind !== "tag") for (const tr of t.tracks) byId.set(tr.id, tr); };
  const purge = (now) => {
    const over = new Set([...panel.querySelectorAll("[data-u]:hover")].map((n) => n.dataset.u)); // (the undo waits while the pointer is on it)
    let changed = false;
    S.list = S.list.filter((e, k) => {
      if (!e.gone) return true;
      if (!counts && over.has(e.u)) { e.gone = now; return true; }
      if (now - e.gone < UNDO_MS) return true;
      if (k < S.done) e.drop = true;
      changed = true; return !!e.drop;
    });
    const n = S.list.filter((e) => e.drop).length;
    if (n) { S.done -= n; S.list = S.list.filter((e) => !e.drop); }
    return changed;
  };
  setInterval(() => {
    panel.classList.toggle("snd", soundOn); // (the bars move while there's sound)
    if (drag) return;
    let again = false;
    if (S.list.some((e) => e.gone)) { load(); if (purge(Date.now())) again = true; save(); }
    if (cleared) { if (!counts && panel.querySelector(".pl-cleared:hover")) cleared.ts = Date.now(); else if (Date.now() - cleared.ts > UNDO_MS) { cleared = null; again = true; } }
    if (again) { draw(); dropped = Date.now(); } // (a click meant for an Undo that just went doesn't play the row that came in its place)
    for (const n of panel.querySelectorAll(".pl-count")) n.textContent = left(+n.dataset.from);
  }, 250);
  const left = (from) => `${Math.max(1, Math.ceil((UNDO_MS - (Date.now() - from)) / 1000))} s`; // (G: the seconds left to undo)
  const count = (from) => (counts ? el("span", { class: "pl-count", "data-from": from }, left(from)) : null);
  addEventListener("storage", (e) => { if (e.key === KEY) { load(); draw(); } });

  /* plays the entry u: it moves to the place right after what has been played; the ones jumped over stay to come */
  function start(u, turnOn) {
    load();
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
  function go(turnOn) { // list[done] plays
    const e = S.list[S.done], tr = e && trOf(e);
    if (!tr) return;
    delete e.gone;
    cur = { u: e.u, tr }; ended = null;
    save(); rebuild();
    if (turnOn && !autoplay) { autoplay = true; $("#autoBtn").setAttribute("aria-pressed", "true"); $("#autoBtn").textContent = "Autoplay on"; }
    reveal = turnOn ? "now" : "auto"; glide = Date.now(); // (now: pressed in the list; auto: Next, Prev or the one before it ended)
    busy = true; try { play(Q, live.findIndex((x) => x.u === e.u)); } finally { busy = false; }
    draw();
  }
  function step(d, auto) { // Next / Prev / the track ended
    load();
    if (d > 0) {
      const e = S.list.slice(S.done + 1).find((x) => ok(x) && (!auto || playable(trOf(x))));
      if (e) start(e.u); else if (auto) ended = cur.u; // (at the end: it stops)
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
  function add(tr) {
    if (Date.now() - lastAdd < 400) return; // (a double click adds once)
    lastAdd = Date.now();
    load();
    const u = Math.random().toString(36).slice(2, 10);
    S.list.push({ u, id: tr.id });
    save(); reveal = u; draw();
  }
  function remove(u) { load(); const e = S.list[at(u)]; if (!e) return; e.gone = Date.now(); save(); draw(); }
  function undo(u) { load(); const e = S.list[at(u)]; if (!e || Date.now() - e.gone < 350) return; // (not by a double click on Remove)
    delete e.gone; save(); draw(); }
  function next(u) { // to the front of what comes
    load();
    const k = at(u); if (k < 0) return;
    const [e] = S.list.splice(k, 1);
    if (k < S.done) S.done--;
    S.list.splice(S.done + (active() ? 1 : 0), 0, e);
    save(); draw();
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
  function clear(what) { // (the one playing stays; what: with tabs only "played" or "next")
    load();
    const keep = active() ? S.list[S.done] : null;
    const old = S.list.slice(0, S.done), rest = S.list.slice(S.done).filter((e) => e !== keep), live1 = (l) => l.filter((e) => !e.gone);
    const a = what === "next" ? [] : live1(old), b = what === "played" ? [] : live1(rest);
    cleared = { list: [...a, ...b], before: a.length, ts: Date.now() };
    S = { list: [...(what === "next" ? old : []), ...(keep ? [keep] : []), ...(what === "played" ? rest : [])], done: what === "next" ? old.length : 0 };
    save(); draw();
  }
  function unclear() {
    load();
    const c = cleared; cleared = null;
    S.list = [...c.list.slice(0, c.before), ...S.list, ...c.list.slice(c.before)];
    S.done += c.before;
    save(); draw();
  }

  /* ---- the player's view of it ---- */
  function rebuild() {
    index();
    live = S.list.filter(ok);
    Q.tracks = live.map(trOf);
    if (!active()) return;
    const i = live.findIndex((e) => e.u === cur.u); if (i < 0) return;
    cur.tr = Q.tracks[i]; playing.index = i;
    if (busy) return;
    $("#threadBtn").textContent = `${i + 1} of ${live.length} in the playlist`;
    $("#prevBtn").disabled = i === 0; $("#nextBtn").disabled = i === live.length - 1;
  }
  function marked() { // (the track playing from the playlist is marked on the page too)
    if (active()) for (const r of document.querySelectorAll("#threads [data-k]")) { const a = trackAt(r.dataset.k); if (a && a.tr && a.tr.id === cur.tr.id) r.classList.add("playing"); }
    if (!busy) draw(); // (else go() draws)
  }

  /* ---- Playlist / Edit (level 1; the others always have the playlist) ---- */
  const mode = () => { if (level() !== 1) return "playlist"; try { return localStorage.getItem(MODE) === "edit" ? "edit" : "playlist"; } catch { return "playlist"; } };
  const setMode = (m) => { try { localStorage.setItem(MODE, m); } catch {} if (m === "playlist") reveal = active() ? "now" : "first"; drawLockOpts(); drawBrowse(); draw(true); };
  const modeBtns = () => { // (one button, saying what it changes to, as Hide / Show tags beside it)
    const m = mode(), to = m === "edit" ? "playlist" : "edit";
    return el("button", { type: "button", class: "btn ghost pl-mode", "aria-label": to === "edit" ? "Edit mode" : "Playlist mode", tabindex: $("#lock").classList.contains("opts-open") ? 0 : -1, onclick: () => setMode(to) },
      el("span", { class: to === "edit" ? "on" : "" }, "Edit mode"), el("span", { class: to === "playlist" ? "on" : "" }, "Playlist mode"));
  };

  /* ---- the button at each track ---- */
  const svg = (d, c = "") => { const s = el("span", { class: "pl-i " + c, "aria-hidden": "true" }); s.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; return s; };
  const IC = { grip: '<path d="M3 5h10M3 8h10M3 11h10"/>', top: '<path d="M3 3h10M8 13.5V6M4.5 9.5 8 6l3.5 3.5"/>', x: '<path d="m4 4 8 8M12 4l-8 8"/>',
    plus: '<path d="M8 3v10M3 8h10"/>', check: '<path d="m3.5 8.5 3 3 6-7"/>', oplus: '<circle cx="8" cy="8" r="6.3"/><path d="M8 5.2v5.6M5.2 8h5.6"/>', ocheck: '<circle cx="8" cy="8" r="6.3"/><path d="m5.3 8.3 2 2 3.5-4.2"/>' };
  const NAMES = { A: ["+ Queue", "✓ Queue"], B: ["Queue", "Queued"], D: ["+ Playlist", "✓ Playlist"], E: ["Add to playlist", "In playlist"] };
  const face = (k) => (V === "C" ? svg(k ? IC.check : IC.plus) : V === "F" ? svg(k ? IC.ocheck : IC.oplus) : NAMES[like ? "D" : V][k]);
  const label = (b, on) => { b.classList.toggle("on", on); b.setAttribute("aria-label", on ? "In the playlist, add once more" : "Add to playlist"); };
  function addBtn(tr) {
    if (!playable(tr)) return null;
    const b = el("button", { type: "button", class: "linkbtn pl-add", "data-tid": tr.id, onclick: (e) => { e.stopPropagation(); add(byId.get(tr.id) || tr); } },
      el("span", { class: "pl-off" }, face(0)), el("span", { class: "pl-on" }, face(1))); // (both take their room, so nothing shifts)
    label(b, waiting().has(tr.id));
    return b;
  }
  const waiting = () => new Set(S.list.slice(S.done).filter((e) => !e.gone).map((e) => e.id));

  /* ---- the panel ---- */
  const mins = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  function summary(coming) {
    const s = coming.reduce((a, e) => a + (lenOf(trOf(e)) || 0), 0);
    return `${coming.length} up next` + (s ? " · " + mins(s) : "");
  }
  const clearBtn = (what) => el("button", { type: "button", class: "pl-word", onclick: () => clear(what) }, "Clear");
  const word = (name, fn, cls = "") => el("button", { type: "button", class: "pl-word " + cls, onclick: (e) => { e.stopPropagation(); fn(); } }, name);
  const icon = (ic, name, fn) => el("button", { type: "button", class: "pl-ib", "aria-label": name, onclick: (e) => { e.stopPropagation(); fn(); } }, svg(ic));
  const grip = () => el("span", { class: "pl-ib pl-grip", "data-grip": "", "aria-hidden": "true" }, svg(IC.grip));

  function row(e, st, no) {
    const tr = trOf(e), x = info(tr), u = e.u, len = lenOf(tr) ? fmtTime(lenOf(tr)) : "";
    if (e.gone && V === "D") return el("div", { class: "pl-gone-line", "data-u": u }, el("span", { class: "pl-gone-t" }, "Removed"), word("Undo", () => undo(u)));
    const small = sections && !tabs && st === "played", big = (sections || one) && st === "now";
    const thumb = img(x.thumb, "side-thumb");
    const acts = [];
    if (words) { if (small) acts.push(...(e.gone ? [word("Undo", () => undo(u)), count(e.gone)] : [word("Play next", () => next(u))])); } // (G: a played one can only be played again)
    else if (e.gone) acts.push(word("Undo", () => undo(u), "pl-undo"));
    else if (st !== "now") {
      if (!numbered && st === "next") acts.push(grip());
      acts.push(icon(IC.top, "Play next", () => next(u)), icon(IC.x, "Remove from the playlist", () => remove(u)));
    }
    const sub = e.gone ? (words ? [el("span", {}, "Removed"), word("Undo", () => undo(u)), count(e.gone)] : "Removed")
      : big ? el("span", { class: "pl-time" }, len)
      : words && st !== "now" ? [el("span", { class: "pl-len" }, numAt === "sub" && no ? el("span", { class: "pl-nsub" }, no + " · ") : null, len), el("span", { class: "pl-words" }, word("Play next", () => next(u)), like && st === "played" ? null : word("Remove", () => remove(u)), one && st === "next" ? el("span", { class: "pl-word pl-move", "data-grip": "" }, "Move") : null)] : len;
    return el("div", { class: ["side-row pl-row", st, e.gone && "gone", small && "small", big && "big", x.dead && "dead"].filter(Boolean).join(" "), "data-u": u, role: "button", tabindex: "0",
        onclick: (ev) => { if (e.gone || ev.target.closest("button, .pl-grip, .pl-words") || (drag && drag.moved) || Date.now() - dropped < 250) return;
          if (one && st === "now" && !ev.target.closest(".pl-th")) { toNow(); return; } // (O: back to where the one playing is at the top)
          if (one && !ev.target.closest(".pl-th")) return; // (O: only the picture plays)
          if (one && st === "now") { toggle(); return; } // (the picture of the one playing pauses it, and plays on)
          start(u, true); },
        onkeydown: (ev) => { if (ev.key === "Enter" && ev.target === ev.currentTarget && !e.gone) { ev.preventDefault(); start(u, true); } } },
      numbered && !big ? el("span", { class: "pl-no" }, st === "now" ? eq() : st === "played" ? (e.gone ? "–" : svg(IC.check)) : el("span", { class: "pl-n" }, e.gone ? "–" : String(no)), st === "next" && !e.gone ? grip() : null) : null,
      el("span", { class: "pl-th", ...(gripOnThumb && st === "next" && !e.gone ? { "data-grip": "" } : {}) }, thumb, numAt === "thumb" && no ? el("span", { class: "pl-nth" }, String(no)) : one && st === "played" && !e.gone ? el("span", { class: "pl-nth" }, svg(IC.check)) : null, gripOnThumb && st === "next" && !e.gone ? el("span", { class: "pl-ov" }, svg(IC.grip)) : null),
      el("span", { class: "browse-text" }, el("span", { class: "side-name" }, numAt === "title" && no ? el("span", { class: "pl-nt" }, String(no)) : null, x.title), small ? null : el("span", { class: "browse-date pl-sub" }, sub), big ? el("span", { class: "pl-prog" }, el("i", {})) : null),
      numAt === "right" && !big ? el("span", { class: "pl-nr" }, st === "played" ? (e.gone ? "" : svg(IC.check)) : e.gone ? "–" : String(no)) : null,
      rightGrip && st === "next" && !e.gone ? grip() : null,
      acts.length ? el("span", { class: "pl-acts" + (e.gone ? " stay" : "") }, acts) : null);
  }
  // where a row is in the list by itself (the one playing may be held at the top or bottom, so: from the row before it)
  const topOf = (n) => { const l = n.parentNode, p = n.previousElementSibling; return p ? p.getBoundingClientRect().bottom + 2 : l.getBoundingClientRect().top - l.scrollTop; };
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
  const eq = () => { const s = el("span", { class: "pl-eq", "aria-label": "Playing" }); s.append(el("i", {}), el("i", {}), el("i", {})); return s; };

  function draw(still) {
    if (drag) return;
    if (ended && !active()) { load(); const k = at(ended); ended = null; if (k === S.done) { S.done++; save(); } } // (the last one played to its end, and the player went on to something else or was closed)
    rebuild();
    const wait = waiting();
    document.querySelectorAll(".pl-add").forEach((b) => label(b, wait.has(b.dataset.tid)));
    const wide = !phone() && innerWidth >= 966, m = mode();
    document.body.classList.toggle("pl-playlist", wide && m === "playlist");
    const act = active(), rows = S.list.filter((e) => trOf(e));
    if (!wide || m !== "playlist" || (!rows.length && !cleared)) { panel.hidden = true; swap(); return; }
    const old = panel.querySelector(".pl-list"), y = old ? old.scrollTop : 0, was = new Map();
    if (!panel.hidden && !still) { for (const r of panel.querySelectorAll("[data-u]")) was.set(r.dataset.u, r.getBoundingClientRect().top); const n = panel.querySelector(".pl-row.now"); if (n) was.set("h", n.offsetHeight); }
    const leaving = V >= "P" && old && !panel.hidden && !still && Date.now() - glide < 100 ? { clip: old.getBoundingClientRect(), now: old.querySelector(".pl-row.now"), rows: new Map([...old.querySelectorAll(".pl-row")].map((n) => [n.dataset.u, n])), shape: new Map([...old.querySelectorAll(".pl-row")].filter((n) => n.matches(".now") || n.dataset.u === cur.u).map((n) => [n.dataset.u, shape(n)])) } : null;
    const st = (e) => { const k = S.list.indexOf(e); return k < S.done ? "played" : k === S.done && act ? "now" : "next"; };
    const coming = rows.filter((e) => st(e) === "next" && !e.gone);
    let no = 0;
    const make = (e) => { const s = st(e); return row(e, s, s === "next" && !e.gone ? ++no : 0); };
    const kids = [];
    const undoAll = cleared ? el("div", { class: "pl-toast pl-cleared" }, el("span", { class: "pl-toast-t" }, "Playlist cleared"), word("Undo", unclear), count(cleared.ts)) : null;
    if (tabs) {
      const done = rows.filter((e) => st(e) === "played").reverse(), now = rows.find((e) => st(e) === "now"), mine = tab === "next" ? rows.filter((e) => st(e) === "next") : done;
      const n = tab === "next" ? coming : done.filter((e) => !e.gone), len = n.reduce((a, e) => a + (lenOf(trOf(e)) || 0), 0);
      const tabBtn = (k, name) => el("button", { type: "button", class: "pl-tab" + (tab === k ? " on" : ""), role: "tab", "aria-selected": String(tab === k), onclick: () => { if (tab === k) return; tab = k; const l = panel.querySelector(".pl-list"); if (l) l.scrollTop = 0; draw(true); } }, name);
      const bar = el("div", { class: "pl-tabs" }, el("span", { role: "tablist", class: "pl-tabset" }, tabBtn("next", "Up next"), tabBtn("played", "Played")),
        n.length ? el("span", { class: "pl-sum" }, `${n.length} ${n.length === 1 ? "track" : "tracks"} · ` + (tab === "next" ? mins(len) + " · " : ""), clearBtn(tab)) : null);
      const list = el("div", { class: "pl-list" }, mine.map(make), mine.length ? null : el("p", { class: "pl-none" }, tab === "next" ? "Nothing more to come." : "Nothing played yet."));
      if (V === "N") kids.push(now ? make(now) : null, bar, list); else kids.push(bar, now && tab === "next" ? make(now) : null, list);
    } else if (sections) {
      const done = rows.filter((e) => st(e) === "played"), now = rows.find((e) => st(e) === "now"), few = done.filter((e) => !e.gone).length > 2;
      if (done.length) kids.push(few
          ? el("button", { type: "button", class: "pl-sec pl-sec-btn", "aria-expanded": String(showAll), onclick: () => { showAll = !showAll; draw(true); } }, `Played · ${done.filter((e) => !e.gone).length}`, el("span", { "aria-hidden": "true" }, showAll ? " ▾" : " ▸"))
          : el("div", { class: "pl-sec" }, "Played"),
        el("div", { class: "pl-done" + (showAll && few ? " all" : "") }, (showAll ? done : done.slice(-2)).map(make)));
      if (now) kids.push(el("div", { class: "pl-sec" }, "Now playing"), make(now));
      kids.push(el("div", { class: "pl-sec pl-sec-next" }, el("span", {}, "Up next"), coming.length ? el("span", { class: "pl-sum" }, `${coming.length}${like ? (coming.length === 1 ? " track" : " tracks") : ""} · ${mins(coming.reduce((a, e) => a + (lenOf(trOf(e)) || 0), 0))} · `, clearBtn()) : null),
        el("div", { class: "pl-list" }, rows.filter((e) => st(e) === "next").map(make)));
    } else {
      if (!thumbGrip) kids.push(el("div", { class: "pl-head" }, el("b", {}, "Playlist"), el("span", { class: "pl-sum" }, V === "A" ? summary(coming) + " · " : one && coming.length ? `${coming.length} ${coming.length === 1 ? "track" : "tracks"} · ${mins(coming.reduce((a, e) => a + (lenOf(trOf(e)) || 0), 0))} · ` : "", ...(one && cleared ? [coming.length ? "" : "Playlist cleared · ", word("Undo", unclear), count(cleared.ts)] : [clearBtn()]))));
      kids.push(el("div", { class: "pl-list" }, rows.filter((e) => !(V === "C" && e.gone)).map(make)));
      const last = V === "C" && rows.filter((e) => e.gone).sort((a, b) => b.gone - a.gone)[0];
      if (last && !undoAll) kids.push(el("div", { class: "pl-toast", "data-u": last.u }, el("span", { class: "pl-toast-t" }, "Removed: " + info(trOf(last)).title), word("Undo", () => undo(last.u))));
    }
    if (undoAll && !one) kids.push(undoAll);
    panel.replaceChildren(...kids.filter(Boolean));
    panel.hidden = false;
    placeSidePanel(panel);
    const list = panel.querySelector(".pl-list");
    if (V === "F" && list.children.length) fadeEnd(list); // (exactly 9 rows)
    if (sections) { const d = panel.querySelector(".pl-done.all"); if (d) d.scrollTop = d.scrollHeight; }
    if (one && list.scrollHeight > list.clientHeight + 1) { // (room below, so the one playing, or the first to come, can be at the top)
      const n = list.querySelector(".pl-row.now") || list.querySelector(".pl-row.next:not(.gone)");
      const more = n ? list.clientHeight - (list.getBoundingClientRect().top - list.scrollTop + list.scrollHeight - topOf(n)) - 2 : 0;
      if (more > 0) list.append(el("div", { class: "pl-room", style: `height:${more}px` }));
    }
    list.scrollTop = y;
    swap();
    time(lastTime, expectDur);
    const adding = reveal && !["first", "now", "auto"].includes(reveal);
    if (reveal) {
      const r = reveal; reveal = null;
      if (r === "first") { // (the page just opened: past what has been played)
        const n = one && list.querySelector(".pl-row.next:not(.gone)"); if (n) list.scrollTop += topOf(n) - list.getBoundingClientRect().top; else if (one) list.scrollTop = list.scrollHeight;
      } else if (one && !adding) { // the one playing at the top. (P: the list stays if it's further down, the one playing is held at the top anyway; the same when a track ends while the pointer is on the list)
        const n = list.querySelector(".pl-row.now"), d = n ? topOf(n) - list.getBoundingClientRect().top : 0;
        if (n && (d > 0 ? !(r === "auto" && panel.matches(":hover") && d > 60) : V === "O" && !(r === "auto" && panel.matches(":hover")))) list.scrollTop += d;
      } else if (r === "now" || r === "auto") { const n = list.querySelector(".pl-row.now"); if (n) { const p = n.previousElementSibling; list.scrollTop += (p || n).getBoundingClientRect().top - list.getBoundingClientRect().top - 1; } else if (sections) list.scrollTop = 0; } // (the one before it still shows)
      else { const n = list.querySelector(`[data-u="${r}"]`); if (n) { const d = n.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom; if (d > 0) list.scrollTop += d; n.animate([{ background: "var(--surface-2)" }, { background: "transparent" }], { duration: 900, easing: "ease-out" }); } }
    }
    if (!was.size || (reveal === null && adding) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (leaving) { (V === "P" ? grow : change)(list, was, leaving); return; }
    const slow = one && Date.now() - glide < 600, ms = slow ? 480 : 220, ease = slow ? "cubic-bezier(.3, 0, .15, 1)" : "ease-out"; // (another track plays: everything glides, slower)
    if (!one && Date.now() - glide < 100) return;
    for (const n of panel.querySelectorAll("[data-u]")) { // the rows slide to their new places
      const a = was.get(n.dataset.u), b = n.getBoundingClientRect().top;
      if (a === undefined || Math.abs(a - b) <= 1 || n.classList.contains("pl-toast")) continue;
      const now = slow && n.classList.contains("now"), far = slow && !now && Math.abs(a - b) > list.clientHeight * .6;
      n.animate(far ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${a - b}px)` }, { transform: "none" }], { duration: ms, easing: ease });
      if (now) { n.querySelector(".side-thumb").animate([{ transform: "scale(.65)", transformOrigin: "0 50%" }, { transform: "none", transformOrigin: "0 50%" }], { duration: ms, easing: ease }); }
    }
  }
  /* another track plays (P): the new one grows on its way up, and the old one shrinks as it goes up and out, both at
     the same pace, so the one seems to push the other away */
  const shape = (n) => { const b = n.getBoundingClientRect(), p = (q) => { const c = n.querySelector(q).getBoundingClientRect(); return { x: c.left - b.left, y: c.top - b.top, w: c.width }; }; return { top: b.top, h: b.height, pic: p(".pl-th"), text: p(".browse-text") }; };
  function grow(list, was, from) {
    const now = list.querySelector(".pl-row.now"); if (!now) return;
    const o = { duration: 520, easing: "cubic-bezier(.35, 0, .15, 1)", fill: "backwards" }, clip = from.clip, box = panel.getBoundingClientRect();
    const morph = (n, own, a, b, y0, y1, fade) => { // (own: its real shape; a, b: the shapes it goes between; y0, y1: how far from its place)
      const pic = (s) => ({ transform: `translate(${s.pic.x - own.pic.x}px, ${s.pic.y - own.pic.y}px) scale(${s.pic.w / own.pic.w})` }), text = (s) => ({ transform: `translate(${s.text.x - own.text.x}px, ${s.text.y - own.text.y}px)` });
      const row = (s, y) => ({ transform: `translateY(${y}px)`, clipPath: `inset(-2px -2px ${Math.max(-2, own.h - s.h)}px -2px round 6px)` });
      n.animate([{ ...row(a, y0), opacity: 1 }, { ...row(b, y1), opacity: fade }], o);
      const p = n.querySelector(".pl-th"); p.style.transformOrigin = "0 0"; p.animate([pic(a), pic(b)], o);
      n.querySelector(".browse-text").animate([text(a), text(b)], o);
      for (const bar of n.querySelectorAll(own === a ? ".pl-prog" : ".pl-prog, .pl-sub")) bar.animate(own === a ? [{ opacity: 1 }, { opacity: 0, offset: .5 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], o);
    };
    const oldNow = from.now && from.now.dataset.u !== now.dataset.u ? from.now : null, big = shape(now), small = from.shape.get(now.dataset.u);
    const old = oldNow && from.shape.get(oldNow.dataset.u), place = oldNow && list.querySelector(`[data-u="${oldNow.dataset.u}"]`);
    if (oldNow) {
      const end = place ? shape(place) : small || old, up = clip.top - end.h - 2;
      const far = old.top - big.top > clip.height * .4 && end.top < clip.top; // (it was held at the bottom: it shrinks and fades there)
      const to = far ? old.top : Math.max(end.top, up), dim = far ? 0 : place ? +getComputedStyle(place).opacity : .5;
      const layer = el("div", { class: "pl-ghosts", "aria-hidden": "true", style: `left:${clip.left - box.left - panel.clientLeft}px;top:${clip.top - box.top - panel.clientTop}px;width:${clip.width}px;height:${clip.height}px` });
      oldNow.removeAttribute("data-u"); oldNow.style.top = old.top - clip.top + "px"; layer.append(oldNow); panel.append(layer);
      morph(oldNow, old, old, end, 0, to - old.top, dim);
      setTimeout(() => layer.remove(), o.duration);
      if (place) place.animate([{ opacity: 0 }, { opacity: 0 }], o);
    }
    if (small && small.top < clip.bottom && small.top > clip.top - small.h && !(old && small.top < old.top && old.top - big.top < 4)) morph(now, big, small, big, small.top - big.top, 0, 1);
    else if (small && small.top >= clip.bottom) morph(now, big, small, big, clip.bottom - big.top, 0, 1); // (from below what shows)
    else if (!from.now || oldNow) now.animate([{ opacity: 0 }, { opacity: 1 }], o);
    for (const n of list.querySelectorAll("[data-u]")) { // the rest close up
      if (n === now || n === place) continue;
      const a = was.get(n.dataset.u), b = n.getBoundingClientRect().top;
      if (a === undefined || Math.abs(a - b) <= 1) continue;
      n.animate(Math.abs(a - b) > clip.height * .6 ? [{ opacity: 0 }, { opacity: getComputedStyle(n).opacity }] : [{ transform: `translateY(${a - b}px)` }, { transform: "none" }], o);
    }
  }
  /* another track plays (Q, R, S). Nothing grows or flies: the old one fades out where it was, the pressed row fades out
     where it was, the new one comes in, and the rest close up. Q: one fades into the other. R: the old one slides
     up and out, and the new one is there under it. S: as Q, but the pressed row lights up first, and only then the change comes */
  function change(list, was, from) {
    const box = panel.getBoundingClientRect(), now = list.querySelector(".pl-row.now"), wait = V === "S" ? 320 : 0, ms = V === "R" ? 420 : 380, ease = "cubic-bezier(.3, 0, .2, 1)";
    const layer = el("div", { class: "pl-ghosts", "aria-hidden": "true", style: `left:${from.clip.left - box.left - panel.clientLeft}px;top:${from.clip.top - box.top - panel.clientTop}px;width:${from.clip.width}px;height:${from.clip.height}px` });
    const ghost = (n, frames, delay, dur) => {
      const y = was.get(n.dataset.u) - from.clip.top; if (y > from.clip.height || y < -80) return;
      n.removeAttribute("data-u"); n.style.top = y + "px"; layer.append(n);
      n.animate(frames, { duration: dur, delay, easing: ease, fill: "both" });
    };
    const oldNow = from.now && from.now.dataset.u !== (now && now.dataset.u) ? from.now : null, pressed = now && from.rows.get(now.dataset.u);
    if (pressed && pressed !== from.now) {
      if (V === "S") pressed.style.background = "var(--surface-2)";
      ghost(pressed, [{ opacity: 1 }, { opacity: 0 }], wait, 160);
    }
    const oldU = oldNow && oldNow.dataset.u, h = oldNow ? was.get("h") : 0;
    if (oldNow) ghost(oldNow, V === "R" ? [{ transform: "none" }, { transform: `translateY(${-h - 2}px)` }] : [{ opacity: 1 }, { opacity: 1 }], wait, ms);
    const part = (n, frames) => n && n.animate(frames, { duration: ms, delay: wait, easing: "linear", fill: "both" });
    const same = oldNow && V !== "R" && Math.abs(was.get(oldU) - now.getBoundingClientRect().top) < 2;
    if (oldNow && V !== "R") { // (the pictures fade into each other; the old text is gone before the new one comes, so they never lie over each other)
      if (same) { oldNow.style.background = "none"; oldNow.style.boxShadow = "none"; part(oldNow.querySelector(".pl-th"), [{ opacity: 1 }, { opacity: 0 }]); part(oldNow.querySelector(".browse-text"), [{ opacity: 1 }, { opacity: 0, offset: .4 }, { opacity: 0 }]); part(now.querySelector(".browse-text"), [{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }]); }
      else part(oldNow, [{ opacity: 1 }, { opacity: 0 }]);
    }
    panel.append(layer);
    const done = () => layer.remove();
    setTimeout(done, wait + ms + 40);
    for (const n of list.querySelectorAll("[data-u]")) {
      const o = { duration: ms, delay: wait, easing: ease, fill: "backwards" };
      if (n === now) { if (pressed !== from.now) n.animate([{ opacity: same || (V === "R" && oldNow) ? 1 : 0 }, { opacity: 1 }], o); continue; }
      if (n.dataset.u === oldU) { n.animate([{ opacity: 0 }, { opacity: getComputedStyle(n).opacity }], o); continue; }
      const a = was.get(n.dataset.u), b = n.getBoundingClientRect().top;
      if (a === undefined || Math.abs(a - b) <= 1) continue;
      n.animate(Math.abs(a - b) > list.clientHeight * .6 ? [{ opacity: 0 }, { opacity: getComputedStyle(n).opacity }] : [{ transform: `translateY(${a - b}px)` }, { transform: "none" }], o);
    }
  }
  function time(t, dur) { // (D: how far the one playing is)
    if (!(sections || one) || !active() || busy) return; // (busy: the row there is still the one before)
    const n = panel.querySelector(".pl-row.big"); if (!n) return;
    n.querySelector(".pl-time").textContent = dur > 0 ? `${fmtTime(t || 0)} / ${fmtTime(dur)}` : "";
    n.querySelector(".pl-prog i").style.width = (dur > 0 ? Math.min(100, (t / dur) * 100) : 0) + "%";
  }

  /* ---- drag a row (by its grip) to another place in what comes ---- */
  let dropped = 0;
  panel.addEventListener("pointerdown", (e) => {
    const g = e.target.closest("[data-grip]"), r = g && g.closest(".pl-row"), list = r && r.closest(".pl-list");
    if (!list || e.button !== 0) return;
    e.preventDefault();
    const rows = [...list.children].filter((n) => n.matches(".pl-row.next, .pl-gone-line")), k = rows.indexOf(r);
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
      const b = list.getBoundingClientRect(), n = one && list.querySelector(".pl-row.now"), h = n && n.getBoundingClientRect();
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
  addEventListener("resize", () => draw(true));
  load(); purge(Date.now());
  const api = { panel, mode, modeBtns, addBtn, pick, step, marked, draw, swap, time };
  setTimeout(() => { drawLock(); if (threads.length) runSearch(); }, 0);
  return api;
})();
