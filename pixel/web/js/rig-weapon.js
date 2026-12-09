/**
 * 武器 on the canvas of 摆姿势, handled like an effect (rig-fx.js): with the weapon selected it has a frame round it. Drag the weapon = move it
 * away from the hand (this frame), the four corners = bigger or smaller (this character, every action), the round handle = turn it (the wrist
 * of this frame, rig.js), 左右翻 = mirrored on this frame. Shift + arrows move it by one pixel.
 * Kept in the pose: weaponAt { x, y } (pixels), weaponFlip; in the document: weaponScale (1 = as drawn). See shared/rig.js handOf.
 * 「后面的帧一起改」 (on unless he turned it off, remembered): moving or turning it on a frame moves / turns every later frame of the action as much,
 * and 左右翻 goes to them too. Frames picked in the strip (Ctrl / Shift): only those, whatever the switch says.
 * rig.js makes one with createWeapon(R) and calls it at a few places.
 */
import { h } from "./util.js";
import * as HD from "/shared/hands.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MIN = 0.1, MAX = 10;
/** 0.05 steps; near a size that keeps the pixels whole it sticks there, with Shift it always goes to the nearest of them */
function sized(v, shift) {
  const near = HD.CLEAN_SCALES.reduce((a, s) => (Math.abs(s - v) < Math.abs(a - v) ? s : a));
  if (shift || Math.abs(near - v) <= 0.08) return near;
  return clamp(Math.round(v * 20) / 20, MIN, MAX);
}
const isClean = k => HD.CLEAN_SCALES.includes(k);
const FOLLOW_LS = "pp.rig.weaponFollow";
const follows = () => localStorage.getItem(FOLLOW_LS) !== "0";
/** what the size does to the pixels, in words */
export const sizeWords = k => (k === 1 ? "原图大小" : isClean(k) ? `${k} 倍，像素是整的` : `${k} 倍，像素会糙（0.5、1、2、3 倍才是整的）`);

export function createWeapon(R) {
  const S = () => R.state();
  const on = () => { const s = S(); return Boolean(s && s.mode === "pose" && s.sel === "weapon" && !s.fxSel && !s.playing && s.opt.layer === "all" && R.showWeapon()); };
  const scaleNow = () => HD.cleanScale(S().doc.weaponScale ?? 1);
  const atNow = () => ({ x: +R.poseNow().weaponAt?.x || 0, y: +R.poseNow().weaponAt?.y || 0 });
  const flipNow = () => Boolean(R.poseNow().weaponFlip);

  // ─── the document (inside edit() / liveEdit() only) ─────────────────────────

  /** the frames a change goes to: the picked ones, else this one (and the later ones with the switch on) */
  function targets() {
    const picked = R.picked(), i = S().frame, n = R.frameCount();
    if (picked) return picked;
    return follows() ? Array.from({ length: n - i }, (_, k) => i + k) : [i];
  }
  /** moved by dx, dy on every frame it goes to (the same change, not the same place) */
  function moveBy(dx, dy) {
    if (!dx && !dy) return;
    const f = R.ownFrames();
    for (const i of targets()) {
      const p = f[i], x = (+p.weaponAt?.x || 0) + dx, y = (+p.weaponAt?.y || 0) + dy;
      if (x || y) p.weaponAt = { x, y }; else delete p.weaponAt;
    }
  }
  /**
   * the wrist of this frame to v, the others turned by as much (wrapped at ±180). In a drag or on the slider the turn is counted from where it began,
   * so it is right also when this frame is not one of the picked ones
   */
  function turnTo(v) {
    const live = S().live, now = +R.poseNow().rot?.weapon || 0, base = live ? (live.wrist ??= { from: now, done: 0 }) : { from: now, done: 0 }, by = (v - base.from) - base.done;
    base.done += by;
    if (!by) return;
    const f = R.ownFrames();
    for (const i of targets()) {
      const p = f[i], n = Math.round(R.wrap((+p.rot?.weapon || 0) + by) * 1000) / 1000;
      p.rot = p.rot || {};
      if (n) p.rot.weapon = n; else delete p.rot.weapon;
    }
  }
  /** this frame to x, y; the others by as much */
  const setAt = (x, y) => { const a = atNow(); moveBy(x - a.x, y - a.y); };
  function setFlip(v) { const f = R.ownFrames(); for (const i of targets()) { if (v) f[i].weaponFlip = true; else delete f[i].weaponFlip; } }
  function setScale(v) { S().doc.weaponScale = HD.cleanScale(v); }

  // ─── the frame ──────────────────────────────────────────────────────────────

  /** the weapon's picture on the canvas: corners of its picture (canvas pixels), its grip; null = nothing to hold */
  function placed() {
    const w = R.weaponNow(), hand = w && R.handFor(R.rigOut(), R.poseNow(), R.snapOpts());
    if (!hand) return null;
    const at = R.handAt(hand, R.restNow()), m = HD.weaponMatrix(at, w.grip, w.aim);
    const quad = [[0, 0], [w.w, 0], [w.w, w.h], [0, w.h]].map(([x, y]) => R.toScreen(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
    return { quad, grip: R.toScreen(at.x, at.y), at };
  }
  /** → { box: 4 corners, grips: 4 corners where they can be grabbed, pivot: the grip (it grows around it), inner: the middle } | null */
  function frameNow() {
    const P = on() && placed();
    if (!P) return null;
    const k = R.dpr(), cv = R.canvas(), q = P.quad, c = { x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 };
    const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) || 1, sx = len(q[0], q[1]), sy = len(q[0], q[3]);
    const side = { x: (q[1].x - q[0].x) / sx, y: (q[1].y - q[0].y) / sx }, up = { x: (q[3].x - q[0].x) / sy, y: (q[3].y - q[0].y) / sy };
    // (a small weapon still gets corners that can be grabbed)
    const W = Math.max(sx / 2, 18 * k), H = Math.max(sy / 2, 18 * k), to = (a, b) => ({ x: c.x + side.x * a + up.x * b, y: c.y + side.y * a + up.y * b });
    const box = [to(-W, -H), to(W, -H), to(W, H), to(-W, H)], edge = 10 * k;
    const grips = box.map(p => ({ x: clamp(p.x, edge, Math.max(edge, cv.width - edge)), y: clamp(p.y, edge, Math.max(edge, cv.height - edge)) }));
    return { box, grips, pivot: P.grip, inner: c, at: P.at };
  }
  function resizeCursor(F, q) {
    const a = ((Math.atan2(q.y - F.inner.y, q.x - F.inner.x) * 180 / Math.PI) % 180 + 180) % 180;
    return a < 22.5 || a >= 157.5 ? "ew-resize" : a < 67.5 ? "nwse-resize" : a < 112.5 ? "ns-resize" : "nesw-resize";
  }

  /** a corner under the canvas point p → { kind: "wsize", id: "weapon", grip, cursor } */
  function hit(p) {
    const F = frameNow();
    if (!F) return null;
    const best = F.grips.map((q, i) => ({ i, q, d: Math.hypot(q.x - p.x, q.y - p.y) })).filter(g => g.d <= 10 * R.dpr()).sort((a, b) => a.d - b.d)[0];
    return best ? { kind: "wsize", id: "weapon", grip: best.i, cursor: resizeCursor(F, best.q), d: best.d / R.dpr() } : null;
  }

  /** inside the frame (also where the picture is see-through): the selected weapon can be grabbed there */
  function inside(p) {
    const F = frameNow();
    if (!F) return false;
    const [a, b, , d] = F.box, ux = b.x - a.x, uy = b.y - a.y, vx = d.x - a.x, vy = d.y - a.y;
    const s = ((p.x - a.x) * ux + (p.y - a.y) * uy) / (ux * ux + uy * uy || 1), t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1);
    return s >= 0 && s <= 1 && t >= 0 && t <= 1;
  }

  // ─── dragging ───────────────────────────────────────────────────────────────

  /** a drag begins: t from hit() (a corner) or the weapon itself (move) */
  function down(t, w, p) {
    const s = S();
    if (t.kind !== "wsize") { s.drag = { kind: "wmove", w, done: { x: 0, y: 0 }, px: p }; return; }
    const F = frameNow(), k = R.dpr(), q = F.grips[t.grip], v = { x: q.x - F.pivot.x, y: q.y - F.pivot.y }, l = Math.hypot(v.x, v.y), least = 30 * k;
    // away from the grip = bigger. A corner right at the grip: away from the middle of the frame
    const o = { x: q.x - F.inner.x, y: q.y - F.inner.y }, m = Math.hypot(o.x, o.y) || 1;
    s.drag = { kind: "wsize", grip: t.grip, px: p, scale: scaleNow(), u: l >= least ? { x: v.x / l, y: v.y / l } : { x: o.x / m, y: o.y / m }, l: Math.max(l, least) };
  }
  function drag(w, p, shift) {
    const d = S().drag;
    if (!d.moved && Math.hypot(p.x - d.px.x, p.y - d.px.y) < 3 * R.dpr()) return;   // a click changes nothing
    if (d.kind === "wmove") {
      // (what has been moved so far in this drag: the rest is added, to every frame it goes to)
      const x = Math.round(w.x - d.w.x), y = Math.round(w.y - d.w.y), by = { x: x - d.done.x, y: y - d.done.y };
      d.moved = true;
      if (!by.x && !by.y) return;
      d.done = { x, y };
      R.liveEdit(() => moveBy(by.x, by.y));
      return;
    }
    const v = sized(d.scale * (1 + ((p.x - d.px.x) * d.u.x + (p.y - d.px.y) * d.u.y) / d.l), shift);
    d.moved = true;
    if (v === scaleNow()) R.requestDraw(); else R.liveEdit(() => setScale(v));
  }

  // ─── drawing ────────────────────────────────────────────────────────────────

  function drawOverlay(g, k) {
    const F = frameNow();
    const s = S(), hot = s.drag?.kind === "wsize" ? s.drag.grip : s.hover?.kind === "wsize" ? s.hover.grip : -1;
    // (for the browser test: CSS pixels of the canvas)
    g.canvas.dataset.weaponGrips = F ? JSON.stringify({ size: F.grips.map(c => [c.x / k, c.y / k]), pivot: [F.pivot.x / k, F.pivot.y / k], middle: [F.inner.x / k, F.inner.y / k] }) : "";
    if (!F) return;
    const trace = () => { g.beginPath(); F.box.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath(); };
    g.setLineDash([5 * k, 4 * k]);
    g.lineWidth = 3 * k; g.strokeStyle = "rgba(16, 19, 26, 0.55)"; trace(); g.stroke();
    g.lineWidth = 1.5 * k; g.strokeStyle = R.color; trace(); g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1.5 * k; g.strokeStyle = "#10131a";
    F.grips.forEach((c, i) => { const r = (hot === i ? 6 : 5) * k; g.fillStyle = hot === i ? R.color : "#fff"; g.beginPath(); g.rect(c.x - r, c.y - r, 2 * r, 2 * r); g.fill(); g.stroke(); });
    const d = s.drag;
    if (d?.moved && d.kind === "wsize") R.tag(g, R.toWorld(F.grips[d.grip]), `大小 ${scaleNow()} 倍${isClean(scaleNow()) ? "" : " · 像素会糙"}`, k);
    if (d?.moved && d.kind === "wmove") { const a = atNow(); R.tag(g, F.at, `离手 x ${a.x}　y ${a.y}`, k); }
  }

  // ─── keys, words ────────────────────────────────────────────────────────────

  /** Shift + arrows: one pixel. → true = it was for here */
  function key(e, k, mv) {
    if (!on() || !mv || !e.shiftKey || e.target.type === "range") return false;
    e.preventDefault();
    const m = R.mirrored() ? -1 : 1;
    R.edit(() => moveBy(mv[0] * m, mv[1]));
    return true;
  }
  /** what a move goes to, in words */
  const goesTo = () => { const p = R.picked(); return p ? `只改选中的 ${p.length} 帧` : follows() ? "后面的帧一起改：开" : "后面的帧一起改：关"; };
  const hint = hv => (!on() ? null : `${hint0(hv)} · ${goesTo()}`);
  const hint0 = hv => (hv?.kind === "wsize" ? "拖角：武器放大、缩小（这个人物的每个动作都一样）· 按住 Shift 只停在 0.5、1、2、3 倍"
    : hv?.kind === "knob" ? "拖圆圈：转武器（手腕）· 按住 Shift 每次 15°"
    : hv?.kind === "part" && hv.id === "weapon" ? "拖武器：挪开手的位置（握点跟着挪）"
    : "拖武器挪位置 · 拖四个角放大缩小 · 拖圆圈转 · Shift + 方向键挪 1 像素 · ← → 换帧");

  // ─── the panel ──────────────────────────────────────────────────────────────

  /** under 武器 in the pose panel: size (every action), moved, mirrored (this frame) */
  function panel() {
    const note = h("div", { class: "muted xs", "data-field": "weapon-scale-note" });
    const quick = HD.CLEAN_SCALES.map(v => R.actBtn(`weapon-scale-${v}`, `${v}`, `武器 ${v} 倍大，像素是整的`, () => R.edit(() => setScale(v)), "ghost xs"));
    const flip = h("input", { type: "checkbox", "data-field": "weapon-flip", onchange: e => { const v = e.target.checked; R.edit(() => setFlip(v)); } });
    const follow = h("input", { type: "checkbox", "data-field": "weapon-follow", checked: follows(), onchange: e => { localStorage.setItem(FOLLOW_LS, e.target.checked ? "1" : "0"); R.requestDraw(); } });
    R.syncs().push(() => {
      const k = scaleNow();
      note.textContent = sizeWords(k);
      note.classList.toggle("warn", !isClean(k));
      for (const b of quick) b.classList.toggle("on", +b.textContent === k);
      flip.checked = flipNow();
      follow.checked = follows();
    });
    return [
      R.numberRow("大小", scaleNow, v => setScale(v), { min: MIN, max: MAX, step: 0.05, field: "weapon-scale", unit: "倍", title: "这个人物的武器多大，每个动作都一样（拖武器的四个角也行）" }),
      h("div", { class: "row nowrap rig-btns", title: "这几个倍数像素是整的" }, h("span", { class: "muted small" }, "常用"), ...quick),
      note,
      h("div", { class: "rig-pair", title: "这一帧武器离开手几像素，往右、往下是正（直接拖武器也行）" }, h("span", { class: "muted small" }, "挪"),
        R.numberRow("x", () => atNow().x, v => setAt(Math.round(v), atNow().y), { min: -200, max: 200, field: "weapon-x" }),
        R.numberRow("y", () => atNow().y, v => setAt(atNow().x, Math.round(v)), { min: -200, max: 200, field: "weapon-y" })),
      h("label", { class: "check small", title: "把武器左右翻过来（绕握点）" }, flip, "左右翻"),
      h("label", { class: "check small", title: "在这一帧挪、转、翻武器，后面的帧改一样多。在下面按 Ctrl / Shift 选了几帧时，只改选中的那几帧" }, follow, "后面的帧一起改")
    ];
  }

  return { frameNow, hit, inside, down, drag, drawOverlay, key, hint, panel, setAt, setFlip, moveBy, turnTo, targets, scaleNow };
}
