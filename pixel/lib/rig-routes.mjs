/**
 * 2D skeleton (rig) API (/api/rig/...). Format: shared/rig-spec.md; contract: docs/骨骼编辑器-接口约定.md.
 *   GET  /api/rig/<id>          { ok, rig: null | {...rig.json, parts: [{..., url}]}, stand, actions, weapons,
 *                               slice: null | { joints, labels: base64 of w · h bytes, w, h, v: which automatic cut (slice.js CUT_VERSION),
 *                               own: did he paint on it (null = not known: saved before this was written down) } }
 *   PUT  /api/rig/<id>          body { rig: {..., parts: [{..., png?}]}, anims?, weapon?, weaponScale? } → saves (a part's PNG is only
 *                               rewritten when `png` is given) → same shape as GET. weaponScale: the weapon's size, every action (rig.json:
 *                               weaponScale, not there = 1); poses may move it (weaponAt) and mirror it (weaponFlip) per frame
 *   POST /api/rig/<id>/slice    body { joints?, labels?: [numbers] | base64, body? } → the rig cut from the standing picture
 *                               (what is missing is guessed), no request; anims, weapon kept → { ...GET, report }.
 *                               Joints and labels are in the standing picture cropped to its content (loadStand).
 *                               (PUT, slice, sheet, recut: base = the rev of the GET it is based on; somebody else saved since → 409 { changed, by, text, rev })
 *                               body: the kind of body (shared/bodies.js); not given = the rig's, without a rig the one it looks
 *                               like. Another kind than before: the old rig → rig.prev.json, anims and weapon start again.
 *   POST /api/rig/<id>/sheet    body { serviceId, model } → ONE real image request (AI parts sheet, parts.js), raw saved
 *                               in data/raw, cut → the current rig (old → rig.prev.json), anims kept → { ...GET, report }
 *   POST /api/rig/<id>/recut    (people only, like sheet) body { raw? } (default: the last sheet) or { png } (data URL: a parts sheet picked from disk,
 *                               saved in data/raw) → the same without a request → { ...GET, report, raw }
 *                               sheet and recut: when the parts match the standing picture badly (< MIN_MATCH) the rig
 *                               is NOT replaced → { ok: true, rejected: true, report, raw, ...GET }
 *   POST /api/rig/<id>/bake     body { actions?, weapon? } → anims baked into the character work (char/work.json) as
 *                               cells <action>|right and <action>|left (left = mirrored) → { ok, cells, skipped }
 *
 * Effects fired from keyframes (anims.<action>.fx, shared/fx.js, docs/动画特效-接口约定.md): kept with the action, whatever happens to the skeleton. When a
 * part is gone its effects move to the body: PUT → fxLost: [{ act, id, part }], slice / sheet / recut → a line in report.warnings. bake works them out
 * (cell.fx) and answers with warnings: [中文] when something is missing. An action without effects has none of these fields.
 *
 * Files inside the asset folder:
 *   char/rig/rig.json, char/rig/part_<id>.png          the rig (rig.json keeps no pictures, parts point at their file).
 *                                                      rig.json body: the kind of body, not there = a human
 *   char/rig/labels.png                                which part every pixel of the standing picture belongs to (red
 *                                                      channel, slice.js; rig.json: slice: { joints, labels: this file })
 *   char/rig/rig.prev.json, char/rig/prev/…             the rig before the last sheet / recut, or before it was first cut
 *                                                      from the standing picture (cutting again doesn't overwrite it), or
 *                                                      before it became another kind of body
 *   char/cell_<a>_<d>.png + char/cell_<a>_<d>_back.png / _front.png   baked cells (same size strips, same anchor)
 *
 * Baked cells look exactly like the character page's own cells (strip, frameW / frameH / count, cx / base, hands
 * relative to the anchor, handsV) plus mode: "rig" and layers: { back, front }. The anchor column is the body centre
 * of the rig standing (bodyCenterX, the page's rule for its pictures), the same for every frame and every action;
 * base = the rig's feet row (the templates stand every frame on it). A baked cell also keeps its own fps / loop (from the
 * rig's animation): other directions of the same action may have another number of frames.
 * A kind of body without hands (kind.hands false) has no layers and no hands; its cells say noHands: true.
 *
 * ctx = { store, sendJson, readJsonBody, pngFromDataUrl, ... } (see server.mjs)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng, sniffImage } from "./png.mjs";
import { generateImages } from "./ai.mjs";
import { readableRaw } from "./pictures.mjs";
import * as R from "../shared/rig.js";
import { missing, withSides } from "../shared/feet.js";
import { withWeapon, isThing } from "../shared/held.js";
import * as P from "../shared/parts.js";
import { kindOf, isKind } from "../shared/bodies.js";
import * as C from "../shared/character.js";
import { defaultGrip, weaponAim, normAngle, mirrorHand, handToFrame, weaponMatrix, cleanScale } from "../shared/hands.js";
import { cleanFx, moveFx, bakeFx, mirrorFx } from "../shared/fx.js";
import { clipsFor, dropCopies } from "./fx-routes.mjs";
import { isMotionKey, readMotion } from "./motion-routes.mjs";
import { noteChange, whoMade } from "./changes.mjs";
import { now, ask, each, calmly, cold, commit } from "./heavy.mjs";
import { stampOf } from "./stamp.mjs";
import { aboutOf } from "./kept-files.mjs";
import { during } from "./busy.mjs";
import { drawnWhy } from "./cells.mjs";
import { keepBefore } from "./rig-before.mjs";
import { createHash } from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEAM_PRESETS = path.join(HERE, "..", "presets", "presets.json");
/** = HANDS_V in web/js/character.js: the page throws away (and guesses again) hands saved with another version */
export const HANDS_V = 3;
/** the character page's action id → animation template (rig.js); other actions start from the rest pose */
export const TEMPLATE_OF = Object.freeze({ walk: "walk", idle: "idle", attack: "swing", death: "death" });
const TEMPLATES = new Set(Object.keys(R.ANIMATION_TEMPLATES));
const WEAPON_KIND = /weapon|handheld/i;
const PART_ID = /^[a-z0-9_]{1,40}$/;
const ASSET_ID = /^[a-z0-9_-]{4,64}$/i;

const cleanId = s => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 40);
const num = (v, lo, hi, d) => { const n = v === null || v === "" ? NaN : Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const r3 = v => Math.round(v * 1000) / 1000;
const round2 = v => Math.round(v * 100) / 100;
/** biggest part picture (art pixels), parts sheet and biggest baked strip / frame (pixels, browsers can't draw wider canvases) */
const MAX_PART = 512, MAX_SHEET = 4096, MAX_STRIP = 32000, MAX_FRAME_H = 2048;
/** an AI parts sheet that fits the standing picture worse than this never replaces a rig */
export const MIN_MATCH = 0.5;
const NO_STAND = "这个角色还没有朝右的站立图，先在人物动画页生成方向";
const fail = (status, message) => Object.assign(new Error(message), { status });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  try { fs.renameSync(tmp, file); } catch { fs.copyFileSync(tmp, file); fs.rmSync(tmp, { force: true }); }
}
const fileUrl = (id, rel, dir) => {
  const v = stampOf(path.join(dir, rel));
  return v && `/data/library/${id}/${rel}?v=${v}`;
};
/** width / height from a PNG header (no decoding); null when it isn't a PNG */
const pngSize = buf => (buf.length > 24 && sniffImage(buf)?.ext === "png" ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null);
const dataUrl = (rgba, w, h) => "data:image/png;base64," + encodePng(w, h, rgba).toString("base64");

// ─── files ─────────────────────────────────────────────────────────────────────

const RIG_JSON = "char/rig/rig.json";
const PREV_JSON = "char/rig/rig.prev.json";
const LABELS_PNG = "char/rig/labels.png";
const partRel = pid => `char/rig/part_${pid}.png`;
/** the second picture of a part (docs/脚的朝向.md): only feet have one, the foot pointing forward */
const sideRel = pid => `char/rig/part_${pid}_side.png`, HAS_SIDE = /^foot_(front|back)$/;
/** every picture of these parts */
const partFiles = parts => (parts || []).flatMap(p => (p.side ? [partRel(p.id), sideRel(p.id)] : [partRel(p.id)]));
const readRig = dir => readJson(path.join(dir, RIG_JSON), null);

/** what the skeleton is like now, as a short number: its file (without the time it was saved) and its pictures. null = there is none */
export function revOf(dir) {
  const rig = readRig(dir);
  if (!rig) return null;
  const h = createHash("sha1").update(JSON.stringify({ ...rig, updatedAt: 0 }));
  for (const f of [LABELS_PNG, ...partFiles(rig.parts)]) { h.update(f); try { h.update(fs.readFileSync(path.join(dir, f))); } catch { /* not there */ } }
  return h.digest("hex").slice(0, 16);
}

/** base: the rev somebody saw before he changed it (not given = he doesn't care). Somebody else was faster → 409 { changed, by, text, rev } */
export function sameAsSeen(id, dir, base) {
  if (base === undefined) return;
  const rev = revOf(dir);
  if (base === rev) return;
  const c = whoMade(id, rev);
  throw Object.assign(fail(409, c?.by === "mcp" ? `AI 刚改过这个人物${c.text ? `：${c.text}` : ""}` : "这个人物刚在别的窗口里改过"), { more: { changed: true, by: c?.by || null, text: c?.text || "", rev } });
}

/** rig.json → parts with their pixels (rig.js / parts.js form); parts whose file is missing are left out */
export function loadRigPictures(dir, rig) {
  const parts = [];
  for (const p of rig?.parts || []) {
    const f = path.join(dir, partRel(p.id));
    if (!PART_ID.test(p.id || "") || !fs.existsSync(f)) continue;
    // see-through pixels would mix differently once the body is split in two layers: a pixel is there or it isn't
    const read = file => { const im = decodePng(fs.readFileSync(file)); for (let i = 3; i < im.rgba.length; i += 4) im.rgba[i] = im.rgba[i] >= 128 ? 255 : 0; return im; };
    const im = read(f), { side, ...q } = p, sf = path.join(dir, sideRel(p.id));
    parts.push({ ...q, rgba: im.rgba, w: im.w, h: im.h });
    if (side && HAS_SIDE.test(p.id) && fs.existsSync(sf)) { const at = read(sf); parts.at(-1).side = { ...side, rgba: at.rgba, w: at.w, h: at.h }; }
  }
  return { ...rig, parts };
}

/** the AI sheet of the current rig, or of the one before it was cut from the standing picture */
const lastSheet = dir => readRig(dir)?.sheet || readJson(path.join(dir, PREV_JSON), null)?.sheet || null;

/** the standing picture facing right, cropped and anchored like the page's frames; null when there is none */
function loadStand(dir) {
  const f = path.join(dir, "char", "dir_right.png");
  if (!fs.existsSync(f)) return null;
  const im = decodePng(fs.readFileSync(f));
  return C.frameFromRegion(im.rgba, im.w, im.h);
}

/** the saved cut { joints, labels: Uint8Array, w, h }; null when the rig isn't cut from the picture or the picture has another size now */
function loadSlice(dir, rig, stand = loadStand(dir)) {
  if (!rig?.slice || !stand) return null;
  let im;
  try { im = decodePng(fs.readFileSync(path.join(dir, LABELS_PNG))); } catch { return null; }
  if (im.w !== stand.w || im.h !== stand.h) return null;
  const labels = new Uint8Array(im.w * im.h);
  for (let i = 0; i < labels.length; i++) labels[i] = im.rgba[i * 4];
  return { joints: rig.slice.joints, labels: now("cleanLabels", kindOf(rig).id, stand, labels, rig.slice.joints), w: im.w, h: im.h, v: rig.slice.v || 1, own: rig.slice.own ?? null, pics: rig.slice.pics || 1 };
}

// ─── GET shape ─────────────────────────────────────────────────────────────────

function actionsOf(store, asset, work) {
  let list = Array.isArray(work.actions) && work.actions.length ? work.actions : null;
  if (!list) {
    // like the page: the asset's kind may bring its own actions (presets.json, then my presets)
    const team = aboutOf(TEAM_PRESETS, "kinds", t => { try { return JSON.parse(t).kinds || []; } catch { return []; } }), mine = store.readLocalPresets().kinds || [];
    const kind = [...team, ...mine].find(k => k && k.id === asset.kind);
    if (Array.isArray(kind?.actions) && kind.actions.length) list = kind.actions;
  }
  if (!list) list = C.DEFAULT_ACTIONS;
  const out = [], seen = new Set();
  for (const a of list) {
    const id = cleanId(a?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: String(a.name || id).slice(0, 40), template: TEMPLATE_OF[id] || null });
  }
  return out;
}

const weaponPics = new Map();
/** (the list of weapons is in every answer about a skeleton: opened once as long as the file is the same) */
function weaponPic(file) {
  const stamp = stampOf(file), had = weaponPics.get(file);
  if (!stamp) return null;
  if (had?.stamp === stamp) return had;
  const im = { ...decodePng(fs.readFileSync(file)), stamp };
  weaponPics.delete(file); weaponPics.set(file, im);
  if (weaponPics.size > 300) weaponPics.delete(weaponPics.keys().next().value);
  return im;
}
/** a weapon asset: picture + grip + aim (the ones set on the character page, else the defaults) */
function weaponOf(store, a, withPixels = false) {
  const v = (a.versions || []).find(x => x.v === a.current) || (a.versions || []).at(-1);
  if (!v) return null;
  const file = path.join(store.assetDir(a.id), v.file);
  const im = weaponPic(file), g = a.grip;
  if (!im) return null;
  const grip = g && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { x: +g.x, y: +g.y } : defaultGrip(im.w, im.h);
  const aim = a.aim !== undefined && a.aim !== null && a.aim !== "" && Number.isFinite(+a.aim) ? normAngle(+a.aim) : weaponAim(im.rgba, im.w, im.h, grip);
  const out = { id: a.id, name: a.name, url: `/data/library/${a.id}/${v.file}?v=${im.stamp}`, w: im.w, h: im.h, grip, aim };
  return withPixels ? { ...out, rgba: im.rgba } : out;
}

function weaponsList(store) {
  const out = [];
  for (const n of store.names()) {
    if (!WEAPON_KIND.test(String(n.kind || "")) && !n.grip) continue;
    const a = store.readAsset(n.id);
    try { const w = a && weaponOf(store, a); if (w) out.push(w); } catch { /* broken picture: not offered */ }
  }
  return out;
}

function rigView(ctx, id) {
  const { store } = ctx;
  const asset = store.readAsset(id), dir = store.assetDir(id);
  const work = readJson(path.join(dir, "char", "work.json"), {});
  const rig = readRig(dir), cut = loadSlice(dir, rig);
  let stand = null;
  const sf = path.join(dir, "char", "dir_right.png");
  const size = fs.existsSync(sf) ? pngSize(fs.readFileSync(sf)) : null;
  if (size) {
    const m = work.directions?.right || {};
    stand = { url: fileUrl(id, "char/dir_right.png", dir), ...size, ...(Number.isFinite(m.cx) ? { cx: m.cx, base: m.base } : {}) };
  }
  return {
    ok: true, rev: revOf(dir),
    rig: rig && { ...rig, parts: (rig.parts || []).map(p => ({ ...p, url: fileUrl(id, partRel(p.id), dir), ...(p.side ? { side: { ...p.side, url: fileUrl(id, sideRel(p.id), dir) } } : {}) })) },
    stand,
    actions: actionsOf(store, asset, work),
    weapons: weaponsList(store),
    slice: cut && { ...cut, labels: Buffer.from(cut.labels).toString("base64") }
  };
}

// ─── cleaning what the page sends ──────────────────────────────────────────────

const point = (v, d) => ({ x: r3(num(v?.x, -4096, 4096, d.x)), y: r3(num(v?.y, -4096, 4096, d.y)) });

/** one pose (rig-spec.md): x, y, rot {}, shift {}, bend {}, size {}, weaponBehind, weaponAt { x, y }, weaponFlip, look { foot: "side" }, lookOwn (he chose that himself) */
export function cleanPose(p) {
  const o = { x: r3(num(p?.x, -4096, 4096, 0)), y: r3(num(p?.y, -4096, 4096, 0)), rot: {} };
  if (p?.rot && typeof p.rot === "object") {
    for (const [k, v] of Object.entries(p.rot)) if (PART_ID.test(k) && v !== null && v !== "" && Number.isFinite(+v)) o.rot[k] = r3(num(v, -3600, 3600, 0));
  }
  if (p?.shift && typeof p.shift === "object") {
    const s = {};
    for (const [k, v] of Object.entries(p.shift)) if (PART_ID.test(k) && v && typeof v === "object") s[k] = point(v, { x: 0, y: 0 });
    if (Object.keys(s).length) o.shift = s;
  }
  // hanging cloth: lower edge moved sideways / pulled together (pixels)
  if (p?.bend && typeof p.bend === "object") {
    const b = {};
    for (const [k, v] of Object.entries(p.bend)) if (PART_ID.test(k) && v && typeof v === "object") {
      const x = r3(num(v.x, -MAX_PART, MAX_PART, 0)), fold = r3(num(v.fold, 0, MAX_PART, 0));
      if (x || fold) b[k] = fold || (v.fold !== undefined && x) ? { x, fold } : { x };
    }
    if (Object.keys(b).length) o.bend = b;
  }
  // another size: whole pixels wider / higher, the top leaning over, the base round; shut: 1 = eyes or a mouth closed to a line, 2 = not to be seen
  if (p?.size && typeof p.size === "object") {
    const s = {};
    for (const [k, v] of Object.entries(p.size)) if (PART_ID.test(k) && v && typeof v === "object") {
      const q = { w: Math.round(num(v.w, -MAX_PART, 4 * MAX_PART, 0)), h: Math.round(num(v.h, -MAX_PART, 4 * MAX_PART, 0)), lean: Math.round(num(v.lean, -MAX_PART, MAX_PART, 0)), round: Math.round(num(v.round, 0, MAX_PART, 0)), shut: v.shut ? (v.shut === 2 ? 2 : 1) : 0 };
      const e = Object.entries(q).filter(([, n]) => n);
      if (e.length) s[k] = Object.fromEntries(e);
    }
    if (Object.keys(s).length) o.size = s;
  }
  if (p?.weaponBehind) o.weaponBehind = true;
  // the weapon moved away from the hand (pixels) / mirrored on this frame; missing = as before
  if (p?.weaponAt && typeof p.weaponAt === "object") { const w = point(p.weaponAt, { x: 0, y: 0 }); if (w.x || w.y) o.weaponAt = w; }
  if (p?.weaponFlip === true) o.weaponFlip = true;
  if (p?.look && typeof p.look === "object") { const e = Object.entries(p.look).filter(([k, v]) => HAS_SIDE.test(k) && v === "side"); if (e.length) o.look = Object.fromEntries(e); }
  if (p?.lookOwn === true) o.lookOwn = true;
  // (made by a template of version 7 or later: its outline is closed where it moved, renderPose)
  if (p?.clean === true) o.clean = true;
  return o;
}

export function cleanAnims(src) {
  const out = {};
  if (!src || typeof src !== "object" || Array.isArray(src)) return out;
  for (const [k, a] of Object.entries(src).slice(0, 40)) {
    const id = cleanId(k);
    if (!id || !a || typeof a !== "object") continue;
    // (also when the script of a "mine:" isn't there any more: the frames that were saved go on)
    const template = TEMPLATES.has(a.template) || isMotionKey(a.template) ? a.template : null;
    out[id] = {
      template,
      fps: num(a.fps, 1, 60, 8),
      loop: a.loop === undefined || a.loop === null ? template === "walk" || template === "idle" : Boolean(a.loop),
      frames: Array.isArray(a.frames) ? a.frames.slice(0, 120).map(cleanPose) : []
    };
    // own: changed by hand (false = exactly what the template gave); v: the template version it comes from (rig.js TEMPLATE_VERSION)
    if (typeof a.own === "boolean") out[id].own = a.own;
    // … by another AI (edit_frames), not by him. The page doesn't send it back: once he has saved, they count as his
    if (a.own === true && a.ai === true) out[id].ai = true;
    if (Number.isInteger(a.v) && a.v > 0 && a.v < 1000) out[id].v = a.v;
    const { list } = cleanFx(a.fx, { count: out[id].frames.length });
    if (list.length) out[id].fx = list;
  }
  return out;
}

/** the effects of these actions on this skeleton → { anims, lost: [{ act, id, part }] }: what hung on a part that isn't there hangs on the body now */
function fitFx(anims, parts, kind) {
  const lost = [], out = {}, ids = parts.map(p => p.id);
  for (const [act, a] of Object.entries(anims)) {
    if (!a.fx) { out[act] = a; continue; }
    const r = cleanFx(a.fx, { count: a.frames?.length, parts: ids, hands: kind.hands });
    out[act] = { ...a, fx: r.list };
    lost.push(...r.lost.map(l => ({ act, ...l })));
  }
  return { anims: out, lost };
}

/** another kind of body: its actions start again from the templates, only the effects stay, at the same moment of the motion */
function fxForKind(old, next, kind) {
  const out = {};
  for (const [act, a] of Object.entries(old || {})) {
    if (!a.fx?.length) continue;
    const tpl = (isMotionKey(a.template) ? null : a.template) || TEMPLATE_OF[act] || null;   // (a script is for one kind of body)
    let t = null;
    try { t = tpl && kind.animationFor(next, tpl, {}); } catch (err) { console.error(err); }
    out[act] = t ? { template: tpl, fps: t.fps, loop: t.loop, frames: t.frames.map(cleanPose), own: false, v: kind.templateVersion, fx: moveFx(a.fx, { count: t.frames.length }, a.frames?.length || t.frames.length) }
      : { template: null, fps: a.fps, loop: a.loop, frames: [], fx: a.fx };
  }
  return out;
}

const LOST = (lost, names) => { const parts = [...new Set(lost.map(l => (l.part === "hand" ? "手" : names(l.part))))]; return `有 ${lost.length} 个特效原来挂在「${parts.join("、")}」上，现在没有了，先改挂在身上（没有手的挂在嘴或者头上），去看一眼位置对不对`; };

const weaponIdOf = v => (typeof v === "string" && ASSET_ID.test(v) ? v : null);

/** PUT body → rig.json (writes the part pictures that came with it, removes the ones of parts that are gone) */
function saveRigFromBody(ctx, dir, b, old) {
  const src = b.rig && typeof b.rig === "object" ? b.rig : null;
  if (!src && !old) throw fail(400, "还没有骨骼，要带上 rig");
  // (its kind only changes by cutting it again)
  const base = src || old, kind = kindOf(old || src), own = kind.id !== "human";
  if (!Array.isArray(base.parts) || !base.parts.length) throw fail(400, "骨骼里没有部件");
  // pictures first (a bad one stops everything before anything is written)
  const list = [], seen = new Set();
  for (const p of base.parts.slice(0, 40)) {
    const pid = String(p?.id || "");
    if (!PART_ID.test(pid)) throw fail(400, `部件的名字不对：${pid.slice(0, 40) || "（空）"}（只能用小写字母、数字、下划线）`);
    if (seen.has(pid)) throw fail(400, `部件 ${pid} 重复了`);
    seen.add(pid);
    const full = path.join(dir, partRel(pid));
    let png = null, size = null;
    if (src && p.png) { try { png = size = ctx.pngFromDataUrl(p.png); } catch { throw fail(400, `部件 ${pid} 的图读不出来（要是 PNG）`); } }
    else if (fs.existsSync(full)) size = pngSize(fs.readFileSync(full));
    if (!size) throw fail(400, `部件 ${pid} 没有图（新部件要带 png）`);
    const { w, h } = size;
    if (!(w > 0 && h > 0) || w > MAX_PART || h > MAX_PART) throw fail(400, `部件 ${pid} 的图是 ${w}×${h}，最大 ${MAX_PART}×${MAX_PART}`);
    // the second picture: side.png = a new one, without png = as it is (here), null = none any more, not given = whatever there is
    let side = null;
    const had = old?.parts?.find(q => q.id === pid)?.side, want = p.side === undefined ? had : p.side;
    if (want && typeof want === "object" && HAS_SIDE.test(pid)) {
      let pic = null, at = null;
      if (src && want.png) { try { pic = at = ctx.pngFromDataUrl(want.png); } catch { throw fail(400, `部件 ${pid} 朝前的图读不出来（要是 PNG）`); } }
      else if (fs.existsSync(path.join(dir, sideRel(pid)))) at = pngSize(fs.readFileSync(path.join(dir, sideRel(pid))));
      if (at && (!(at.w > 0 && at.h > 0) || at.w > MAX_PART || at.h > MAX_PART)) throw fail(400, `部件 ${pid} 朝前的图是 ${at.w}×${at.h}，最大 ${MAX_PART}×${MAX_PART}`);
      if (at) side = { w: at.w, h: at.h, pivot: point(want.pivot, had?.pivot || { x: at.w / 2, y: at.h / 2 }), ...(want.own ? { own: true } : {}), buf: pic?.buf || null };
    }
    list.push({ p, pid, png, w, h, side });
  }
  if (!list.some(({ p }) => !p.parent)) throw fail(400, `没有根部件（${own ? kind.info.get(kind.root).name : "躯干"}不能挂在别的部件上）`);
  fs.mkdirSync(path.join(dir, "char", "rig"), { recursive: true });
  const parts = list.map(({ p, pid, png, w, h, side: second }) => {
    if (png) fs.writeFileSync(path.join(dir, partRel(pid)), png.buf);
    const { buf, ...side } = second || {};
    if (buf) fs.writeFileSync(path.join(dir, sideRel(pid)), buf);
    const pivot = point(p.pivot, { x: w / 2, y: h / 2 });
    const parent = typeof p.parent === "string" && PART_ID.test(p.parent) && p.parent !== pid ? p.parent : null;
    return { id: pid, w, h, pivot, parent, at: point(p.at, parent ? { x: 0, y: 0 } : pivot), z: Number.isFinite(+p.z) ? +p.z : ((own ? kind.info.get(pid) : P.PART_SPEC[pid])?.z ?? 5), file: partRel(pid), ...(second ? { side: { ...side, file: sideRel(pid) } } : {}) };
  });
  const keep = new Set(partFiles(parts).map(f => path.basename(f)));
  for (const f of fs.readdirSync(path.join(dir, "char", "rig"))) if (/^part_[a-z0-9_]+\.png$/.test(f) && !keep.has(f)) fs.rmSync(path.join(dir, "char", "rig", f), { force: true });
  const g = base.grip;
  const grip = g && typeof g === "object" && PART_ID.test(g.part || "") && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { part: g.part, x: r3(+g.x), y: r3(+g.y) } : null;
  const { anims, lost } = fitFx(b.anims !== undefined ? cleanAnims(b.anims) : src && src.anims !== undefined ? cleanAnims(src.anims) : old?.anims || {}, parts, kind);
  const weapon = b.weapon !== undefined ? weaponIdOf(b.weapon) : src && src.weapon !== undefined ? weaponIdOf(src.weapon) : old?.weapon ?? null;
  // the weapon's size (every action); 1 is not written
  const size = cleanScale(b.weaponScale !== undefined ? b.weaponScale : src && src.weaponScale !== undefined ? src.weaponScale : old?.weaponScale ?? 1);
  const rig = {
    version: R.RIG_VERSION, view: "right", ...(own ? { body: kind.id } : {}),
    height: Math.round(num(base.height, 0, 4096, 0)), weaponZ: Number.isFinite(+base.weaponZ) ? +base.weaponZ : R.DEFAULT_WEAPON_Z,
    grip, parts, anims, weapon, ...(size !== 1 ? { weaponScale: size } : {}),
    sheet: old?.sheet || null, slice: old?.slice || null,
    updatedAt: new Date().toISOString()
  };
  if (!(rig.height > 0)) rig.height = R.restInfo(loadRigPictures(dir, rig)).height;
  writeJson(path.join(dir, RIG_JSON), rig);
  return { rig, lost };
}

// ─── AI parts sheet → rig ──────────────────────────────────────────────────────

/** cut a saved AI parts sheet (file in data/raw) → { res (parts.js rigFromSheet), report } */
function cutSheet(store, dir, rawName) {
  const rp = store.rawPath(rawName);
  if (!rp || !fs.existsSync(rp)) throw fail(400, `找不到 AI 原图 ${rawName}`);
  const buf = fs.readFileSync(rp);
  const stand = loadStand(dir);
  if (!stand) throw fail(400, NO_STAND);
  const res = now("sheetRig", buf, stand);
  const cut = res.cut || {};
  const pct = v => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  const report = {
    match: pct(res.match), same: pct(res.same), pass: res.pass || 1,
    parts: Object.keys(cut.parts || {}).length, missing: cut.missing || [],
    pixelSize: pct(cut.pixelSize), joints: res.joints || null,
    warnings: [...new Set([...(cut.warnings || []), ...(res.warnings || [])])]
  };
  if (!res.rig) report.warnings.unshift("AI 图里没认出能拼成骨骼的部件");
  return { res, report };
}

/**
 * A new rig (pixels in its parts) becomes the current one; the old one → rig.prev.json (+ its pictures in char/rig/prev/), anims and weapon kept
 * (unless it was another kind of body: they are for other parts; the effects on them stay). report: gets a warning when effects lost their part
 */
function replaceRig(dir, next, old, { sheet = null, slice = null, report = null } = {}) {
  const rdir = path.join(dir, "char", "rig"), kind = kindOf(next), other = Boolean(old) && kindOf(old) !== kind, sheetWas = other ? lastSheet(dir) : null;
  fs.mkdirSync(rdir, { recursive: true });
  // cutting the standing picture again (he corrects the labels, saves, corrects …) keeps the rig from before the first cut
  if (old && (other || !(slice && old.slice))) {
    const pdir = path.join(rdir, "prev");
    fs.rmSync(pdir, { recursive: true, force: true });
    fs.mkdirSync(pdir, { recursive: true });
    const parts = (old.parts || []).map(p => {
      const from = path.join(dir, partRel(p.id)), rel = `char/rig/prev/part_${p.id}.png`;
      if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, rel));
      if (!p.side) return { ...p, file: rel };
      const second = `char/rig/prev/part_${p.id}_side.png`;
      if (fs.existsSync(path.join(dir, sideRel(p.id)))) fs.copyFileSync(path.join(dir, sideRel(p.id)), path.join(dir, second));
      return { ...p, file: rel, side: { ...p.side, file: second } };
    });
    const prev = { ...old, parts };
    if (sheetWas) prev.sheet = sheetWas;   // (the way back to the AI sheet stays, however often he changes his mind)
    if (old.slice && fs.existsSync(path.join(dir, LABELS_PNG))) {
      fs.copyFileSync(path.join(dir, LABELS_PNG), path.join(pdir, "labels.png"));
      prev.slice = { ...old.slice, labels: "char/rig/prev/labels.png" };
    }
    writeJson(path.join(dir, PREV_JSON), prev);
  }
  // a forward foot he chose or drew himself stays, whatever is cut again
  const his = new Map();
  if (!other) for (const p of old?.parts || []) if (p.side?.own && HAS_SIDE.test(p.id)) { try { his.set(p.id, { ...p.side, buf: fs.readFileSync(path.join(dir, sideRel(p.id))) }); } catch { /* not there */ } }
  for (const f of fs.readdirSync(rdir)) if (/^(part_[a-z0-9_]+|labels)\.png$/.test(f)) fs.rmSync(path.join(rdir, f), { force: true });
  const parts = next.parts.map(({ rgba, side: made, ...p }) => {
    fs.writeFileSync(path.join(dir, partRel(p.id)), encodePng(p.w, p.h, rgba));
    const own = his.get(p.id), { rgba: pic, ...m } = made || {};
    if (own) fs.writeFileSync(path.join(dir, sideRel(p.id)), own.buf); else if (made) fs.writeFileSync(path.join(dir, sideRel(p.id)), encodePng(m.w, m.h, pic));
    // (on the ground, also when the ankle is somewhere else now)
    const side = own ? { w: own.w, h: own.h, pivot: { x: own.pivot.x, y: r3(own.h - (p.h - p.pivot.y)) }, own: true } : made ? m : null;
    return { ...p, file: partRel(p.id), ...(side ? { side: { ...side, file: sideRel(p.id) } } : {}) };
  });
  if (slice) {
    const px = new Uint8ClampedArray(slice.labels.length * 4);
    for (let i = 0; i < slice.labels.length; i++) { px[i * 4] = slice.labels[i]; px[i * 4 + 3] = 255; }
    fs.writeFileSync(path.join(dir, LABELS_PNG), encodePng(slice.w, slice.h, px));
  }
  const { anims, lost } = fitFx((other ? fxForKind(old.anims, next, kind) : old?.anims) || {}, parts, kind);
  if (lost.length) report?.warnings.push(LOST(lost, p => kindOf(old).info.get(p)?.name || p));
  const rig = {
    version: R.RIG_VERSION, view: "right", ...(kind.id === "human" ? {} : { body: kind.id }), height: next.height, weaponZ: next.weaponZ ?? R.DEFAULT_WEAPON_Z,
    grip: next.grip || null, parts,
    anims, weapon: other || !kind.hands ? null : old?.weapon ?? null, ...(!other && kind.hands && old?.weaponScale && cleanScale(old.weaponScale) !== 1 ? { weaponScale: cleanScale(old.weaponScale) } : {}),
    sheet, slice: slice && { joints: slice.joints, labels: LABELS_PNG, v: slice.v, own: slice.own, ...(slice.pics > 1 ? { pics: slice.pics } : {}) },
    updatedAt: new Date().toISOString()
  };
  writeJson(path.join(dir, RIG_JSON), rig);
  return rig;
}

function recut(ctx, id, dir, rawName, before = null) {
  const old = readRig(dir);
  const { res, report } = cutSheet(ctx.store, dir, rawName);
  if (!res.rig) return { status: 422, body: { ok: false, error: report.warnings[0], raw: rawName, report } };
  if (!(report.match >= MIN_MATCH)) {
    report.warnings.unshift(`AI 画的部件和站立图对不上（只有 ${Math.round((report.match || 0) * 100)}% 一样），没有用，${old ? "原来的骨骼没动" : "还没有骨骼"}`);
    return { status: 200, body: { rejected: true, report, raw: rawName } };
  }
  commit(); before?.();
  replaceRig(dir, res.rig, old, { sheet: { raw: rawName, report: { ...report, warnings: [...report.warnings] } }, report });
  return { status: 200, body: { report, raw: rawName } };
}

// ─── standing picture → rig ────────────────────────────────────────────────────

/** joints from the page: known names only, inside (or just around) the picture; null = no such limb; not given = guessed */
function cleanJoints(kind, src, stand) {
  const guess = now("joints", kind.id, stand);
  if (src === undefined || src === null) return guess;
  if (typeof src !== "object" || Array.isArray(src)) throw fail(400, "关节点的格式不对");
  const out = {};
  for (const { id, name } of kind.joints) {
    const j = src[id];
    if (j === undefined) { out[id] = guess[id]; continue; }
    if (j === null) { out[id] = null; continue; }
    if (![j.x, j.y].every(v => typeof v === "number" && Number.isFinite(v))) throw fail(400, `「${name}」的关节点不对`);
    out[id] = { x: r3(num(j.x, -stand.w, 2 * stand.w, 0)), y: r3(num(j.y, -stand.h, 2 * stand.h, 0)) };
  }
  return out;
}

function labelsFrom(kind, src, stand) {
  if (src === undefined || src === null) return null;
  const n = stand.w * stand.h;
  const a = typeof src === "string" ? new Uint8Array(Buffer.from(src, "base64")) : Array.isArray(src) ? src : null;
  if (!a) throw fail(400, "部件划分的格式不对");
  if (a.length !== n) throw fail(400, `部件划分是 ${a.length} 个像素，站立图是 ${stand.w}×${stand.h} = ${n} 个（站立图换过的话，刷新页面再来）`);
  for (const v of a) if (!Number.isInteger(v) || v < 0 || v > kind.parts.length) throw fail(400, "部件划分里有不认识的部件编号");
  return a;
}

/** the kind of body to cut it as: the one asked for, else the rig's, else the one the picture looks like */
function kindFor(dir, b) {
  if (b.body !== undefined && b.body !== null) { if (!isKind(b.body)) throw fail(400, `不认识这种体型：${String(b.body).slice(0, 40)}`); return kindOf(b); }
  const old = readRig(dir), stand = old ? null : loadStand(dir);
  return kindOf(old || (stand ? { body: now("whatKind", stand).id } : null));
}

/** before(): right before something is written (it reads and works everything out first: for calmly). dry: only work it out */
function sliceStand(ctx, id, dir, b, kind, before = null, dry = false, stand = loadStand(dir)) {
  if (!stand) throw fail(400, NO_STAND);
  if (Math.max(stand.w, stand.h) > MAX_PART) throw fail(400, `站立图是 ${stand.w}×${stand.h}，最大 ${MAX_PART}×${MAX_PART}`);
  const joints = cleanJoints(kind, b.joints, stand), given = labelsFrom(kind, b.labels, stand);
  // a cut saved before the kind had that part (people's feet): it comes without the joint and without a pixel of the part, and stays like that
  if (given && b.joints) for (const { id: j, part } of kind.joints) if (part && b.joints[j] === undefined && !given.includes(kind.label[part])) joints[j] = null;
  const labels = given ? now("cleanLabels", kind.id, stand, given, joints) : now("labels", kind.id, stand, joints);
  // how its part pictures are made: what is asked for; a cut he has, painted or not, keeps its way (the better pictures are offered on the page); a new one: the newest
  const was = readRig(dir), pics = [1, kind.pics].includes(b.pics) ? b.pics : given && kindOf(was) === kind && was?.slice ? was.slice.pics || 1 : kind.pics;
  const { rig, report } = now("cutRig", kind.id, stand, labels, joints, { pics });
  if (!rig) throw fail(422, report.warnings[0] || "站立图切不开");
  if (!given && kind.note()) report.warnings.unshift(kind.note());
  // which automatic cut it is, and is there anything of his in it (own: pixels painted, joints moved)? A cut that only comes back
  // as it was keeps what is known about it
  const old = readRig(dir), had = kindOf(old) === kind ? loadSlice(dir, old, stand) : null, found = now("joints", kind.id, stand), same = a => a.every((v, i) => v === labels[i]);
  const at = J => kind.joints.every(({ id: k }) => (!J?.[k] && !joints[k]) || (J?.[k] && joints[k] && Math.hypot(J[k].x - joints[k].x, J[k].y - joints[k].y) < 0.01));
  const kept = given && had && same(had.labels) && at(had.joints) ? { v: had.v, ...(had.own === null ? {} : { own: had.own }) } : { v: kind.cutVersion(), own: !at(found) || (Boolean(given) && !same(now("labels", kind.id, stand, found))) };
  now("cleanLabels", kind.id, stand, labels, joints);   // (for the answer)
  if (dry) return { stand, joints, labels: now("cleanLabels", kind.id, stand, labels, joints) };
  commit(); before?.();
  replaceRig(dir, rig, old, { slice: { joints, labels, w: stand.w, h: stand.h, ...kept, pics }, report });
  return { report };
}

/** AI parts sheets are drawn after a person */
function onlyPeople(dir) {
  const kind = kindOf(readRig(dir));
  if (kind.id !== "human") throw fail(400, `现在的体型是「${kind.name}」，AI 部件图只有人能用（要用就先把体型改成「人」，存一下）`);
}

// ─── bake into the character work ──────────────────────────────────────────────

/**
 * A skeleton saved before there were forward feet: made here from what it has, like the page does (shared/feet.js). Not written: reading changes no file, so an open page
 * never finds it changed. The page's next save writes them
 */
function forwardFeet(dir, rigJson, rig, kind) {
  if (kind.id !== "human") return rig;
  try {
    if (!missing(rig).length) return rig;
    const stand = rigJson.slice ? loadStand(dir) : null, s = stand && loadSlice(dir, rigJson, stand);
    return withSides(rig, s ? now("cutRig", kind.id, stand, s.labels, s.joints, { pics: s.pics }).rig : null);
  } catch (err) { cold(err); console.error(err); return rig; }
}

/** what baking starts from: the skeleton with its pictures and the weapon in its hand */
function readyToBake(ctx, dir, b = {}) {
  const { store } = ctx;
  const rigJson = readRig(dir);
  if (!rigJson) throw fail(400, loadStand(dir) ? "还没有骨骼，先把站立图切成部件" : NO_STAND);
  const kind = kindOf(rigJson), rig = forwardFeet(dir, rigJson, loadRigPictures(dir, rigJson), kind);
  if (!rig.parts.length) throw fail(400, "骨骼的部件图都不见了");
  // the weapon: only for clean angles (snap) and for the templates' shapes (never below the feet line)
  const wid = !kind.hands ? null : b.weapon !== undefined ? weaponIdOf(b.weapon) : rigJson.weapon;
  let weapon = null;
  if (wid) {
    const a = store.readAsset(wid);
    if (a) weapon = weaponOf(store, a, true);
    // the one saved in the rig may have been deleted from the library since: bake as without a weapon
    else if (b.weapon !== undefined) throw fail(400, "找不到这把武器");
  }
  // (with a weapon of the library the one drawn in that hand is put away, as on the page)
  return { rigJson, rig: withWeapon(rig, weapon), kind, weapon, aim: weapon ? weapon.aim : -45 };
}

/** a figure as it can be sent to a worker (heavy-jobs.mjs) */
export const pure = ({ rig, weapon, aim }) => ({ rig, weapon, aim });

/** what a character can do, as the pages show it: [{ id, name, template }] */
export const actionsFor = (ctx, id) => actionsOf(ctx.store, ctx.store.readAsset(id), { actions: aboutOf(path.join(ctx.store.assetDir(id), "char", "work.json"), "actions", t => { try { return JSON.parse(t).actions || null; } catch { return null; } }) });
/** the poses of one of its actions as they are baked: { poses, fps, loop }, poses null = none yet. ready: figureOf */
export const posesFor = (ctx, ready, act) => posesOf(ctx, ready, act);

/** did he change the frames of this action himself? (files from before that was written down: when they aren't what the template gives) */
export function editedByHand(ready, act) {
  const an = ready.rigJson.anims?.[act];
  if (!an?.frames?.length || an.own === false) return false;
  if (an.own === true) return an.ai !== true;
  try { const t = TEMPLATES.has(an.template) && now("poses", ready.kind.id, ready.rig, an.template, ready.weapon); return !t || JSON.stringify(t.frames.map(cleanPose)) !== JSON.stringify(an.frames.map(cleanPose)); } catch (err) { cold(err); return true; }
}

/**
 * One action of the saved skeleton, changed by somebody else than the page (MCP). change(the action as it is | null) → the new one, null = none. Everything
 * else in the file stays. base as in sameAsSeen → { rev, lost }
 */
export function changeAction(ctx, id, act, change, { base } = {}) {
  const dir = ctx.store.assetDir(id), old = readRig(dir);
  if (!old) throw fail(400, loadStand(dir) ? "还没有骨骼，先在「骨骼与特效」里把站立图切成部件" : NO_STAND);
  sameAsSeen(id, dir, base);
  const next = change(old.anims?.[act] || null), { [act]: _, ...rest } = old.anims || {}, { anims, lost } = fitFx(next ? cleanAnims({ [act]: next }) : {}, old.parts || [], kindOf(old));
  // (in its old place in the file)
  const all = old.anims?.[act] && anims[act] ? Object.fromEntries(Object.entries(old.anims).map(([k, v]) => [k, k === act ? anims[act] : v])) : { ...rest, ...anims };
  writeJson(path.join(dir, RIG_JSON), { ...old, anims: all, updatedAt: new Date().toISOString() });
  return { rev: revOf(dir), lost };
}

/** a character as it is saved, for motion-routes.mjs: { rig (with pictures), kind, weapon } */
export async function figureOf(ctx, id) {
  const dir = ctx.store.assetDir(id), r = readRig(dir);
  if (r?.slice) await kindOf(r).ready();
  return calmly(() => readyToBake(ctx, dir));
}
/** the poses of these actions are known now: posesFor and editedByHand give them at once */
export const posesAhead = (ctx, ready, acts) => calmly(() => each(acts, act => { try { editedByHand(ready, act); return posesOf(ctx, ready, act); } catch (err) { cold(err); return null; } }));

/** the poses of an action: his own, else the template's → { poses, fps, loop }, poses null = nothing to show */
function posesOf(ctx, { rigJson, rig, kind, weapon }, act) {
  const an = rigJson.anims?.[act], tpl = an?.template || TEMPLATE_OF[act];
  let poses = an?.frames?.length ? an.frames : null, fps = an?.fps, loop = an?.loop;
  // a script from the library: an action nobody changed by hand is made from it again. Without the script (deleted), or when it fails here: as it was saved
  const script = isMotionKey(tpl) && (!poses || an.own === false) ? readMotion(ctx.DATA_DIR, tpl, kind.id) : null;
  if (script) {
    try { const t = now("motion", rig, script, weapon, an?.v); if (t.frames.length) { poses = t.frames; fps ??= t.fps; loop ??= t.loop; } } catch (err) { cold(err); console.error(err); if (!poses) throw fail(422, `动作「${script.name}」在这个人物上出错了，换一个动作，或者先给它摆好姿势`); }
  }
  // an action nobody changed by hand follows its template, as on the page: it may have been saved by an older version, or with another weapon (when it has the same frames)
  if (poses && an.own === false && TEMPLATES.has(tpl) && kind.id === "human" && (rig.parts.some(p => p.side) || rigJson.parts.some(p => isThing(p.id)))) {
    try { const t = now("poses", kind.id, rig, tpl, weapon); if (t.frames.length === poses.length) poses = t.frames; } catch (err) { cold(err); console.error(err); }
  }
  if (!poses && tpl && TEMPLATES.has(tpl)) {
    let t;
    try { t = now("poses", kind.id, rig, tpl, weapon); } catch (err) { cold(err); console.error(err); throw fail(422, `「${act}」的动作模板在这个人物上出错了，先在骨骼页里给它摆好姿势，存了再烘`); }
    poses = t.frames; fps ??= t.fps; loop ??= t.loop;
  }
  return { poses: poses?.length ? poses : null, fps: num(fps, 1, 60, 8), loop: loop !== false };
}

const bake = (ctx, id, dir, b) => during(id, "正在烘动画", () => bakeNow(ctx, id, dir, b));
/**
 * mine: for ready.mjs. Actions with a drawn cell are left alone (kept), cells that are the same already aren't written, one action that can't be baked doesn't stop the others.
 * dry: only say what would be written. over(work): also drawn ones; called once, right before anything is written, it throws = nothing has happened
 */
async function bakeNow(ctx, id, dir, b) {
  const workFile = path.join(dir, "char", "work.json"), word = v => JSON.stringify(v);
  for (;;) {
    // the effects on them: as they are in the VFX workbench now, or the copies from last time. (The only thing that has to be waited for)
    const { fired } = wanted(ctx, id, dir, b, readRig(dir));
    const effects = fired.length ? await clipsFor(ctx, dir, fired.map(f => f.effect), b.dry ? [] : fired.filter(f => f.sound !== false).map(f => f.effect), { save: !b.dry }) : null;
    // (everything else is read only now: nothing waits between here and writing it back)
    const r = await calmly(() => { const ready = readyToBake(ctx, dir, b), want = wanted(ctx, id, dir, b, ready.rigJson); return word(want.fired) === word(fired) ? bakeAll(ctx, id, dir, b, ready, want, effects, workFile) : null; });
    if (r) return r;   // (else he has put other effects on them meanwhile)
  }
}
function wanted(ctx, id, dir, b, rigJson) {
  const anims = rigJson?.anims || {};
  let actions = Array.isArray(b.actions) && b.actions.length ? b.actions.map(cleanId).filter(Boolean) : Object.keys(anims);
  // nothing animated yet: the character's actions that have a template
  if (!actions.length) actions = actionsOf(ctx.store, ctx.store.readAsset(id), readJson(path.join(dir, "char", "work.json"), {})).map(a => a.id).filter(a => TEMPLATE_OF[a]);
  actions = [...new Set(actions)];
  return { anims, actions, fired: actions.flatMap(a => anims[a]?.fx || []) };
}
/** the whole work but the waiting: for calmly, nothing is written before all strips are known */
function bakeAll(ctx, id, dir, b, ready, { anims, actions, fired }, effects, workFile) {
  const { store } = ctx, { rig, kind, aim } = ready, fxOf = act => anims[act]?.fx || [], work = readJson(workFile, {});
  work.cells = work.cells && typeof work.cells === "object" ? work.cells : {};
  const whoseIs = act => (b.mine && !b.over ? ["right", "left"].map(d => drawnWhy(dir, work.cells[`${act}|${d}`])).find(Boolean) : null);
  each(actions, act => { try { const g = posesOf(ctx, ready, act); if (g.poses && !whoseIs(act)) now("strips", rig, g.poses, aim, Boolean(kind.hands)); } catch (err) { cold(err); } });
  const cells = [], skipped = [], files = [], gone = [], notes = [], kept = [];
  for (const act of actions) {
    const whose = whoseIs(act);
    let got, baked;
    try {
      got = posesOf(ctx, ready, act);
      if (!got.poses) { skipped.push(act); continue; }
      if (whose) { kept.push({ action: act, why: whose }); continue; }
      baked = now("strips", rig, got.poses, aim, Boolean(kind.hands));
      if (!baked) throw fail(400, `「${act}」的画面太大了：有的帧把人物挪得太远，或者帧太多`);
    } catch (err) { if (!b.mine || err.cold) throw err; if (!err.status) console.error(err); kept.push({ action: act, why: err.status ? err.message : "烘的时候出错了", failed: true }); continue; }
    const { poses, fps, loop } = got;
    const { count, hands, cv, shift } = baked;
    const fx = effects ? bakeFx(rig, { fps, loop, frames: poses }, fxOf(act), effects.clips, { snap: true, aim, shift }) : [];
    for (const e of fx) if (e.late) notes.push(`「${act}」的特效「${e.name}」要提前开始才能在第 ${e.frame + 1} 帧打中，动作前面不够长，会晚 ${e.late} 帧`);
    for (const d of ["right", "left"]) {
      const rel = `char/cell_${act}_${d}.png`, back = `char/cell_${act}_${d}_back.png`, front = `char/cell_${act}_${d}_front.png`, was = work.cells[`${act}|${d}`], pics = [];
      for (const [file, layer] of kind.hands ? [[rel, "all"], [back, "back"], [front, "front"]] : [[rel, "all"]]) {
        pics.push([file, Buffer.from(baked.pics[d][layer])]);
      }
      const cell = {
        rawFile: null, rows: 1, mirrored: d === "left", warnings: [], status: "done", error: "", prompt: "",
        frameW: cv.w, frameH: cv.h, count, cx: cv.cx, base: cv.base,
        file: rel, mode: "rig", ...(kind.hands ? { layers: { back, front } } : { noHands: true }),
        fps, loop,
        ...(hands && kind.hands ? { hands: d === "left" ? hands.map(mirrorHand) : hands, handsV: HANDS_V } : {}),
        ...(fx.length ? { fx: d === "left" ? fx.map(mirrorFx) : fx } : {})
      };
      if (b.mine) {
        if (sameCell(dir, was, cell, pics)) continue;
        // (what he wrote for an AI to draw here stays, if he wants that again)
        if (was?.prompt) cell.prompt = was.prompt;
        if (was?.stepNote) cell.stepNote = was.stepNote;
      }
      files.push(...pics);
      if (!kind.hands) gone.push(back, front);
      work.cells[`${act}|${d}`] = cell;
      cells.push(`${act}|${d}`);
    }
  }
  if (b.ahead) return { files, cells: work.cells };   // (what would be on the disk then: intoAsset works with it already)
  if (cells.length && !b.dry) {
    // everything worked: only now the files change
    commit();
    b.over?.(readJson(workFile, {}));
    fs.mkdirSync(path.join(dir, "char"), { recursive: true });
    for (const [file, buf] of files) fs.writeFileSync(path.join(dir, file), buf);
    for (const file of gone) fs.rmSync(path.join(dir, file), { force: true });   // (layers from when it was a person)
    work.updatedAt = new Date().toISOString();
    writeJson(workFile, work);
    // (copies that nothing uses any more: not the skeleton, not a baked cell, not a saved animation)
    if (fs.existsSync(path.join(dir, "char", "fx"))) dropCopies(dir, [...Object.values(anims), ...Object.values(work.cells), ...(store.readAsset(id).animations || [])].flatMap(a => a?.fx || []).map(f => f.effect));
  }
  if (effects?.missing.size) notes.unshift(`${effects.off ? "特效工作台没开" : "有的特效找不到了"}，这些特效的画面拿不到：${[...new Set(fired.filter(f => effects.missing.has(f.effect)).map(f => f.name || f.effect.replace(/^.*[:/]|\.vfx\.json$/g, "")))].join("、")}`);
  return { ok: true, cells, skipped, ...(b.mine ? { kept } : {}), ...(notes.length ? { warnings: notes } : {}) };
}

/** is this cell what the skeleton gives now: its pictures with both layers, the hands, the effects, the speed */
function sameCell(dir, was, cell, pics) {
  if (was?.mode !== "rig" || Boolean(was.noHands) !== Boolean(cell.noHands) || ["file", "frameW", "frameH", "count", "cx", "base", "fps", "loop"].some(k => was[k] !== cell[k])) return false;
  const str = v => JSON.stringify(v ?? null), hands = l => str(l?.map(h => [round2(h.dx), round2(h.dy), normAngle(h.angle), Boolean(h.flip), Boolean(h.behind), ...(cleanScale(h.scale ?? 1) !== 1 ? [cleanScale(h.scale)] : [])]));
  if (hands(was.hands) !== hands(cell.hands) || str(was.fx?.length ? was.fx : null) !== str(cell.fx) || (cell.layers && str(was.layers) !== str(cell.layers))) return false;
  return pics.every(([f, buf]) => { try { return fs.readFileSync(path.join(dir, f)).equals(buf); } catch { return false; } });
}
/** for ready.mjs */
export async function bakeMine(ctx, id, actions, o = {}) { const dir = ctx.store.assetDir(id), r = readRig(dir); if (r?.slice) await kindOf(r).ready(); return bake(ctx, id, dir, { ...o, actions, mine: true }); }
/** a skeleton that lies in another folder (rig-before.mjs), in the form of figureOf */
export async function figureAt(ctx, dir) { const r = readRig(dir); if (r?.slice) await kindOf(r).ready(); return calmly(() => readyToBake(ctx, dir)); }

/** for MCP: bake these actions (the same as POST …/bake) */
export const bakeActions = (ctx, id, actions) => bake(ctx, id, ctx.store.assetDir(id), { actions });
/** everything worked out before anything is kept for undo or written → { files: [[name, PNG]], cells } as they will be */
export const bakeAhead = (ctx, id, actions) => bakeNow(ctx, id, ctx.store.assetDir(id), { actions, dry: true, ahead: true });

/** the baked cell of an action: "none", "drawn" (made otherwise, by AI or by hand), "old" (the skeleton gives something else now) or "good" */
export async function bakedState(ctx, id, ready, act) {
  const dir = ctx.store.assetDir(id), cell = readJson(path.join(dir, "char", "work.json"), {}).cells?.[`${act}|right`];
  if (!cell?.file || !fs.existsSync(path.join(dir, cell.file))) return "none";
  if (cell.mode !== "rig") return "drawn";
  await posesAhead(ctx, ready, [act]);
  const { poses, fps, loop } = posesOf(ctx, ready, act), { rig, aim, rigJson, kind } = ready;
  if (!poses || cell.count !== poses.length || cell.fps !== fps || (cell.loop !== false) !== loop) return "old";
  const b = await ask("strips", rig, poses, aim, Boolean(kind.hands));
  if (!b) return "old";
  const list = rigJson.anims?.[act]?.fx || [], { shift } = b;
  let had = null;
  try { had = fs.readFileSync(path.join(dir, cell.file)); } catch { /* gone meanwhile */ }
  if (!had || !Buffer.from(b.pics.right.all).equals(had)) return "old";
  const clips = list.length ? (await clipsFor(ctx, dir, list.map(f => f.effect), [], { save: false })).clips : null, fx = clips ? bakeFx(rig, { fps, loop, frames: poses }, list, clips, { snap: true, aim, shift }) : [];
  return JSON.stringify(fx) === JSON.stringify(cell.fx || []) && (!b.hands || JSON.stringify(b.hands) === JSON.stringify(cell.hands)) ? "good" : "old";
}

/** GET /api/fx/stage: one saved action the way it is baked, with its weapon, for the preview of the VFX workbench */
export async function stageOf(ctx, id, actId) {
  const { store } = ctx, dir = store.assetDir(id), act = cleanId(actId), asset = store.readAsset(id);
  { const r = readRig(dir); if (r?.slice) await kindOf(r).ready(); }
  const ready = await calmly(() => readyToBake(ctx, dir)), { rig, rigJson, aim } = ready, { poses, fps, loop } = await calmly(() => posesOf(ctx, ready, act));
  if (!poses) throw fail(404, "这个动作还没有画面");
  const cv = await ask("poseStrip", pure(ready), poses);
  const list = rigJson.anims?.[act]?.fx || [], effects = list.length ? await clipsFor(ctx, dir, list.map(f => f.effect), [], { save: false }) : null;
  return {
    ok: true, id, name: asset.name, act, actionName: actionsOf(store, asset, readJson(path.join(dir, "char", "work.json"), {})).find(a => a.id === act)?.name || act,
    fps, loop, count: poses.length, w: cv.w, h: cv.h, cx: cv.cx, base: cv.base, height: R.restInfo(rig).height, strip: `data:image/png;base64,${Buffer.from(cv.png).toString("base64")}`,
    fx: effects ? bakeFx(rig, { fps, loop, frames: poses }, list, effects.clips, { snap: true, aim }) : []
  };
}

/**
 * Cutting for somebody else than the page (mcp-make.mjs): what POST /slice does, and what is there now → { stand, kind, joints, labels, own, anims } (joints … null without a cut)
 * b: { body?, joints?, labels?, base? }
 */
export async function cutState(ctx, id) {
  const dir = ctx.store.assetDir(id), stand = loadStand(dir), rig = readRig(dir);
  if (!stand) throw fail(400, NO_STAND);
  const guess = rig ? null : await ask("whatKind", stand), kind = kindOf(rig || { body: guess.id });
  await kind.ready();
  const cut = await calmly(() => loadSlice(dir, rig, stand));
  return { dir, stand, kind, rig, guess, joints: cut?.joints || null, labels: cut?.labels || null, own: cut?.own ?? null, pics: cut?.pics || 1 };
}
/** the AI's parts sheet, for somebody else than the page: what to order (one paid picture), and cutting the picture that came */
export function partsOrder(ctx, id) {
  const dir = ctx.store.assetDir(id), stand = loadStand(dir);
  if (!stand) throw fail(400, NO_STAND);
  onlyPeople(dir);
  const ref = P.refPicture(stand);
  return { prompt: P.partsPrompt({ view: C.DIRECTIONS.right.prompt, height: stand.by + 1, bg: C.BACKGROUNDS.transparent, joints: lastSheet(dir)?.report?.joints || null }), size: P.PARTS_SIZE, ref: dataUrl(ref.rgba, ref.w, ref.h) };
}
export async function cutParts(ctx, id, raw, { base } = {}) { const dir = ctx.store.assetDir(id), r = await calmly(() => { onlyPeople(dir); sameAsSeen(id, dir, base); return recut(ctx, id, dir, raw); }); if (r.status !== 200) throw fail(r.status, r.body.error || "部件图切不开"); return { rejected: Boolean(r.body.rejected), report: r.body.report, rev: revOf(dir) }; }

export const partsAhead = (ctx, id, raw) => calmly(() => cutSheet(ctx.store, ctx.store.assetDir(id), raw));

/** which part is in front: { part: number } (higher = nearer). Nothing else changes */
export function orderParts(ctx, id, z, { base } = {}) {
  const dir = ctx.store.assetDir(id), rig = readRig(dir);
  if (!rig) throw fail(400, "还没有骨骼");
  sameAsSeen(id, dir, base);
  writeJson(path.join(dir, RIG_JSON), { ...rig, parts: rig.parts.map(p => (Number.isFinite(z[p.id]) ? { ...p, z: r3(num(z[p.id], -100, 100, p.z)) } : p)), updatedAt: new Date().toISOString() });
  return revOf(dir);
}
/** the forward feet, for somebody else than the page: { foot_front: { rgba, w, h, pivot, own } | null }. null = his own one away, what the program makes of the standing picture is back. → rev */
export const setSides = (ctx, id, sides, o) => during(id, "正在换朝前的脚", () => setSidesNow(ctx, id, sides, o));
async function setSidesNow(ctx, id, sides, { base } = {}) {
  const dir = ctx.store.assetDir(id);
  let rig = readRig(dir), made = null;
  if (!rig) throw fail(400, "还没有骨骼");
  if (rig.slice && Object.entries(sides).some(([k, v]) => v === null && HAS_SIDE.test(k))) { const now = await cutState(ctx, id); if (now.labels) made = (await ask("cutRig", now.kind.id, now.stand, now.labels, now.joints, { pics: now.pics })).rig; rig = readRig(dir); if (!rig) throw fail(400, "还没有骨骼"); }
  sameAsSeen(id, dir, base);
  const parts = rig.parts.map(p => {
    if (!HAS_SIDE.test(p.id) || sides[p.id] === undefined) return p;
    const s = sides[p.id] || made?.parts.find(q => q.id === p.id)?.side, { side: _, ...q } = p, file = path.join(dir, sideRel(p.id));
    if (!s) { fs.rmSync(file, { force: true }); return q; }
    if (!(s.w > 0 && s.h > 0 && s.w <= MAX_PART && s.h <= MAX_PART) || s.rgba?.length !== s.w * s.h * 4) throw fail(400, `${p.id} 朝前的图不对`);
    fs.writeFileSync(file, encodePng(s.w, s.h, s.rgba));
    return { ...q, side: { w: s.w, h: s.h, pivot: point(s.pivot, { x: s.w / 2, y: s.h / 2 }), ...(s.own ? { own: true } : {}), file: sideRel(p.id) } };
  });
  writeJson(path.join(dir, RIG_JSON), { ...rig, parts, updatedAt: new Date().toISOString() });
  return revOf(dir);
}
export async function cutStand(ctx, id, b) {
  const dir = ctx.store.assetDir(id), kind = await calmly(() => kindFor(dir, b));
  await kind.ready();
  const { report } = await calmly(() => { sameAsSeen(id, dir, b.base); return sliceStand(ctx, id, dir, b, kind); }), now = await cutState(ctx, id);
  return { ...now, report, rev: revOf(dir), problems: await ask("cutProblems", kind.id, now.stand, now.labels, now.joints) };
}
/** cutStand with the same b will be quick: before anything is kept for undo */
export async function cutAhead(ctx, id, b, stand = undefined) { const dir = ctx.store.assetDir(id), kind = await calmly(() => kindFor(dir, b)); await kind.ready(); const c = await calmly(() => sliceStand(ctx, id, dir, b, kind, null, true, stand)); await ask("cutProblems", kind.id, c.stand, c.labels, c.joints); }

// ─── routes ────────────────────────────────────────────────────────────────────

export async function handleRigApi(req, res, url, ctx) {
  const { store, sendJson, readJsonBody } = ctx;
  const m = /^\/api\/rig\/([a-z0-9_-]+)(?:\/(slice|sheet|recut|bake))?$/i.exec(url.pathname);
  if (!m) return false;
  const [, id, sub] = m;
  const method = req.method || "GET";
  const asset = store.readAsset(id);
  if (!asset) { sendJson(res, 404, { ok: false, error: "找不到这个素材" }); return true; }
  const dir = store.assetDir(id);
  { const rig = readRig(dir); if (rig?.slice) await kindOf(rig).ready(); }   // (a net is only loaded when there is a cut to make or to show)

  if (!sub && method === "GET") { sendJson(res, 200, await calmly(() => rigView(ctx, id))); return true; }

  const client = String(req.headers["x-pp-client"] || "").slice(0, 40) || null;
  let kept = null;   // (the skeleton as it was before he began, rig-before.mjs)
  const saved = () => { kept?.(); return tell(); }, keep = () => { kept = keepBefore(ctx, id, client); }, tell = () => noteChange({ by: "page", client, id, name: asset.name, what: "rig", rev: revOf(dir) });

  if (!sub && method === "PUT") {
    const b = (await readJsonBody(req)) || {};
    sameAsSeen(id, dir, b.base);
    keep();
    const { lost } = saveRigFromBody(ctx, dir, b, readRig(dir));
    saved();
    sendJson(res, 200, { ...await calmly(() => rigView(ctx, id)), ...(lost.length ? { fxLost: lost } : {}) });
    return true;
  }

  if (sub === "slice" && method === "POST") {
    const b = (await readJsonBody(req)) || {}, kind = await calmly(() => kindFor(dir, b));
    await kind.ready();
    const r = await during(id, "正在切部件", () => calmly(() => { sameAsSeen(id, dir, b.base); const x = sliceStand(ctx, id, dir, b, kind, keep); saved(); return x; }));
    sendJson(res, 200, { ...await calmly(() => rigView(ctx, id)), ...r });
    return true;
  }

  if (sub === "recut" && method === "POST") {
    const b = (await readJsonBody(req)) || {};
    if (!loadStand(dir)) throw fail(400, NO_STAND);
    onlyPeople(dir);
    sameAsSeen(id, dir, b.base);
    let raw = typeof b.raw === "string" && b.raw ? b.raw : lastSheet(dir)?.raw;
    if (b.png) {
      const png = ctx.pngFromDataUrl(b.png);
      if (Math.min(png.w, png.h) < 64 || Math.max(png.w, png.h) > MAX_SHEET) throw fail(400, `部件图是 ${png.w}×${png.h}，要在 64 到 ${MAX_SHEET} 像素之间`);
      raw = store.saveRaw(png.buf, "png");
    }
    if (!raw) throw fail(400, "没有 AI 部件图可切（先生成一张）");
    raw = await readableRaw(ctx, raw);
    const r = await calmly(() => { onlyPeople(dir); sameAsSeen(id, dir, b.base); return recut(ctx, id, dir, raw, keep); });
    if (r.status === 200 && !r.body.rejected) saved();
    sendJson(res, r.status, { ...(r.status === 200 ? await calmly(() => rigView(ctx, id)) : {}), ...r.body });
    return true;
  }

  if (sub === "sheet" && method === "POST") {
    const b = (await readJsonBody(req)) || {};
    const stand = loadStand(dir);
    if (!stand) throw fail(400, NO_STAND);
    onlyPeople(dir);
    const service = store.readServices().find(s => s.id === b.serviceId);
    if (!service) throw fail(400, "先在「设置」里加一个 AI 服务");
    sameAsSeen(id, dir, b.base);
    const model = b.model || service.models?.[0];
    const { prompt, ref } = partsOrder(ctx, id);
    const ac = new AbortController();
    res.on("close", () => { if (!res.writableEnded) ac.abort(); });
    const t0 = Date.now();
    const r = await generateImages({
      service, model, prompt, n: 1, size: P.PARTS_SIZE,
      refImages: [ref],
      extra: { background: "transparent", output_format: "png" }, signal: ac.signal
    });
    const img = r.images?.[0];
    if (!img) throw fail(502, `AI 没给图${r.errors?.length ? "：" + r.errors.join("；") : ""}`);
    // (a WebP: its PNG is cut, the original stays)
    const raw = await readableRaw(ctx, store.saveRaw(img.buf, img.ext));
    // (the picture is paid for: when somebody else was faster it can still be cut, with recut and its name)
    const out = await calmly(() => { try { sameAsSeen(id, dir, b.base); } catch (err) { err.more = { ...err.more, raw }; throw err; } return recut(ctx, id, dir, raw, keep); });
    if (out.status === 200 && !out.body.rejected) saved();
    sendJson(res, out.status, { ...(out.status === 200 ? await calmly(() => rigView(ctx, id)) : {}), ...out.body, ms: Date.now() - t0, ...(r.note ? { note: r.note } : {}) });
    return true;
  }

  if (sub === "bake" && method === "POST") {
    const b = (await readJsonBody(req)) || {};
    sendJson(res, 200, await bake(ctx, id, dir, b));
    return true;
  }

  sendJson(res, 405, { ok: false, error: `不支持 ${method}` });
  return true;
}
