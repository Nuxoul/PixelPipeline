/**
 * 换一个动作…: the motions an action can have, as moving cards of his own character, and the line where an AI makes a new one.
 * Contract: docs/动作库-接口约定.md. A motion is a script (shared/motion.js turns it into frames of this figure); an action says which one in `template`:
 *   "walk" "idle" "swing" "death" (the kind's own, as ever) | "preset:<id>" built in | "mine:<id>" his
 * rig.js calls createMotions(R) and asks frames() whenever an action follows a script: every script that is used is here before the document is made (ready()).
 * The cards are drawn in a worker (rig-motions-worker.js), only the ones that are seen.
 */
import { isThing } from "/shared/held.js";
import { h, api, toast, modal } from "./util.js";
import { icon } from "./icons.js";
import { createThings, done } from "./things.js";
import { motionFrames } from "/shared/motion.js";
import { makeCard } from "./motion-card.js";

export const isScript = t => /^(preset|mine):/.test(t || "");
const GROUPS = [["move", "移动"], ["attack", "攻击"], ["idle", "待机"], ["death", "死亡"], ["other", "其他"]];
const GROUP = Object.fromEntries(GROUPS);
/** the kinds' own templates: which group */
const OLD = { walk: "move", idle: "idle", swing: "attack", death: "death" };
const CARD = { w: 138, h: 130 }, BIG = { w: 208, h: 176 };
const STAND = { key: "", name: "从站着开始", sub: "只有 1 帧，自己摆", old: true, kind: "" };

/** an example for the AI line that fits the body */
const EXAMPLE = { human: "往后空翻再一脚踢出去", slime: "压扁了再高高弹起来", beast: "抬起前腿再扑下去", flyer: "转一圈再俯冲下来", dragon: "张开翅膀仰头吼一声", snake: "盘起来再猛地弹出去", spider: "抬起前腿往下扎" };

const scripts = new Map();   // key → script: also the ones deleted since, actions and undo may still use them
const lists = new Map();     // body → [item]

/** GET / POST that keeps the body of a failed answer */
async function ask(path, { method = "GET", body, signal } = {}) {
  let r;
  try { r = await fetch(path, { method, signal, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) }); }
  catch (err) { return { ok: false, aborted: err.name === "AbortError", error: "像素工作台的服务没有回应，看看启动窗口是不是关了" }; }
  const d = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  return r.ok && d.ok !== false ? d : { ...d, ok: false, error: d.error || `HTTP ${r.status}` };
}

export function createMotions(R) {
  let S = null, W = null;        // the open skeleton, the open window
  let fig = { rev: "" }, worker = null, slow = false;
  const cards = new Map();       // key → { card | error } of the figure as it is now
  let raf = 0, T = null;         // T: the cards as things (things.js)

  // ─── the scripts ─────────────────────────────────────────────────────────────

  async function load(body) {
    const r = await api(`/api/motions?body=${encodeURIComponent(body)}&full=1`);
    const items = r.items.filter(i => i.motion);
    for (const i of items) scripts.set(i.key, i.motion);
    lists.set(body, items);
    return items;
  }
  /** before the document is made: the scripts its actions use. (A script that is gone: the action keeps the frames that were saved) */
  async function ready(rig) {
    if (!Object.values(rig?.anims || {}).some(a => isScript(a.template) && !scripts.has(a.template))) return;
    try { await load(rig.body || "human"); } catch (err) { console.warn("motions:", err.message); }
  }
  /** what a script gives on this figure → { fps, loop, frames, hit } or null (no such script, or one for another kind of body) */
  function frames(rig, key, opts) {
    const m = scripts.get(key);
    if (!m || (m.body || "human") !== (rig.body || "human")) return null;
    // the card has been drawn for this very figure: its frames are here already
    const c = S && rig === S.rig && fig.of === ofNow() && (opts?.weapon?.id || "") === (R.weaponNow()?.id || "") && [...cards].find(([k, v]) => v.card && k.startsWith(`${key}|`))?.[1].card;
    return c ? { id: m.id, fps: c.fps, loop: c.loop, hit: c.hit, frames: JSON.parse(JSON.stringify(c.frames)) } : motionFrames(rig, m, opts);
  }
  /** what the frames of a motion depend on */
  const ofNow = () => `${S.id}|${S.doc.body}|${S.rigRev}|${S.doc.weapon || ""}|${S.doc.weaponScale ?? 1}`;
  const nameOf = key => scripts.get(key)?.name || "";
  const kindOfMotion = key => OLD[key] || scripts.get(key)?.kind || "";

  /** which group an action belongs to: what it is made for, else the motion it has, else its name (actions he added himself) */
  function groupOf(act) {
    const info = S.data.actions.find(a => a.id === act) || {}, text = `${info.id} ${info.name}`;
    if (OLD[info.template]) return OLD[info.template];
    const now = kindOfMotion(S.doc.anims[act]?.template);
    if (now) return now;
    return [["death", /死|倒下|阵亡|death|die/i], ["attack", /攻|打|砍|劈|刺|射|踢|拳|技能|施法|大招|attack|skill|cast|shoot/i], ["move", /走|跑|移动|冲刺|move|walk|run|dash/i], ["idle", /待机|站|休息|idle|stand/i]].find(([, re]) => re.test(text))?.[0] || "other";
  }

  // ─── pictures ────────────────────────────────────────────────────────────────

  /** the figure as it is now goes to the worker (again only when parts, joints or the weapon changed) */
  function figure() {
    const rig = R.rigNow(), held = R.weaponNow(), shown = R.weaponHidden(S.act) ? null : held, rev = `${ofNow()}|${Boolean(shown)}`;
    if (fig.rev === rev) return;
    const pic = w => w && { id: w.id, rgba: w.rgba, w: w.w, h: w.h, grip: w.grip, aim: w.aim, reach: w.reach };
    fig = { rev, of: ofNow(), data: { rig: { ...rig, parts: rig.parts.map(({ blank, ...p }) => p) }, held: pic(held), weapon: pic(shown) } };
    cards.clear();
    if (!worker && !slow) {
      try {
        worker = new Worker(new URL("./rig-motions-worker.js", import.meta.url), { type: "module" });
        worker.onmessage = e => { const m = e.data; if (m.rev === fig.rev) got(m.key, m); };
        worker.onerror = e => { console.warn("cards without a worker:", e.message); worker?.terminate(); worker = null; slow = true; want(); };
      } catch { slow = true; }
    }
    worker?.postMessage({ rev, figure: fig.data });
  }
  function got(key, m) {
    cards.set(key, m.error ? { error: m.error } : { card: m.card });
    if (m.error) console.error(`motion ${key}: ${m.error}`);
    for (const p of W?.pics || []) if (p.job.key === key) { p.last = -1; p.el.dataset.state = m.error ? "bad" : "ok"; p.onstate?.(m.error); }
  }
  /** what is seen and isn't there yet, in the order it is on the page */
  let alone = 0;
  function want() {
    if (!W) return;
    const jobs = [...W.pics].filter(p => p.seen && !cards.has(p.job.key)).map(p => p.job);
    if (worker) { worker.postMessage({ rev: fig.rev, jobs }); return; }
    clearTimeout(alone);
    if (jobs.length) alone = setTimeout(() => { const rev = fig.rev, j = jobs[0]; let m; try { m = { card: makeCard(fig.data, j) }; } catch (err) { m = { error: err.message }; } if (rev === fig.rev) got(j.key, m); want(); }, 15);
  }

  /** a canvas that plays a motion while it is on the screen */
  function movingPicture(item, size, onstate) {
    const k = Math.min(2, window.devicePixelRatio || 1), w = Math.round(size.w * k), hh = Math.round(size.h * k);
    const el = h("canvas", { class: "mo-moving", width: w, height: hh, style: { width: `${size.w}px`, height: `${size.h}px` } });
    const job = { key: `${item.key || "stand"}|${w}`, w, h: hh, ...(item.motion ? { motion: item.motion } : { template: item.key || null }) };
    // (not all at the same moment: they begin standing, and a row of people standing says nothing)
    const p = { el, job, seen: false, last: -1, t0: performance.now() - (W.pics.size * 370) % 1900, onstate };
    if (cards.has(job.key)) { el.dataset.state = cards.get(job.key).error ? "bad" : "ok"; if (cards.get(job.key).error) queueMicrotask(() => onstate?.(true)); }
    W.pics.add(p);
    W.eye.observe(el);
    el.pic = p;
    return el;
  }
  function forget(root) { for (const p of W.pics) if (root.contains(p.el)) { W.eye.unobserve(p.el); W.pics.delete(p); } }

  function tick(now) {
    if (!W) return;
    raf = requestAnimationFrame(tick);
    for (const p of W.pics) {
      const c = p.seen && cards.get(p.job.key)?.card;
      if (!c) continue;
      // once: the last frame stays a moment, so it is seen where it ends
      const n = Math.floor((now - p.t0) / 1000 * c.fps), i = c.loop ? Math.max(0, n) % c.count : Math.min(c.count - 1, Math.max(0, n) % (c.count + Math.round(c.fps * 0.45)));
      if (i === p.last) continue;
      p.last = i;
      const g = p.el.getContext("2d");
      g.clearRect(0, 0, c.w, c.h);
      g.drawImage(c.strip, i * c.w, 0, c.w, c.h, 0, 0, c.w, c.h);
    }
  }

  // ─── the window ──────────────────────────────────────────────────────────────

  const holds = () => Boolean(R.weaponNow()) || R.partList().some(p => isThing(p.id));
  const misfit = i => (i.needs === "weapon" && !holds() ? "要拿武器才像" : i.needs === "bare" && holds() ? "空手的动作" : "");
  /** he takes it all the same: what becomes of the weapon */
  const aboutWeapon = i => (!misfit(i) ? "" : i.needs === "weapon" ? `这是拿武器的动作，现在空着手。右边「武器」里可以选一把。` : R.weaponNow() ? `这是空手的动作，「${R.weaponNow().name}」还在手里跟着动。不要它就在右边「武器」里选「空手」。` : "这是空手的动作，手里画着的东西会跟着手动。");
  const old = () => R.K().templates.map(([key, name]) => ({ key, name, kind: OLD[key] || "other", old: true }));

  async function choose() {
    if (W || !S?.doc || S.busy) return;
    const s = S, act = S.act, info = S.data.actions.find(a => a.id === act);
    R.setPlaying(false);
    const m = modal(`「${info.name}」换一个动作`, { wide: true, onClose: () => { cancelAnimationFrame(raf); clearInterval(W.clock); window.removeEventListener("focus", W.back); W.eye.disconnect(); T?.destroy(); T = null; worker?.postMessage({ rev: fig.rev, jobs: [] }); W = null; } });
    m.el.classList.add("mo-chooser");
    const grid = h("div", { class: "mo-list" }), tabs = h("div", { class: "rig-seg mo-tabs" }), aiBox = h("div", { class: "mo-ai" });
    const search = h("input", { class: "inp", placeholder: "搜动作的名字…", "data-field": "mo-search", oninput: () => drawList() });
    W = { m, act, group: groupOf(act), pics: new Set(), grid, tabs, aiBox, search, ai: null, back: () => { if (W && !W.ai?.ready) checkAi(); } };
    W.eye = new IntersectionObserver(list => { for (const e of list) { const p = e.target.pic; if (p) { p.seen = e.isIntersecting; if (p.seen) p.last = -1; } } want(); }, { root: m.body, rootMargin: "80px" });
    m.body.append(aiBox, h("div", { class: "mo-filter" }, tabs, h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), search), h("span", { class: "grow" }), h("span", { class: "muted small" }, "点一下就换上，按 Ctrl+Z 换回来")), grid);
    search.addEventListener("keydown", e => { if (e.key === "Escape" && search.value && !e.isComposing) { e.preventDefault(); e.stopPropagation(); search.value = ""; drawList(); } });
    T = createThings({ grid, local: true, still: true, key: i => i.key || "stand", name: i => i.name, make: cardOf, open: take, ...list_, copyLabel: "复制成我的", can: (what, l) => (what === "copy" ? l.every(i => i.key && !i.old) : mineOnly(l)) });
    figure();
    drawAi();
    window.addEventListener("focus", W.back);
    W.clock = setInterval(tickAi, 500);
    raf = requestAnimationFrame(tick);
    const mine = W;
    checkAi();
    if (!lists.has(S.doc.body)) grid.replaceChildren(h("div", { class: "fx-wait" }, h("span", { class: "spinner" }), "正在读动作…"));
    else drawList();
    try { await load(s.doc.body); } catch (err) { if (W === mine) { W.error = err.message; } }
    if (W !== mine || S !== s) return;
    if (W.group !== "all" && !itemsOf(W.group).length) W.group = "all";
    drawList();
  }

  const all = () => [...old(), ...(lists.get(S.doc.body) || [])];
  const mineOf = () => (lists.get(S.doc.body) || []).filter(i => i.key.startsWith("mine:"));
  const itemsOf = g => (g === "mine" ? mineOf() : all().filter(i => g === "all" || i.kind === g)).map((i, n) => [i, n]).sort(([a, x], [b, y]) => Boolean(misfit(a)) - Boolean(misfit(b)) || x - y).map(([i]) => i);

  function drawList() {
    const a = S.doc.anims[W.act], q = W.search.value.trim().toLowerCase(), list = q ? itemsOf("all").filter(i => `${i.name} ${i.about || ""}`.toLowerCase().includes(q)) : itemsOf(W.group);
    const groups = [...GROUPS.filter(([g]) => itemsOf(g).length || g === W.group), ...(mineOf().length ? [["mine", "我的动作"]] : []), ["all", "全部"]];
    W.tabs.replaceChildren(...groups.map(([g, t]) => h("button", { type: "button", class: !q && W.group === g ? "on" : "", "data-seg": `mo:${g}`, onclick: () => { W.group = g; W.search.value = ""; drawList(); } }, t, h("i", {}, String(itemsOf(g).length)))));
    forget(W.grid);
    const more = q || W.group === "mine" ? [] : [STAND];
    T.show([...list, ...more]);
    if (W.error) W.grid.prepend(h("div", { class: "callout err mo-wide" }, icon("warn", 14), `动作库读不出来：${W.error}。先只有原来的几个。`));
    if (q && !list.length) W.grid.append(h("div", { class: "fx-none" }, "没有叫这个的动作。换个名字试试，或者在上面写一句话让 AI 做一个。"));
    if (!q && W.group !== "mine" && list.length < 3) W.grid.append(h("div", { class: "muted small mo-wide mo-few" }, `「${R.K().name}」${GROUP[W.group] ? `的${GROUP[W.group]}` : ""}动作现在还不多。想要别的，在上面写一句话让 AI 做，或者从站着开始自己摆。`));
    W.grid.scrollTop = 0;
    want();
  }

  function cardOf(i) {
    const a = S.doc.anims[W.act], now = (a.template || "") === i.key && (i.key || !a.frames || a.frames.length === 1), edited = now && Boolean(a.frames) && i.key, no = misfit(i), his = i.key.startsWith("mine:");
    const sub = now ? (edited ? "现在用的，你改过" : "现在用的") : no || i.sub || i.about || (i.frames ? `${i.frames} 帧` : "原来就有的");
    const el = h("div", { class: `mo-card${now ? " now" : ""}${no ? " no" : ""}`, "data-key": i.key, title: [i.about || i.name, no && aboutWeapon(i), his && "双击名字改名 · 右键更多"].filter(Boolean).join("\n") },
      h("span", { class: "mo-pic" }, movingPicture(i, CARD, bad => { if (bad) { el.classList.add("bad"); el.querySelector(".mo-sub").textContent = "这个人物做不了这个动作"; } })),
      h("b", { class: "name" }, i.name), h("span", { class: "mo-sub" }, sub), i.key && !i.old ? h("span", { class: "dots mo-dots" }) : null);
    return el;
  }
  const mineOnly = l => l.every(i => i.key.startsWith("mine:"));
  /** the list again, as it is on the disk */
  async function again() { await load(S.doc.body).catch(() => null); if (!W) return; if (W.group === "mine" && !mineOf().length) W.group = groupOf(W.act); drawList(); drawAi(); }
  const must = async (url, o) => { const r = await ask(url, o); if (!r.ok || r.failed?.length) throw new Error(r.error || r.failed[0].error); return r; }, at = i => `/api/motions/${encodeURIComponent(i.key)}`;
  const list_ = {
    rename: async (i, name) => { const r = await must(at(i), { method: "PATCH", body: { name } }); await again(); done(`改名叫「${name}」了`, async () => { await must(at(i), { method: "PATCH", body: { name: r.before } }); if (W) await again(); }); return true; },
    copy: async l => {
      try {
        const keys = [];
        for (const i of l) { const m = i.motion || scripts.get(i.key) || (await must(`${at(i)}?body=${S.doc.body}`)).motion; keys.push((await must("/api/motions", { method: "POST", body: { motion: { ...m, name: `${i.name.replace(/ 副本( \d+)?$/, "")} 副本` } } })).key); }
        W.group = "mine"; W.search.value = ""; await again();
        done(l.length > 1 ? `${l.length} 个复制进「我的动作」了` : `「${l[0].name}」复制进「我的动作」了`, async () => { for (const k of keys) await must(`/api/motions/${encodeURIComponent(k)}`, { method: "DELETE" }); if (W) await again(); });
      } catch (err) { toast(`没复制成：${err.message}`, "err"); }
    },
    remove: async l => {
      const keys = [];
      try { for (const i of l) { keys.push((await must(at(i), { method: "DELETE" })).bin); if (S.motionAi?.key === i.key) S.motionAi.key = null; } } catch (err) { toast(`没删掉：${err.message}`, "err"); }
      await again();
      if (keys.length) done(`删掉了${keys.length > 1 ? ` ${keys.length} 个动作` : `「${l[0].name}」`}。用着它的动作不会变`, async () => { await must("/api/things/restore", { method: "POST", body: { keys } }); if (W) await again(); });
    }
  };

  /** this one, at once. Frames he changed himself are only replaced after he says so */
  async function take(i) {
    const s = S, w = W, act = W.act, a = S.doc.anims[act];
    if (cards.get([...W.pics].find(p => p.job.key.startsWith(`${i.key}|`))?.job.key)?.error) { toast("这个人物做不了这个动作，换一个试试", "err"); return; }
    if ((a.template || "") === i.key && !a.frames) { w.m.close(); return; }
    if (a.frames) {
      const v = await R.ask("这段动作你改过", [`现在的 ${a.frames.length} 帧会全部换成「${i.name}」。`, "后悔了按 Ctrl+Z 就回来。"], [{ label: "取消", value: null }, { label: "换掉", value: "go", cls: "primary" }]);
      if (v !== "go" || S !== s || W !== w) return;
    }
    w.m.close();
    R.use(act, i.key || null);
    if (i.key) toast(`换成「${i.name}」了，按 Ctrl+Z 换回来。${i.needs ? aboutWeapon(i) : ""}`, "ok");
  }

  // ─── an AI makes one ─────────────────────────────────────────────────────────

  /** S.motionAi: { state: "work" | "done" | "fail", text, before: [], from, motion, problems, t0, seen (server's words), error, ctl, key (saved as) }: stays when the window is closed */
  async function checkAi() {
    const w = W, r = await ask("/api/motions/ai");
    if (W !== w) return;
    const was = JSON.stringify(W.ai);
    W.ai = r.ok ? r : { ready: false, off: Boolean(r.off), why: r.error };
    if (JSON.stringify(W.ai) !== was) drawAi();
  }

  const secs = ms => { const s = Math.round(ms / 1000); return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`; };

  let asked = 0;
  function tickAi() {
    const j = S?.motionAi, el = W?.aiBox.querySelector("[data-ai-time]");
    if (!j || j.state !== "work" || !el) return;
    el.textContent = `已经 ${secs(Date.now() - j.t0)}`;
    if (Date.now() - asked < 1900) return;
    asked = Date.now();
    ask(`/api/motions/ai?rigId=${encodeURIComponent(S.id)}`).then(r => { const t = W?.aiBox.querySelector("[data-ai-step]"); if (r.busy?.text && t && S?.motionAi === j) t.textContent = j.seen = r.busy.text; });
  }

  async function make(text, more = null) {
    const s = S, act = W.act;
    if (!text || s.motionAi?.state === "work") return;
    // the AI is told what the saved skeleton is like
    if ((s.data.rig?.body || "human") !== s.doc.body) { toast("体型刚换过，还在保存。等一下再让 AI 做", "err"); return; }
    const j = s.motionAi = { state: "work", text, act, before: more ? [...more.before, more.text] : [], from: more?.motion || null, last: more, t0: Date.now(), ctl: new AbortController() };
    asked = Date.now();
    drawAi();
    const r = await ask("/api/motions/ai", { method: "POST", signal: j.ctl.signal, body: { rigId: s.id, action: act, kind: groupOf(act), text, ...(more ? { from: more.motion, before: j.before } : {}) } });
    if (S !== s || s.motionAi !== j) return;
    if (r.ok) Object.assign(j, { state: "done", motion: r.motion, problems: r.problems || [], model: r.model, took: Date.now() - j.t0, n: ++made });
    else Object.assign(j, { state: "fail", error: r.error, said: r.said, setup: r.setup, url: r.configUrl });
    if (r.off || r.setup) checkAi();
    if (W) drawAi();
    else toast(r.ok ? `AI 做好了「${j.motion.name}」，点「换动作 / AI…」看` : `AI 没做成：${r.error}`, r.ok ? "ok" : "err");
  }
  let made = 0;
  function cancel() {
    const j = S.motionAi;
    j.ctl.abort();
    S.motionAi = j.last || { state: "stopped", text: j.text, before: [] };
    drawAi();
  }

  /** his sentence goes nowhere before he clicks the button: Enter only goes to it */
  function line(attrs, label, title, go) {
    const b = h("button", { type: "button", class: "btn primary", "data-act": attrs.act, title, disabled: !attrs.value, onclick: () => go(i.value.trim()) }, icon("sparkle", 13), label);
    const i = h("input", { class: "inp grow", maxlength: "300", placeholder: attrs.placeholder, value: attrs.value || "", "data-field": attrs.field, oninput: () => { b.disabled = !i.value.trim(); }, onkeydown: e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!b.disabled) b.focus(); } } });
    return h("div", { class: "mo-ai-line" }, i, b);
  }

  function drawAi() {
    if (!W) return;
    if (S.motionAi?.motion && S.motionAi.motion.body !== S.doc.body) S.motionAi = null;   // (it was for another kind of body)
    const ai = W.ai, j = S.motionAi, box = W.aiBox;
    const typed = box.querySelector("[data-field]")?.value;   // (what he is writing stays when something else on this line changes)
    forget(box);
    const head = h("div", { class: "mo-ai-head" }, icon("sparkle", 14), h("b", {}, "让 AI 做一个"));
    const which = ai?.ready ? h("span", { class: "muted small", "data-ai": "which" }, `用的是特效工作台配的 AI：${ai.label || ai.model}`, ai.configUrl ? [" · ", h("a", { href: ai.configUrl, target: "_blank", rel: "opener" }, "换一个")] : null) : null;
    box.dataset.state = j?.state === "work" || j?.state === "done" ? j.state : !ai ? "wait" : ai.off ? "off" : !ai.ready ? "setup" : j?.state || "idle";
    const put = (...k) => box.replaceChildren(...k.filter(Boolean));

    if (j?.state === "work") {
      put(j.from ? h("span", { class: "mo-pic big dim" }, movingPicture({ key: `ai${j.last.n}`, motion: j.from }, BIG)) : null,
        h("div", { class: "mo-ai-main" }, head,
          h("div", { class: "mo-ai-work" }, h("span", { class: "spinner" }), h("div", { class: "grow" }, h("div", {}, j.from ? "AI 正在改：" : "AI 正在做：", h("b", {}, `「${j.text}」`)), h("div", { class: "muted small" }, h("span", { "data-ai-step": "" }, j.seen || "正在想动作"), " · ", h("span", { "data-ai-time": "" }, `已经 ${secs(Date.now() - j.t0)}`), " · 一般要半分钟到两分钟，关掉这个窗口它也会接着做")),
            h("button", { type: "button", class: "btn", "data-act": "mo-cancel", onclick: cancel }, "取消"))));
      want();
      return;
    }
    if (j?.state === "done") {
      const mo = j.motion, saved = j.key && scripts.has(j.key);
      put(h("span", { class: "mo-pic big" }, movingPicture({ key: `ai${j.n}`, motion: mo }, BIG)),
        h("div", { class: "mo-ai-main" },
          h("div", { class: "mo-ai-head" }, icon("sparkle", 14), h("b", { class: "mo-ai-name" }, mo.name), h("span", { class: "muted small" }, `${mo.frames} 帧 · ${mo.loop ? "循环" : "放一次"} · AI 做了 ${secs(j.took)}`), h("span", { class: "grow" }),
            h("button", { type: "button", class: "btn ghost sm", "data-act": "mo-forget", title: "不要这个，重新写一句", onclick: () => { S.motionAi = null; drawAi(); } }, "不要了")),
          h("div", { class: "muted small mo-ai-said" }, `你说的：${[...j.before, j.text].map(t => `「${t}」`).join(" → ")}`),
          j.problems.length ? h("div", { class: "callout warn mo-ai-bad" }, icon("warn", 14), h("div", {}, "能用，但有几处不太好：", j.problems.join("；"))) : null,
          h("div", { class: "row center mo-ai-btns" },
            h("button", { type: "button", class: "btn primary", "data-act": "mo-use", onclick: useAi }, icon("check", 13), "用这个"),
            h("button", { type: "button", class: "btn", "data-act": "mo-save", disabled: Boolean(saved), title: "以后别的人物也能选它", onclick: () => saveAi(true) }, icon("bookmark", 13), saved ? "已经在「我的动作」里" : "存成我的动作")),
          ai?.ready === false ? h("div", { class: "muted small" }, ai.why) : line({ act: "mo-more", field: "mo-more", placeholder: `哪里不满意就接着说，比如：${S.doc.body === "human" ? "踢高一点" : "动作大一点"}`, value: typed }, "再改改", "照这句话改上面这个动作", t => make(t, j))));
      want();
      return;
    }
    if (!ai) { put(h("div", { class: "mo-ai-main" }, head, h("div", { class: "mo-ai-line" }, h("input", { class: "inp grow", disabled: true, placeholder: "正在看 AI 配好了没有…" })))); return; }
    if (!ai.ready) {
      put(h("div", { class: "mo-ai-main" }, head, h("div", { class: "mo-ai-work" },
        h("div", { class: "grow" }, h("div", {}, ai.off ? "特效工作台没开，现在不能让 AI 做。" : ai.why || "还没有配 AI。"), h("div", { class: "muted small" }, ai.off ? "双击 start.cmd 会两个一起开。下面的动作照常能选。" : "AI 在特效工作台里配一次，两边都能用。下面的动作照常能选。")),
        ai.off || !ai.configUrl ? null : h("a", { class: "btn primary", "data-act": "mo-setup", href: ai.configUrl, target: "_blank", rel: "opener" }, icon("external", 13), "去特效工作台配 AI"),
        h("button", { type: "button", class: "btn", "data-act": "mo-again", onclick: checkAi }, icon("refresh", 13), ai.off ? "开好了，再试一次" : "配好了，再看一次"))));
      return;
    }
    put(h("div", { class: "mo-ai-main" }, h("div", { class: "mo-ai-head" }, ...head.childNodes, h("span", { class: "grow" }), which),
      j?.state === "fail" ? h("div", { class: "callout err mo-ai-bad" }, icon("warn", 14), h("div", {}, h("div", {}, h("b", {}, "没做成："), String(j.error || "不知道为什么").replace(/^(AI )?没有?做成[：:]\s*/, "")), j.said ? h("div", { class: "small" }, `AI 说的是：「${j.said}」`) : null, h("div", { class: "small" }, "你写的还在下面，改一改再点「生成」。"))) : null,
      line({ act: "mo-make", field: "mo-text", placeholder: `写一句话，比如：${EXAMPLE[S.doc.body] || EXAMPLE.human}`, value: typed || (j?.state === "fail" || j?.state === "stopped" ? j.text : "") }, "生成", "AI 照这句话给这个人物做一个动作", t => make(t, j?.state === "fail" ? j.last : null))));
  }

  /** into 我的动作 → its key or null */
  async function saveAi(say) {
    const s = S, j = s.motionAi;
    if (j.key && scripts.has(j.key)) return j.key;
    const r = await ask("/api/motions", { method: "POST", body: { motion: j.motion } });
    if (S !== s) return null;
    if (!r.ok) { toast(`没存成：${r.error}`, "err"); return null; }
    scripts.set(r.key, r.motion || j.motion);
    j.key = r.key;
    await load(s.doc.body).catch(() => null);
    if (say) toast(`「${scripts.get(r.key).name}」存进「我的动作」了，别的人物也能选`, "ok");
    if (W) { drawList(); drawAi(); }
    return r.key;
  }
  /** (saved first: then it follows the joints and the weapon like the others, and what he waited for isn't lost) */
  async function useAi() {
    const key = await saveAi(false);
    if (key && W) await take({ key, name: nameOf(key), motion: scripts.get(key) });
  }

  return {
    open(s) { S = s; }, ready,
    /** somebody has put a motion into the library */
    /** one more of his own (rig-own.js) */
    async added() { const b = S?.doc?.body; if (b) await load(b).catch(() => null); if (W) drawList(); },
    reread() { const b = S?.doc?.body; if (b && lists.has(b)) load(b).then(() => { if (W) drawList(); }).catch(() => null); }, frames, choose, groupOf, nameOf,
    hitOf: key => scripts.get(key)?.hit || [],
    fits: (key, body) => (scripts.get(key)?.body || "human") === body && scripts.has(key),
    close() { W?.m.close(); S?.motionAi?.ctl?.abort(); worker?.terminate(); worker = null; fig = { rev: "" }; cards.clear(); S = null; }
  };
}
