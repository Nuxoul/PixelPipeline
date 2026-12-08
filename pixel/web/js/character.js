/**
 * 人物动画: a finished character picture (定稿) → directions → animations (default 移动 / 攻击 / 死亡 / 待机).
 *   #/character            pick a character from the library, or upload a picture
 *   #/character/<assetId>  work on that character
 */
import { h, api, toast, navigate, generateImages, modal, esc, getPresets } from "./util.js";
import { loadRgba, rgbaToDataUrl, rgbaToCanvas, drawScaled, fitScale, enlargeToDataUrl, fileToDataUrl } from "./imageio.js";
import { servicePicker } from "./widgets.js";
import { stylePicker, pickAsset } from "./styles.js";
import { assetList, versionOf } from "./asset-list.js";
import { nameField } from "./asset-acts.js";
import { ask, createThings, done } from "./things.js";
import { icon } from "./icons.js";
import { pixelize } from "/shared/pixelize.js";
import * as C from "/shared/character.js";
import * as D from "/shared/char-draw.js";
import * as HD from "/shared/hands.js";
import * as FX from "/shared/fx.js";
import * as V from "./fx-clips.js";
import { follow } from "./changes.js";
import { actNumber, freshAct } from "/shared/act-ids.js";

const LS = "pp.character.v1";
const WEAPON_LS = "pp.character.weapon", WEAPON_SHOW_LS = "pp.character.weaponShow", FX_LS = "pp.character.fx";
// 2: hands guessed at waist height and angles meaning where the weapon points (with its own direction, aim);
// hands saved before are guessed again once (they sat on the face and their angles meant something else)
// 3: swinging actions turn the weapon with the arm
const HANDS_V = 3;
let S = null;          // state of the open character
let frameClip = null, frameNo = 0;   // copied frames of a cell: [{ f, hand }], for another cell too
let W = null;          // weapon preview: { id, asset, rgba, w, h, canvas, show }
let ticker = 0;        // preview animation timer
let unfollow = null;   // what others change (changes.js)
let list = null;       // the list of characters (asset-list.js)
let fxOn = localStorage.getItem(FX_LS) !== "0", fxStop = null;   // effects in the previews

export function leave() {
  list?.destroy();
  list = null;
  if (ticker) cancelAnimationFrame(ticker);
  ticker = 0;
  fxStop?.();
  fxStop = null;
  unfollow?.();
  unfollow = null;
  if (S) { S.things?.destroy(); S.stop = true; S.aborts.forEach(a => a.abort()); flushSave(); }
  S = null;
}

export async function render(el, { arg }) {
  leave();
  if (arg) return renderCharacter(el, arg);
  return renderPick(el);
}

// ─── pick a character ──────────────────────────────────────────────────────────

// characters: the "character" kind, or a kind that brings its own directions / actions
const isCharacter = (a, presets) => a.kind === "character" || presets.kinds.some(k => k.id === a.kind && (k.directions || k.actions));

async function renderPick(el) {
  const presets = await getPresets();
  el.append(h("div", { class: "card char-hero" },
    h("div", { class: "stack-sm" },
      h("h3", { style: { fontSize: "var(--fs-lg)" } }, "人物动画工作台"),
      h("div", { class: "char-hero-steps" }, ["选或传定稿", "生成各方向", "生成动作帧", "保存与导出"].flatMap((t, i) => [...(i ? [h("span", { class: "char-hero-arrow" }, "→")] : []), h("span", { class: "char-hero-step" }, h("span", { class: "step-num" }, String(i + 1)), t)])))));
  list = await assetList(el, {
    at: "character", title: "人物", presets, only: a => isCharacter(a, presets), filters: ["tag", "rig", "anim"], open: a => navigate(`#/character/${a.id}`),
    add: "character", addLabel: "上传定稿", addMain: true, added: a => navigate(`#/character/${a.id}`),
    tags: a => [a.skeleton ? h("span", { class: "tag ok" }, "骨骼") : null, a.moves ? h("span", { class: "tag accent" }, `${a.moves} 个动作`) : h("span", { class: "tag mono" }, `${versionOf(a).w}×${versionOf(a).h}`)],
    head: [h("button", { class: "btn", "data-act": "from-library", title: "素材库里别的图也能拿来当人物定稿", onclick: async () => { const p = await pickAsset("拿哪张图当人物定稿"); if (p) navigate(`#/character/${p.asset.id}`); } }, icon("library", 14), "从素材库选"), h("button", { class: "btn", onclick: () => navigate("#/generate") }, icon("sparkle", 14), "去出图")],
    empty: pick => [icon("character", 20), "还没有人物", "把一张全身单人图拖进来，或者去「出图」把类型选成「人物」画一张。", h("button", { class: "btn primary", onclick: pick }, icon("upload", 14), "上传定稿")]
  });
}

// ─── state ─────────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = { v: 3, directions: 1, mirror: true, size: "fit", bg: "transparent", layout: "grid", dirMode: "each", keepPalette: true, matchHeight: true, note: "", parallel: 2 };
const migrateSettings = (stored, defaults) => D.migrateSettings(stored, defaults), migrateActions = D.migrateActions;
const key = (actionId, dir) => `${actionId}|${dir}`;
// baked by the skeleton editor (骨骼, rig.js): its frames, layers and hands are only changed there
const isRig = c => c?.mode === "rig" && Boolean(c.frames?.length);
// … of a body that has no hands (a slime): no 挂点, no weapon
const noHands = c => isRig(c) && Boolean(c.noHands);
const speedOf = (a, c) => (isRig(c) ? { fps: c.fps || a.fps, loop: c.loop ?? a.loop } : a);
const openRig = a => navigate(`#/rig/${S.id}${a ? `?act=${encodeURIComponent(a.id)}` : ""}`);
const dirSet = () => C.DIRECTION_SETS[S.settings.directions] || C.DIRECTION_SETS[4];
const mirrorSource = d => D.mirrorSource(d, dirSet(), S.settings.mirror);
const genDirs = () => C.directionsToGenerate(dirSet(), S.settings.mirror);

function allFrames() {
  const out = [S.concept];
  for (const d of dirSet()) if (S.dirs[d]?.frame) out.push(S.dirs[d].frame);
  for (const a of S.actions) for (const d of dirSet()) for (const f of S.cells[key(a.id, d)]?.frames || []) out.push(f);
  return out;
}

/** one canvas for everything, so every animation lines up the same */
function sharedCanvas() {
  return C.canvasFor(allFrames(), 1);
}

async function stripToFrames(url, meta) {
  const img = await loadRgba(url);
  const n = Math.max(1, meta.count || 1);
  const fw = meta.frameW || Math.floor(img.w / n);
  return C.framesFromStrip(img.rgba, img.w, img.h, fw, n, meta.cx ?? Math.floor(fw / 2), meta.base ?? img.h - 1);
}

async function loadState(id) {
  const { asset, work, usedActs = [] } = await api(`/api/character/${id}/work`);
  const v = asset.versions.find(x => x.v === asset.current) || asset.versions.at(-1);
  const img = await loadRgba(`/data/library/${id}/${v.file}?v=${asset.updatedAt}`);
  const concept = C.frameFromRegion(img.rgba, img.w, img.h);
  if (!concept) throw new Error("定稿图是空的");
  const saved = JSON.parse(localStorage.getItem(LS) || "{}");
  // the asset's kind may bring its own directions and actions (pixel/presets/presets.json)
  const kindPreset = (await getPresets()).kinds.find(k => k.id === asset.kind) || {};
  const kindActions = Array.isArray(kindPreset.actions) && kindPreset.actions.every(a => a && typeof a === "object") ? kindPreset.actions : null;
  const s = {
    id, asset, concept,
    palette: C.paletteOf(concept.rgba),
    // a new character takes its kind's direction count over what was last used on this computer
    settings: migrateSettings({ ...(saved.settings || {}), ...(!work.settings && kindPreset.directions ? { directions: kindPreset.directions } : {}), ...(work.settings || {}) }, DEFAULT_SETTINGS),
    actions: migrateActions((work.actions?.length ? work.actions : kindActions || C.DEFAULT_ACTIONS).map(a => ({ ...a }))),
    kindActions,
    prompts: work.prompts?.version === C.PROMPTS_VERSION ? { ...C.DEFAULT_PROMPTS, ...work.prompts } : { ...C.DEFAULT_PROMPTS },
    dirs: {}, cells: {},
    stop: false, aborts: new Set(), busy: 0, saveTimer: 0
  };
  for (const [d, m] of Object.entries(work.directions || {})) {
    s.dirs[d] = { ...m, frame: m.url ? (await stripToFrames(m.url, { count: 1, cx: m.cx, base: m.base }))[0] : null };
  }
  for (const [k, m] of Object.entries(work.cells || {})) s.cells[k] = await cellFrom(k, m, s);
  // ids that were ever used (shared/act-ids.js); two actions with the same one, from before: the later gets its own
  s.usedActs = new Set(usedActs);
  s.lastAct = Math.max(Number(work.settings?.lastAct) || 0, actNumber(usedActs));
  delete s.settings.lastAct;
  const ids = new Set();
  for (const a of s.actions) { if (ids.has(a.id)) a.id = newActId(s); ids.add(a.id); }
  return s;
}

function newActId(s = S) { const r = freshAct(new Set([...s.usedActs, ...s.actions.map(a => a.id)]), s.lastAct); s.lastAct = r.last; s.usedActs.add(r.id); return r.id; }

/** a cell of work.json with its pictures */
async function cellFrom(k, m, s) {
  const c = { ...m, frames: m.url ? await stripToFrames(m.url, m) : [] };
  // a baked cell: behind the weapon / in front of it
  if (isRig(c) && m.layerUrls?.back && m.layerUrls?.front) c.layerFrames = { back: await stripToFrames(m.layerUrls.back, m), front: await stripToFrames(m.layerUrls.front, m) };
  if (c.status === "running") c.status = c.frames.length ? "done" : "idle";
  if (m.handsV !== HANDS_V) c.hands = [];
  // work saved before 挂点 existed (or with old hands): first guesses
  fitHands(c, dirOfKey(k), s.actions.find(x => x.id === String(k).split("|")[0]), s);
  return c;
}

// ─── hands (挂点): one per frame, see shared/hands.js ──────────────────────────

const dirOfKey = k => String(k).split("|")[1];

/** the standing height of direction d (the source of a mirrored one) */
function standHeight(d, st = S) {
  const m = C.MIRROR_OF[d], src = st.settings.mirror && m && st.dirs[m]?.frame ? m : d;
  return (st.dirs[src]?.frame || st.concept).by + 1;
}
const guessHands = (frames, d, a, st = S) => D.guessHands(frames, d, a, standHeight(d, st));
/** make cell.hands line up with cell.frames: keep the ones there are, guess the missing ones */
function fitHands(cell, d, a, st = S) {
  if (noHands(cell)) return (cell.hands = []);
  const old = Array.isArray(cell.hands) ? cell.hands : [];
  const frames = cell.frames || [];
  const guesses = old.length >= frames.length ? [] : guessHands(frames, d, a, st);
  cell.hands = frames.map((f, i) => HD.cleanHand(old[i]) || guesses[i]);
  return cell.hands;
}
const handsOf = (cell, d, a) => (noHands(cell) ? [] : Array.isArray(cell.hands) && cell.hands.length === cell.frames.length ? cell.hands : fitHands(cell, d, a));
const actionOfKey = k => S.actions.find(x => x.id === String(k).split("|")[0]);
/** the weapon is drawn on this action (not while dying) */
const weaponShownOn = a => C.actionWeapon(a) !== "hide";

// direction pictures have no hands of their own: a guess, only for the weapon preview
const dirHandCache = new WeakMap();
function dirHand(d) {
  const f = S.dirs[d]?.frame;
  if (!f || Object.values(S.cells).some(noHands)) return null;
  if (!dirHandCache.has(f)) dirHandCache.set(f, HD.guessHand(f, d));
  return dirHandCache.get(f);
}

const weaponOn = () => Boolean(W?.show && W.canvas);
const gripOf = () => W.asset?.grip || HD.defaultGrip(W.w, W.h);
/** where the weapon points in its own picture (auto from the grip when not saved) */
const aimOf = () => (Number.isFinite(W.asset?.aim) ? W.asset.aim : HD.weaponAim(W.rgba, W.w, W.h, gripOf()));

/** where the weapon picture's corners land for this hand (frame pixels on cv) */
function weaponCorners(hand, cv) {
  const m = HD.weaponMatrix(HD.handToFrame(hand, cv), gripOf(), aimOf());
  return [[0, 0], [W.w, 0], [0, W.h], [W.w, W.h]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
}

/** previews only: the shared canvas, grown so a shown weapon isn't cut off (saved strips use sharedCanvas) */
function viewCanvas() {
  const cv = sharedCanvas();
  if (!weaponOn()) return cv;
  let x0 = 0, y0 = 0, x1 = cv.w, y1 = cv.h;
  const add = hand => {
    if (!hand) return;
    for (const [x, y] of weaponCorners(hand, cv)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  };
  for (const a of S.actions) for (const d of dirSet()) for (const hd of S.cells[key(a.id, d)]?.hands || []) add(hd);
  for (const d of dirSet()) add(dirHand(d));
  // same amount left and right, so the body stays in the middle
  const padX = Math.min(256, Math.ceil(Math.max(-x0, x1 - cv.w, 0))), top = Math.min(256, Math.ceil(Math.max(-y0, 0))), bottom = Math.min(256, Math.ceil(Math.max(y1 - cv.h, 0)));
  return { w: cv.w + padX * 2, h: cv.h + top + bottom, cx: cv.cx + padX, base: cv.base + top };
}

/**
 * one frame on a preview canvas; with 「显示武器」 the weapon is drawn at the hand (behind or in front of the body).
 * front = the frame's front layer (baked by the skeleton editor): drawn again over the weapon, so the hand holds it
 */
function drawFrame(canvas, frame, hand, cv, scale, front = null) {
  const p = C.placeFrame(frame, cv);
  drawScaled(canvas, p.rgba, p.w, p.h, scale, { checker: false });
  canvas.dataset.view = `${cv.cx},${cv.base},${scale}`;   // canvas → frame pixels (used by the hand clicks and the tests)
  if (!weaponOn() || !hand) return;
  const g = canvas.getContext("2d");
  const m = HD.weaponMatrix(HD.handToFrame(hand, cv), gripOf(), aimOf());
  g.save();
  g.imageSmoothingEnabled = false;
  if (hand.behind) g.globalCompositeOperation = "destination-over";
  g.setTransform(m[0] * scale, m[1] * scale, m[2] * scale, m[3] * scale, m[4] * scale, m[5] * scale);
  g.drawImage(W.canvas, 0, 0);
  g.restore();
  if (front && !hand.behind) {
    const f = C.placeFrame(front, cv);
    g.imageSmoothingEnabled = false;
    g.drawImage(rgbaToCanvas(f.rgba, f.w, f.h), 0, 0, f.w * scale, f.h * scale);
  }
}

// ─── effects fired from the frames of a baked cell (set in the skeleton editor, drawn by shared/fx.js) ───

const fxOf = cell => (fxOn && isRig(cell) && cell.fx?.length ? cell.fx : []);
const fxKeys = () => [...new Set(Object.values(S.cells).flatMap(c => (isRig(c) && c.fx ? c.fx.map(e => e.effect) : [])))];
const fxAction = (cell, a) => ({ ...speedOf(a, cell), count: cell.frames.length });
/** its effects as they are now (the workbench may have changed them since the baking) */
const fxLive = (cell, a) => fxOf(cell).flatMap(e => { const { clip } = V.clipOf(e.effect); return clip ? [{ e: FX.timeFx(e, clip, fxAction(cell, a)), clip }] : []; });
/** what is to be seen t seconds after the action began: [{ key, at }] */
const fxAt = (cell, a, t) => fxLive(cell, a).flatMap(({ e, clip }) => FX.fxCells(e, clip, t, fxAction(cell, a)).map(at => ({ key: e.effect, at })));

/** the canvas grown so the effects fit on it (w, h at most), the body stays in the middle */
function fxCanvas(cell, a, cv, w, hMax) {
  const { fps, count } = fxAction(cell, a);
  let x = 0, up = 0, down = 0;
  for (const { e, clip } of fxLive(cell, a)) for (let i = 0; i < count; i++) {
    for (const at of FX.fxCells(e, clip, clip.travel ? e.start / fps : i / fps, fxAction(cell, a))) {
      const b = FX.fxBox(at, clip);
      x = Math.max(x, -b.x0 - cv.cx, cv.cx + b.x1 - cv.w); up = Math.max(up, -b.y0 - cv.base); down = Math.max(down, cv.base + b.y1 - cv.h);
    }
    if (clip.travel) break;
  }
  x = Math.min(x, Math.max(0, Math.floor((w - cv.w) / 2)));
  down = Math.min(down, Math.max(0, hMax - cv.h)); up = Math.min(up, Math.max(0, hMax - cv.h - down));
  return { w: cv.w + x * 2, h: cv.h + up + down, cx: cv.cx + x, base: cv.base + up };
}

/** after drawFrame: the effects behind him and in front of him */
function drawFx(canvas, list, cv, scale) {
  if (!list.length) return;
  const g = canvas.getContext("2d");
  g.save();
  g.imageSmoothingEnabled = false;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  for (const q of list) V.drawCell(g, q.key, "front", q.at, cv.cx, cv.base);
  g.globalCompositeOperation = "destination-over";
  for (const q of [...list].reverse()) V.drawCell(g, q.key, "back", q.at, cv.cx, cv.base);
  g.restore();
}

function setFxShown(on) {
  fxOn = on;
  localStorage.setItem(FX_LS, on ? "1" : "0");
  drawAll();
}
async function fxRefresh() {
  if (document.visibilityState !== "visible" || !S || !fxKeys().length) return;
  const s = S, names = await V.refresh(fxKeys());
  if (S === s && names.length) toast(`特效${names.map(n => `「${n}」`).join("")}已经换成改过的样子`, "ok");
}
/** pictures of effects come in later, and change when he comes back from the VFX workbench */
function watchFx() {
  V.setAsset(S.id);
  const stop = V.watch(() => { if (S) drawAll(); });
  window.addEventListener("focus", fxRefresh);
  fxStop = () => { stop(); window.removeEventListener("focus", fxRefresh); };
}

/**
 * An AI (or the skeleton editor in another window) has baked into this page's cells: those cells are read again, at once. The page saves all its cells by itself
 * a moment after any change, and would put its older ones over them. Everything else stays as it is here.
 */
function watchOthers() {
  const s = S;
  unfollow = follow(async c => {
    if (S !== s || !(c.reset || c.id === s.id)) return;
    const { work } = await api(`/api/character/${s.id}/work`).catch(() => ({}));
    if (S !== s || !work) return;
    if (c.list) { const r = await api(`/api/character/${s.id}/work`).catch(() => null); if (S === s && r && !s.inOp && unsaved()?.what !== "正在生成") await takeActions(s, r.work, r.usedActs); return; }
    // (drawn by an AI or taken back: those cells too. What is being generated here stays)
    const drawn = k => c.by === "mcp" && (c.cells?.includes(k) || (c.what === "undo" && !s.saveTimer)) && s.cells[k]?.status !== "running";
    if (c.by === "mcp" && ["cells", "undo"].includes(c.what)) for (const a of work.actions || []) { const mine = s.actions.find(x => x.id === a.id); if (!mine) s.actions.push(migrateActions([{ ...a }])[0]); else if (c.act === a.id) Object.assign(mine, a); }
    for (const [k, m] of Object.entries(work.cells || {})) if (m.url && (m.mode === "rig" || drawn(k))) {
      const cell = await cellFrom(k, m, s);
      if (S !== s) return;
      const old = s.cells[k];
      // (its window may be open: the same lists, filled again)
      if (old?.frames && !isRig(old) && !isRig(cell)) { old.frames.splice(0, Infinity, ...cell.frames); old.hands?.splice(0, Infinity, ...(cell.hands || [])); s.cells[k] = Object.assign(old, { ...cell, frames: old.frames, hands: old.hands || cell.hands }); } else s.cells[k] = cell;
    }
    // (taken back, or cleared with its skeleton: the cell that was baked is gone)
    if (["undo", "clear"].includes(c.what)) for (const k of Object.keys(s.cells)) if ((isRig(s.cells[k]) || (c.what === "undo" && drawn(k))) && !work.cells?.[k]) delete s.cells[k];
    if (c.by === "mcp" && c.what === "undo" && c.act && !(work.actions?.length ? work.actions : s.kindActions || C.DEFAULT_ACTIONS).some(x => x.id === c.act) && !Object.keys(s.cells).some(k => k.startsWith(`${c.act}|`))) s.actions = s.actions.filter(x => x.id !== c.act);
    // (when a weapon is seen: this page saves its list of actions by itself)
    if (c.by === "mcp") for (const a of work.actions || []) { const mine = s.actions.find(x => x.id === a.id); if (mine && a.weapon) mine.weapon = a.weapon; }
    drawAll();
    if (c.by === "mcp" && ["bake", "undo", "actions", "cells", "clear", "restore"].includes(c.what)) toast(c.what === "undo" ? c.text : `AI 刚${c.text}`, "ok");
  });
}

/** a small cross at canvas pixel (x, y), optionally with a line to `to` */
function drawMark(canvas, x, y, { size = 6, to = null, color = "#ffd84a", width = 2 } = {}) {
  const g = canvas.getContext("2d");
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.lineCap = "round";
  for (const [lw, col] of [[width + 2, "rgba(0, 0, 0, 0.8)"], [width, color]]) {
    g.strokeStyle = col; g.lineWidth = lw;
    g.beginPath();
    g.moveTo(x - size, y); g.lineTo(x + size, y);
    g.moveTo(x, y - size); g.lineTo(x, y + size);
    if (to) { g.moveTo(x, y); g.lineTo(to[0], to[1]); }
    g.stroke();
  }
  g.restore();
}

/** the hand: a cross plus a short line in the weapon direction (grey when the weapon is behind the body) */
function drawHandMark(canvas, hand, cv, scale, { size = 6, len = 18, width = 2 } = {}) {
  if (!hand) return;
  const p = HD.handToFrame(hand, cv);
  const x = p.x * scale, y = p.y * scale, r = (p.flip ? p.angle + 180 : p.angle) * Math.PI / 180;
  drawMark(canvas, x, y, { size, width, to: [x + Math.cos(r) * len, y + Math.sin(r) * len], color: p.behind ? "#a9b4cc" : "#ffd84a" });
}

async function loadWeapon(id) {
  W = null;
  if (!id) return;
  try {
    const { asset } = await api(`/api/assets/${encodeURIComponent(id)}`);
    const v = asset.versions.find(x => x.v === asset.current) || asset.versions.at(-1);
    const img = await loadRgba(`/data/library/${asset.id}/${v.file}?v=${encodeURIComponent(asset.updatedAt || "")}`);
    W = { id: asset.id, asset, rgba: img.rgba, w: img.w, h: img.h, canvas: rgbaToCanvas(img.rgba, img.w, img.h), show: localStorage.getItem(WEAPON_SHOW_LS) !== "0" };
  } catch { W = null; }
}

/** pick a weapon picture from the library (characters left out) → asset or null */
async function pickWeapon() {
  const [{ assets }, presets] = await Promise.all([api("/api/assets"), getPresets()]);
  const list = assets.filter(a => !isCharacter(a, presets));
  return new Promise(resolve => {
    let done = false;
    const m = modal("选一张武器图（横着、斜着画都行）", { wide: true, onClose: () => { if (!done) resolve(null); } });
    const search = h("input", { class: "inp", placeholder: "搜素材名字或标签…" });
    const grid = h("div", { class: "thumbs compact" });
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const shown = list.filter(a => !q || a.name.toLowerCase().includes(q) || (a.tags || []).some(t => String(t).toLowerCase().includes(q)));
      grid.innerHTML = "";
      if (!shown.length) {
        grid.append(h("div", { class: "empty-state compact", style: { gridColumn: "1 / -1" } },
          h("div", { class: "empty-state-ico" }, icon("library", 20)),
          h("div", { class: "empty-state-title" }, list.length ? "没有对得上的素材" : "素材库里还没有武器之类的图"),
          h("div", { class: "empty-state-desc" }, "去「出图」页把类型选成「武器」生成一张，或者在素材库上传。")));
        return;
      }
      for (const a of shown) {
        const v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
        grid.append(h("div", { class: "thumb", onclick: () => { done = true; m.close(); resolve(a); } },
          h("div", { class: "pic checker" }, h("img", { src: `/data/library/${a.id}/${v.file}`, class: "px" })),
          h("div", { class: "name", title: a.name }, a.name),
          h("div", { class: "thumb-meta" }, h("span", { class: "tag mono" }, `${v.w}×${v.h}`), a.grip ? h("span", { class: "tag" }, "有握点") : null)));
      }
    };
    search.addEventListener("input", draw);
    m.body.append(
      h("div", { class: "row center", style: { marginBottom: "12px" } },
        h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), search),
        h("span", { class: "tag" }, `${list.length} 个`)),
      grid,
      h("div", { class: "modal-foot" },
        h("span", { class: "grow muted small" }, "点一张图就选上了"),
        h("button", { class: "btn", onclick: () => m.close() }, "取消")));
    draw();
  });
}

// ─── saving ────────────────────────────────────────────────────────────────────

function scheduleSave() {
  if (!S) return;
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(() => (S?.inOp ? scheduleSave() : saveWork().catch(err => toast(`自动保存失败：${err.message}`, "err"))), 700);
}

/** for restart.js, before it loads the page again */
export function unsaved() {
  if (!S) return null;
  if (S.busy || S.aborts.size || [...Object.values(S.dirs), ...Object.values(S.cells)].some(v => v?.status === "running")) return { what: "正在生成" };
  return S.saveTimer ? { what: "还在自动保存", quiet: true, save: async () => { clearTimeout(S.saveTimer); try { await saveWork(); return true; } catch { return false; } } } : null;
}

function flushSave() {
  if (S?.saveTimer && !S.inOp) { clearTimeout(S.saveTimer); S.saveTimer = 0; saveWork().catch(() => {}); }
}

async function saveWork() {
  if (!S) return;
  S.saveTimer = 0;
  localStorage.setItem(LS, JSON.stringify({ settings: S.settings }));
  const cv = sharedCanvas();
  const directions = {};
  for (const [d, v] of Object.entries(S.dirs)) {
    if (!v) continue;
    const meta = { rawFile: v.rawFile || null, mirrored: Boolean(v.mirrored), warnings: v.warnings || [], status: v.status === "running" ? "idle" : v.status, error: v.error || "", cx: cv.cx, base: cv.base };
    if (v.frame) { const p = C.placeFrame(v.frame, cv); meta.png = rgbaToDataUrl(p.rgba, p.w, p.h); }
    directions[d] = meta;
  }
  const cells = {};
  for (const [k, v] of Object.entries(S.cells)) {
    if (!v) continue;
    const meta = { rawFile: v.rawFile || null, rows: v.rows || 1, mirrored: Boolean(v.mirrored), warnings: v.warnings || [], status: v.status === "running" ? "idle" : v.status, error: v.error || "", prompt: v.prompt || "" };
    if (v.mode === "steps") Object.assign(meta, { mode: "steps", rawFiles: v.rawFiles });
    if (v.mode === "breathe") meta.mode = "breathe";
    if (v.stepNote) meta.stepNote = v.stepNote;
    if (isRig(v)) {
      // no picture: the baked strip and its layers stay as they are on disk
      Object.assign(meta, { mode: "rig", layers: v.layers, fps: v.fps, loop: v.loop, frameW: v.frameW, frameH: v.frameH, count: v.count, cx: v.cx, base: v.base, ...(noHands(v) ? { noHands: true } : { hands: v.hands, handsV: HANDS_V }) });
    } else if (v.frames?.length) {
      const st = C.stripFromFrames(v.frames, cv);
      Object.assign(meta, { png: rgbaToDataUrl(st.rgba, st.w, st.h), frameW: cv.w, frameH: cv.h, count: v.frames.length, cx: cv.cx, base: cv.base });
      meta.hands = handsOf(v, dirOfKey(k), actionOfKey(k)).map(HD.cleanHand);
      meta.handsV = HANDS_V;
    }
    cells[k] = meta;
  }
  await api(`/api/character/${S.id}/work`, { method: "PUT", body: { settings: { ...S.settings, lastAct: S.lastAct }, actions: S.actions, prompts: S.prompts, directions, cells } });
}

async function saveAnimations() {
  const cv = sharedCanvas();
  const animations = [];
  for (const a of S.actions) for (const d of dirSet()) {
    const c = S.cells[key(a.id, d)];
    if (!c?.frames?.length) continue;
    const st = C.stripFromFrames(c.frames, cv);
    animations.push({
      actionId: a.id, actionName: a.name, direction: d, directionName: C.DIRECTIONS[d].name,
      fps: speedOf(a, c).fps, loop: speedOf(a, c).loop, png: rgbaToDataUrl(st.rgba, st.w, st.h), frameW: cv.w, frameH: cv.h, count: c.frames.length, cx: cv.cx, base: cv.base,
      // 不显示武器 (e.g. dying): every frame says so, the game hides the weapon
      ...(noHands(c) ? {} : { hands: handsOf(c, d, a).map(hd => ({ ...HD.handToFrame(hd, cv), ...(weaponShownOn(a) ? {} : { hidden: true }) })) })
    });
  }
  if (!animations.length) throw new Error("还没有生成好的动画");
  const { asset } = await api(`/api/character/${S.id}/animations`, { method: "PUT", body: { animations } });
  S.asset = asset;
  await saveWork();
  drawAll();
  return asset;
}

// ─── generation ────────────────────────────────────────────────────────────────

// the chosen style template goes in front of every prompt
const promptSetup = () => ({ settings: S.settings, prompts: S.prompts, style: S.style?.get(), height: S.concept.by + 1 });

const directionsPrompt = () => D.directionsPrompt(genDirs(), promptSetup());

// one direction on its own (dirMode "each")
const directionPrompt = d => D.directionPrompt(d, promptSetup());

const gridOf = a => C.gridFor(a.frames, S.settings.layout);
/** the prompts of a cell are about the view it is drawn from (the source of a mirrored one); extra = this cell's own additions */
const cellSetup = (d, extra = "") => ({ ...promptSetup(), height: (S.dirs[mirrorSource(d) || d]?.frame || S.concept).by + 1, extra });
/** prompt of one walking step (legs = one of C.stepLegs(d)) */
const stepPrompt = (d, legs, extra = "") => D.stepPrompt(d, legs, cellSetup(d, extra));
const stripPrompt = (a, d) => D.stripPrompt(a, d, cellSetup(d));

function ensurePicked() {
  const p = S.picker.get();
  if (!p) { toast("先选 AI 服务和模型（没有就去「设置」里加）", "err"); return null; }
  return p;
}

const procOpts = refHeight => D.procOpts(S.settings, S.palette, refHeight);

// reference picture on a solid background: for the edit endpoints a transparent area means "draw here",
// which makes the model keep the reference pose
function solidRef(img) { const f = D.solidRef(img, S.settings.bg); return enlargeToDataUrl(f.rgba, f.w, f.h, 512); }

// match: scale the poses to refFrame's height (animations); directions are evened out among themselves instead
async function runGenerate({ prompt, refFrame, count, grid = { cols: count, rows: 1 }, match = true }) {
  const p = ensurePicked();
  if (!p) throw new Error("没选模型");
  const ac = new AbortController();
  S.aborts.add(ac);
  try {
    // only the pixel picture: the concept's AI original pulls every view back to its own angle
    const refs = [solidRef(C.placeFrame(refFrame, C.canvasFor([refFrame], 4)))];
    // real transparency: OpenAI Images (gpt-image) takes background = "transparent"
    const extra = S.settings.bg === "transparent" && p.format !== "openai-chat" ? { background: "transparent", output_format: "png" } : {};
    const r = await generateImages({
      serviceId: p.serviceId, model: p.model, prompt, n: 1,
      size: S.settings.size === "fit" ? C.sizeForGrid(grid) : S.settings.size,
      refImages: refs, extra, signal: ac.signal, note: { subject: `${S.asset.name}（人物动画）`, kind: S.asset.kind }
    });
    const raw = await loadRgba(r.images[0].url);
    const res = C.processStrip(raw.rgba, raw.w, raw.h, { count, rows: grid.rows, cols: grid.cols, ...procOpts(refFrame.by + 1), ...(match ? {} : { matchHeight: false }) });
    return { ...res, rawFile: r.images[0].file };
  } finally {
    S.aborts.delete(ac);
  }
}

// one walking step: its own request, edited from the standing direction picture, fitted to it
async function runStep({ prompt, stand, bob, refPictures }) {
  const p = ensurePicked();
  if (!p) throw new Error("没选模型");
  const ac = new AbortController();
  S.aborts.add(ac);
  try {
    const refs = refPictures.map(solidRef);
    const extra = S.settings.bg === "transparent" && p.format !== "openai-chat" ? { background: "transparent", output_format: "png" } : {};
    const r = await generateImages({
      serviceId: p.serviceId, model: p.model, prompt, n: 1,
      size: S.settings.size === "fit" ? C.sizeForGrid({ cols: 1, rows: 1 }) : S.settings.size,
      refImages: refs, extra, signal: ac.signal, note: { subject: `${S.asset.name}（人物动画）`, kind: S.asset.kind }
    });
    const raw = await loadRgba(r.images[0].url);
    return { ...D.cutStep(raw, stand, bob, S.settings, S.palette), rawFile: r.images[0].file };
  } finally {
    S.aborts.delete(ac);
  }
}

/** one step; drawn wrong (another view / another character) → one more try, the better of the two is kept */
async function makeStep(d, i, extra, stand) {
  const { prompt, refs: refPictures, bob } = D.stepOrder(d, i, stand, cellSetup(d, extra));
  const r = await runStep({ prompt, stand, bob, refPictures });
  if (!r.bad || S?.stop) return r;
  const again = await runStep({ prompt, stand, bob, refPictures }).catch(err => { if (/abort/i.test(err.message)) throw err; return null; });
  return again && again.match < r.match ? again : r;
}

/** the walk from two step pictures already on disk (「重新整理」: no new requests) */
async function stepsFromRaws(rawFiles, stand) {
  const steps = [];
  for (const [i, f] of rawFiles.entries()) steps.push(D.cutStep(await loadRgba(`/data/raw/${f}`), stand, C.stepBob(i, rawFiles.length), S.settings, S.palette));
  return C.stepWalk(steps, stand);
}

/** one direction only (side view): the concept itself, or draw: the AI turns it to the right, with both feet pointing forward */
async function generateDirections({ draw = false } = {}) {
  if (!S || S.busy) return;
  const set = dirSet();
  if (set.length > 1 || draw) { if (!ensurePicked()) return; } else {
    S.dirs.right = { frame: C.cloneFrame(S.concept), status: "done", mirrored: false, warnings: [], fromConcept: true };
    drawAll(); scheduleSave(); return;
  }
  const list = genDirs();
  S.busy++;
  S.stop = false;
  for (const d of set) S.dirs[d] = { ...(S.dirs[d] || {}), status: "running", error: "" };
  drawAll();
  const prompt = S.prompts.directionsOverride?.trim() || directionsPrompt();
  try {
    if (S.settings.dirMode === "sheet" && list.length > 1) {
      const r = await runGenerate({ prompt, refFrame: S.concept, count: list.length, grid: { cols: list.length, rows: 1 }, match: false });
      list.forEach((d, i) => { S.dirs[d] = { frame: r.frames[i], rawFile: r.rawFile, status: "done", mirrored: false, warnings: r.warnings, prompt }; });
    } else {
      // each direction its own request: models follow "front / back / side" much better one at a time
      const queue = list.slice(), errors = [];
      const worker = async () => {
        while (queue.length && !S.stop) {
          const d = queue.shift();
          const pr = directionPrompt(d);
          try {
            const r = await runGenerate({ prompt: pr, refFrame: S.concept, count: 1, grid: { cols: 1, rows: 1 }, match: false });
            S.dirs[d] = { frame: r.frames[0], rawFile: r.rawFile, status: "done", mirrored: false, warnings: r.warnings, prompt: pr };
          } catch (err) {
            S.dirs[d] = { ...(S.dirs[d] || {}), status: "error", error: err.message };
            errors.push(err);
          }
          drawAll();
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, Math.min(list.length, S.settings.parallel || 2)) }, worker));
      if (errors.length === list.length) throw errors[0];
    }
    // the concept is only the design: views are kept at the AI's own pixel size and evened out among themselves
    // (shrinking a whole picture to the concept's size loses outlines and faces)
    if (S.settings.matchHeight !== false) {
      const changed = C.evenHeights(Object.fromEntries(list.map(d => [d, S.dirs[d]?.status === "done" ? S.dirs[d].frame : null])));
      for (const [d, c] of Object.entries(changed)) {
        S.dirs[d].frame = c.frame;
        S.dirs[d].warnings = [...(S.dirs[d].warnings || []), `比其它方向${c.from > c.to ? "高" : "矮"}（${c.from} → ${c.to} 像素），已缩放成一样高`];
      }
    }
    for (const d of set) {
      const src = mirrorSource(d);
      if (src && S.dirs[src]?.frame) S.dirs[d] = { frame: C.mirrorFrame(S.dirs[src].frame), status: "done", mirrored: true, warnings: [] };
    }
    toast(set.length === 1 ? "朝右的定稿画好了" : `方向做好了（${list.length} 个${S.settings.mirror ? "，左边是镜像的" : ""}）`, "ok");
  } catch (err) {
    for (const d of set) S.dirs[d] = { ...(S.dirs[d] || {}), status: "error", error: err.message };
    if (!/abort/i.test(err.message)) toast(`生成方向失败：${err.message}`, "err");
  } finally {
    S.busy--;
    drawAll(); scheduleSave();
  }
}

function deriveMirrors(actionId) {
  for (const d of dirSet()) {
    const src = mirrorSource(d);
    if (!src) continue;
    const c = S.cells[key(actionId, src)];
    if (isRig(c) || isRig(S.cells[key(actionId, d)])) continue;   // both sides are baked
    if (c?.frames?.length) S.cells[key(actionId, d)] = D.mirroredCell(c, handsOf(c, src, S.actions.find(x => x.id === actionId)));
  }
}

async function generateCell(a, d, { promptOverride } = {}) {
  const src = mirrorSource(d);
  if (src) { await generateCell(a, src, { promptOverride }); return; }
  if (isRig(S.cells[key(a.id, d)])) return;
  const ref = S.dirs[d]?.frame || (dirSet().length === 1 ? S.concept : null);
  if (!ref) { S.cells[key(a.id, d)] = { ...(S.cells[key(a.id, d)] || {}), status: "error", error: "这个方向还没生成，先点「生成方向」" }; drawAll(); return; }
  const k = key(a.id, d);
  if (C.isStepsAction(a)) { await generateStepsCell(a, d, ref, { note: promptOverride }); return; }
  if (C.actionMake(a) === "breathe") {
    const frames = C.breatheCycle(ref);
    S.cells[k] = { frames, hands: guessHands(frames, d, a), mode: "breathe", rows: 1, status: "done", warnings: [], mirrored: false };
    deriveMirrors(a.id);
    drawAll(); scheduleSave();
    return;
  }
  const prompt = promptOverride?.trim() || S.cells[k]?.prompt?.trim() || stripPrompt(a, d);
  S.cells[k] = { ...(S.cells[k] || {}), status: "running", error: "" };
  drawAll();
  try {
    const r = await runGenerate({ prompt, refFrame: ref, count: a.frames, grid: gridOf(a) });
    S.cells[k] = { frames: r.frames, hands: guessHands(r.frames, d, a), rawFile: r.rawFile, rows: gridOf(a).rows, status: "done", warnings: r.warnings, prompt: promptOverride?.trim() ? prompt : (S.cells[k]?.prompt || ""), mirrored: false };
    deriveMirrors(a.id);
  } catch (err) {
    S.cells[k] = { ...(S.cells[k] || {}), status: /abort/i.test(err.message) ? "idle" : "error", error: /abort/i.test(err.message) ? "" : err.message };
  } finally {
    drawAll(); scheduleSave();
  }
}

// 站立 + 两步: two requests (step A, step B), then step A, stand, step B, stand
async function generateStepsCell(a, d, stand, { note } = {}) {
  const k = key(a.id, d);
  const extra = note !== undefined ? String(note).trim() : (S.cells[k]?.stepNote || "");
  S.cells[k] = { ...(S.cells[k] || {}), status: "running", error: "" };
  drawAll();
  try {
    const steps = await Promise.all(C.stepPoses(d).map((_, i) => makeStep(d, i, extra, stand)));
    const w = C.stepWalk(steps, stand);
    S.cells[k] = {
      frames: w.frames, hands: guessHands(w.frames, d, a), mode: "steps",
      rawFile: steps[0].rawFile, rawFiles: steps.map(x => x.rawFile), rows: 1,
      status: "done", warnings: w.warnings, stepNote: extra, mirrored: false
    };
    deriveMirrors(a.id);
  } catch (err) {
    S.cells[k] = { ...(S.cells[k] || {}), status: /abort/i.test(err.message) ? "idle" : "error", error: /abort/i.test(err.message) ? "" : err.message };
  } finally {
    drawAll(); scheduleSave();
  }
}

// 「重画第一步 / 第二步」: only that step gets a new picture, the other one is kept
async function redoStep(a, d, i, note) {
  const src = mirrorSource(d);
  if (src) { await redoStep(a, src, i, note); return; }
  const k = key(a.id, d), cell = S.cells[k];
  const stand = S.dirs[d]?.frame || (dirSet().length === 1 ? S.concept : null);
  if (!stand) return;
  // pictures made before this direction needed 4 (side views): all of them anew
  if (cell?.mode !== "steps" || !Array.isArray(cell.rawFiles) || cell.rawFiles.length !== C.stepPoses(d).length) { await generateStepsCell(a, d, stand, { note }); return; }
  const extra = note !== undefined ? String(note).trim() : (cell.stepNote || "");
  S.cells[k] = { ...cell, status: "running", error: "" };
  drawAll();
  try {
    const r = await makeStep(d, i, extra, stand);
    const rawFiles = cell.rawFiles.slice();
    rawFiles[i] = r.rawFile;
    const w = await stepsFromRaws(rawFiles, stand);
    S.cells[k] = { ...cell, frames: w.frames, hands: guessHands(w.frames, d, a), rawFile: rawFiles[0], rawFiles, status: "done", error: "", warnings: w.warnings, stepNote: extra };
    deriveMirrors(a.id);
  } catch (err) {
    S.cells[k] = { ...cell, status: /abort/i.test(err.message) ? cell.status : "error", error: /abort/i.test(err.message) ? "" : err.message };
  } finally {
    drawAll(); scheduleSave();
  }
}

async function generateAll({ redo = false } = {}) {
  if (!S || S.busy) return;
  if (!ensurePicked()) return;
  if (dirSet().length > 1 && genDirs().some(d => !S.dirs[d]?.frame)) { toast("先点「生成方向」，方向都有了再生成动画", "err"); return; }
  if (dirSet().length === 1 && !S.dirs.right?.frame) S.dirs.right = { frame: C.cloneFrame(S.concept), status: "done", warnings: [], fromConcept: true };
  const jobs = [];
  for (const a of S.actions) for (const d of genDirs()) {
    const c = S.cells[key(a.id, d)];
    if (!isRig(c) && (redo || c?.status !== "done")) jobs.push([a, d]);
  }
  if (!jobs.length) { toast("动画都有了；要重做某一格，点那一格的「重做」（带「骨骼」标签的去骨骼编辑器里改）"); return; }
  S.busy++;
  S.stop = false;
  const total = jobs.length;
  let next = 0;
  const worker = async () => {
    while (!S?.stop && next < jobs.length) {
      const [a, d] = jobs[next++];
      await generateCell(a, d);
      progress(`动画：已处理 ${Math.min(next, total)} / ${total}`);
    }
  };
  progress(`动画：开始，共 ${total} 次请求`);
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, S.settings.parallel || 1)) }, worker));
  } finally {
    if (S) {
      S.busy--;
      const failed = jobs.filter(([a, d]) => S.cells[key(a.id, d)]?.status === "error").length;
      progress(S.stop ? "已停止" : `动画：完成 ${total - failed} / ${total}${failed ? `，${failed} 格失败（看格子里的原因）` : ""}`);
      drawAll();
    }
  }
}

function stopAll() {
  if (!S) return;
  S.stop = true;
  S.aborts.forEach(a => a.abort());
  progress("正在停止…");
}

// ─── page ──────────────────────────────────────────────────────────────────────

let dirBtnsEl = null, progressEl = null, countEl = null, dirsEl = null, gridEl = null, stepperEl = null, settingsMetaEl = null, actionsMetaEl = null;

function progress(t) { if (progressEl) progressEl.textContent = t; }

function requestCount() {
  const dirsReq = dirSet().length > 1 ? (S.settings.dirMode === "sheet" ? 1 : genDirs().length) : 0;
  const cost = (a, d) => ({ steps: C.stepPoses(d).length, breathe: 0 }[C.actionMake(a)] ?? 1);
  const cellReq = S.actions.reduce((t, a) => t + genDirs().reduce((u, d) => u + (isRig(S.cells[key(a.id, d)]) ? 0 : cost(a, d)), 0), 0);
  return { dirsReq, cellReq };
}

async function renderCharacter(el, id) {
  el.append(h("div", { class: "card row center" }, h("span", { class: "spinner" }), " 读取人物数据中…"));
  try {
    S = await loadState(id);
  } catch (err) {
    el.innerHTML = "";
    el.append(
      h("div", { class: "card stack" },
        h("div", { class: "callout err" }, icon("warn", 15), `打不开：${err.message}`),
        h("div", {}, h("a", { href: "#/character", class: "btn sm" }, icon("arrowLeft", 13), "回到人物列表"))));
    return;
  }
  await loadWeapon(localStorage.getItem(WEAPON_LS));
  el.innerHTML = "";
  S.picker = await servicePicker({ onChange: () => updateSummaries() });
  S.style = await stylePicker({ onChange: () => { updateSummaries(); S?.refreshExample?.(); } });

  const conceptCv = h("canvas", { class: "px" });
  const cvc = C.canvasFor([S.concept], 1);
  const pc = C.placeFrame(S.concept, cvc);
  drawScaled(conceptCv, pc.rgba, pc.w, pc.h, fitScale(pc.w, pc.h, 64, 64), { checker: false });

  const saveBtn = h("button", { class: "btn primary", onclick: async () => {
    try { saveBtn.disabled = true; const a = await saveAnimations(); toast(`已保存 ${a.animations.length} 段动画到素材「${a.name}」`, "ok"); }
    catch (err) { toast(`保存失败：${err.message}`, "err"); } finally { saveBtn.disabled = false; }
  } }, icon("check", 14), "保存到素材");
  const exportBtn = h("button", { class: "btn", onclick: async () => {
    try {
      const a = await saveAnimations();
      let mod;
      try { mod = await import("./export-dialog.js"); } catch { toast("导出窗口还没好", "err"); return; }
      mod.openExportDialog(a);
    } catch (err) { toast(`导出前保存失败：${err.message}`, "err"); }
  } }, icon("download", 14), "导出…");

  stepperEl = h("div", { class: "char-stepper" });

  el.append(h("div", { class: "card char-top-card" },
    h("div", { class: "char-head" },
      h("a", { href: "#/character", class: "btn ghost sm" }, icon("arrowLeft", 13), "人物列表"),
      h("div", { class: "char-concept-frame checker" }, conceptCv),
      h("div", { class: "char-title-group grow" },
        h("div", { class: "char-title" }, nameField(S.asset)),
        h("div", { class: "muted small mono" }, `定稿 ${S.concept.w}×${S.concept.by + 1} 像素 · ${S.palette.length} 种颜色`)),
      h("div", { class: "char-head-actions" },
        h("button", { class: "btn", "data-act": "rig", title: "把人物拆成部件，用关节摆姿势做动画", onclick: () => openRig() }, icon("bone", 14), "骨骼编辑器"),
        saveBtn, exportBtn)),
    stepperEl));

  const hasAnyProgress = dirSet().some(d => S.dirs[d]?.frame) || S.actions.some(a => dirSet().some(d => S.cells[key(a.id, d)]?.frames?.length));
  const openSettingsByDefault = !S.picker.get() || !hasAnyProgress;

  el.append(settingsCard(openSettingsByDefault), actionsCard(false), promptsCard());

  countEl = h("span", { class: "tag" });
  progressEl = h("span", { class: "char-progress" });
  el.append(h("div", { class: "card char-bar" },
    dirBtnsEl = h("span", { class: "char-bar-dirs" }),
    h("button", { class: "btn primary", onclick: () => generateAll() }, icon("sparkle", 14), "2. 生成全部动画"),
    h("button", { class: "btn ghost", onclick: () => { ask("全部重做？", ["所有动画都重新生成一遍，会按格子数重新花钱。骨骼做的格子不动。"], [{ label: "取消", value: null }, { label: "全部重做", value: "go", cls: "danger", act: "redo-all" }]).then(v => { if (v === "go" && S) generateAll({ redo: true }); }); } }, icon("refresh", 14), "全部重做"),
    h("button", { class: "btn ghost danger", onclick: stopAll }, icon("stop", 13), "停止"),
    h("span", { class: "char-bar-sep" }),
    countEl,
    h("span", { class: "grow" }),
    progressEl));
  el.append(weaponCard());

  dirsEl = h("div", { class: "char-dirs" });
  gridEl = h("div", { class: "char-grid" });
  el.append(h("div", { class: "card" },
    h("div", { class: "card-head" },
      h("span", { class: "step-num" }, "2"),
      h("h3", {}, "各朝向定稿"),
      h("span", { class: "muted small" }, "按定稿生成各个朝向，后面每个动作都拿对应朝向当参考")),
    dirsEl));
  el.append(h("div", { class: "card" },
    h("div", { class: "card-head" },
      h("span", { class: "step-num" }, "3"),
      h("h3", {}, "动作 × 方向矩阵"),
      h("span", { class: "muted small" }, "点击任意已完成格子可逐帧微调和重新切帧")),
    h("div", { class: "char-grid-scroll" }, gridEl)));

  watchFx();
  watchOthers();
  drawAll();
  startTicker();
}

// ─── weapon preview (预览武器) ─────────────────────────────────────────────────

let weaponEl = null;

function weaponCard() {
  weaponEl = h("div", { class: "card char-weapon" });
  drawWeaponCard();
  return weaponEl;
}

async function chooseWeapon() {
  const a = await pickWeapon();
  if (!a || !S) return;
  await loadWeapon(a.id);
  if (!W) { toast("这张图打不开", "err"); return; }
  localStorage.setItem(WEAPON_LS, W.id);
  W.show = true;
  localStorage.setItem(WEAPON_SHOW_LS, "1");
  drawWeaponCard(); drawAll();
}

function setWeaponShown(on) {
  if (!W) return;
  W.show = on;
  localStorage.setItem(WEAPON_SHOW_LS, on ? "1" : "0");
  drawWeaponCard(); drawAll();
}

// a weapon about 62 % of the character's height looks right on these chibi characters
const WEAPON_SHARE = 0.62;
const weaponLength = (w, h) => Math.round(Math.hypot(w, h));

/**
 * 「按人物大小缩小」: the weapon's AI picture cleaned again at a coarser pixel size (with an outline, which thin
 * pixels lose), so it is about WEAPON_SHARE of the character's height. Saved as a new version; grip scaled along.
 */
async function shrinkWeapon() {
  if (!W || !S) return;
  const a = W.asset, v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
  const target = (S.dirs.right?.frame || S.dirs.down?.frame || S.concept).by + 1;
  const goal = target * WEAPON_SHARE, now = weaponLength(W.w, W.h);
  if (now <= goal * 1.08) { toast(`武器已经差不多大了（${now} 像素长，人物 ${target} 像素高）`); return; }
  if (!v?.raw) { toast("这张武器图没有 AI 原图，没法按更粗的像素重新整理", "err"); return; }
  toast("正在按人物大小重新整理武器…");
  try {
    const raw = await loadRgba(`/data/library/${a.id}/${v.raw}?v=${encodeURIComponent(a.updatedAt || "")}`);
    const params = { ...(v.params || {}), outline: "add", trim: true };
    const first = pixelize(raw.rgba, raw.w, raw.h, { ...params, pixelSize: "auto" });
    const pitch = first.grid?.pitchX || first.grid?.pitch || raw.w / Math.max(1, first.w);
    let best = null;
    for (let f = 1.05; f <= 2.6; f += 0.05) {
      const r = pixelize(raw.rgba, raw.w, raw.h, { ...params, pixelSize: pitch * f });
      const len = weaponLength(r.w, r.h);
      if (!best || Math.abs(len - goal) < Math.abs(best.len - goal)) best = { r, len, p: pitch * f };
      if (len < goal * 0.9) break;
    }
    const r = best.r, sx = r.w / W.w, sy = r.h / W.h, g = gripOf();
    await api(`/api/assets/${a.id}/versions`, { method: "POST", body: { png: rgbaToDataUrl(r.rgba, r.w, r.h), params: { ...params, pixelSize: best.p }, palette: r.palette, note: `按人物大小缩小：${W.w}×${W.h} → ${r.w}×${r.h}` } });
    const grip = { x: Math.round(g.x * sx) + 0.5, y: Math.round(g.y * sy) + 0.5 };
    await loadWeapon(a.id);
    await setGrip({ x: Math.min(r.w - 0.5, grip.x), y: Math.min(r.h - 0.5, grip.y) });
    toast(`武器缩小了：${Math.round(best.len)} 像素长（人物 ${target} 像素高），存成了新版本，握点也跟着缩了，不对就在图上再点一下`, "ok");
  } catch (err) { toast(`缩小失败：${err.message}`, "err"); }
}

async function setGrip(grip) {
  if (!W) return;
  const id = W.id;
  // the direction of the weapon goes with the grip (from the grip to the tip)
  const aim = HD.weaponAim(W.rgba, W.w, W.h, grip || HD.defaultGrip(W.w, W.h));
  W.asset = { ...W.asset, grip: grip || undefined, aim: grip ? aim : undefined };   // show it right away, the server copy follows
  drawWeaponCard(); drawAll();
  try {
    const { asset } = await api(`/api/assets/${id}`, { method: "PATCH", body: { grip, aim: grip ? aim : null } });
    if (W?.id === id) W.asset = asset;
  } catch (err) { toast(`握点没存上：${err.message}`, "err"); }
  drawWeaponCard(); drawAll();
}

const dirWord = a => ["右", "右下", "下", "左下", "左", "左上", "上", "右上"][((Math.round(a / 45) % 8) + 8) % 8];

function drawWeaponCard() {
  if (!weaponEl) return;
  weaponEl.innerHTML = "";
  const head = h("div", { class: "card-head" },
    h("h3", {}, "预览武器"),
    h("span", { class: "muted small" }, "武器单独一张图（横着、斜着画都行，自动认朝向），按每一帧的挂点画到手上。只是看效果，不会画进动画图里"));
  if (!W) {
    weaponEl.append(head, h("div", { class: "row center" },
      h("button", { class: "btn sm", onclick: chooseWeapon }, icon("library", 13), "选一张武器图…"),
      h("span", { class: "muted small" }, "选好后在武器图上点一下手握的位置（握点）")));
    return;
  }
  const grip = gripOf();
  const sc = fitScale(W.w, W.h, 220, 72);
  const pic = h("canvas", { class: "px char-weapon-pic", title: "点一下：手握在这里" });
  drawScaled(pic, W.rgba, W.w, W.h, sc, { checker: true });
  const aim = aimOf(), ar = aim * Math.PI / 180, len = Math.max(W.w, W.h) * sc * 0.45;
  drawMark(pic, grip.x * sc, grip.y * sc, { size: 7, to: [grip.x * sc + Math.cos(ar) * len, grip.y * sc + Math.sin(ar) * len] });
  pic.dataset.scale = String(sc);
  pic.addEventListener("click", e => {
    const r = pic.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) * pic.width / r.width / sc), y = Math.floor((e.clientY - r.top) * pic.height / r.height / sc);
    setGrip({ x: Math.max(0, Math.min(W.w - 1, x)) + 0.5, y: Math.max(0, Math.min(W.h - 1, y)) + 0.5 });
  });
  weaponEl.append(head, h("div", { class: "char-weapon-body" },
    h("div", { class: "char-weapon-frame" }, pic),
    h("div", { class: "stack-sm grow" },
      h("div", { class: "row center" },
        h("b", { class: "char-weapon-name" }, W.asset.name),
        h("span", { class: "tag mono" }, `${W.w}×${W.h}`),
        h("span", { class: `tag mono${W.asset.grip ? " blue" : ""}` }, `握点 ${grip.x}, ${grip.y}${W.asset.grip ? "" : "（默认）"}`),
        h("span", { class: "tag mono", title: "武器图里从握点到尖的方向，自动认的" }, `图里朝向 ${aim}°（${dirWord(aim)}）`)),
      h("div", { class: "muted small" }, "在左边的武器图上点手握的位置，就是握点，会存进这张武器素材；黄线是自动认出的武器朝向。"),
      h("div", { class: "row center" },
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: W.show, onchange: e => setWeaponShown(e.target.checked) }), "显示武器"),
        h("button", { class: "btn ghost sm", onclick: chooseWeapon }, "换一张…"),
        h("button", { class: "btn ghost sm", disabled: !W.asset.grip, onclick: () => setGrip(null) }, "握点用默认"),
        h("button", { class: "btn ghost sm", title: `武器长度大约人物高度的 ${Math.round(WEAPON_SHARE * 100)}%：用 AI 原图按更粗的像素重新整理，存成武器的新版本`, onclick: shrinkWeapon }, "按人物大小缩小"),
        h("button", { class: "btn ghost sm", onclick: () => { localStorage.removeItem(WEAPON_LS); W = null; drawWeaponCard(); drawAll(); } }, "不用武器")))));
}

function updateSummaries() {
  if (!S) return;
  if (settingsMetaEl) {
    settingsMetaEl.innerHTML = "";
    const pick = S.picker?.get();
    settingsMetaEl.append(
      pick ? h("span", { class: "tag blue" }, `${pick.serviceName} / ${pick.model}`) : h("span", { class: "tag err" }, "未选服务"),
      h("span", { class: "tag" }, `${S.settings.directions} 方向`),
      S.settings.mirror ? h("span", { class: "tag" }, "左右镜像") : "",
      S.settings.keepPalette ? h("span", { class: "tag" }, "固定定稿色板") : "",
      h("span", { class: "tag" }, { transparent: "透明背景", magenta: "品红背景", green: "绿幕", white: "白底" }[S.settings.bg] || S.settings.bg),
      h("span", { class: "tag" }, S.settings.dirMode === "sheet" ? "方向一张图出" : "方向单独出"));
  }
  if (actionsMetaEl) {
    actionsMetaEl.innerHTML = "";
    actionsMetaEl.append(
      h("span", { class: "tag blue" }, `${S.actions.length} 个动作`),
      ...S.actions.slice(0, 6).map(a => h("span", { class: "tag" }, `${a.name} ${a.frames}帧`)));
  }
}

/** 「1.」 of the bar: with one direction there are two ways to get it */
function drawDirButtons() {
  if (!dirBtnsEl) return;
  const one = dirSet().length === 1, mode = one ? "1" : "n";
  if (dirBtnsEl.dataset.mode === mode) return;
  dirBtnsEl.dataset.mode = mode;
  dirBtnsEl.replaceChildren(...(one
    ? [h("button", { class: "btn", "data-act": "dir-concept", title: "定稿就是朝右站着的：原样拿来用。骨骼动画动起来的时候，脚会自动换成朝前的", onclick: () => generateDirections() }, icon("character", 14), "1. 直接用定稿"),
       h("button", { class: "btn", "data-act": "dir-draw", title: "照着定稿重新画一张朝右站着的，两只脚的脚尖都朝前", onclick: () => generateDirections({ draw: true }) }, icon("sparkle", 14), "让 AI 画朝右的定稿（脚朝前）")]
    : [h("button", { class: "btn", "data-act": "dirs", onclick: () => generateDirections() }, icon("character", 14), "1. 生成方向")]));
}

function updateStepper() {
  drawDirButtons();
  if (!S || !stepperEl) return;
  const dirs = dirSet();
  const dirDone = dirs.filter(d => Boolean(S.dirs[d]?.frame)).length;
  const dirRunning = dirs.some(d => S.dirs[d]?.status === "running");
  const dirError = dirs.some(d => S.dirs[d]?.status === "error" && !S.dirs[d]?.frame);
  const dirState = dirRunning ? "is-active" : dirError ? "is-error" : dirDone === dirs.length && dirs.length > 0 ? "is-done" : "is-active";
  const dirStat = dirRunning ? "正在生成方向…" : dirError ? "方向生成出错" : `${dirDone} / ${dirs.length} 已完成`;

  const totalCells = S.actions.length * dirs.length;
  let cellDone = 0, cellRunning = 0, cellErr = 0;
  for (const a of S.actions) for (const d of dirs) {
    const c = S.cells[key(a.id, d)] || {};
    const st = tileStatus(c, Boolean(c.frames?.length));
    if (st === "done") cellDone++;
    else if (st === "running") cellRunning++;
    else if (st === "error") cellErr++;
  }
  const cellState = cellRunning ? "is-active" : cellErr ? "is-error" : totalCells > 0 && cellDone === totalCells ? "is-done" : (dirDone === dirs.length ? "is-active" : "");
  const cellStat = cellRunning
    ? `生成中（${cellDone}/${totalCells}）`
    : cellErr
      ? `${cellDone}/${totalCells} 完成 · ${cellErr} 失败`
      : `${cellDone} / ${totalCells} 完成`;

  const savedCount = S.asset?.animations?.length || 0;
  const saveState = savedCount > 0 ? "is-done" : cellDone > 0 ? "is-active" : "";
  const saveStat = savedCount > 0 ? `已保存 ${savedCount} 段动画` : (cellDone > 0 ? "可点右上角保存 / 导出" : "等动画生成完");

  const stepNode = (idx, title, stat, cls) => h("div", { class: `char-step ${cls}` },
    h("span", { class: "char-step-idx" }, cls === "is-done" ? "✓" : idx),
    h("div", { class: "char-step-body" },
      h("span", { class: "char-step-name" }, title),
      h("span", { class: "char-step-stat" }, stat)));

  stepperEl.innerHTML = "";
  stepperEl.append(
    stepNode("1", "人物定稿", `${S.concept.w}×${S.concept.by + 1} · ${S.palette.length} 色`, "is-done"),
    stepNode("2", "各方向图", dirStat, dirState),
    stepNode("3", "动作 × 方向", cellStat, cellState),
    stepNode("4", "保存与导出", saveStat, saveState));
}

function settingsCard(openDefault) {
  const st = S.settings;
  const sel = (val, opts, on) => {
    const s = h("select", { class: "inp", onchange: e => { on(e.target.value); } }, opts.map(([v, t]) => h("option", { value: v }, t)));
    s.value = String(val);
    return s;
  };
  const changed = () => { drawAll(); scheduleSave(); };
  settingsMetaEl = h("div", { class: "fold-meta" });
  return h("details", { class: "char-fold", open: openDefault },
    h("summary", {},
      h("span", { class: "fold-chev" }, icon("chevronDown", 14)),
      h("span", { class: "fold-title" }, "生成设置"),
      settingsMetaEl),
    h("div", { class: "char-fold-body" },
      S.picker.el,
      S.style.el,
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "方向数"), sel(st.directions, [["4", "4 个（下 / 上 / 左 / 右）"], ["8", "8 个（加斜向）"], ["1", "1 个（只要侧面，横版用）"]], v => { st.directions = Number(v); changed(); })),
        h("label", { class: "field" }, h("span", {}, "出图尺寸"), sel(st.size, [["fit", "按帧的排法自动（推荐）"], ["1536x1024", "1536×1024（横）"], ["1024x1024", "1024×1024"], ["1024x1536", "1024×1536（竖）"], ["auto", "让模型自己定"], ["", "不传尺寸"]], v => { st.size = v; changed(); })),
        h("label", { class: "field" }, h("span", {}, "背景"), sel(st.bg, [["transparent", "透明（推荐；模型不支持时选品红）"], ["magenta", "品红"], ["green", "绿幕"], ["white", "白"]], v => { st.bg = v; changed(); }))),
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "帧怎么排"), sel(st.layout, [["grid", "排成几行（每帧更大更清楚，推荐）"], ["row", "排成一排"]], v => { st.layout = v; changed(); })),
        h("label", { class: "field" }, h("span", {}, "方向怎么出"), sel(st.dirMode, [["each", "每个方向单独出（更准，推荐）"], ["sheet", "一张图出全部方向（省请求）"]], v => { st.dirMode = v; changed(); })),
        h("label", { class: "check", style: { alignSelf: "end", height: "34px" } }, h("input", { type: "checkbox", checked: st.matchHeight !== false, onchange: e => { st.matchHeight = e.target.checked; changed(); } }), "各方向、各动画高矮统一")),
      h("div", { class: "row center" },
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: st.mirror, onchange: e => { st.mirror = e.target.checked; changed(); } }), "左右用镜像（只生成右边，左边翻过来，省钱）"),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: st.keepPalette, onchange: e => { st.keepPalette = e.target.checked; changed(); } }), "颜色跟定稿一致"),
        h("span", { class: "grow" }),
        h("label", { class: "field", style: { width: "120px", flex: "none" } }, h("span", {}, "同时请求几个"), sel(st.parallel, [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]], v => { st.parallel = Number(v); changed(); }))),
      h("label", { class: "field" }, h("span", {}, "给模型的补充说明（英文更好，会加在每个提示词后面）"),
        h("input", { class: "inp", value: st.note, placeholder: "例如：chibi proportions, 2-head-tall", onchange: e => { st.note = e.target.value; scheduleSave(); } }))));
}

/** something about the list of actions: pictures, poses and saved animations go along, so the server does it (lib/action-routes.mjs) and the page reads it again. → its answer or null */
function actionOp(body, url = `/api/actions/${S.id}`) {
  const s = S, run = () => (S === s ? actionOpNow(s, body, url) : null);
  // (one after the other, and nothing is saved by itself in between: the page still has the list from before)
  s.ops = (s.ops || Promise.resolve()).then(run, run);
  return s.ops;
}
async function actionOpNow(s, body, url) {
  if (unsaved()?.what === "正在生成") { toast("正在生成，等它好了再改动作列表"); return null; }
  try {
    clearTimeout(s.saveTimer);
    await saveWork();
    s.inOp = true;
    const r = await api(url, { method: "POST", body });
    if (r.failed?.length) throw new Error(r.failed[0].error);
    const { work, usedActs } = await api(`/api/character/${s.id}/work`);
    if (S !== s) return r;
    await takeActions(s, work, usedActs);
    return r;
  } catch (err) { toast(`没做成：${err.message}`, "err"); return null; } finally { s.inOp = false; }
}
async function takeActions(s, work, usedActs) {
  const cells = {};
  for (const [k, m] of Object.entries(work.cells || {})) cells[k] = await cellFrom(k, m, { ...s, actions: work.actions });
  if (S !== s) return;
  s.actions = migrateActions(work.actions.map(a => ({ ...a }))); s.cells = cells;
  s.usedActs = new Set(usedActs); s.lastAct = Math.max(s.lastAct, Number(work.settings?.lastAct) || 0, actNumber(usedActs));
  s.drawActions?.(); drawAll();
}
/** done, with the way back */
async function actionDo(body, back) {
  const s = S, r = await actionOp(body);
  if (!r || r.same) return Boolean(r);
  done(r.text, async () => { if (S !== s) throw new Error("先回到这个人物的页面"); if (!(await back(r))) throw new Error("没退回去"); });
  return true;
}

function actionsCard(openDefault) {
  const body = h("tbody"), restore = keys => actionOp({ keys }, "/api/things/restore");
  actionsMetaEl = h("div", { class: "fold-meta" });
  S.things?.destroy();
  const T = S.things = createThings({
    grid: body, local: true, line: "y", key: a => a.id, name: a => a.name,
    make: a => {
      const inp = (field, type = "text", w) => h("input", {
        class: "inp", type, value: a[field], style: w ? { width: w } : null, "data-field": `act-${field}`,
        onchange: e => {
          if (field === "id") { const to = e.target.value.trim(); if (to && to !== a.id) actionDo({ do: "id", act: a.id, to }, r => actionOp({ do: "id", act: r.act, to: r.before })).then(ok => { if (!ok) e.target.value = a.id; }); else e.target.value = a.id; return; }
          a[field] = type === "number" ? Math.max(1, Math.round(+e.target.value || 1)) : e.target.value; drawAll(); scheduleSave();
        }
      });
      const make = C.actionMake(a);
      const framesInp = inp("frames", "number", "62px");
      if (make === "steps") { framesInp.value = C.STEP_FRAMES; framesInp.disabled = true; framesInp.title = "「站立 + 两步」固定 4 帧：迈步、站立、迈步、站立"; }
      if (make === "breathe") { framesInp.value = C.BREATHE_FRAMES; framesInp.disabled = true; framesInp.title = "「程序做呼吸」固定 4 帧：站立、往下 1 像素、往下 1 像素、站立"; }
      return h("tr", { "data-action": a.id },
        h("td", { class: "act-name", title: "双击改名 · 拖动换顺序 · 右键更多" }, h("div", {}, h("span", { class: "name" }, a.name), h("span", { class: "dots" }))),
        h("td", {}, inp("id", "text", "92px")),
        h("td", {}, h("select", {
          class: "inp", style: { width: "150px" },
          title: "一次出整条：AI 一张图画完所有帧，便宜但常常前后不像一个人。站立 + 两步：AI 只画左右两步（每步单独一次请求），站立直接用方向图，适合走路。程序做呼吸：用方向图上半身往下 1 像素再回来，不花钱，适合待机",
          onchange: e => { a.make = e.target.value; delete a.steps; if (a.make === "steps") a.frames = C.STEP_FRAMES; if (a.make === "breathe") a.frames = C.BREATHE_FRAMES; S.drawActions(); drawAll(); scheduleSave(); }
        }, h("option", { value: "strip", selected: make === "strip" }, "一次出整条"), h("option", { value: "steps", selected: make === "steps" }, "站立 + 两步"), h("option", { value: "breathe", selected: make === "breathe" }, "程序做呼吸（不花钱）"))),
        h("td", {}, framesInp),
        h("td", {}, h("select", {
          class: "inp", style: { width: "112px" },
          title: "预览和导出时武器怎么画：不显示（比如死亡）、拿着（固定角度）、跟着手臂挥（攻击：武器顺着肩膀到手的方向转）",
          onchange: e => { a.weapon = e.target.value; for (const d of dirSet()) { const c = S.cells[key(a.id, d)]; if (c?.frames?.length && !c.mirrored && !isRig(c)) c.hands = guessHands(c.frames, d, a); } deriveMirrors(a.id); drawAll(); scheduleSave(); }
        }, [["hide", "不显示"], ["hold", "拿着"], ["swing", "跟着手臂挥"]].map(([v, t]) => h("option", { value: v, selected: C.actionWeapon(a) === v }, t)))),
        h("td", {}, inp("fps", "number", "62px")),
        h("td", {}, h("input", { type: "checkbox", checked: a.loop, onchange: e => { a.loop = e.target.checked; scheduleSave(); } })),
        h("td", { class: "wide" }, inp("prompt")));
    },
    open: () => {}, rename: (a, name) => actionDo({ do: "name", act: a.id, name }, r => actionOp({ do: "name", act: a.id, name: r.before })),
    copy: l => actionDo({ do: "copy", acts: l.map(a => a.id) }, r => actionOp({ do: "remove", acts: r.acts })),
    remove: l => actionDo({ do: "remove", acts: l.map(a => a.id) }, r => restore(r.keys)),
    sort: acts => actionDo({ do: "order", acts }, r => actionOp({ do: "order", acts: r.before })),
    more: l => (l.length === 1 ? [{ label: "在骨骼编辑器里改", icon: "bone", act: "act-rig", run: () => openRig(l[0]) }] : [])
  });
  const draw = S.drawActions = () => T.show(S.actions);
  draw();
  return h("details", { class: "char-fold", open: openDefault },
    h("summary", {},
      h("span", { class: "fold-chev" }, icon("chevronDown", 14)),
      h("span", { class: "fold-title" }, "动作列表"),
      actionsMetaEl),
    h("div", { class: "char-fold-body" },
      h("div", { class: "char-actions-wrap" },
        h("table", { class: "char-actions" },
          h("thead", {}, h("tr", {}, ["名称", "英文名（文件名用）", "做法", "帧数", "武器", "帧/秒", "循环", "动作说明（英文，发给模型）"].map(t => h("th", {}, t)))),
          body)),
      h("div", { class: "row center" },
        h("button", { class: "btn sm", "data-act": "add-action", onclick: async () => { let act = null; if (await actionDo({ do: "add" }, r => actionOp({ do: "remove", acts: [r.act] }))) act = S?.actions.at(-1)?.id; if (act) T.rename(act); } }, icon("plus", 13), "加动作"),
        h("button", { class: "btn ghost sm", "data-act": "default-actions", title: S.kindActions ? "改回这个素材类型自带的那一套" : "改回默认的 移动 / 攻击 / 死亡 / 待机", onclick: () => {
          const s = S, was = s.actions;
          s.actions = migrateActions((s.kindActions || C.DEFAULT_ACTIONS).map(a => ({ ...a }))); draw(); drawAll(); scheduleSave();
          done("动作列表改回默认的了", async () => { if (S !== s) throw new Error("先回到这个人物的页面"); s.actions = was; draw(); drawAll(); scheduleSave(); });
        } }, "用默认动作"))));
}

function promptsCard() {
  const ta = (field, rows) => withValue(h("textarea", { class: "inp mono", rows, onchange: e => { S.prompts[field] = e.target.value; scheduleSave(); } }), S.prompts[field]);
  if (!S.prompts.step) S.prompts.step = C.DEFAULT_PROMPTS.step;
  const dirTa = ta("directions", 4), stripTa = ta("strip", 5), oneDirTa = ta("direction", 4), stepTa = ta("step", 4);
  const example = h("pre", { class: "char-example" });
  const showExample = () => {
    const a = S.actions[0];
    const d = genDirs()[0];
    const sa = S.actions.find(C.isStepsAction);
    example.textContent = `方向：\n${S.settings.dirMode === "sheet" ? directionsPrompt() : directionPrompt(d)}\n\n${a ? `动画（${a.name} × ${C.DIRECTIONS[d].name}）：\n${C.isStepsAction(a) ? stepPrompt(d, C.stepLegs(d)[0]) : stripPrompt(a, d)}` : ""}` +
      (sa && sa !== a ? `\n\n${sa.name} × ${C.DIRECTIONS[d].name}（第一步）：\n${stepPrompt(d, C.stepLegs(d)[0])}` : "");
  };
  S.refreshExample = () => { if (example.textContent) showExample(); };   // style changed while the example is open
  return h("details", { class: "char-fold" },
    h("summary", {},
      h("span", { class: "fold-chev" }, icon("chevronDown", 14)),
      h("span", { class: "fold-title" }, "提示词模板"),
      h("span", { class: "muted small" }, "高级 · 自动填入 {count} {layout} {action} {direction} {view} {height} {bg} {note} {list} {legs}")),
    h("div", { class: "char-fold-body" },
      h("label", { class: "field" }, h("span", {}, "生成一个方向（每个方向单独出时用）"), oneDirTa),
      h("label", { class: "field" }, h("span", {}, "生成全部方向（一张图出全部时用）"), dirTa),
      h("label", { class: "field" }, h("span", {}, "生成一段动画（一次出整条）"), stripTa),
      h("label", { class: "field" }, h("span", {}, "画一步（「站立 + 两步」的动作用，{legs} 自动填这一步腿怎么动）"), stepTa),
      h("div", { class: "row center" },
        h("button", { class: "btn sm", onclick: showExample }, icon("eye", 13), "看填好后的样子"),
        h("button", { class: "btn ghost sm", onclick: () => { S.prompts = { ...C.DEFAULT_PROMPTS }; dirTa.value = S.prompts.directions; stripTa.value = S.prompts.strip; oneDirTa.value = S.prompts.direction; stepTa.value = S.prompts.step; scheduleSave(); } }, "用默认的")),
      example));
}

/** textarea / input: set the live value (h() only sets the attribute, which a textarea ignores) */
function withValue(el, v) { el.value = v ?? ""; return el; }

const STATUS = { idle: "等待生成", running: "生成中…", done: "已完成", error: "失败" };

// running > failed (old frames, if any, stay visible) > has frames > not generated
function tileStatus(v, hasPicture) {
  if (v.status === "running") return "running";
  if (v.status === "error" && v.error) return "error";
  return hasPicture ? "done" : (v.status || "idle");
}

function tile({ title, badge, canvas, status, error, warnings = [], tags = [], buttons = [], onclick, canvasHasPicture = false }) {
  const st = status || "idle";
  const pillText = st === "done" ? (badge || STATUS.done) : STATUS[st];
  const pill = h("span", { class: `char-state-pill ${st}` },
    st === "running" ? h("span", { class: "spinner", style: { width: "10px", height: "10px", borderWidth: "1.5px" } }) : h("span", { class: "char-state-dot" }),
    pillText);

  return h("div", { class: `char-tile ${st}${onclick ? " clickable" : ""}`, onclick },
    h("div", { class: "char-pic checker" }, canvas, pill),
    h("div", { class: "char-tile-foot" },
      h("div", { class: "char-tile-title" },
        title || "",
        ...tags.map(t => h("span", { class: "tag" }, t))),
      buttons.length ? h("div", { class: "char-btns", onclick: e => e.stopPropagation() }, buttons) : null),
    st === "error" && canvasHasPicture ? h("div", { class: "char-status err" }, "这次失败（保留上次结果）") : null,
    error ? h("div", { class: "char-err err", title: error }, error) : null,
    warnings.length ? h("div", { class: "char-warn warn", title: warnings.join("\n") }, `⚠ ${warnings[0]}${warnings.length > 1 ? ` 等 ${warnings.length} 条` : ""}`) : null);
}

let previews = [];   // { canvas, frames, fps, loop, cv, scale }

function drawAll() {
  if (!S || !dirsEl) return;
  updateSummaries();
  updateStepper();
  const { dirsReq, cellReq } = requestCount();
  if (countEl) countEl.textContent = `要发的请求：方向 ${dirsReq} 次 + 动画 ${cellReq} 次（${S.actions.length} 个动作 × ${genDirs().length} 个方向${S.settings.mirror && genDirs().length < dirSet().length ? "，镜像的不算" : ""}${S.actions.some(C.isStepsAction) ? "；走路正面、背面每个方向 2 次，侧面 4 次（迈步和收腿各两张），哪张画错了会自动多画 1 次" : ""}${S.actions.some(a => C.actionMake(a) === "breathe") ? "；「程序做呼吸」不花钱" : ""}）`;
  const cv = viewCanvas();
  const scale = fitScale(cv.w, cv.h, 112, 112);
  previews = [];
  // directions
  dirsEl.innerHTML = "";
  for (const d of dirSet()) {
    const v = S.dirs[d] || { status: "idle" };
    const c = h("canvas", { class: "px" });
    if (v.frame) drawFrame(c, v.frame, dirHand(d), cv, scale);
    else { c.width = cv.w * scale; c.height = cv.h * scale; }
    const src = mirrorSource(d);
    dirsEl.append(tile({
      title: C.DIRECTIONS[d].name, canvas: c, status: tileStatus(v, Boolean(v.frame)), error: v.error, warnings: v.warnings,
      tags: [src ? "镜像" : null, v.fromConcept ? "用定稿" : null].filter(Boolean),
      buttons: v.frame ? [h("button", { class: "btn ghost xs", onclick: () => editDirection(d) }, icon("edit", 11), "改")] : []
    }));
  }
  // animation grid
  gridEl.innerHTML = "";
  const dirs = dirSet();
  gridEl.style.gridTemplateColumns = `118px repeat(${dirs.length}, minmax(136px, 1fr))`;
  gridEl.append(
    h("div", { class: "char-gh corner" }, fxKeys().length ? h("label", { class: "check small", title: "骨骼编辑器里加的特效，在预览里画不画（不影响导出）" }, h("input", { type: "checkbox", checked: fxOn, "data-field": "show-fx", onchange: e => setFxShown(e.target.checked) }), "显示特效") : null),
    ...dirs.map(d => h("div", { class: "char-gh" }, C.DIRECTIONS[d].name, mirrorSource(d) ? h("span", { class: "tag" }, "镜像") : null)));
  for (const a of S.actions) {
    const row = dirs.map(d => S.cells[key(a.id, d)]), made = row.every(isRig) ? row[0] : null;
    const { fps, loop } = speedOf(a, made);
    gridEl.append(h("div", { class: "char-rh" },
      h("b", {}, a.name),
      h("div", { class: "muted" }, `${made ? made.frames.length : a.frames} 帧 · ${fps}/秒 · ${loop ? "循环" : "一次"}`)));
    for (const d of dirs) {
      const k = key(a.id, d);
      const v = S.cells[k] || { status: "idle" };
      const c = h("canvas", { class: "px" }), own = fxOf(v).length ? fxCanvas(v, a, cv, Math.floor(210 / scale), Math.floor(170 / scale)) : cv;
      c.width = own.w * scale; c.height = own.h * scale;
      if (v.frames?.length) { handsOf(v, d, a); previews.push({ canvas: c, cell: v, a, cv: own, scale, last: -1 }); }
      c.dataset.cell = k;
      const src = mirrorSource(d);
      const st = tileStatus(v, Boolean(v.frames?.length));
      gridEl.append(tile({
        title: "", badge: v.frames?.length ? `${v.frames.length} 帧` : "",
        canvas: c, status: st, error: v.error, warnings: v.warnings,
        tags: isRig(v) ? ["骨骼", ...(v.fx?.length ? ["特效"] : [])] : src ? ["镜像"] : [], canvasHasPicture: Boolean(v.frames?.length),
        onclick: v.frames?.length ? () => (isRig(v) ? openRigCell(a, d) : openCell(a, d)) : null,
        buttons: isRig(v) ? [h("button", { class: "btn xs ghost", title: "这一格是骨骼做的，去骨骼编辑器里改动作", onclick: () => openRig(a) }, "在骨骼编辑器里改")] : [h("button", {
          class: `btn xs ${st === "error" ? "danger" : "ghost"}`,
          disabled: v.status === "running",
          onclick: () => { if (ensurePicked()) generateCell(a, d); }
        }, src ? "重做(含右)" : (v.frames?.length ? "重做" : "生成"))]
      }));
    }
  }
}

function startTicker() {
  const t0 = performance.now();
  const step = now => {
    if (!S) return;
    const t = Math.max(0, now - t0) / 1000;   // (the first picture can be stamped a little before t0)
    for (const p of previews) {
      const n = p.cell.frames.length;
      if (!n) continue;
      let i;
      const { fps, loop } = speedOf(p.a, p.cell);
      const live = fxLive(p.cell, p.a), clips = new Map(live.map(q => [q.e.effect, q.clip]));
      // one-shot: the last frame is held a moment, at least until its effects are over
      const sec = loop ? t : t % Math.max(n / fps + 0.8, live.length ? FX.fxLength(live.map(q => q.e), clips, { fps, count: n, loop }) + 0.25 : 0);
      if (loop) i = Math.floor(t * fps) % n;
      else i = Math.min(n - 1, Math.floor(sec * fps));
      const fx = live.length ? fxAt(p.cell, p.a, sec) : [], look = fx.map(q => `${q.key},${q.at.i},${q.at.dx},${q.at.dy}`).join("|");
      if (i === p.last && look === p.look) continue;
      p.last = i; p.look = look;
      drawFrame(p.canvas, p.cell.frames[i], weaponShownOn(p.a) ? p.cell.hands?.[i] : null, p.cv, p.scale, p.cell.layerFrames?.front[i]);
      drawFx(p.canvas, fx, p.cv, p.scale);
    }
    ticker = requestAnimationFrame(step);
  };
  ticker = requestAnimationFrame(step);
}

async function editFrame(frame, title) {
  let mod;
  try { mod = await import("./editor.js"); } catch { toast("编辑器还没好", "err"); return null; }
  const cv = sharedCanvas();
  const p = C.placeFrame(frame, cv);
  const r = await mod.openEditor({ rgba: p.rgba, w: p.w, h: p.h, palette: S.palette, title });
  if (!r) return null;
  if (r.w === cv.w && r.h === cv.h) {
    // same canvas: keep its anchor (don't re-measure the body centre after hand edits)
    const f = C.frameFromRegion(r.rgba, r.w, r.h);
    if (!f) return null;
    let x0 = r.w, y0 = r.h;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.rgba[(y * r.w + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (y < y0) y0 = y; }
    return { ...f, ax: cv.cx - x0, by: cv.base - y0 };
  }
  return C.frameFromRegion(r.rgba, r.w, r.h);
}

async function editDirection(d) {
  const v = S.dirs[d];
  if (!v?.frame) return;
  const f = await editFrame(v.frame, `改方向：${C.DIRECTIONS[d].name}`);
  if (!f) return;
  v.frame = f;
  for (const m of dirSet()) if (mirrorSource(m) === d) S.dirs[m] = { ...S.dirs[m], frame: C.mirrorFrame(f) };
  drawAll(); scheduleSave();
}

// ─── one cell: frames ──────────────────────────────────────────────────────────

/** a cell baked by the skeleton editor: look at the frames; changes are made in the editor */
function openRigCell(a, d) {
  const cell = S.cells[key(a.id, d)], { fps, loop } = speedOf(a, cell);
  const m = modal(`${a.name} × ${C.DIRECTIONS[d].name}（骨骼）`, { wide: true });
  const body = viewCanvas(), cv = fxOf(cell).length ? fxCanvas(cell, a, body, body.w * 2.5, body.h * 2) : body, sc = fitScale(cv.w, cv.h, 150, 150);
  const lost = (cell.fx || []).filter(e => ["gone", "off", "bad"].includes(V.clipOf(e.effect).state) && !V.clipOf(e.effect).clip);
  m.body.append(
    h("div", { class: "stack" },
      h("div", { class: "callout" }, icon("bone", 14), h("div", {}, `这一格是骨骼编辑器烘出来的，${noHands(cell) ? "" : "身体、剑、握剑的手是分层的，所以"}在这里只看不改。要改动作就去骨骼编辑器，改完再烘一次。`)),
      h("div", { class: "row center" }, h("span", { class: "tag" }, `${cell.frames.length} 帧`), h("span", { class: "tag" }, `${fps} 帧/秒`), h("span", { class: "tag" }, loop ? "循环" : "放一次"),
        (cell.fx || []).map(e => h("span", { class: "tag fx", title: "在骨骼编辑器里加的特效" }, `第 ${e.frame + 1} 帧：${V.effectName(e.effect, e.name)}`))),
      lost.length ? h("div", { class: "callout warn" }, icon("warn", 14), `特效${[...new Set(lost.map(e => `「${V.effectName(e.effect, e.name)}」`))].join("")}看不到画面：特效工作台没开，或者特效被删了、改了名字。去骨骼编辑器里看看。`) : null,
      h("div", { class: "char-frames" }, cell.frames.map((f, i) => {
        const c = h("canvas", { class: "px" });
        drawFrame(c, f, weaponShownOn(a) ? cell.hands[i] : null, cv, sc, cell.layerFrames?.front[i]);
        drawFx(c, fxAt(cell, a, i / fps), cv, sc);
        return h("div", { class: "char-frame" }, h("div", { class: "muted xs mono" }, `#${i + 1}`), h("div", { class: "char-frame-canvas checker" }, c));
      }))),
    h("div", { class: "modal-foot" },
      h("button", { class: "btn ghost danger", title: "清空以后，这个动作就能用 AI 重新生成", onclick: () => {
        const s = S;
        ask(`清空「${a.name}」骨骼做的格子？`, ["朝右和朝左的都清掉。骨骼还在的话，随时能再烘。"], [{ label: "取消", value: null }, { label: "清空", value: "go", cls: "danger" }]).then(v => {
          if (v !== "go" || S !== s) return;
          for (const k of [key(a.id, "right"), key(a.id, "left")]) if (isRig(S.cells[k])) delete S.cells[k];
          m.close(); drawAll(); scheduleSave();
        });
      } }, "清空这一格"),
      h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: () => m.close() }, "关闭"),
      h("button", { class: "btn primary", onclick: () => openRig(a) }, icon("bone", 14), "在骨骼编辑器里改")));
}

function openCell(a, d) {
  const k = key(a.id, d);
  const cell = S.cells[k];
  if (!cell?.frames?.length) return;
  handsOf(cell, d, a);
  const src = mirrorSource(d);
  const m = modal(`${a.name} × ${C.DIRECTIONS[d].name}${src ? "（镜像）" : ""}`, { wide: true, onClose: () => { clearInterval(play); F.destroy(); drawAll(); scheduleSave(); } });
  m.el.tabIndex = -1;
  const big = h("canvas", { class: "px char-cell-big", tabindex: "0", title: "点一下：把选中那一帧的挂点放到这里；方向键挪 1 像素" });
  const stripEl = h("div", { class: "char-frames" });
  let play = 0, playing = true, shown = 0, sel = 0;

  const applyMirrorBack = () => {
    // a mirrored cell is edited through its source so both stay in step
    if (src) S.cells[key(a.id, src)] = { ...S.cells[key(a.id, src)], frames: cell.frames.map(C.mirrorFrame), hands: cell.hands.map(HD.mirrorHand) };
    else deriveMirrors(a.id);
  };

  // ── big preview: plays the animation, or stays on the selected frame while its 挂点 is edited
  const drawBig = () => {
    const n = cell.frames.length;
    if (!n) return;
    const cv = viewCanvas();
    const i = Math.min(playing ? shown : sel, n - 1);
    const sc = fitScale(cv.w, cv.h, 240, 240);
    drawFrame(big, cell.frames[i], weaponShownOn(a) ? cell.hands[i] : null, cv, sc);
    if (!playing) drawHandMark(big, cell.hands[i], cv, sc);
  };
  const playBtn = h("button", { class: "btn sm", onclick: () => setPlaying(!playing) });
  const setPlaying = on => {
    playing = on;
    playBtn.replaceChildren(...(on ? ["停下来改挂点"] : [icon("play", 12), "播放"]));
    drawBig();
  };

  // ── 挂点 of the selected frame
  // the angle on screen (0 = right, 90 = down) whether or not the weapon is drawn flipped
  const screenAngle = hd => HD.normAngle(hd.flip ? hd.angle + 180 : hd.angle);
  const withScreenAngle = (hd, t) => ({ ...hd, angle: HD.normAngle(hd.flip ? t + 180 : t) });
  const handInfo = h("div", { class: "muted xs mono" });
  const angleNum = h("input", { class: "inp", type: "number", min: -180, max: 180, step: 1, style: { width: "72px", flex: "none" }, onchange: e => editHand(hd => withScreenAngle(hd, +e.target.value || 0)) });
  const angleRange = h("input", { type: "range", min: -180, max: 180, step: 1, oninput: e => editHand(hd => withScreenAngle(hd, +e.target.value), { strip: false }), onchange: () => drawFrames() });
  const behindInp = h("input", { type: "checkbox", onchange: e => editHand(hd => ({ ...hd, behind: e.target.checked })) });
  const flipInp = h("input", { type: "checkbox", onchange: e => editHand(hd => withScreenAngle({ ...hd, flip: e.target.checked }, screenAngle(hd))) });
  const syncHand = () => {
    sel = Math.max(0, Math.min(cell.frames.length - 1, sel));
    const hd = cell.hands[sel];
    if (!hd) return;
    angleNum.value = screenAngle(hd);
    angleRange.value = screenAngle(hd);
    behindInp.checked = hd.behind;
    flipInp.checked = hd.flip;
    const p = HD.handToFrame(hd, sharedCanvas());
    const turn = W ? HD.weaponTurn(hd, aimOf()) : null;
    handInfo.textContent = `第 ${sel + 1} 帧 · 手在 (${p.x}, ${p.y}) · ${screenAngle(hd)}°${hd.behind ? " · 在身体后面" : ""}` +
      (turn === null ? "" : ` · 武器图转 ${turn}°${turn % 90 === 0 ? "（像素清楚）" : "（不是 90° 的整数倍，像素会碎）"}`);
    drawBig();
  };
  // after any change of the hands: keep the mirrored side in step, redraw, save
  const handsChanged = ({ strip = true } = {}) => { applyMirrorBack(); if (strip) drawFrames(); syncHand(); scheduleSave(); };
  let handAt = 0;
  const editHand = (fn, opts) => {
    if (playing) setPlaying(false);
    // (a slider: one step)
    if (Date.now() - handAt > 800) { before.push(shot()); after.length = 0; }
    handAt = Date.now();
    cell.hands[sel] = HD.cleanHand(fn({ ...cell.hands[sel] }));
    handsChanged(opts);
  };

  big.addEventListener("click", e => {
    const [cx, base, sc] = String(big.dataset.view || "").split(",").map(Number);
    if (!sc) return;
    const r = big.getBoundingClientRect();
    // the centre of the art pixel that was clicked
    const x = Math.floor((e.clientX - r.left) * big.width / r.width / sc) + 0.5, y = Math.floor((e.clientY - r.top) * big.height / r.height / sc) + 0.5;
    editHand(hd => HD.frameToHand({ x, y }, { cx, base }, hd));
  });
  big.addEventListener("keydown", e => {
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!mv) return;
    e.preventDefault();
    editHand(hd => ({ ...hd, dx: hd.dx + mv[0], dy: hd.dy + mv[1] }));
  });

  const QUICK = [["↗", -45, "右上"], ["↖", -135, "左上"], ["↘", 45, "右下"], ["↙", 135, "左下"], ["→", 0, "右"], ["↑", -90, "上"], ["←", 180, "左"], ["↓", 90, "下"]];
  const weaponRow = W && !weaponShownOn(a)
    ? h("div", { class: "muted xs" }, `「${a.name}」不显示武器（动作列表的「武器」一栏可以改）。`)
    : W
    ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: W.show, onchange: e => { setWeaponShown(e.target.checked); drawFrames(); drawBig(); } }), `显示武器（${W.asset.name}）`)
    : h("div", { class: "muted xs" }, "想看武器拿在手上的样子：关掉这个窗口，在「预览武器」里选一张武器图。");
  const handBox = h("div", { class: "char-cell-box char-hand-box" },
    h("div", { class: "section-title" }, "挂点（武器拿在哪）", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, src ? "（这是右边翻过来的，改这里会同步改右边）" : "（改完自动保存）")),
    handInfo,
    h("div", { class: "muted xs" }, "在「逐帧编辑」里点一帧的图，再点上面大图里手的位置。点过大图后，方向键可以挪 1 像素。"),
    h("label", { class: "field" }, h("span", {}, "武器朝哪（0 朝右，90 朝下；斜着画的武器选 ↗ ↖ ↘ ↙ 像素最清楚）"), h("div", { class: "row center nowrap" }, angleNum, angleRange)),
    h("div", { class: "char-hand-quick" }, QUICK.map(([arrow, deg, name]) =>
      h("button", { class: "btn ghost sm", title: `武器朝${name}（${deg}°）`, onclick: () => editHand(hd => withScreenAngle(hd, deg)) }, arrow))),
    h("label", { class: "check" }, behindInp, "武器画在身体后面"),
    h("label", { class: "check", title: "方向不变，武器上下翻过来（比如斧刃朝上还是朝下）" }, flipInp, "武器翻面"),
    h("div", { class: "row center" },
      h("button", { class: "btn sm", title: "整段每一帧都用这一帧的位置、角度和前后", onclick: () => {
        const hd = cell.hands[sel];
        cell.hands.splice(0, cell.hands.length, ...cell.frames.map(() => ({ ...hd })));
        handsChanged();
        toast(`${cell.frames.length} 帧都用了第 ${sel + 1} 帧的挂点`, "ok");
      } }, "这一帧的挂点用到整段"),
      h("button", { class: "btn ghost sm", title: "整段每一帧都重新自动找手的位置（手动改过的会被换掉）", onclick: () => {
        cell.hands.splice(0, cell.hands.length, ...guessHands(cell.frames, d, a));
        handsChanged();
      } }, "重新自动猜")),
    weaponRow);

  // ── frames as things: picking several, dragging, Delete, Ctrl+C / V / D, Ctrl+Z
  const ids = new WeakMap(), before = [], after = [], idOf = f => { if (!ids.has(f)) ids.set(f, `f${++frameNo}`); return ids.get(f); };
  const shot = () => ({ frames: cell.frames.map(f => { const c = C.cloneFrame(f); ids.set(c, idOf(f)); return c; }), hands: cell.hands.map(x => ({ ...x })), sel });
  const put = t => { cell.frames.splice(0, Infinity, ...t.frames); cell.hands.splice(0, Infinity, ...t.hands); sel = t.sel; };
  const redraw = () => { applyMirrorBack(); drawFrames(); syncHand(); scheduleSave(); };
  /** one change, one step of undo */
  const act = fn => { before.push(shot()); if (before.length > 60) before.shift(); after.length = 0; fn(); redraw(); };
  const turnBack = (from, to) => { if (!from.length) return; to.push(shot()); put(from.pop()); redraw(); };
  // frames and their hands move together
  const at = l => l.map(f => cell.frames.indexOf(f)).filter(i => i >= 0).sort((p, q) => p - q);
  const add = (list, i) => act(() => { const f = list.map(x => C.cloneFrame(x.f)); cell.frames.splice(i, 0, ...f); cell.hands.splice(i, 0, ...list.map(x => ({ ...x.hand }))); sel = i; queueMicrotask(() => { if (f.length > 1) F.pick(f.map(idOf)); }); });
  const take = l => at(l).map(i => ({ f: cell.frames[i], hand: cell.hands[i] }));
  const copyFrames = l => { frameClip = take(l).map(x => ({ f: C.cloneFrame(x.f), hand: { ...x.hand } })); toast(`${frameClip.length} 帧复制好了，按 Ctrl+V 放在选中的帧后面（别的格子也行）`, "ok"); };
  const paste = () => { if (frameClip) add(frameClip, sel + 1); };
  const F = createThings({
    grid: stripEl, local: true, line: "x", key: idOf, name: f => `第 ${cell.frames.indexOf(f) + 1} 帧`,
    make: f => {
      const i = cell.frames.indexOf(f), c = h("canvas", { class: "px" }), cv = viewCanvas();
      drawFrame(c, f, weaponShownOn(a) ? cell.hands[i] : null, cv, fitScale(cv.w, cv.h, 88, 88));
      drawHandMark(c, cell.hands[i], cv, fitScale(cv.w, cv.h, 88, 88), { size: 3, len: 8, width: 1 });
      const nudge = (dx, dy) => () => act(() => { const n = cell.frames.indexOf(f), g = cell.frames[n]; g.ax -= dx; g.by -= dy; cell.hands[n] = HD.cleanHand({ ...cell.hands[n], dx: cell.hands[n].dx + dx, dy: cell.hands[n].dy + dy }); });
      return h("div", { class: `char-frame${i === sel ? " is-sel" : ""}`, title: "点一下改挂点；拖动换顺序；Ctrl 或 Shift 点，选几帧；右键更多" },
        h("div", { class: "row center nowrap char-frame-top" }, h("span", { class: "muted xs mono grow" }, `#${i + 1}`), h("span", { class: "dots" })),
        h("div", { class: "char-frame-canvas checker" }, c),
        h("div", { class: "char-frame-btns" },
          h("button", { class: "btn ghost sm", title: "整帧左移 1 像素", onclick: nudge(-1, 0) }, "◀"),
          h("button", { class: "btn ghost sm", title: "整帧右移 1 像素", onclick: nudge(1, 0) }, "▶"),
          h("button", { class: "btn ghost sm", title: "整帧上移 1 像素", onclick: nudge(0, -1) }, "▲"),
          h("button", { class: "btn ghost sm", title: "整帧下移 1 像素", onclick: nudge(0, 1) }, "▼"),
          h("button", { class: "btn sm", onclick: async () => { const nf = await editFrame(f, `改第 ${i + 1} 帧`); if (nf) act(() => { cell.frames[cell.frames.indexOf(f)] = nf; }); } }, "改")));
    },
    open: f => { sel = cell.frames.indexOf(f); if (playing) setPlaying(false); for (const [k, el] of [...stripEl.children].entries()) el.classList.toggle("is-sel", k === sel); syncHand(); },
    copy: l => { const i = at(l); add(take(l), i.at(-1) + 1); },
    remove: l => { if (l.length >= cell.frames.length) { toast("至少要留一帧"); return; } act(() => { for (const i of at(l).reverse()) { cell.frames.splice(i, 1); cell.hands.splice(i, 1); if (sel > i) sel--; } }); },
    sort: order => act(() => { const was = cell.frames.slice(), hands = cell.hands.slice(), to = order.map(k => was.findIndex(f => idOf(f) === k)), on = was[sel]; cell.frames.splice(0, Infinity, ...to.map(i => was[i])); cell.hands.splice(0, Infinity, ...to.map(i => hands[i])); sel = cell.frames.indexOf(on); }),
    more: l => [{ label: l.length > 1 ? `复制 ${l.length} 帧` : "复制", icon: "copy", key: "Ctrl+C", act: "frame-copy", run: () => copyFrames(l) }, { label: "粘贴到后面", icon: "plus", key: "Ctrl+V", act: "frame-paste", off: !frameClip, run: () => { sel = at(l).at(-1); paste(); } }]
  });
  const drawFrames = () => F.show(cell.frames.slice());
  m.el.addEventListener("keydown", e => {
    const k = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.isComposing || e.target.closest?.("input, textarea, select")) return;
    const now = F.picked().length ? F.picked() : [cell.frames[sel]], f = { z: () => (e.shiftKey ? turnBack(after, before) : turnBack(before, after)), y: () => turnBack(after, before), c: () => copyFrames(now), v: paste }[k];
    if (f) { e.preventDefault(); e.stopPropagation(); f(); }
  });

  const fpsInp = h("input", { class: "inp", type: "number", min: 1, max: 60, value: a.fps, style: { width: "76px" }, onchange: e => { a.fps = Math.max(1, +e.target.value || 1); restart(); scheduleSave(); } });
  const loopInp = h("input", { type: "checkbox", checked: a.loop, onchange: e => { a.loop = e.target.checked; scheduleSave(); } });
  const restart = () => {
    clearInterval(play);
    let i = 0;
    play = setInterval(() => {
      const n = cell.frames.length;
      if (!n || !playing) return;
      const hold = a.loop ? 0 : Math.max(1, Math.floor(a.fps * 0.8));   // one-shot: hold the last frame a moment
      shown = Math.min(i, n - 1);
      drawBig();
      i = (i + 1) % (n + hold);
    }, 1000 / a.fps);
  };

  const promptTa = withValue(h("textarea", { class: "inp mono", rows: 4 }), (src ? S.cells[key(a.id, src)]?.prompt : cell.prompt) || stripPrompt(a, src || d));
  const recountInp = h("input", { class: "inp", type: "number", min: 1, max: 32, value: cell.frames.length, style: { width: "76px" } });
  const rawFile = cell.rawFile;
  // 站立 + 两步: the action decides how a redo is made, the cell how its pictures were made
  const stepsAction = C.isStepsAction(a), breatheAction = C.actionMake(a) === "breathe";
  const srcCell = src ? S.cells[key(a.id, src)] : cell;
  const stepRaws = srcCell?.mode === "steps" && Array.isArray(srcCell.rawFiles) && [2, 4].includes(srcCell.rawFiles.length) ? srcCell.rawFiles : null;
  const poseCount = C.stepPoses(src || d).length;
  const noteTa = withValue(h("textarea", { class: "inp mono", rows: 3, placeholder: "例如：big steps, the cape flutters behind（英文，两步都会加上）" }), srcCell?.stepNote || "");
  const replaceFrames = (frames, warnings) => {
    const fr = src ? frames.map(C.mirrorFrame) : frames;
    before.push(shot()); after.length = 0;
    cell.frames.splice(0, cell.frames.length, ...fr);
    cell.hands.splice(0, cell.hands.length, ...guessHands(fr, d, a));
    cell.warnings = warnings;
    if (sel >= cell.frames.length) sel = cell.frames.length - 1;
    applyMirrorBack(); drawFrames(); syncHand(); scheduleSave();
  };
  const rawBox = stepRaws
    ? h("div", { class: "char-cell-box" },
        h("div", { class: "muted small" }, stepRaws.length === 4 ? "模型画的迈步、收腿各两张（点击看大图）" : "模型画的两步（点击看大图）；站立那两帧就是方向图"),
        h("div", { class: "row", style: { flexWrap: "wrap" } }, stepRaws.map(f => h("a", { href: `/data/raw/${f}`, target: "_blank", style: { flex: "1 1 45%" } }, h("img", { src: `/data/raw/${f}`, class: "char-raw" })))))
    : rawFile ? h("div", { class: "char-cell-box" },
        h("div", { class: "muted small" }, "模型给的原图（点击看大图）"),
        h("a", { href: `/data/raw/${rawFile}`, target: "_blank" }, h("img", { src: `/data/raw/${rawFile}`, class: "char-raw" }))) : null;
  const redoBox = breatheAction
    ? h("div", { class: "char-cell-box" },
        h("div", { class: "section-title" }, "程序做的呼吸", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, "用方向图：上半身往下 1 像素再回来，不花钱")),
        h("button", { class: "btn", onclick: () => {
          const stand = S.dirs[src || d]?.frame || S.concept;
          replaceFrames(C.breatheCycle(stand), []);
          toast("重新做好了", "ok");
        } }, icon("refresh", 13), "重新做（比如方向图改过以后）"))
    : stepRaws
    ? h("div", { class: "char-cell-box" },
        h("div", { class: "section-title" }, "重新整理", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, "用模型画的这几张图重新做一遍（比如方向图改过以后），不花钱")),
        h("button", { class: "btn", onclick: async () => {
          try {
            const r = await stepsFromRaws(stepRaws, S.dirs[src || d]?.frame || S.concept);
            replaceFrames(r.frames, r.warnings);
            toast("重新整理好了", "ok");
          } catch (err) { toast(`重新整理失败：${err.message}`, "err"); }
        } }, icon("refresh", 13), "重新整理"))
    : h("div", { class: "char-cell-box" },
        h("div", { class: "section-title" }, "重新切原图", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, "帧数不对时用，不花钱")),
        h("div", { class: "row" },
          h("label", { class: "field", style: { width: "100px", flex: "none" } }, h("span", {}, "切成几帧"), recountInp),
          h("button", { class: "btn", disabled: !rawFile, onclick: async () => {
            try {
              const raw = await loadRgba(`/data/raw/${rawFile}`);
              const ref = S.dirs[src || d]?.frame || S.concept;
              // the AI picture may hold the poses in several rows: keep its row count, spread the new count over them
              const n = Math.max(1, +recountInp.value || 1), rows = Math.min(n, (src ? S.cells[key(a.id, src)]?.rows : cell.rows) || 1);
              const r = C.processStrip(raw.rgba, raw.w, raw.h, { count: n, rows, cols: Math.ceil(n / rows), ...procOpts(ref.by + 1) });
              replaceFrames(r.frames, r.warnings);
              toast(`重新切成了 ${cell.frames.length} 帧`, "ok");
            } catch (err) { toast(`重新切失败：${err.message}`, "err"); }
          } }, icon("crop", 13), "重新切")));
  const promptBox = breatheAction ? null : stepsAction
    ? h("div", { class: "char-cell-box" },
        h("div", { class: "section-title" }, "这一格的额外要求", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, `「站立 + 两步」：AI 每个姿势画一张，这个方向 ${poseCount} 张；写完点下面的按钮才会用`)),
        noteTa,
        h("div", { class: "row center" },
          h("button", { class: "btn sm", onclick: async () => {
            if (!ensurePicked()) return;
            m.close();
            await generateCell(a, d, { promptOverride: noteTa.value });
          } }, icon("refresh", 13), `全部重画（${poseCount} 次请求）`),
          ...(stepRaws && stepRaws.length === poseCount ? C.stepNames(poseCount).map((name, i) => h("button", { class: "btn sm", title: `只重画${name}，其他的留着`, onclick: async () => {
            if (!ensurePicked()) return;
            m.close();
            await redoStep(a, d, i, noteTa.value);
          } }, `重画${name}（1 次）`)) : []),
          h("button", { class: "btn sm ghost", onclick: () => { noteTa.value = ""; } }, "清空")),
        h("div", { class: "muted xs" }, `AI 哪一张画错了（转成别的朝向、不像这个人），会自动再画一次；还是不对就先用站立图顶上，格子里会写是哪一张。${stepRaws && stepRaws.length !== poseCount ? "这一格是以前按两步做的，侧面现在要 4 张：点「全部重画」。" : ""}`))
    : h("div", { class: "char-cell-box" },
        h("div", { class: "section-title" }, "这一格的提示词", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, "改完点「按这个重做」才会用")),
        promptTa,
        h("div", { class: "row center" },
          h("button", { class: "btn sm", onclick: async () => {
            if (!ensurePicked()) return;
            m.close();
            await generateCell(a, d, { promptOverride: promptTa.value });
            const target = src ? key(a.id, src) : k;
            if (S?.cells[target]?.status === "done") { S.cells[target].prompt = promptTa.value; scheduleSave(); }
          } }, icon("refresh", 13), "按这个重做"),
          h("button", { class: "btn sm ghost", onclick: () => { promptTa.value = stripPrompt(a, src || d); } }, "用默认提示词")));

  m.body.append(
    h("div", { class: "char-cell" },
      h("div", { class: "char-cell-left" },
        h("div", { class: "char-cell-preview checker" }, big),
        h("div", { class: "row" },
          h("label", { class: "field", style: { flex: "none" } }, h("span", {}, "帧/秒"), fpsInp),
          h("label", { class: "check", style: { height: "34px" } }, loopInp, "循环播放"),
          h("span", { class: "grow" }),
          playBtn),
        handBox,
        rawBox,
        (cell.warnings || []).length ? h("div", { class: "callout warn" }, icon("warn", 14), h("div", {}, cell.warnings.map(w => h("div", {}, w)))) : null),

      h("div", { class: "char-cell-right" },
        h("div", { class: "stack-sm" },
          h("div", { class: "section-title" }, "逐帧编辑", h("span", { class: "muted xs", style: { fontWeight: "normal" } }, src ? "（这是右边翻过来的，改这里会同步改右边）" : "（改完自动保存；点帧的图可以改它的挂点）")),
          stripEl),
        redoBox,
        promptBox)),
    h("div", { class: "modal-foot" },
      h("span", { class: "grow muted small" }, "改完自动保存，Ctrl+Z 撤销"),
      h("button", { class: "btn primary", onclick: () => m.close() }, "完成")));
  setPlaying(true);
  drawFrames();
  syncHand();
  restart();
  m.el.focus({ preventScroll: true });
}
