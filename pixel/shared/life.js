/**
 * 工作台有更新，重启才生效: the note, the restart, and what happens to the page meanwhile. Both pages use this file: the pixel workbench through web/js/restart.js,
 * the VFX workbench through vfx-studio/ui/src/pp/ (its server hands it out as /pp-shared/life.js). The servers' side: pixel/lib/restart.mjs.
 *
 * Restarting the server loses nothing that is on the page; only loading the page again would. So the page is loaded again only when it has newer code AND there
 * is nothing in his hands at that very moment (inHand()). Otherwise it stays as it is and says that it can be loaded again when he is done.
 *
 * While the server is away, whatever the page sends waits and is sent afterwards (window.fetch is replaced). A POST that was on its way when the server went is
 * not repeated by itself: nobody knows whether it was still done, and some cost money. (The server only goes when nothing is being worked on, so that takes a crash.)
 *
 *   startLife({ info, restart, put, inHand, untouched, load, ask, toast, btn }) → { look }
 *     info, restart   addresses on this server
 *     put(box)        puts the note on the page
 *     inHand()        → null | { what: 中文, save?: async () => boolean, quiet?: save without asking }: what loading the page again would lose
 *     untouched()     nobody has done anything on this page yet
 *     load()          load the page again, at the same place
 *     ask({ title, text, yes, danger }) → true | false;   toast(text, "ok" | "err");   btn: class names { all, primary, ghost }
 * window gets the event "pp-back" when the server was away and is there again.
 */
export function startLife(P) {
  const real = window.fetch.bind(window), sleep = ms => new Promise(r => setTimeout(r, ms));
  let first = null;        // { started, web } when this page was loaded
  let last = null;         // life of the last answer
  let state = { is: "" };  // "" | update | alone | web | wait | go | away | stay | bad
  let dismissed = "";      // which update he has put aside
  let mine = false;        // the restart was clicked here
  let box = null;
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (typeof v === "function") e.addEventListener(k.slice(2), v); else if (v != null) e.setAttribute(k, v); e.append(...kids); return e; };

  // ─── requests wait while the server is away ────────────────────────────────────

  let away = null;         // { back: Promise, since }
  const newest = new Map();   // "PUT /api/…" → the last one that waits: an older version of the same thing must not arrive after it

  async function info(ms = 8000) {
    const r = await real(P.info, { cache: "no-store", signal: AbortSignal.timeout(ms) });
    const d = await r.json();
    if (!d.life) throw new Error("old server");
    return d;
  }
  /** it doesn't answer in time: busy with something big, not gone. Only a refused connection means gone */
  const slow = err => err?.name === "TimeoutError" || err?.name === "AbortError";
  function isAway() {
    if (away) return away.back;
    away = { since: Date.now() };
    away.back = (async () => {
      for (;;) {
        try { const d = await info(8000); if (!d.life.closing) { away = null; arrived(d.life); return; } } catch { /* not yet */ }
        await sleep(Date.now() - away.since < 15000 ? 400 : 1500);
        draw();
      }
    })();
    draw();
    return away.back;
  }

  let sending = 0;   // saves and other work on their way
  const guarded = async (input, init = {}) => {
    const work = (init.method || "GET").toUpperCase() !== "GET";
    if (work) sending++;
    try { return await send(input, init); } finally { if (work) sending--; }
  };
  async function send(input, init) {
    let url;
    try { url = new URL(typeof input === "string" ? input : input.url, location.href); } catch { return real(input, init); }
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/") || typeof input !== "string") return real(input, init);
    const method = (init.method || "GET").toUpperCase(), id = `${method} ${url.pathname}${url.search}`, aborted = new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")), { once: true }));
    aborted.catch(() => null);
    const t0 = Date.now();
    for (;;) {
      if (away) {
        const me = {};
        me.sent = new Promise((yes, no) => Object.assign(me, { yes, no }));
        me.sent.catch(() => null);
        if (method === "PUT") newest.set(id, me);
        // only reading: not for ever
        const late = method === "GET" ? sleep(Math.max(0, 30000 - (Date.now() - t0))).then(() => { throw new TypeError("Failed to fetch"); }) : new Promise(() => {});
        await Promise.race([away.back, aborted, late]);
        if (method === "PUT") {
          const n = newest.get(id);
          if (n && n !== me) return (await n.sent).clone();   // a newer version of the same waits too: that one counts for both
          try { const r = await send(input, init); me.yes(r.clone()); return r; } catch (err) { me.no(err); throw err; } finally { if (newest.get(id) === me) newest.delete(id); }
        }
      }
      let r;
      try { r = await real(input, init); } catch (err) {
        if (err.name === "AbortError" || init.signal?.aborted) throw err;
        let up = true;
        try { await info(8000); } catch (e) { up = slow(e); }
        if (!up) isAway();
        if (method === "POST" || (up && Date.now() - t0 > 5000)) throw err;
        continue;
      }
      if (r.status === 503 && r.headers.get("X-PP-Restarting")) { isAway(); continue; }   // not looked at by the server: can be sent again, whatever it is
      return r;
    }
  }

  // ─── what is in his hands ──────────────────────────────────────────────────────

  const inHand = () => P.inHand() || (sending ? { what: "还在保存", quiet: true, save: async () => { while (sending) await sleep(50); return true; } } : null);
  const load = () => P.load();

  /** he wants the new page now */
  async function refresh() {
    for (;;) {
      const u = inHand();
      if (!u) return load();
      if (u.save) {
        if (!u.quiet && !(await question(u.what, "保存以后再刷新，什么都不会丢。", "保存并刷新"))) return;
        if (!(await u.save())) { toast("没保存成，先不刷新", "err"); return; }
      } else {
        if (!(await question(u.what, "刷新以后，这一页还没存的就没有了。", "不要了，刷新", "danger"))) return;
        return load();
      }
    }
  }
  const question = (title, text, yes, cls = "") => P.ask({ title, text, yes, danger: cls === "danger" });
  const toast = (text, kind) => P.toast(text, kind);

  // ─── restart ───────────────────────────────────────────────────────────────────

  async function restart() {
    if (state.is === "wait" || state.is === "go" || away) return;
    const u = P.inHand();   // (what is on its way to the server, the server knows itself: it answers "busy", and the note says with what)
    if (u?.save) {
      if (!u.quiet && !(await question(u.what, "先保存，再重启。几秒钟就好，重启以后回到这里。", "保存并重启"))) return;
      if (!(await u.save())) { toast("没保存成，先不重启", "err"); return; }
    }
    mine = true;
    put({ is: "go" });
    while (mine) {
      let a;
      try { a = await (await real(P.restart, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json(); } catch { a = { ok: true }; }   // (it went before its answer was read)
      if (a.ok || a.restarting) { isAway(); return; }
      if (!a.busy) { mine = false; put({ is: "bad", text: a.error, what: last?.code }); return; }
      put({ is: "wait", text: a.busy.join("、") });
      await sleep(1500);
    }
  }

  /** the server is there (again) */
  async function arrived(life) {
    const again = last && life.started !== last.started, clicked = mine;
    last = life;
    mine = false;
    if (again) window.dispatchEvent(new Event("pp-back"));
    judge(life);
    draw();   // (also when there is nothing to say: "restarting" has to go)
    if (!again || life.web === first?.web) { if (clicked && again) toast("重启好了", "ok"); return; }
    // newer page: at once when there is nothing to lose (in another window only when nobody has touched it at all)
    if (!clicked && !P.untouched()) return;
    let u = inHand();
    if (u?.quiet && await u.save()) u = inHand();   // (saves that waited for the server)
    if (!u) load();
  }

  function judge(life) {
    first ??= { started: life.started, web: life.web };
    last ??= life;
    if (mine || away) return;
    const newPage = life.web !== first.web;
    if (state.is === "bad" && state.what === life.code) return;   // until he has read it, or the code is another one
    if (life.changed) put({ is: dismissed === life.code ? "small" : life.supervised ? "update" : "alone", what: life.code });
    else put({ is: !newPage ? "" : life.started !== first.started ? "stay" : "web" });
  }

  async function look() {
    if (away || document.visibilityState !== "visible") return;
    try {
      const { life } = await info();
      if (life.closing) { isAway(); return; }
      if (last && life.started !== last.started) arrived(life); else { last = life; judge(life); }
      if (life.settling) setTimeout(look, 3000);
    } catch (err) { if (err.message !== "old server" && !slow(err)) isAway(); }
  }

  // ─── the note ──────────────────────────────────────────────────────────────────

  function put(s) { if (JSON.stringify(s) !== JSON.stringify(state)) { state = s; draw(); } }
  let drawn = "";
  function draw() {
    if (!box) return;
    const long = away && Date.now() - away.since > 12000, is = away ? (long ? "gone" : "go") : state.is, key = `${is}|${state.text || ""}`;
    if (key === drawn) return;
    drawn = key;
    const b = (act, text, cls, onclick, title) => el("button", { type: "button", class: `${P.btn.all} ${cls === "primary" ? P.btn.primary : cls ? P.btn.ghost : ""}`, "data-act": act, title, onclick }, text), spin = el("span", { class: "spinner life-spin" });
    const u = is === "stay" ? inHand() : null;
    const later = () => b("life-later", "×", "ghost", () => { dismissed = state.what; put({ is: "small", what: state.what }); }, "等会儿再说");
    const kids = {
      update: () => [el("span", {}, "工作台有更新，重启才生效"), b("life-restart", "现在重启", "primary", restart, "几秒钟就好。没保存的会先问你，不会丢"), later()],
      alone: () => [el("span", {}, "工作台有更新：关掉启动的黑窗口，再双击 start.cmd"), later()],
      small: () => [b("life-more", "有更新", "ghost", () => { dismissed = ""; judge(last); }, "工作台有更新，重启才生效")],
      web: () => [el("span", {}, "页面有更新，刷新一下就好"), b("life-load", "刷新", "primary", refresh)],
      stay: () => [el("span", {}, `重启好了。${u ? `${u.what}，弄完再刷新` : "刷新一下用上新的页面"}`), b("life-load", "刷新", "primary", refresh)],
      wait: () => [spin, el("span", {}, `等「${state.text}」做完就重启`), b("life-stop", "取消", "", () => { mine = false; put({ is: "" }); look(); })],
      go: () => [spin, el("span", {}, "正在重启，手上的东西不会丢")],
      gone: () => [el("span", {}, "工作台停了。这一页别关：重新打开工作台，它会自己接上")],
      bad: () => [el("span", { title: state.text }, state.text), b("life-ok", "知道了", "", () => { dismissed = state.what; put({ is: "" }); look(); })]
    }[is];
    box.replaceChildren(...(kids ? kids() : []));
    box.className = `life ${is}${kids ? "" : " hidden"}`;
    box.dataset.state = is;
  }

  box = el("div", { class: "life hidden", role: "status" });
  P.put(box);
  window.fetch = guarded;
  window.addEventListener("focus", look);
  document.addEventListener("visibilitychange", look);
  setInterval(look, 10000);
  look();
  return { look };
}
