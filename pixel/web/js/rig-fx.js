/**
 * 特效 in the skeleton editor: effects of the VFX workbench fired from frames of an action. The track under the frames, the window
 * to choose one, the settings on the right, the pictures on the canvas, the way to the VFX workbench.
 *
 * The document has them in anims.<action>.fx (docs/动画特效-接口约定.md; no effects = no such field). What an effect shows when and
 * where comes from shared/fx.js: the entries are baked here exactly as the server bakes them, and everything is drawn from those.
 *
 * rig.js makes one with createFx(R), R = the things of the editor it needs (see there), and calls it at a few places.
 */
import { h, toast, modal } from "./util.js";
import { icon } from "./icons.js";
import * as V from "./fx-clips.js";
import * as FX from "/shared/fx.js";

const COLOR = "#c79bff";
/** the height the effects of the VFX workbench are drawn for (its reference figure) */
const REF_HEIGHT = 54;
/** what the categories of the VFX workbench are called here, in the order of the buttons */
const CATEGORIES = [["attack", "挥砍"], ["projectile", "飞出去"], ["cast", "施法"], ["impact", "打中"], ["aoe", "爆炸"], ["movement", "移动"], ["status", "状态"]];
const CATEGORY = Object.fromEntries(CATEGORIES);
/** what he most likely looks for, by the template of the action: shown first */
const FIRST = { swing: ["attack", "projectile", "cast", "impact", "aoe"], walk: ["movement", "status"], idle: ["status", "cast"], death: ["impact", "aoe"] };
const LANE = 21;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => { const v = ((a + 180) % 360 + 360) % 360 - 180; return v === -180 ? 180 : v || 0; };
/** how big it may be: in steps of 0.05; what is typed may be finer. On the slider the big sizes are further apart, else half of it would be 4 to 8 */
const MIN = FX.MIN_SCALE, MAX = FX.MAX_SCALE, SIZES = [...Array.from({ length: 56 }, (_, i) => Math.round(25 + i * 5) / 100), ...Array.from({ length: 20 }, (_, i) => 3.25 + i * 0.25)];
const stepped = v => clamp(Math.round(v * 20) / 20, MIN, MAX);
/** how fast, on the slider */
const SPEEDS = [...Array.from({ length: 39 }, (_, i) => Math.round(10 + i * 5) / 100), ...Array.from({ length: 24 }, (_, i) => 2.25 + i * 0.25)];
const nearest = (list, v) => list.reduce((a, s, i) => (Math.abs(s - v) < Math.abs(list[a] - v) ? i : a), 0);
const PLAY = ["speed", "first", "last", "times", "lasts"];
const short = v => Math.round(v * 100) / 100;
/** an arrow going round, for the handle that turns */
const TURN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#10131a" stroke-width="5"><path d="M19 12a7 7 0 1 1-2.5-5.4"/><path d="M17.5 2.5v4.5H13"/></g><g stroke="#fff" stroke-width="2"><path d="M19 12a7 7 0 1 1-2.5-5.4"/><path d="M17.5 2.5v4.5H13"/></g></svg>')}") 12 12, grab`;
const sec = v => `${Math.round(v * 10) / 10} 秒`;

export function createFx(R) {
  let S = null, U = null;         // rig.js' state and page elements while the editor is open
  let E = null;                   // the elements here
  let unwatch = null, unlisten = null, lastT = null, told = new Set();
  let copied = null;              // an effect with all its settings, for 粘贴
  let pull = null;                // a drag on the track: { stop }

  // ─── the document ────────────────────────────────────────────────────────────

  const listOf = (act = S.act) => S.doc.anims[act]?.fx || [];
  const allKeys = () => [...new Set(Object.values(S.doc.anims).flatMap(a => (a.fx || []).map(f => f.effect)))];
  const hasHand = () => Boolean(R.K().hands && R.gripNow());
  /** what can be used now: frames that are there, parts that are there ({ list, lost: [{ id, part }] }). The document keeps what he set: undo brings the part back */
  const usable = (act = S.act) => FX.cleanFx(listOf(act), { count: R.framesOf(act).length, parts: R.partList().map(p => p.id), hands: hasHand() });
  const selected = () => (S.fxSel ? listOf().find(f => f.id === S.fxSel) || null : null);

  /** inside edit() only */
  function put(act, list) {
    const a = S.doc.anims[act];
    if (list.length) a.fx = list; else delete a.fx;
  }
  const change = fn => R.edit(() => { const f = selected(); if (f) fn(f); });

  /** the frames of this action changed (inside edit(), after it): shared/fx.js says where the keyframes go. count = frames before */
  function framesChanged(act, what, count) {
    const list = listOf(act);
    if (list.length) put(act, FX.moveFx(list, what, count));
  }

  /** another motion for this action (inside edit(), after it): shared/fx.js says where the keyframes go. was / now: { count, hit: [frame, from 1] } */
  function motionChanged(act, was, now) { const list = listOf(act); if (list.length) put(act, FX.motionFx(list, was, now)); }

  // ─── what is seen when ───────────────────────────────────────────────────────

  const baked = new Map();   // action → { key, entries }

  /** the action's effects as the server bakes them */
  function entries(act = S.act) {
    if (!listOf(act).length) return [];
    const last = baked.get(act);
    if (S.live && S.mode === "slice" && last) return last.entries;   // the brush is down: the skeleton is made again afterwards
    const { list } = usable(act), a = S.doc.anims[act], clips = V.clipMap(list.map(f => f.effect)), rig = R.rigNow(), frames = R.framesOf(act);
    const key = JSON.stringify([S.rigRev, S.doc.weapon, a.fps, a.loop, list, [...clips].map(([k, c]) => [k, c?.v]), frames]), have = baked.get(act);
    if (have?.key === key) return have.entries;
    const out = FX.bakeFx(rig, { fps: a.fps, loop: a.loop, frames }, list, clips, R.snapOpts());
    baked.set(act, { key, entries: out });
    return out;
  }
  const timing = (act = S.act) => ({ fps: S.doc.anims[act].fps, loop: S.doc.anims[act].loop, count: R.framesOf(act).length });
  const cellsOf = (e, t) => { const c = V.clipOf(e.effect).clip; return c ? FX.fxCells(e, c, t, timing()) : []; };
  /** the clip as this keyframe or entry plays it: faster, cut, … (shared/fx-play.js) */
  const playOf = (f, clip) => FX.fxPlay(clip, f, timing());
  /** the moment on the big canvas, in seconds since the action began */
  const now = () => (S.playing && S.playT !== null ? S.playT : S.frame / timing().fps);

  /** seconds the longest effect goes on after the last frame (the preview waits for it) */
  function tail() {
    const { fps, count } = timing();
    let t = 0;
    for (const e of entries()) { const c = V.clipOf(e.effect).clip; if (c) { const p = playOf(e, c); if (!p.loop) t = Math.max(t, (e.start - count) / fps + p.count / p.fps); } }
    return t;
  }

  /** for the moving preview: text that changes when another picture has to be drawn */
  const pictureKey = t => entries().map(e => cellsOf(e, t).map(c => `${c.i},${c.dx},${c.dy}`).join(";")).join("|");

  /** draws one layer of everything that is visible at t; g is set to the rig's world */
  function paint(g, layer, t) {
    const rest = R.restNow();
    for (const e of entries()) for (const c of cellsOf(e, t)) V.drawCell(g, e.effect, layer, c, rest.ax, rest.by);
  }

  /** world box of the effects of this action over all its frames (a flying one: only where it starts), null = none */
  function box() {
    const rest = R.restNow(), { fps, count } = timing();
    let b = null;
    for (const e of entries()) {
      const c = V.clipOf(e.effect).clip;
      if (!c) continue;
      for (let i = 0; i < count; i++) {
        const t = c.travel ? e.start / fps : i / fps;
        for (const q of cellsOf(e, t)) {
          const r = FX.fxBox(q, c), n = { x0: rest.ax + r.x0, y0: rest.by + r.y0, x1: rest.ax + r.x1, y1: rest.by + r.y1 };
          b = b ? { x0: Math.min(b.x0, n.x0), y0: Math.min(b.y0, n.y0), x1: Math.max(b.x1, n.x1), y1: Math.max(b.y1, n.y1) } : n;
        }
        if (c.travel) break;
      }
    }
    return b;
  }

  // ─── defaults ────────────────────────────────────────────────────────────────

  /** a keyframe that looks right without setting anything: the effect's own anchor says where from, its category when */
  function defaults(item, frame) {
    const act = S.doc.anims[S.act], high = R.rigNow().height || REF_HEIGHT, hit = act.template !== "death";
    const hand = FX.handPlace(R.rigNow(), { armed: Boolean(S.doc.weapon) }), kind = item.anchor;
    const at = kind === "ground" ? "ground" : kind === "caster" || kind === "caster_to_target" ? hand : "body";
    return {
      frame, effect: item.key, name: item.name, at,
      // something that shows a hit: in front of him; dying, he is the one who gets hit
      dx: kind === "target" && hit ? Math.round(high * 0.55) : 0, dy: 0, angle: 0, turn: false,
      // what surrounds him goes along
      follow: kind === "body" || item.mode === "loop",
      // a slash: this frame is the one where it cuts
      align: item.category === "attack" ? "hit" : "start",
      // twice as big as the figure it was drawn for: double pixels, else it looks lost on him
      scale: firstSize(), sound: true
    };
  }
  const firstSize = () => clamp(Math.round((R.rigNow().height || REF_HEIGHT) / REF_HEIGHT - 0.35), 1, 4);
  const SETTINGS = ["at", "dx", "dy", "angle", "turn", "follow", "align", "scale", "flipX", "flipY", ...PLAY];

  function newId() { const used = new Set(listOf().map(f => f.id)); let n = 1; while (used.has(`fx${n}`)) n++; return `fx${n}`; }

  function add(item, frame) {
    const id = newId(), f = { id, ...defaults(item, frame) };
    R.setPlaying(false);
    if (S.mode !== "pose") R.setMode("pose");
    S.frame = frame;
    R.edit(d => {
      // (an action that has nothing yet: its one standing frame becomes its own)
      if (!d.anims[S.act].frames && !d.anims[S.act].template) R.ownFrames();
      put(S.act, [...listOf(), f]);
      S.fxSel = id;
    });
    R.fitIfAuto();
    R.requestDraw();
  }

  /** another effect on the same keyframe. Settings he changed stay; the ones that were only the old effect's defaults become the new one's */
  function replace(item) {
    const f = selected(), was = f && V.itemOf(f.effect);
    if (!f) return;
    const old = was ? defaults(was, f.frame) : null, next = defaults(item, f.frame), touched = !old || SETTINGS.some(k => f[k] !== old[k]);
    change(q => { q.effect = item.key; q.name = item.name; if (!touched) for (const k of SETTINGS) if (k in next) q[k] = next[k]; });
    R.fitIfAuto();
  }

  // ─── copy, paste, once more ──────────────────────────────────────────────────

  function copy() {
    const f = selected();
    if (!f) return;
    copied = { ...structuredClone(f), name: V.effectName(f.effect, f.name) };
    R.copied?.("fx");
    syncPaste();
    toast(`「${copied.name}」复制好了。选一帧（别的动作也行），按 Ctrl+V 或者点「粘贴特效」`, "ok");
  }
  /** what: an effect; it comes onto the selected frame, with everything that was set */
  function paste(what = copied) {
    if (!what || S.mode === "slice") return;
    if (listOf().length >= FX.MAX_FX) { toast(`一个动作最多 ${FX.MAX_FX} 个特效`, "err"); return; }
    const id = newId(), frame = clamp(S.frame, 0, R.frameCount() - 1), { list, lost } = FX.cleanFx([{ ...structuredClone(what), id, frame }], { count: R.frameCount(), parts: R.partList().map(p => p.id), hands: hasHand() });
    if (!list.length) return;
    R.setPlaying(false);
    if (S.mode !== "pose") R.setMode("pose");
    R.edit(d => { if (!d.anims[S.act].frames && !d.anims[S.act].template) R.ownFrames(); put(S.act, [...listOf(), list[0]]); S.fxSel = id; });
    if (lost.length) toast("这个人物没有原来挂的部件，先换了个地方挂着，可以在右边改");
    R.fitIfAuto(); R.requestDraw();
  }
  const twice = () => paste(selected());
  function syncPaste() {
    if (!E) return;
    E.pasteBtn.classList.toggle("hidden", !copied);
    E.pasteBtn.title = copied ? `把复制的「${copied.name}」放到选中的这一帧，设置都一样 (Ctrl+V)` : "";
  }
  /** Ctrl + a letter → true = it was for here. Text he has marked on the page is copied as text */
  function ctrl(e, k) {
    if (e.shiftKey || S.mode === "slice" || S.live || pull) return false;
    if (k === "c" && selected() && !String(window.getSelection() || "")) { copy(); return true; }
    if (k === "v" && copied && R.copiedLast?.() !== "frames") { if (!e.repeat) paste(); return true; }
    if (k === "d" && selected()) { if (!e.repeat) twice(); return true; }
    return false;
  }

  function remove() {
    const id = S.fxSel;
    if (!id) return;
    S.fxSel = null;
    R.edit(() => put(S.act, listOf().filter(f => f.id !== id)));
  }

  function select(id, { frame = true } = {}) {
    const f = listOf().find(q => q.id === id);
    if (!f) return;
    S.fxSel = id;
    R.setPlaying(false);
    if (S.mode !== "pose") R.setMode("pose");
    if (frame) S.frame = clamp(f.frame, 0, R.frameCount() - 1);
    R.changed();
  }
  function unselect() { if (S.fxSel) { S.fxSel = null; return true; } return false; }

  // ─── the track ───────────────────────────────────────────────────────────────

  function open(s, u) {
    S = s; U = u;
    V.setAsset(S.id);
    S.fxSel = null;
    S.playT = null;
    baked.clear();
    told = new Set();
    const sound = h("button", { type: "button", class: "fx-sound", "data-act": "fx-sound", onclick: e => { if (e.detail) sound.blur(); /* (the space bar plays, it doesn't press this again) */ S.opt.fxSound = !S.opt.fxSound; R.saveOpts(); syncSound(); if (S.opt.fxSound) for (const k of allKeys()) V.loadSound(k); else V.stopSounds(); } });
    const syncSound = () => { const on = Boolean(S.opt.fxSound); sound.replaceChildren(icon(on ? "sound" : "soundOff", 14)); sound.classList.toggle("on", on); sound.title = on ? "播放时有特效的声音，点一下关掉" : "播放时没有声音，点一下打开特效的声音"; sound.setAttribute("aria-label", "特效的声音"); sound.setAttribute("aria-pressed", String(on)); };
    syncSound();
    E = { cells: h("div", { class: "fx-cells" }), items: h("div", { class: "fx-items" }), sound };
    // more than two rows: the track keeps its height and is turned over like a page
    E.more = h("button", { type: "button", class: "fx-more hidden", "data-act": "fx-more", onclick: () => { const t = E.track; t.scrollTop = t.scrollTop + t.clientHeight >= t.scrollHeight - 3 ? 0 : t.scrollTop + LANE; } });
    E.label = h("div", { class: "fx-label", title: "播放到那一帧，就发出那个特效" }, h("b", {}, "特效"), h("div", { class: "fx-label-btns" }, sound, E.more));
    E.after = h("div", { class: "fx-after hidden" }); E.head2 = h("div", { class: "fx-playhead hidden" });
    E.track = h("div", { class: "fx-track", onscroll: syncMore }, E.cells, E.items, E.after, E.head2);
    // next to the last frame, over the part of the track that is behind it
    E.note = h("div", { class: "fx-after-note hidden" });
    E.pasteBtn = h("button", { class: "btn sm fx-add hidden", "data-act": "paste-fx", onclick: () => paste() }, icon("copy", 13), "粘贴特效");
    E.addBtn = h("button", { class: "btn sm fx-add", "data-act": "add-fx", title: "在选中的这一帧发出一个特效", onclick: () => choose(S.frame) }, icon("bolt", 13), "加特效");
    syncPaste();
    unwatch = V.watch(arrived);
    unlisten = V.listenBench(m => (m.pp === "moved" ? moved(m) : refresh()));
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    if (S.doc && allKeys().length) V.loadList().then(() => S === s && refresh());
    return { label: E.label, track: E.track, cells: E.cells, addBtn: h("span", { class: "fx-adds" }, E.pasteBtn, E.addBtn) };
  }

  function syncMore() {
    const t = E.track, rows = +t.style.getPropertyValue("--lanes") || 2, below = rows - 2 - Math.round(t.scrollTop / LANE);
    E.more.classList.toggle("hidden", rows <= 2);
    E.more.textContent = below > 0 ? `▾${below}` : `▴${rows - 2}`;
    E.more.title = below > 0 ? `下面还有 ${below} 行特效，点一下往下看（滚轮也行）` : `上面还有 ${rows - 2} 行特效，点一下回到最上面`;
  }
  /** the selected one is never outside the two rows that are seen */
  function showRow(row) {
    const t = E.track, y = row * LANE;
    if (y < t.scrollTop - 2) t.scrollTop = y;
    else if (y + LANE > t.scrollTop + t.clientHeight) t.scrollTop = y - LANE;
  }

  function close() {
    pull?.stop();
    unwatch?.();
    unlisten?.();
    unwatch = unlisten = null;
    window.removeEventListener("focus", back);
    document.removeEventListener("visibilitychange", back);
    V.stopSounds();
    S = U = E = null;
  }

  /** pictures came in: bars get their length, the canvas its effects */
  function arrived() {
    if (!S?.doc || !E) return;
    R.fitIfAuto();
    S.prevDirty = true;
    sync();
    R.syncPanel();
    R.requestDraw();
  }

  async function refresh() {
    if (!S?.doc) return;
    const s = S, changed = await V.refresh(allKeys());
    if (S !== s || !E) return;
    if (changed.length) toast(`特效${changed.map(n => `「${n}」`).join("")}已经换成改过的样子`, "ok");
    sync();
    R.syncPanel();
  }
  /** he renamed or moved an effect (or its folder) in the workbench that was opened from here: the keyframes go along */
  async function moved({ from, to }) {
    if (!S?.doc || S.live || typeof from !== "string" || typeof to !== "string") return;
    const s = S, now2 = key => (key === from ? to : key.startsWith(`${from}/`) ? to + key.slice(from.length) : null), quiet = !R.dirty();
    await V.loadList();
    if (S !== s || !allKeys().some(now2)) { refresh(); return; }
    R.edit(d => { for (const a of Object.values(d.anims)) for (const f of a.fx || []) { const k = now2(f.effect); if (k) { f.effect = k; f.name = V.effectName(k, f.name); } } });
    toast("特效在工作台里改了名字或挪了地方，这里已经跟着换好了", "ok");
    if (quiet) await R.save();
    refresh();
  }

  /** this window is in front again: he may come from the VFX workbench */
  function back() { if (document.visibilityState === "visible" && !document.querySelector(".fx-chooser")) refresh(); }

  /** state of a keyframe for the track and the settings */
  function stateOf(f) {
    const s = V.clipOf(f.effect), name = V.effectName(f.effect, f.name);
    return { state: s.state, name, clip: s.clip, error: s.error, text: s.state === "gone" ? `找不到特效「${name}」` : s.state === "bad" ? `特效「${name}」画不出来` : name };
  }

  /** lays the keyframes into as few rows as needed; the height stays, so the page doesn't jump */
  function sync() {
    if (!E || !S?.doc) return;
    const n = R.frameCount(), thumbs = [...U.thumbs.children].slice(0, n), pos = thumbs.map(t => ({ x: t.offsetLeft, w: t.offsetWidth }));
    if (!pos.length) return;
    const end = pos.at(-1).x + pos.at(-1).w, step = pos.length > 1 ? pos[1].x - pos[0].x : pos[0].w;
    // frames → pixels; behind the last frame it goes on at the same pace. E.F: back again
    const X = f => { const i = clamp(Math.floor(f), 0, n - 1); return f > n ? end + (f - n) * step : Math.min(end, pos[i].x + (f - i) * step); };
    E.X = X; E.F = x => (x > end ? n + (x - end) / step : Math.min(n, (x - pos[0].x) / step)); E.step = step;
    if (!E.note.isConnected) U.scroll?.append(E.note);
    const { list, lost } = usable(), es = entries(), A = timing();

    const spans = list.map((f, i) => { const { clip } = stateOf(f); if (!clip) return null; const { end: stop, p } = FX.fxSpan(f, clip, A); return { start: es[i].start, stop, p, clip }; });
    const last = Math.max(n, ...spans.map(s => s?.stop || 0)), edge = last > n + 0.05 ? X(last) + 12 : end;
    const rows = [], items = list.map((f, i) => {
      const e = es[i], st = stateOf(f), q = spans[i], sure = Boolean(q), stop = sure ? q.stop : f.frame + 1, a = X(sure ? Math.min(e.start, f.frame) : f.frame), key = pos[f.frame].x + 15;
      // (what was set about playing is said on the bar)
      const speed = sure && !bare(f) ? `${f.speed ? `${short(f.speed)} 倍速` : ""}${q.p.long < q.clip.count ? " 截过" : ""}${!q.clip.loop && f.times > 1 ? ` ×${f.times}` : ""}`.trim() : "", text = speed ? `${st.text} · ${speed}` : st.text;
      const label = Math.min(250, 30 + [...text].length * 12.5), left = key + label > edge && key - label > 0;   // no room on the right: the name goes to the left
      const b = Math.max(X(stop), key + 12), from = left ? Math.min(a, key - label) : a, to = left ? b : Math.max(b, Math.min(edge, key + label));
      return { f, e, st, q, text, a, b, key, left, from, to, over: stop > n + 0.05, lost: lost.some(l => l.id === f.id) };
    });
    // (the one that is being dragged stays in its row)
    const held = items.find(it => it.f.id === pull?.id);
    if (held && pull.row !== undefined) { while (rows.length <= pull.row) rows.push([]); rows[pull.row].push(held); held.row = pull.row; }
    for (const it of [...items].sort((p, q) => p.from - q.from)) {
      if (it.row !== undefined) continue;
      let r = rows.findIndex(l => l.every(o => o.to <= it.from - 4 || o.from >= it.to + 4));
      if (r < 0) r = rows.push([]) - 1;
      rows[r].push(it);
      it.row = r;
    }
    const lanes = Math.max(2, rows.length), wide = Math.max(edge + 2, pull?.wide || 0), behind = wide - end - 2;
    if (pull) pull.wide = wide;   // (shorter now: the page must not slide away under the mouse)
    E.track.style.width = `${wide}px`;
    E.after.classList.toggle("hidden", behind < 4); E.after.style.left = `${end + 2}px`; E.after.style.width = `${behind}px`;
    E.after.dataset.frames = short(last - n);
    const over = items.find(it => it.f.id === S.fxSel && it.over && !it.q.p.loop);
    E.note.classList.toggle("hidden", behind < 70); E.note.style.left = `${end + 10}px`; E.note.style.width = `${Math.max(60, behind - 12)}px`;
    E.note.replaceChildren(h("span", {}, last <= n + 0.05 ? "动作到这条线结束" : A.loop ? "动作从头再来，特效接着放完" : "动作到这条线结束，特效接着放完"), over ? h("button", { type: "button", class: "btn xs", "data-act": "fx-fit-here", title: "改速度，让特效和动作一起结束", onclick: fitAction }, "正好放完") : "");
    E.track.style.setProperty("--lanes", lanes);
    E.track.dataset.count = items.length;

    // a place to add under every frame that has room (the selected frame says so in words)
    E.cells.replaceChildren(...pos.map((p, i) => {
      const busy = new Set(items.filter(it => it.from < p.x + p.w && it.to > p.x).map(it => it.row)), row = [0, 1].find(r => !busy.has(r)), on = i === S.frame;
      return h("div", { class: `fx-cell${on ? " on" : ""}`, style: { left: `${p.x}px`, width: `${p.w}px` }, "data-frame": i, onclick: () => { unselect(); R.selectFrame(i); } },
        row === undefined ? null : h("button", { type: "button", class: "fx-plus", style: { top: `${row * LANE + 1}px` }, title: `在第 ${i + 1} 帧加特效`, "aria-label": `在第 ${i + 1} 帧加特效`, onclick: e => { e.stopPropagation(); choose(i); } }, icon("plus", 11), h("span", {}, "特效")));
    }));

    E.items.replaceChildren(...items.map(it => {
      const bad = it.st.state === "gone" || it.st.state === "bad", late = it.e?.late > 0;
      const tip = bad ? `${it.st.text}，点一下重新选` : it.st.state === "off" ? `${it.st.name}（特效工作台没开${it.st.clip ? "，这是上次存下来的画面" : "，看不到画面"}）` : `${it.st.name}：第 ${it.f.frame + 1} 帧${it.f.align === "hit" ? "打中" : "开始"}${it.st.clip ? `，${it.q.p.loop ? "一直放到动作结束" : sec(it.q.p.count / it.q.p.fps)}` : ""}。拖中间换一帧，拖两头改长短`;
      const el = h("div", { class: `fx-item ${it.st.state}${it.f.id === S.fxSel ? " on" : ""}${late ? " late" : ""}${it.over ? " over" : ""}${it.left ? " left" : ""}`, title: tip, "data-fx": it.f.id, "data-frame": it.f.frame, "data-state": it.st.state, style: { left: `${it.from}px`, width: `${it.to - it.from}px`, top: `${it.row * LANE}px` } },
        h("i", { class: "fx-bar", style: { left: `${it.a - it.from}px`, width: `${it.b - it.a}px` } }),
        ...(it.q ? [["start", it.a - it.from], ["end", it.b - it.from]].map(([side, x]) => h("i", { class: `fx-end ${side}`, "data-end": side, title: endTip(it, side), style: { left: `${x}px` } })) : []),
        h("span", { class: "fx-key", style: { left: `${it.key - it.from}px` } }, bad ? h("em", {}, "!") : null),
        h("span", { class: "fx-name", style: it.left ? { right: `${it.to - it.key + 10}px`, maxWidth: `${it.key - it.from - 10}px` } : { left: `${it.key - it.from + 11}px`, maxWidth: `${it.to - it.key - 18}px` } }, it.text));
      el.addEventListener("pointerdown", onItemDown);
      return el;
    }));
    const sel = items.find(it => it.f.id === S.fxSel);
    if (sel && `${sel.f.id}|${sel.row}` !== E.shown) showRow(sel.row);
    E.shown = sel ? `${sel.f.id}|${sel.row}` : "";
    syncMore();
  }

  /** nothing set about playing */
  const bare = f => !Object.keys(FX.cleanPlay(f)).length;
  const cutting = alt => (S.opt.fxEnds === "cut") !== Boolean(alt);
  const endTip = (it, side) => (it.q.clip.loop ? (side === "end" ? "拖动：放多久。拖到最后一帧 = 一直放到动作结束" : "拖动：从哪一帧开始")
    : `拖动：${cutting(false) ? (side === "end" ? "截掉后面几张" : "截掉前面几张") : "放快、放慢，一张都不少"}。按住 Alt：${cutting(true) ? "截掉，速度不变" : "变快变慢"}`);
  /** what is set about playing, in one line for the label at the mouse */
  function playText(f, clip, side, cut) {
    const { sec: s, p } = FX.fxSpan(f, clip, timing()), time = `${short(s)} 秒`;
    if (clip.loop) return p.loop ? "一直放到动作结束" : `放 ${short(f.lasts)} 帧　时长 ${time}`;
    return cut ? `第 ${(p.from || 0) + 1} 到 ${(p.from || 0) + (p.long || clip.count)} 张，共 ${clip.count} 张　速度 ${short(f.speed || 1)} 倍　时长 ${time}` : `速度 ${short(f.speed || 1)} 倍　时长 ${time}`;
  }
  const setPlay = (f, next) => { for (const k of ["frame", ...PLAY]) if (next[k] === undefined) delete f[k]; else f[k] = next[k]; };

  /** one end of a bar is dragged (shared/fx.js says what that changes). Alt = the other way of the two; near a frame's edge it snaps, not with Shift; Escape = as before */
  function onEndDown(e, side) {
    const id = e.currentTarget.dataset.fx, row = Math.round(parseFloat(e.currentTarget.style.top) / LANE), x0 = e.clientX, page = U, t = E.track, box = U.scroll, frame0 = S.frame, sel0 = S.fxSel;
    document.activeElement?.blur?.();
    const at = { x: e.clientX, y: e.clientY, alt: e.altKey, shift: e.shiftKey }, f0 = structuredClone(listOf().find(q => q.id === id)), clip = stateOf(f0).clip, A = timing(), from = FX.fxSpan(f0, clip, A), off = e.clientX - t.getBoundingClientRect().left - E.X(side === "end" ? from.end : from.start);
    const label = h("div", { class: "fx-tip" });
    let moved = false, raf = 0;
    t.setPointerCapture(e.pointerId);
    select(id, { frame: false });
    const draw = () => {
      if (!moved) return;
      let x = E.F(at.x - off - t.getBoundingClientRect().left);
      const whole = Math.round(x);
      if (!at.shift && Math.abs(x - whole) * E.step < 8) x = whole;
      const f = selected(), cut = cutting(at.alt), next = { ...f0, ...FX.pullFx(f0, clip, A, { side, x, cut }) }, look = q => JSON.stringify([q.frame, FX.cleanPlay(q)]);
      if (!f) return;
      if (look(f) !== look(next)) {
        R.liveEdit(() => setPlay(f, next));
        if (S.frame !== f.frame && side === "start") { S.frame = f.frame; R.markFrame(f.frame); }
        S.prevDirty = true;
        sync(); R.syncPanel(); R.requestDraw();
      }
      label.textContent = playText(next, clip, side, cut);
      if (!label.isConnected) document.body.append(label);
      label.style.left = `${clamp(at.x, 8 + label.offsetWidth / 2, innerWidth - 8 - label.offsetWidth / 2)}px`; label.style.top = `${t.getBoundingClientRect().top - 30}px`;
    };
    // at the edge of what is seen of the track: it goes on
    const creep = () => {
      raf = requestAnimationFrame(creep);
      const b = box.getBoundingClientRect(), d = at.x > b.right - 18 ? 1 : at.x < b.left + 18 ? -1 : 0;
      if (!moved || !d) return;
      const was = box.scrollLeft;
      if (d > 0 && side === "end" && box.scrollLeft + box.clientWidth >= box.scrollWidth - 2) { pull.wide += 10; t.style.width = `${pull.wide}px`; }
      box.scrollLeft += d * 10;
      if (box.scrollLeft !== was) draw();
    };
    const move = ev => { Object.assign(at, { x: ev.clientX, y: ev.clientY, alt: ev.altKey, shift: ev.shiftKey }); if (!moved && Math.abs(at.x - x0) < 3) return; moved = true; t.classList.add("pulling"); draw(); };
    const keys = ev => {
      if (ev.key === "Alt" || ev.key === "Shift") { ev.preventDefault(); at[ev.key.toLowerCase()] = ev.type === "keydown"; draw(); } else if (ev.type === "keydown") { ev.preventDefault(); ev.stopPropagation(); if (ev.key === "Escape") stop(false); }
    };
    const stop = keep => {
      if (pull !== mine) return;
      pull = null;
      cancelAnimationFrame(raf); label.remove(); t.classList.remove("pulling");
      for (const [n, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) t.removeEventListener(n, f);
      for (const n of ["keydown", "keyup"]) window.removeEventListener(n, keys, true);
      if (U !== page || !S) return;
      if (S.live) { if (keep) R.endLive(); else { S.frame = frame0; S.fxSel = sel0 || id; R.cancelLive(); } }
      sync(); R.fitIfAuto(); R.requestDraw();
    };
    const end = ev => stop(ev.type === "pointerup");
    const mine = pull = { id, row, wide: t.offsetWidth, stop: () => stop(false) };
    for (const [n, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) t.addEventListener(n, f);
    for (const n of ["keydown", "keyup"]) window.addEventListener(n, keys, true);
    raf = requestAnimationFrame(creep);
  }

  /** the speed at which it ends together with the action */
  function fitAction() {
    const f = selected(), clip = f && stateOf(f).clip;
    if (!clip || clip.loop) return;
    const A = timing(), next = { ...f, ...FX.pullFx(f, clip, A, { side: "end", x: A.count }) }, { end } = FX.fxSpan(next, clip, A);
    change(q => setPlay(q, next));
    R.fitIfAuto(); R.requestDraw();
    if (Math.abs(end - A.count) > 0.1) toast(end > A.count ? `最快 ${FX.MAX_SPEED} 倍还是放不完，可以截掉几张，或者早一点开始` : `最慢 ${FX.MIN_SPEED} 倍也填不满，可以多放几遍`);
  }

  /** click = select (and go to its frame); drag = another frame; at the ends: longer and shorter */
  function onItemDown(e) {
    if (e.button !== 0 || S.busy || pull) return;
    e.stopPropagation();
    const grip = e.target.closest?.(".fx-end");
    if (grip) { e.preventDefault(); onEndDown(e, grip.dataset.end); return; }
    const id = e.currentTarget.dataset.fx, x0 = e.clientX, page = U, t = E.track, f0 = listOf().find(q => q.id === id).frame;
    const at = x => { const i = [...page.thumbs.children].findIndex(k => x < k.getBoundingClientRect().right + 3); return i < 0 ? page.thumbs.children.length - 1 : i; }, from = at(x0);
    let moved = false;
    document.activeElement?.blur?.();
    t.setPointerCapture(e.pointerId);
    select(id);
    const move = ev => {
      if (!moved && Math.abs(ev.clientX - x0) < 5) return;
      moved = true;
      t.classList.add("dragging");
      const to = clamp(f0 + at(ev.clientX) - from, 0, R.frameCount() - 1), f = selected();
      if (!f || f.frame === to) return;
      R.liveEdit(() => { f.frame = to; });
      S.frame = to;
      R.markFrame(to, true);
      sync(); R.syncPanel(); R.requestDraw();
    };
    const end = ev => {
      t.removeEventListener("pointermove", move);
      t.removeEventListener("pointerup", end);
      t.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", esc, true);
      t.classList.remove("dragging");
      if (U !== page || !S.live) return;
      if (ev.type !== "pointerup") { S.frame = f0; R.cancelLive(); } else R.endLive();
    };
    const esc = ev => { if (ev.key === "Escape" && moved) { ev.preventDefault(); ev.stopPropagation(); end(ev); } };
    window.addEventListener("keydown", esc, true);
    t.addEventListener("pointermove", move);
    t.addEventListener("pointerup", end);
    t.addEventListener("pointercancel", end);
  }

  // ─── the window to choose one ────────────────────────────────────────────────

  function choose(frame, then = null) {
    const s = S, act = S.act;
    R.setPlaying(false);
    if (!then) { S.frame = frame; unselect(); R.changed(); }
    // (the list was fetched again: what is on the keyframes may look different, or be there again)
    const m = modal(then ? "换成哪个特效" : `第 ${frame + 1} 帧发出哪个特效`, { wide: true, onClose: () => { if (S === s) refresh(); } });
    m.el.classList.add("fx-chooser");
    let cat = "", mine = "";
    const order = FIRST[S.doc.anims[act].template] || [], rank = e => { const i = order.indexOf(e.category); return i < 0 ? 99 : i; };
    const search = h("input", { class: "inp", placeholder: "搜特效的名字…", "data-field": "fx-search", oninput: () => draw() });
    const chips = h("div", { class: "fx-chips" }), groups = h("div", { class: "rig-seg" }), grid = h("div", { class: "fx-list" });
    const pick = item => { m.close(); if (S !== s || s.act !== act) return; then ? then(item) : add(item, frame); };
    const draw = () => {
      const all = V.effectList() || [], q = search.value.trim().toLowerCase();
      const cats = [...CATEGORIES.filter(([c]) => all.some(e => e.category === c)), ...(all.some(e => !CATEGORY[e.category]) ? [["?", "其他"]] : [])];
      const inCat = e => !cat || (cat === "?" ? !CATEGORY[e.category] : e.category === cat);
      const list = all.filter(e => inCat(e) && (!mine || e.group === mine) && (!q || e.name.toLowerCase().includes(q))).sort((a, b) => rank(a) - rank(b));
      const n = { "": all.length, template: all.filter(e => e.group === "template").length, mine: all.filter(e => e.group === "mine").length };
      groups.replaceChildren(...[["", "全部"], ["template", "自带的"], ["mine", "我的特效"]].map(([v, t]) => h("button", { type: "button", class: mine === v ? "on" : "", "data-seg": `fx-group:${v}`, onclick: () => { mine = v; draw(); } }, `${t} ${n[v]}`)));
      chips.replaceChildren(...[["", "全部种类"], ...cats].map(([v, t]) => h("button", { type: "button", class: `rig-toggle${cat === v ? " on" : ""}`, "data-seg": `fx-cat:${v}`, onclick: () => { cat = v; draw(); } }, t)));
      grid.replaceChildren(...(list.length
        ? list.map(e => h("button", { type: "button", class: `fx-card${e.error || e.empty ? " bad" : ""}`, "data-key": e.key, title: e.error || e.name, disabled: Boolean(e.error || e.empty), onclick: () => pick(e) },
            h("span", { class: "fx-card-pic" }, e.error || e.empty ? h("span", { class: "muted xs" }, e.error ? "文件坏了，用不了" : "还是空的，先去工作台里做") : V.movingPicture(e.key, 128)),
            h("b", {}, e.name),
            h("span", { class: "muted xs" }, `${CATEGORY[e.category] || "其他"}${e.frames && e.fps ? ` · ${e.mode === "loop" ? "一直放" : sec(e.frames / e.fps)}` : ""}${e.group === "mine" ? " · 我的" : ""}`)))
        : [h("div", { class: "fx-none" }, mine === "mine" && !n.mine ? "还没有自己的特效。点左下角「做一个新特效」，或者先选一个自带的，再点「去特效工作台改」。" : "没有对得上的特效，换个名字或种类试试。")]));
      grid.scrollTop = 0;
    };
    const foot = h("div", { class: "modal-foot" },
      h("button", { class: "btn", "data-act": "fx-new", title: "在特效工作台里从头做一个，做好回到这里就能看到", onclick: () => makeNew(then ? null : frame, m, then) }, icon("plus", 13), "做一个新特效"),
      h("span", { class: "grow muted small" }, "点一个就加上，位置和时间会先摆好，加完还能改"),
      h("button", { class: "btn", onclick: () => m.close() }, "取消"));
    const show = async () => {
      m.body.replaceChildren(h("div", { class: "fx-wait" }, h("span", { class: "spinner" }), "正在读特效…"));
      const list = await V.loadList();
      if (!m.el.isConnected) return;
      if (!list) { m.body.replaceChildren(offBox(show)); return; }
      m.body.replaceChildren(h("div", { class: "fx-filter" }, h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), search), groups, chips), grid, foot);
      draw();
      search.focus();
    };
    // Esc in the empty search box closes the window, as everywhere else
    search.addEventListener("keydown", e => { if (e.isComposing) return; if (e.key === "Escape") { e.preventDefault(); if (search.value) { search.value = ""; draw(); } else m.close(); } else if (e.key === "Enter") grid.querySelector(".fx-card:not(:disabled)")?.click(); });
    show();
  }

  const offBox = again => h("div", { class: "fx-off", "data-screen": "fx-off" },
    h("div", { class: "fx-off-ico" }, icon("bolt", 26)),
    h("b", {}, V.listOff() ? "特效工作台没开" : "从特效工作台拿不到特效"),
    h("div", { class: "text-2" }, V.listOff() ? "特效都在特效工作台里，它没开就选不了。双击 PixelPipeline 文件夹里的 start.cmd，两个工作台会一起打开。" : `${V.listError()}。关掉启动的黑窗口，再双击 PixelPipeline 文件夹里的 start.cmd。`),
    h("div", { class: "muted small" }, "已经加好的特效都还在，骨骼和动作照常能改。"),
    h("div", {}, h("button", { class: "btn primary", "data-act": "fx-again", onclick: again }, icon("refresh", 13), "开好了，再试一次")));

  // ─── to the VFX workbench and back ───────────────────────────────────────────

  /** the workbench shows him with this action: that comes from what is saved */
  async function toBench(win, key) {
    const f = selected();
    if (R.dirty() && !(await R.save())) return shut(win);
    if (!(await V.loadList())) { shut(win); toast(V.listOff() ? "特效工作台没开。双击 start.cmd 会两个一起开，开好了再点一次" : V.listError(), "err"); return; }
    try {
      if (!(await V.openBench(win, key, { id: S.id, act: S.act, fx: f?.id || "" }))) toast("浏览器拦住了新窗口：在地址栏右边点一下允许，再试一次", "err");
    } catch (err) { toast(`打不开特效工作台：${err.message}`, "err"); }
  }

  /** built-in ones can't be changed: he gets a copy, and the keyframe uses it from then on */
  async function editEffect() {
    const s = S, f = selected();
    if (!f) return;
    const win = V.blankWindow();   // has to happen in the click itself
    let key = f.effect;
    if (key.startsWith("tpl:")) {
      try {
        const item = await V.newEffect(key, `${S.asset.name}的${V.effectName(key, f.name)}`);
        if (S !== s || !selected()) return;
        key = item.key;
        change(q => { q.effect = key; q.name = item.name; });
        toast(`自带的特效改不了，已经存了一份「${item.name}」，这一帧改用它了`, "ok");
      } catch (err) { shut(win); toast(`没法复制这个特效：${err.message}`, "err"); return; }
    }
    await toBench(win, key);
  }

  async function makeNew(frame, m, then) {
    const s = S, win = V.blankWindow();
    try {
      const item = await V.newEffect(null, `${S.asset.name}的新特效`);
      if (S !== s) return;
      m.close();
      then ? then(item) : add(item, frame);
      await toBench(win, item.key);
    } catch (err) { shut(win); toast(`没法做新特效：${err.message}`, "err"); }
  }
  const shut = win => { try { if (win?.location.href === "about:blank") win.close(); } catch { /* the workbench, not an empty window */ } };

  // ─── settings on the right ───────────────────────────────────────────────────

  const panelKey = () => { const f = selected(); if (!f) return ""; const st = stateOf(f); return `fx|${f.id}|${f.effect}|${st.state}|${st.clip?.v}|${hasHand()}|${R.partList().map(p => p.id).join()}`; };

  /** how big: slider (moves at once, one undo step) and number (taken when he is done typing) */
  function sizeRow(it) {
    const at = v => nearest(SIZES, v), fit = () => { R.fitIfAuto(); R.requestDraw(); };
    const inp = h("input", { class: "inp", type: "number", step: 0.05, "data-field": "fx-size", "aria-label": "大小，几倍", onkeydown: e => { if (e.key === "Enter" && !e.isComposing) e.target.blur(); }, onchange: () => {
      const v = Number(inp.value);
      if (inp.value !== "" && Number.isFinite(v) && selected()) { change(q => { q.scale = clamp(Math.round(v * 100) / 100, MIN, MAX); }); fit(); }
      inp.value = it().scale;
    } });
    const bar = h("input", { type: "range", min: 0, max: SIZES.length - 1, step: 1, "data-range": "fx-size", "aria-label": "大小", oninput: () => R.liveEdit(() => { it().scale = SIZES[+bar.value]; }), onchange: () => { R.endLive(); fit(); } });
    U.syncs.push(() => { const v = it().scale; if (document.activeElement !== inp) inp.value = v; if (SIZES[+bar.value] !== v) bar.value = at(v); bar.setAttribute("aria-valuetext", `${v} 倍`); });
    return h("label", { class: "rig-num has-range", title: `${MIN} 到 ${MAX} 倍。也可以在画面上拖框的四个角。整数倍的像素最整齐` }, h("span", {}, "大小"), bar, inp, h("span", { class: "muted" }, "倍"));
  }

  /** a number that is taken when he is done typing. get() → what is shown ("" = nothing), set(v): v = NaN when the box was made empty */
  function numBox(field, get, set, { step = 1, label = "", title = "", placeholder = "" } = {}) {
    const inp = h("input", { class: "inp", type: "number", step, title, placeholder, "data-field": field, "aria-label": label, onkeydown: e => { if (e.key === "Enter" && !e.isComposing) e.target.blur(); }, onchange: () => { const v = inp.value === "" ? NaN : Number(inp.value); if (selected()) { set(v); R.fitIfAuto(); R.requestDraw(); } inp.value = get(); } });
    U.syncs.push(() => { if (document.activeElement !== inp) inp.value = get(); });
    return inp;
  }

  /** how it is played → { time: speed and length, cut: which pictures, how often, what dragging the ends does } */
  function playGroup(it, clip) {
    const play = fn => { change(q => { fn(q); setPlay(q, { ...q, speed: undefined, first: undefined, last: undefined, times: undefined, lasts: undefined, ...FX.cleanPlay(q) }); }); R.fitIfAuto(); R.requestDraw(); }, now2 = () => playOf(it(), clip), span = () => FX.fxSpan(it(), clip, timing()), N = clip.count;
    const speed = () => it().speed || 1, bar = h("input", { type: "range", min: 0, max: SPEEDS.length - 1, step: 1, "data-range": "fx-speed", "aria-label": "速度", oninput: () => { R.liveEdit(() => { const q = it(); q.speed = SPEEDS[+bar.value]; if (q.speed === 1) delete q.speed; }); sync(); }, onchange: () => { R.endLive(); R.fitIfAuto(); R.requestDraw(); } });
    U.syncs.push(() => { if (SPEEDS[+bar.value] !== speed()) bar.value = nearest(SPEEDS, speed()); bar.setAttribute("aria-valuetext", `${speed()} 倍`); });
    const quick = R.segmented([0.5, 1, 1.5, 2].map(n => [n, `${n} 倍`]), speed, v => play(q => { q.speed = v; }), "fx-speed");
    const ends = R.segmented([["speed", "变快变慢", "拖特效条的两头：放快、放慢，一张都不少。按住 Alt 拖就是截掉"], ["cut", "截掉", "拖特效条的两头：截掉几张，速度不变。按住 Alt 拖就是变快变慢"]], () => S.opt.fxEnds || "speed", v => { S.opt.fxEnds = v; R.saveOpts(); sync(); }, "fx-ends");
    const pics = h("span", { class: "muted" }), note = h("div", { class: "muted xs fx-play-note" }), fit = h("button", { type: "button", class: "btn sm", "data-act": "fx-fit", title: clip.loop ? "一直放到动作的最后一帧" : "改速度，让它和动作一起结束", onclick: () => (clip.loop ? play(q => { delete q.lasts; }) : fitAction()) }, clip.loop ? "一直放到最后" : "正好放完");
    const normal = h("button", { type: "button", class: "btn sm", "data-act": "fx-play-reset", title: "原来的速度，整个放一遍", onclick: () => play(q => { for (const k of PLAY) delete q[k]; }) }, "恢复正常");
    U.syncs.push(() => {
      quick.sync(); ends.sync();
      const f = it(), s = span(), A = timing(), cut = clip.hitFrame >= 0 && s.p.hitFrame < 0, past = s.end - A.count;
      pics.textContent = `共 ${N} 张`;
      normal.disabled = bare(f);
      fit.disabled = clip.loop ? !f.lasts : Math.abs(past) < 0.05;
      note.classList.toggle("warn-text", cut && f.align === "hit");
      note.textContent = cut ? `打中的那一张（第 ${clip.hitFrame + 1} 张）截掉了${f.align === "hit" ? `，所以从第 ${f.frame + 1} 帧开始放` : ""}` : !s.p.loop && past > 0.05 ? `动作完了以后还要放 ${sec(past / A.fps)}` : clip.loop ? (s.p.loop ? "一直放到动作结束" : `放到第 ${Math.max(1, Math.ceil(s.end - 0.01))} 帧`) : `到第 ${Math.max(1, Math.ceil(s.end - 0.01))} 帧放完`;
    });
    const shown = v => (Number.isFinite(v) ? short(v) : "");
    const time = [
      h("label", { class: "rig-num has-range", title: `${FX.MIN_SPEED} 到 ${FX.MAX_SPEED} 倍，声音跟着一起变。也可以拖特效条的两头` }, h("span", {}, "速度"), bar, numBox("fx-speed", () => Math.round(speed() * 1000) / 1000, v => { if (v > 0) play(q => { q.speed = FX.speedIn(v); }); }, { step: 0.05, label: "速度，几倍" }), h("span", { class: "muted" }, "倍")),
      quick.el,
      h("div", { class: "fx-line" },
        clip.loop
          ? h("label", { title: "这个特效会一直转：放多少秒就停。空着 = 一直放到动作结束" }, "放", numBox("fx-length", () => (it().lasts ? shown(span().sec) : ""), v => play(q => { if (v > 0) q.lasts = v * timing().fps; else delete q.lasts; }), { step: 0.1, label: "放几秒", placeholder: "一直" }), h("span", { class: "muted" }, "秒"))
          : h("label", { title: "从开始到放完一共几秒，填了就改速度" }, "时长", numBox("fx-length", () => shown(span().sec), v => { if (v > 0) play(q => { const p = now2(); q.speed = FX.speedIn(p.count / p.fps * speed() / v); }); }, { step: 0.1, label: "时长，几秒" }), h("span", { class: "muted" }, "秒"))),
      note, h("div", { class: "fx-flips" }, fit, normal)];
    const cut = [
      clip.loop ? null : h("div", { class: "fx-line" }, h("label", { title: `连着放几遍，1 到 ${FX.MAX_TIMES}` }, "放", numBox("fx-times", () => it().times || 1, v => { if (v > 0) play(q => { q.times = clamp(Math.round(v), 1, FX.MAX_TIMES); }); }, { label: "放几遍" }), h("span", { class: "muted" }, "遍"))),
      h("div", { class: "fx-line fx-pics", title: "只放其中几张图" },
        h("label", {}, "从第", numBox("fx-first", () => (now2().from || 0) + 1, v => { if (v > 0) play(q => { const p = now2(), b = (p.from || 0) + (p.long || N) - 1; q.first = clamp(Math.round(v) - 1, 0, b); }); }, { label: "从第几张开始" })),
        h("label", {}, "到第", numBox("fx-last", () => (now2().from || 0) + (now2().long || N), v => play(q => { const a = now2().from || 0, b = Number.isFinite(v) ? clamp(Math.round(v) - 1, a, N - 1) : N - 1; if (b === N - 1) delete q.last; else q.last = b; }), { label: "到第几张结束" })), pics),
      clip.loop ? null : h("div", { class: "fx-line fx-ends" }, h("span", {}, "拖两头时"), ends.el)];
    return { time, cut };
  }

  function panel() {
    const f = selected(), st = stateOf(f), it = () => selected() || f, clip = st.clip;
    const head = h("div", { class: "rig-group fx-head" },
      h("div", { class: "fx-head-row" },
        h("span", { class: "fx-head-pic" }, clip || st.state === "loading" ? V.movingPicture(f.effect, 56) : icon("warn", 22)),
        h("div", { class: "grow fx-head-text" },
          h("b", { title: st.name }, st.name),
          h("div", { class: "row rig-btns fx-head-btns" }, h("button", { type: "button", class: `btn sm ${st.state === "gone" ? "primary" : ""}`, "data-act": "fx-swap", onclick: () => choose(it().frame, replace) }, st.state === "gone" ? "重新选一个…" : "换一个…"), h("button", { type: "button", class: "btn sm ghost icon-only", "data-act": "fx-copy", title: "复制这个特效，设置一起带走 (Ctrl+C)。再选一帧粘贴 (Ctrl+V)", "aria-label": "复制这个特效", onclick: copy }, icon("copy", 13)), h("button", { type: "button", class: "btn sm ghost icon-only", "data-act": "fx-twice", title: "在选中的这一帧再放一个一样的 (Ctrl+D)", "aria-label": "再放一个一样的", onclick: twice }, icon("plus", 13)), h("button", { type: "button", class: "btn sm ghost danger icon-only", "data-act": "fx-del", title: "删掉这个特效 (Delete)", "aria-label": "删掉这个特效", onclick: remove }, icon("trash", 13))))),
      stateBox(f, st));
    if (st.state === "gone" && !clip) return [head];

    const places = FX.fxPlaces(R.rigNow()).filter(p => p.at !== "hand" || hasHand());
    const at = h("select", { class: "inp", "data-field": "fx-at", onchange: e => { const v = e.target.value; e.target.blur(); change(q => { q.at = v; q.dx = 0; q.dy = 0; }); } }, places.map(p => h("option", { value: p.at }, p.name)));
    const lost = h("div", { class: "callout warn fx-note" });
    const when = R.segmented([["hit", "打中", "这一帧正好打中，特效提前一点开始"], ["start", "开始", "从这一帧开始放"]], () => it().align, v => change(q => { q.align = v; }), "fx-align");
    const whenNote = h("div", { class: "muted xs fx-when" }), how = h("span", { class: "muted xs" });
    const size = sizeRow(it), quick = R.segmented([0.5, 1, 2, 3].map(n => [n, `${n} 倍`]), () => it().scale, v => { change(q => { q.scale = v; }); R.fitIfAuto(); R.requestDraw(); }, "fx-scale");
    const flip = (field, label, title) => { const b = h("button", { type: "button", class: "rig-toggle", "data-act": field === "flipX" ? "fx-flip-x" : "fx-flip-y", title, onclick: () => { change(q => { if (q[field]) delete q[field]; else q[field] = true; }); R.fitIfAuto(); R.requestDraw(); } }, label); U.syncs.push(() => { const on = Boolean(it()[field]); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); return b; };
    const asAdded = q => q.scale === firstSize() && !q.angle && !q.flipX && !q.flipY;
    const back = h("button", { type: "button", class: "btn sm", "data-act": "fx-reset", title: "大小、角度、翻转都变回刚加进来的样子，位置不动", onclick: () => { change(q => { q.scale = firstSize(); q.angle = 0; delete q.flipX; delete q.flipY; }); R.fitIfAuto(); R.requestDraw(); } }, "恢复原样");
    U.syncs.push(() => { back.disabled = asAdded(it()); });
    const check = (field, label, title) => { const b = h("input", { type: "checkbox", "data-field": `fx-${field}`, onchange: e => { const v = e.target.checked; change(q => { q[field] = v; }); } }); U.syncs.push(() => { b.checked = Boolean(it()[field]); }); return h("label", { class: "check small", title }, b, label); };
    const layer = R.segmented([["auto", "自动", "特效自己分前后，比如刀光绕过身后的那段在他后面"], ["front", "身前", "整个特效盖在他身上"], ["back", "身后", "整个特效被他挡住"]], () => it().layer || "auto", v => change(q => { if (v === "auto") delete q.layer; else q.layer = v; }), "fx-layer");
    // which effect covers which: the later one in the list lies over the others on its side of him
    const rank = by => change(() => { const l = listOf().slice(), i = l.findIndex(x => x.id === S.fxSel), j = i + by; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; put(S.act, l); });
    const up = h("button", { type: "button", class: "btn sm", "data-act": "fx-up", title: "和别的特效叠在一起时，盖在上面", onclick: () => rank(1) }, "往上一层"), down = h("button", { type: "button", class: "btn sm", "data-act": "fx-down", title: "和别的特效叠在一起时，被盖住", onclick: () => rank(-1) }, "往下一层"), place = h("span", { class: "muted xs" }), order = h("div", { class: "row center rig-btns" }, down, up, place);
    U.syncs.push(() => { layer.sync(); const l = listOf(), i = l.findIndex(x => x.id === S.fxSel); order.classList.toggle("hidden", l.length < 2); up.disabled = i >= l.length - 1; down.disabled = i <= 0; place.textContent = `第 ${i + 1} 层，共 ${l.length} 个特效`; });
    U.syncs.push(() => {
      const q = it(), { list, lost: gone } = usable(), i = list.findIndex(x => x.id === q.id), e = entries()[i], miss = gone.find(l => l.id === q.id);
      at.value = list[i]?.at || q.at;
      lost.classList.toggle("hidden", !miss);
      if (miss) lost.replaceChildren(icon("warn", 13), h("span", {}, `原来挂的「${miss.part === "hand" ? "手" : R.partName(miss.part)}」没有了，先挂在「${places.find(p => p.at === list[i].at)?.name || "身上"}」。`));
      when.sync(); quick.sync();
      const n = q.frame + 1, p = clip && playOf(q, clip);
      how.textContent = !clip ? "" : p.loop ? "一直放到动作结束" : `一共 ${sec(p.count / p.fps)}`;
      if (q.align === "hit" && clip && e?.late > 0) whenNote.replaceChildren(h("span", { class: "warn-text" }, `前面的帧不够，打中会晚 ${e.late} 帧。`), h("button", { type: "button", class: "btn xs", "data-act": "fx-later", onclick: () => { const to = clamp(q.frame + Math.ceil(e.late), 0, R.frameCount() - 1); S.frame = to; change(x => { x.frame = to; }); } }, `挪到第 ${Math.min(R.frameCount(), n + Math.ceil(e.late))} 帧`));
      else whenNote.textContent = q.align === "hit" ? (p && p.hitFrame < 0 ? `${clip.hitFrame < 0 ? "这个特效没有打中的时刻" : "打中的那一张截掉了"}，就从第 ${n} 帧开始` : `第 ${n} 帧正好打中${e && e.start < q.frame - 0.05 ? "，前面一点先开始" : ""}`) : `从第 ${n} 帧开始放`;
    });
    const play = clip ? playGroup(it, clip) : null;
    return [head,
      R.group("大小", size, quick.el),
      R.group("旋转和翻转",
        R.numberRow("转", () => it().angle, v => { it().angle = wrap(v); }, { min: -180, max: 180, range: true, field: "fx-angle", unit: "°", title: "也可以在画面上拖框上面的圆点。按住 Shift：每次 15°" }),
        h("div", { class: "fx-flips" }, flip("flipX", "左右翻转", "左右反过来；会飞的就往后飞"), flip("flipY", "上下翻转", "上下反过来"), back),
        check("turn", "跟着手或部件的方向转", "剑指哪边，特效就朝哪边")),
      R.group("位置", at, lost,
        h("div", { class: "rig-pair", title: "也可以直接在画面上拖。按住 Shift 按方向键：每次挪 1 像素" },
          R.numberRow("x", () => it().dx, v => { it().dx = Math.round(v); }, { min: -500, max: 500, field: "fx-x" }),
          R.numberRow("y", () => it().dy, v => { it().dy = Math.round(v); }, { min: -500, max: 500, field: "fx-y" })),
        check("follow", "发出以后跟着他走", "勾着：特效一直跟着那个地方动；不勾：留在发出来的地方")),
      R.fold("时间和速度", { note: how }, when.el, whenNote, play?.time,
        check("sound", "有声音", "导出到游戏里带不带它的声音；这里播放要先点「特效」旁边的喇叭")),
      R.group("层级", layer.el, order),
      play ? R.fold("截取和重复", { open: false }, play.cut) : null,
      h("div", { class: "rig-group" },
        h("button", { type: "button", class: "btn sm fx-edit", "data-act": "fx-edit", disabled: st.state === "off" || st.state === "gone", title: "打开特效工作台改它的样子，那边能看到这个人物放这个动作", onclick: editEffect }, icon("external", 13), "去特效工作台改"),
        h("div", { class: "muted xs" }, f.effect.startsWith("tpl:") ? "会先存一份成你自己的再改。" : "改完回到这里就是新的样子。", "动作会先存好。"))];
  }

  function stateBox(f, st) {
    const warn = (...kids) => h("div", { class: "callout warn fx-note", "data-notice": `fx-${st.state}` }, icon("warn", 13), h("div", {}, ...kids));
    if (st.state === "off") return warn(st.clip ? "特效工作台没开，现在看到的是上次存下来的画面。设置照常能改。" : "特效工作台没开，看不到它的画面。设置都还在，开了以后回到这里就能看到。");
    if (st.state === "bad") return warn(`这个特效画不出来${st.error ? `：${st.error}` : ""}。去特效工作台看看，或者换一个。`);
    if (st.state !== "gone") return null;
    // moved to another folder: the same file name somewhere else
    const base = f.effect.split("/").pop().replace(/^(file|tpl):/, ""), like = f.effect.startsWith("file:") && (V.effectList() || []).find(e => e.group === "mine" && e.key.split("/").pop().replace(/^file:/, "") === base);
    return warn(h("b", {}, `找不到特效「${st.name}」。`), "它在特效工作台里被删了，或者改了名字、挪了地方。", st.clip ? "画面是以前存下来的，还能看、能导出，不能改。想换就重新选一个，位置和时间不用再调。" : "这一帧还留着，重新选一个就好，位置和时间不用再调。",
      like ? h("div", {}, h("button", { type: "button", class: "btn sm", "data-act": "fx-like", onclick: () => replace(like) }, `是挪到这里的「${like.name}」吗？用它`)) : null);
  }

  // ─── on the canvas ───────────────────────────────────────────────────────────

  /** the point an effect comes out of at time t, in the rig's world */
  function pointOf(e, t) {
    const { count, fps, loop } = timing(), i = Math.floor(t * fps + 1e-6), p = e.points[e.points.length > 1 ? (loop ? ((i % count) + count) % count : clamp(i, 0, count - 1)) : 0], rest = R.restNow();
    return { x: rest.ax + 0.5 + p.dx, y: rest.by + 1 + p.dy };
  }
  /** the selected effect's cell now; when nothing of it is to be seen on this frame: the one where it hits, as a shadow */
  function selCell(t) {
    const e = entries().find(x => x.id === S.fxSel), clip = e && V.clipOf(e.effect).clip;
    if (!e || !clip) return { e, clip: null, cell: null };
    const cell = cellsOf(e, t).at(-1);
    if (cell) return { e, clip, cell, t };
    const p = playOf(e, clip), at = e.start / timing().fps + Math.max(0, p.hitFrame) / p.fps, best = FX.fxCells(e, clip, at, timing()).at(-1);
    return { e, clip, cell: best || null, ghost: true, t: at };
  }

  /**
   * The frame around the selected effect and its handles, in canvas pixels. It is turned like the effect; around a tiny one it is bigger than the effect, and handles that would be
   * outside the canvas wait at its edge. → { box: the frame's corners, grips: [4 corners], top, knob, pivot: the point it comes out of (it grows and turns around that) } | null
   */
  function frameNow() {
    const { e, clip, cell, t } = selCell(now()), f = selected(), cv = U.canvas;
    if (!cell || !f || !cv) return null;
    const k = R.dpr(), rest = R.restNow(), quad = FX.fxFrame(cell, clip).map(([x, y]) => R.toScreen(rest.ax + x, rest.by + y)), p = pointOf(e, t), pivot = R.toScreen(p.x, p.y);
    const mid = l => ({ x: l.reduce((a, q) => a + q.x, 0) / l.length, y: l.reduce((a, q) => a + q.y, 0) / l.length }), c = mid(quad), a = (cell.angle - (f.flipY ? 180 : 0)) * Math.PI / 180;
    // (up and right of the effect on the screen; upside down is not turned: the knob stays above)
    const up = { x: (R.mirrored() ? -1 : 1) * Math.sin(a), y: -Math.cos(a) }, side = { x: -up.y, y: up.x }, reach = d => Math.max(22 * k, ...quad.map(q => (q.x - c.x) * d.x + (q.y - c.y) * d.y)), W = reach(side), H = reach(up);
    const to = (x, y) => ({ x: c.x + side.x * x + up.x * y, y: c.y + side.y * x + up.y * y }), gap = (u, v) => Math.hypot(u.x - v.x, u.y - v.y);
    const edge = 16 * k, inside = q => ({ x: clamp(q.x, edge, Math.max(edge, cv.width - edge)), y: clamp(q.y, edge, Math.max(edge, cv.height - edge)) }), box = [to(-W, H), to(W, H), to(W, -H), to(-W, -H)];
    let grips = box.map(inside);
    if (grips.some((q, i) => grips.some((r, j) => j > i && gap(q, r) < 26 * k))) {
      // most of it is outside: four corners around the piece of the edge where it is
      const m = mid(grips), xs = grips.map(q => q.x), ys = grips.map(q => q.y), w = Math.max(22 * k, (Math.max(...xs) - Math.min(...xs)) / 2), h2 = Math.max(22 * k, (Math.max(...ys) - Math.min(...ys)) / 2);
      const x = clamp(m.x, edge + w, Math.max(edge + w, cv.width - edge - w)), y = clamp(m.y, edge + h2, Math.max(edge + h2, cv.height - edge - h2));
      grips = [{ x: x - w, y: y - h2 }, { x: x + w, y: y - h2 }, { x: x + w, y: y + h2 }, { x: x - w, y: y + h2 }];
    }
    const far = H + 26 * k, inner = mid(grips), spots = [to(0, far), to(0, -far), to(far + W - H, 0), to(-far - W + H, 0)].map(inside);
    const knob = spots.find(q => grips.every(g => gap(g, q) >= 24 * k) && gap(pivot, q) >= 24 * k) || { x: inner.x, y: inner.y + (Math.abs(inner.y - pivot.y) < 24 * k && Math.abs(inner.x - pivot.x) < 24 * k ? (inner.y > cv.height / 2 ? -26 : 26) * k : 0) };
    return { box, grips, top: to(0, knob === spots[0] ? H : -H), line: knob === spots[0] || knob === spots[1], knob, pivot, inner };
  }
  const gripHit = (F, p) => [{ id: "turn", q: F.knob }, ...F.grips.map((q, i) => ({ id: `size${i}`, q }))].map(g => ({ ...g, d: Math.hypot(g.q.x - p.x, g.q.y - p.y) })).filter(g => g.d <= 11 * R.dpr()).sort((a, b) => a.d - b.d)[0] || null;
  /** the two-headed arrow that shows which way this corner goes */
  function resizeCursor(F, q) {
    const a = ((Math.atan2(q.y - F.inner.y, q.x - F.inner.x) * 180 / Math.PI) % 180 + 180) % 180;
    return a < 22.5 || a >= 157.5 ? "ew-resize" : a < 67.5 ? "nwse-resize" : a < 112.5 ? "ns-resize" : "nesw-resize";
  }

  /** under the overlay lines: a shadow of the selected effect on frames where it isn't there (g = the rig's world) */
  function drawGhost(g) {
    if (!S.fxSel || S.playing) return;
    const { e, cell, ghost } = selCell(now()), rest = R.restNow();
    if (!cell || !ghost) return;
    g.globalAlpha = 0.28;
    for (const layer of ["back", "front"]) V.drawCell(g, e.effect, layer, cell, rest.ax, rest.by);
    g.globalAlpha = 1;
  }

  function drawOverlay(g, k) {
    const t = now(), e = entries().find(x => x.id === S.fxSel);
    if (!e) return;
    const p = pointOf(e, t), q = R.toScreen(p.x, p.y), grip = S.drag?.kind === "fx" ? S.drag.grip : S.hover?.kind === "fx" ? S.hover.grip : null, hot = (S.hover?.kind === "fx" || S.drag?.kind === "fx") && !grip, F = frameNow();
    if (F) {
      const trace = () => { g.beginPath(); F.box.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath(); if (F.line) { g.moveTo(F.top.x, F.top.y); g.lineTo(F.knob.x, F.knob.y); } };
      g.lineWidth = 3 * k; g.strokeStyle = "rgba(16, 19, 26, 0.55)"; trace(); g.stroke();
      g.lineWidth = 1.5 * k; g.strokeStyle = COLOR; trace(); g.stroke();
      g.lineWidth = 1.5 * k; g.strokeStyle = "#10131a";
      F.grips.forEach((c, i) => { const s = (grip === `size${i}` ? 6 : 5) * k; g.fillStyle = grip === `size${i}` ? COLOR : "#fff"; g.beginPath(); g.rect(c.x - s, c.y - s, 2 * s, 2 * s); g.fill(); g.stroke(); });
      g.beginPath(); g.arc(F.knob.x, F.knob.y, (grip === "turn" ? 8 : 7) * k, 0, 7); g.fillStyle = grip === "turn" ? COLOR : "#fff"; g.fill(); g.stroke();
      g.beginPath(); g.arc(F.knob.x, F.knob.y, 3.2 * k, -0.6, 4); g.stroke();   // (a little round arrow's round part)
    }
    // (for the browser test: CSS pixels of the canvas)
    g.canvas.dataset.fxGrips = F ? JSON.stringify({ size: F.grips.map(c => [c.x / k, c.y / k]), turn: [F.knob.x / k, F.knob.y / k], pivot: [F.pivot.x / k, F.pivot.y / k], box: F.box.map(c => [c.x / k, c.y / k]) }) : "";
    const r = 8 * k;
    g.beginPath(); g.arc(q.x, q.y, r, 0, 7); g.fillStyle = hot ? "#fff" : COLOR; g.fill(); g.lineWidth = 1.5 * k; g.strokeStyle = "#10131a"; g.stroke();
    g.beginPath(); g.moveTo(q.x - r / 2, q.y); g.lineTo(q.x + r / 2, q.y); g.moveTo(q.x, q.y - r / 2); g.lineTo(q.x, q.y + r / 2); g.stroke();
    if (S.drag?.kind === "fx" && S.drag.moved) {
      const f = selected(), i = grip?.startsWith("size") ? +grip.slice(4) : -1, c = !F || !grip ? null : R.toWorld(i >= 0 ? F.grips[i] : F.knob);
      R.tag(g, c || p, i >= 0 ? `${f.scale} 倍` : grip ? `${Math.round(f.angle)}°` : `x ${f.dx}　y ${f.dy}`, k);
    }
  }

  /** what is under the mouse, canvas point p: the selected one's handle and picture first; others only where no part of the body is (after = true) */
  function hit(p, after) {
    const t = now(), w = R.toWorld(p), rest = R.restNow(), x = Math.floor(w.x) - rest.ax, y = Math.floor(w.y) - rest.by;
    if (!after) {
      const { e, cell } = S.fxSel ? selCell(t) : {};
      if (!e) return null;
      const F = cell && frameNow(), g = F && gripHit(F, p);
      const q = pointOf(e, t), s = R.toScreen(q.x, q.y);
      // (a corner that lies on the point itself: what is nearer)
      if (g && g.d <= Math.hypot(s.x - p.x, s.y - p.y)) return { kind: "fx", id: e.id, grip: g.id, cursor: g.id === "turn" ? TURN : resizeCursor(F, g.q) };
      if (Math.hypot(s.x - p.x, s.y - p.y) <= 12 * R.dpr() || (cell && V.cellHit(e.effect, cell, x, y))) return { kind: "fx", id: e.id };
      return null;
    }
    for (const e of [...entries()].reverse()) for (const c of cellsOf(e, t)) if (V.cellHit(e.effect, c, x, y)) return { kind: "fx", id: e.id };
    return null;
  }

  /** t: what hit() said, w: the mouse in the rig's world, p: on the canvas */
  function down(t, w, p) {
    if (S.fxSel !== t.id) { S.fxSel = t.id; R.changed(); }
    const f = selected(), F = t.grip ? frameNow() : null, k = R.dpr();
    S.drag = { kind: "fx", w, dx: f.dx, dy: f.dy };
    if (!F) return;
    const v = { x: p.x - F.pivot.x, y: p.y - F.pivot.y }, l = Math.hypot(v.x, v.y);
    if (t.grip === "turn") { const c = l < 24 * k ? F.inner : F.pivot; Object.assign(S.drag, { grip: t.grip, p, c, last: Math.atan2(p.y - c.y, p.x - c.x), sum: 0, angle: f.angle }); return; }
    // away from the point it comes out of = bigger, and the corner stays under the mouse. A corner right at that point: away from the middle of the frame
    const q = F.grips[+t.grip.slice(4)], o = { x: q.x - F.inner.x, y: q.y - F.inner.y }, m = Math.hypot(o.x, o.y) || 1, least = 36 * k;
    Object.assign(S.drag, { grip: t.grip, p, scale: f.scale, u: l >= least ? { x: v.x / l, y: v.y / l } : { x: o.x / m, y: o.y / m }, l: Math.max(l, least) });
  }
  /** a handle is dragged: one undo step, like every drag */
  function dragGrip(d, f, p, shift) {
    if (!d.moved && Math.hypot(p.x - d.p.x, p.y - d.p.y) < 3 * R.dpr()) return;   // a click changes nothing
    let key = "scale", v;
    if (d.grip === "turn") {
      if (Math.hypot(p.x - d.c.x, p.y - d.c.y) < 4 * R.dpr()) return;
      const a = Math.atan2(p.y - d.c.y, p.x - d.c.x);
      d.sum += wrap((a - d.last) * 180 / Math.PI) * (R.mirrored() ? -1 : 1);
      d.last = a;
      key = "angle"; v = d.angle + d.sum; v = wrap(shift ? Math.round(v / 15) * 15 : Math.round(v));
    } else v = stepped(d.scale * (1 + ((p.x - d.p.x) * d.u.x + (p.y - d.p.y) * d.u.y) / d.l));
    d.moved = true;
    if (f[key] === v) R.requestDraw(); else R.liveEdit(() => { f[key] = v; });
  }
  function drag(w, p, shift) {
    const d = S.drag, f = selected(), e = entries().find(x => x.id === S.fxSel);
    if (!f || !e) return;
    if (d.grip) { dragGrip(d, f, p, shift); return; }
    const by = FX.fxDrag(e, S.frame, Math.round(w.x - d.w.x), Math.round(w.y - d.w.y)), dx = Math.round(d.dx + by.dx), dy = Math.round(d.dy + by.dy);
    if (dx === f.dx && dy === f.dy) return;
    d.moved = true;
    R.liveEdit(() => { f.dx = dx; f.dy = dy; });
  }

  /** the selected effect's handle in the rig's world (null = none): for the browser test */
  const handle = () => { const e = S.fxSel && entries().find(x => x.id === S.fxSel); return e ? pointOf(e, now()) : null; };

  /** keys while an effect is selected → true = it was for here. Arrows alone still change the frame, as everywhere in the editor */
  function key(e, k, mv) {
    if (!S.fxSel || S.mode !== "pose") return false;
    if (k === "delete" || k === "backspace") { e.preventDefault(); remove(); return true; }
    if (k === "escape") { e.preventDefault(); unselect(); R.changed(); return true; }
    if (mv && e.shiftKey && e.target.type !== "range") { e.preventDefault(); const m = R.mirrored() ? -1 : 1; change(f => { f.dx += mv[0] * m; f.dy += mv[1]; }); return true; }
    return false;
  }
  const nameOf = id => { const f = listOf().find(q => q.id === id); return f ? V.effectName(f.effect, f.name) : ""; };
  const hint = hv => (S.view.auto && S.view.cut && S.mode === "pose" && S.fxSel ? "特效比画面大，往下滚滚轮能看全 · 拖四个角放大缩小，拖白色圆点转 · 点「适应」回来" : hv?.grip ? (hv.grip === "turn" ? "拖动：转特效 · 按住 Shift 每次转 15°" : "拖动：放大、缩小特效") : hv?.kind === "fx" ? `拖动：挪特效「${nameOf(hv.id)}」` : S.fxSel ? "拖四个角放大缩小 · 拖白色圆点转 · 拖特效挪位置（Shift + 方向键挪 1 像素）· Delete 删掉 · 点身体回到摆姿势" : null);

  // ─── sound while it plays ────────────────────────────────────────────────────

  /** called on every picture while playing; t = seconds since the action began (a one-shot action starts at 0 again) */
  function tick(t) {
    const from = lastT === null || t < lastT ? -1 : lastT;
    lastT = t;
    if (S.playing && E?.X) { const { fps: f, count: n, loop: l } = timing(); E.head2.classList.remove("hidden"); E.head2.style.left = `${Math.min(E.X(l ? t * f % n : t * f), E.track.offsetWidth - 2)}px`; }
    if (!S.opt.fxSound) return;
    const { fps, count, loop } = timing(), round = count / fps;
    for (const e of entries()) {
      if (!e.sound) continue;
      const t0 = e.start / fps, k = loop && !e.loop ? Math.max(0, Math.floor((t - t0) / round)) : 0, at = t0 + k * round;
      if (at > from && at <= t) V.playSound(e.effect, e, { fps });
    }
  }
  function stopped() { lastT = null; E?.head2.classList.add("hidden"); V.stopSounds(); }

  // ─── for saving and baking ───────────────────────────────────────────────────

  /** what goes into rig.json, {} when there is nothing */
  const saved = act => { const { list } = usable(act); return list.length ? { fx: list } : {}; };
  /** from rig.json, where the action had `was` frames; now it has n (nobody changed it and the template got another length) */
  function loaded(anim, was, n) {
    if (!anim?.fx?.length) return {};
    const { list } = FX.cleanFx(anim.fx, {});
    return list.length ? { fx: was && n && was !== n ? FX.moveFx(list, { count: n }, was) : list } : {};
  }
  /** are the effects of a baked cell the ones there are now? (shift: the baked cells stand on another column.) When they start depends on the effect
   *  itself, which is read again for every export: only what he set here counts */
  function sameBaked(act, cell, shift) {
    const b = cell.fx || [], a = S.doc.anims[act], { list } = usable(act);
    if (list.length !== b.length) return false;
    if (!list.length) return true;
    const now2 = FX.bakeFx(R.rigNow(), { fps: a.fps, loop: a.loop, frames: R.framesOf(act) }, list, null, { ...R.snapOpts(), shift });
    const same = e => JSON.stringify([e.id, e.effect, e.frame, e.align, e.at, e.turn, e.follow, e.scale, e.sound, e.layer || "", FX.cleanPlay(e), e.points.map(p => [p.dx, p.dy, p.angle, Boolean(p.flip)])]);
    return now2.every((e, i) => same(e) === same(b[i]));
  }

  /** effects that had to let go of their part (another kind of body, parts painted away): said once each */
  function lostNote() {
    const out = [];
    for (const a of S.data.actions) for (const l of usable(a.id).lost) {
      const id = `${a.id}|${l.id}|${l.part}`;
      if (!told.has(id)) { told.add(id); const f = listOf(a.id).find(q => q.id === l.id); out.push(`「${a.name}」的「${V.effectName(f.effect, f.name)}」`); }
    }
    if (out.length) toast(`${out.slice(0, 3).join("、")}${out.length > 3 ? `等 ${out.length} 个特效` : ""}原来挂的部件没有了，先换了个地方挂着，点它可以改`);
  }

  return {
    open, close, sync, choose, select, unselect, remove, selected, framesChanged, motionChanged, entries, paint, pictureKey, tail, box, panel, panelKey,
    drawGhost, drawOverlay, handle, hit, down, drag, key, ctrl, hint, tick, stopped, saved, loaded, sameBaked, lostNote, now, has: act => listOf(act).length > 0
  };
}
