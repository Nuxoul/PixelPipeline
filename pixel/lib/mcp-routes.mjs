/**
 * What the MCP server (mcp/server.mjs, so: some other AI) may do with the pixel workbench. Contract: docs/MCP-接口约定.md. The MCP server never opens a file of his
 * itself, it only asks here, and here is only what it may have: no keys.
 *   GET  /api/mcp/characters                      { items }
 *   GET  /api/mcp/character?who=                  one, with its actions and effects
 *   GET  /api/mcp/guide?who=&kind=&text=          facts of the figure, examples, parts: what the motion guide is filled with
 *   GET  /api/mcp/motions?body=                   the library, and the workbench's own four motions (keys walk, idle, swing, death)
 *   POST /api/mcp/picture   { who, action | motion, effects? }        → { png, … }   motion: a script or a key. Nothing is saved
 *   POST /api/mcp/motion    { motion }            → { key, … }        a new script of his
 *   POST /api/mcp/action    { who, action, motion: key, replace_edited?, base? } → another motion for an action
 *   POST /api/mcp/effects   { who, action, effects?: [{ id? (there = change that one), effect, frame (from 1), …}], remove?: [ids], base? } → with a picture
 *   POST /api/mcp/bake      { who, actions?, replace_drawn? }         → bakes actions and puts them into the asset, which is what an export reads
 *   POST /api/mcp/export    { who, engine }                           → { folder, … }, bakes what is stale first
 *   POST /api/mcp/undo      { undo? | who? }      → takes back one change made here: that one, or the last one
 * who: the id or the name of a character. Everything that changes something is written down in data/mcp/undo first, and told to the pages (changes.mjs).
 *
 * Undo: every change knows its files as they were and what they were like right after it. It is only taken back where nobody changed them since; a skeleton that
 * was changed since gets back just that one action, when at least that is as it was left.
 */
import { isThing } from "../shared/held.js";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import * as M from "../shared/motion.js";
import * as R from "../shared/rig.js";
import { KINDS, kindOf, isKind } from "../shared/bodies.js";
import * as F from "../shared/fx.js";
import * as C from "../shared/character.js";
import { handToFrame, cleanScale } from "../shared/hands.js";
import { SPRITE_TARGETS } from "../shared/sprite-export.js";
import { actionsFor, figureOf, posesFor, posesAhead, pure, editedByHand, changeAction, revOf, bakeActions, bakeAhead, bakedState } from "./rig-routes.mjs";
import { isMotionKey, readMotion, listMotions, saveMotion, motionJob } from "./motion-routes.mjs";
import { clipsFor } from "./fx-routes.mjs";
import { noteChange } from "./changes.mjs";
import { during, quiet } from "./busy.mjs";
import { aboutOf } from "./kept-files.mjs";
import { now, ask, each, calmly, retry, commit, cold } from "./heavy.mjs";

export const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });
export const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
export const sha = file => { try { return createHash("sha1").update(fs.readFileSync(file)).digest("hex"); } catch { return null; } };
export const some = (list, n) => list.slice(0, n).join("、") + (list.length > n ? ` …（共 ${list.length} 个）` : "");

// ─── who and what ──────────────────────────────────────────────────────────────

/** names are his text: on one line and not endless, so that none can look like a part of the answer */
export const one = s => String(s ?? "").replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029"]+/g, " ").trim().slice(0, 60);
export const isCharacter = (store, a) => a.kind === "character" || fs.existsSync(path.join(store.assetDir(a.id), "char", "dir_right.png"));
export const characters = store => store.names().filter(a => isCharacter(store, a)).map(a => ({ ...a, name: one(a.name) || a.id }));
const whole = (store, a) => ({ ...store.readAsset(a.id), name: a.name });

/** by id or by name, the way people say it */
export function find(store, who) {
  const all = characters(store), q = one(who), low = q.toLowerCase();
  if (!q) throw fail(400, `要说是哪个人物。有：${some(all.map(a => `「${a.name}」`), 20) || "一个都没有"}`);
  const id = all.find(a => a.id === q);
  if (id) return whole(store, id);
  for (const test of [a => a.name.trim().toLowerCase() === low, a => a.name.toLowerCase().includes(low)]) {
    const hit = all.filter(test);
    if (hit.length === 1) return whole(store, hit[0]);
    if (hit.length > 1) throw fail(409, `有 ${hit.length} 个人物叫这个，用 id 说清楚是哪个：${hit.slice(0, 10).map(a => `${a.id}（「${a.name}」，${String(a.updatedAt).slice(0, 16).replace("T", " ")}）`).join("、")}`);
  }
  throw fail(404, `没有叫「${q.slice(0, 40)}」的人物。有：${some(all.map(a => `「${a.name}」`), 20) || "一个都没有"}`);
}

export const actionsOf = (ctx, id) => actionsFor(ctx, id).map(a => ({ ...a, name: one(a.name) || a.id }));
/** an action by id or name */
export function actionOf(ctx, id, act) {
  const list = actionsOf(ctx, id), q = one(act).toLowerCase(), a = list.find(x => x.id === q) || list.find(x => x.name.toLowerCase() === q) || list.find(x => q && x.name.toLowerCase().includes(q));
  if (!a) throw fail(404, `这个人物没有动作「${String(act ?? "").slice(0, 40)}」。有：${list.map(x => `${x.id}（${x.name}）`).join("、")}`);
  return a;
}

/** what a motion key is called; null = not there */
function motionName(ctx, kind, key) {
  if (!key) return null;
  if (isMotionKey(key)) return readMotion(ctx.DATA_DIR, key, kind.id)?.name || null;
  return kind.templates.find(([t]) => t === key)?.[1] || null;
}

function actionView(ctx, ready, a) {
  const an = ready.rigJson.anims?.[a.id], key = an?.template || (an?.frames?.length ? null : a.template);
  let p = { poses: null };
  try { p = posesFor(ctx, ready, a.id); } catch (err) { cold(err); /* shown as empty */ }
  const hit = isMotionKey(key) ? readMotion(ctx.DATA_DIR, key, ready.kind.id)?.hit || [] : [];
  return {
    id: a.id, name: a.name, motion: key || null, motion_name: motionName(ctx, ready.kind, key), edited_by_user: editedByHand(ready, a.id), frames: p.poses?.length || 0, fps: p.poses ? p.fps : null, loop: p.poses ? p.loop : null, hit,
    effects: (an?.fx || []).map(f => ({ id: f.id, effect: f.effect, name: one(f.name), frame: f.frame + 1, at: f.at, align: f.align, dx: f.dx, dy: f.dy, angle: f.angle, follow: f.follow, turn: f.turn, scale: f.scale, flip_x: Boolean(f.flipX), flip_y: Boolean(f.flipY), sound: f.sound, speed: Math.round((f.speed || 1) * 1000) / 1000, ...(f.first ? { first_picture: f.first + 1 } : {}), ...(f.last !== undefined ? { last_picture: f.last + 1 } : {}), ...(f.times ? { times: f.times } : {}), ...(f.lasts ? { lasts: f.lasts } : {}) }))
  };
}

/** the far end of a limb's last part, seen from its joint (its own pixels) */
function endOf(p) {
  const pv = p.pivot || { x: p.w / 2, y: p.h / 2 };
  let best = { x: pv.x, y: pv.y }, d = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { const q = Math.hypot(x + 0.5 - pv.x, y + 0.5 - pv.y); if (q > d) { d = q; best = { x: x + 0.5, y: y + 0.5 }; } }
  return best;
}

/**
 * An attack whose hit can't be seen: on its hit frame no leg is kicked out and no arm is stretched out (with a weapon in the hand that is seen anyway). A kick, by its
 * own name, needs the leg → [English], a hint for whoever wrote the script
 */
function hitHints(ready, an, motion) {
  if (motion.kind !== "attack" || ready.kind.id !== "human" || !an.hit?.length) return [];
  const { rig, weapon } = ready, { L, A } = M.motionUnits(rig), by = R.restInfo(rig).by + 1, part = id => rig.parts.find(p => p.id === id), kick = /踢|腿|膝|kick|knee/i.test(`${motion.name} ${motion.id}`), out = [];
  if (!kick && (weapon || rig.parts.some(p => isThing(p.id)))) return [];
  for (const n of an.hit) {
    const pose = an.frames[n - 1];
    if (!pose) continue;
    const fk = R.forwardKinematics(rig, pose), from = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
    const leg = ["front", "back"].some(s => { const hip = fk[`leg_${s}_upper`], f = fk[`foot_${s}`] || (part(`leg_${s}_lower`) && R.partToWorld(rig, fk, `leg_${s}_lower`, endOf(part(`leg_${s}_lower`)).x, endOf(part(`leg_${s}_lower`)).y)); if (!hip || !f) return false; const v = from(hip, f); return Math.hypot(v.x, v.y) > 0.72 * L && Math.abs(v.x) > 0.45 * L; });
    const arm = ["front", "back"].some(s => { const sh = fk[`arm_${s}_upper`], lo = part(`arm_${s}_lower`); if (!sh || !lo) return false; const e = endOf(lo), h = R.partToWorld(rig, fk, lo.id, e.x, e.y), v = from(sh, h); return Math.hypot(v.x, v.y) > 0.65 * A && (v.x > 0.4 * A || v.y < -0.4 * A || h.y > by - 0.45 * L); });
    if (kick ? !leg : !leg && !arm) out.push(kick ? `On hit frame ${n} no leg is kicked out: it is still pulled up, or under the body. Stretch it there (standing: foot [1.1, 0.9], pitch 70, lean -25; while turned, feet are measured from the hips), or let the hit be on a later frame, after the landing` : `On hit frame ${n} no arm and no leg is stretched out, so the strike can hardly be seen. Stretch the one that hits (arm [90, 0] = straight forward)`);
  }
  return out.slice(0, 2);
}

// ─── pictures ──────────────────────────────────────────────────────────────────

/** when an effect is over: { ends: frame it is last seen on (may be behind the last one of the action), seconds, hit_cut?: the picture that hits isn't shown } */
function endOfFx(e, clip, A) {
  if (!clip) return {};
  const s = F.fxSpan(e, clip, A);
  return { ends: Math.max(1, Math.ceil(s.end - 0.01)), seconds: Math.round(s.sec * 100) / 100, ...(clip.hitFrame >= 0 && s.p.hitFrame < 0 ? { hit_cut: true } : {}) };
}

/** poses of a figure with the effects fx on them → { png, … } */
export async function picture(ctx, id, ready, { poses, fps, loop, hit = [], fx = [] }) {
  const r = fx.length ? await clipsFor(ctx, ctx.store.assetDir(id), fx.map(f => f.effect), [], { save: false }) : null, s = await ask("sheet", pure(ready), { poses, fps, loop, hit, fx }, r?.clips || new Map()), missing = [...(r?.missing || [])];
  return { png: Buffer.from(s.png).toString("base64"), picture: { w: s.w, h: s.h, scale: s.scale, shown: s.shown }, ...(s.entries ? { effects: s.entries.map(e => ({ id: e.id, effect: e.effect, name: one(e.name), starts: Math.floor(e.start + 1e-3) + 1, hits: e.hit === null ? null : Math.floor(e.hit + 1e-3) + 1, late: e.late, ...endOfFx(e, r.clips.get(e.effect), { fps, count: poses.length }) })) } : {}), ...(missing.length ? { missing } : {}) };
}

// ─── taking back ───────────────────────────────────────────────────────────────

const KEEP = 20;
const undoDir = ctx => path.join(ctx.DATA_DIR, "mcp", "undo");
const entries = ctx => { try { return fs.readdirSync(undoDir(ctx)).filter(n => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b); } catch { return []; } };
const entry = (ctx, n) => readJson(path.join(undoDir(ctx), String(n), "entry.json"), null);

/**
 * files: paths (inside DATA_DIR) that will change; make() changes them → whatever it gives. Their old state is kept first; when make() fails they are put back.
 * info: { id, name, what, act, actName, text }. make() may give back files: [new files], info: more of it, moves: [{ from, to }]: folders (inside DATA_DIR) it has moved
 * itself (deleted = moved into the trash), and info.vfx: the number of the change in the VFX workbench that belongs to it: both come back together
 */
export const undoable = async (ctx, files, info, make) => { commit(); if (info.id) await quiet(info.id); return during(info.id, "AI 正在改这个人物", () => undoableNow(ctx, files, info, make)); };
async function undoableNow(ctx, files, info, make) {
  const n = (entries(ctx).at(-1) || 0) + 1, dir = path.join(undoDir(ctx), String(n)), rel = f => path.relative(ctx.DATA_DIR, f).replace(/\\/g, "/");
  fs.mkdirSync(dir, { recursive: true });
  let kept;
  try { kept = files.map((f, i) => { const had = fs.existsSync(f); if (had) fs.copyFileSync(f, path.join(dir, `f${i}`)); return { file: rel(f), had }; }); } catch (err) { fs.rmSync(dir, { recursive: true, force: true }); throw ["EPERM", "EBUSY", "EACCES"].includes(err.code) ? fail(423, "文件正被别的程序占着，什么都没改，等一下再试") : err; }
  let out;
  try { out = await make(); } catch (err) {
    kept.forEach((k, i) => { const f = path.join(ctx.DATA_DIR, k.file); if (k.had) { if (sha(f) !== sha(path.join(dir, `f${i}`))) fs.copyFileSync(path.join(dir, `f${i}`), f); } else fs.rmSync(f, { force: true }); });
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const more = out?.files?.map(f => ({ file: rel(f), had: false })) || [], moves = out?.moves?.map(m => ({ from: rel(m.from), to: rel(m.to) })) || [];
  fs.writeFileSync(path.join(dir, "entry.json"), JSON.stringify({ n, at: new Date().toISOString(), ...info, ...(out?.info || {}), ...(moves.length ? { moves } : {}), files: [...kept, ...more].map(k => ({ ...k, after: sha(path.join(ctx.DATA_DIR, k.file)) })) }, null, 2));
  // (the last ones of every character)
  const own = entries(ctx).filter(k => entry(ctx, k)?.id === info.id);
  for (const k of own.slice(0, Math.max(0, own.length - KEEP))) fs.rmSync(path.join(undoDir(ctx), String(k)), { recursive: true, force: true });
  return { n, out };
}

/** folders that a taken-back new character leaves empty */
function bare(ctx, d) { const top = ctx.store.paths.library; while (d.startsWith(top + path.sep)) { try { fs.rmdirSync(d); } catch { return; } d = path.dirname(d); } }

async function undo(ctx, b) {
  const all = entries(ctx);
  let n = null;
  if (b.undo !== undefined && b.undo !== null) { n = all.find(k => k === Number(b.undo)); if (!n) throw fail(404, "这次改动已经撤回过，或者太久了，撤不了"); } else {
    const id = b.who ? find(ctx.store, b.who).id : null;
    n = all.findLast(k => { const e = entry(ctx, k); return e && (!id || e.id === id); });
    if (!n) throw fail(404, id ? "没有能撤回的：AI 没有改过这个人物，或者都撤回了" : "没有能撤回的：AI 还没有改过什么，或者都撤回了");
  }
  const e = entry(ctx, n), dir = path.join(undoDir(ctx), String(n)), at = k => path.join(ctx.DATA_DIR, k.file);
  if (!e) throw fail(500, "撤回用的记录坏了");
  if (e.cleared || e.restored) await (await import("./mcp-clear.mjs")).undoClear(ctx, e);   // (a skeleton cleared or brought back: rig-clear.mjs)
  const moves = (e.moves || []).map(m => ({ from: path.join(ctx.DATA_DIR, m.from), to: path.join(ctx.DATA_DIR, m.to) }));
  if (moves.some(m => !fs.existsSync(m.to) || fs.existsSync(m.from))) throw fail(409, "后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
  const asLeft = e.files.every(k => sha(at(k)) === k.after), rigFile = e.files.findIndex(k => k.file.endsWith("char/rig/rig.json"));
  if (moves.length && !asLeft) throw fail(409, "后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
  for (const m of moves.reverse()) { fs.mkdirSync(path.dirname(m.from), { recursive: true }); try { fs.renameSync(m.to, m.from); } catch (err) { throw ["EPERM", "EBUSY", "EACCES"].includes(err.code) ? fail(423, "文件正被别的程序占着，没有撤回，等一下再试") : err; } }
  if (asLeft) e.files.forEach((k, i) => { if (k.had) fs.copyFileSync(path.join(dir, `f${i}`), at(k)); else { fs.rmSync(at(k), { force: true }); bare(ctx, path.dirname(at(k))); } });
  else if (rigFile >= 0 && e.act && e.files.length === 1) {
    // he saved the character since: only this action, when nobody touched it
    const now = readJson(at(e.files[rigFile]), {}), before = readJson(path.join(dir, `f${rigFile}`), {}), same = JSON.stringify(now.anims?.[e.act] || null) === JSON.stringify(e.actAfter || null);
    if (!same) throw fail(409, `「${e.actName || e.act}」后来又改过，不能直接撤回，会丢掉后来的改动`, { changed: true });
    changeAction(ctx, e.id, e.act, () => before.anims?.[e.act] || null);
  } else throw fail(409, "后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const text = `撤回了：${e.text}`, d = e.id && ctx.store.assetDir(e.id);
  noteChange({ by: "mcp", id: e.id || null, name: e.name || "", what: "undo", act: e.act || null, actName: e.actName || null, text, rev: d ? revOf(d) : null });
  return { text, id: e.id || null, undone: { what: e.what, character: e.name || null, action: e.act || null, at: e.at, ...(e.vfx ? { vfx: e.vfx } : {}) }, ...(d ? { rev: revOf(d) } : {}) };
}

// ─── baked cells → the asset ───────────────────────────────────────────────────

const LAYERS = ["back", "front"];
/** the files a bake of these actions may write */
function bakeFiles(ctx, id, acts) {
  const dir = ctx.store.assetDir(id), names = acts.flatMap(a => ["right", "left"].flatMap(d => [[`char/cell_${a}_${d}`, `anim_${a}_${d}`]].flat().flatMap(n => [`${n}.png`, ...LAYERS.map(l => `${n}_${l}.png`)])));
  return [...new Set(["char/work.json", "asset.json", ...names, ...fs.readdirSync(dir).filter(f => /^anim_.+\.png$/i.test(f))])].map(f => path.join(dir, f));
}

/**
 * What 「保存到素材」 does on the character page, for baked actions only: the other animations of the asset stay as they were saved. All animations of an asset
 * share one canvas: when a new one doesn't fit, all of them are put onto a bigger one. views: drawn cells of these views instead (mcp-cells.mjs)
 * intoAhead: the same, worked out with cells that aren't on the disk yet: { files: [[name, PNG]], cells }. Nothing is written
 */
export const intoAsset = (ctx, id, acts, o) => calmly(() => intoNow(ctx, id, acts, o));
export const intoAhead = (ctx, id, acts, ahead, o) => calmly(() => intoNow(ctx, id, acts, { ...o, ahead }));
export function intoNow(ctx, id, acts, { views = null, ahead = null } = {}) {
  const { store } = ctx, dir = store.assetDir(id), asset = store.readAsset(id), onDisk = readJson(path.join(dir, "char", "work.json"), {}), work = ahead ? { ...onDisk, cells: ahead.cells } : onDisk, newer = new Map(ahead?.files || []), names = new Map(actionsOf(ctx, id).map(a => [a.id, a.name])), defs = new Map((work.actions || []).map(a => [a.id, a]));
  const pic = f => newer.get(f) || fs.readFileSync(path.join(dir, f)), cut = (buf, c) => ({ buf, x: { frameW: c.frameW, count: c.count, cx: c.cx, base: c.base } });
  const sides = views || ["right", "left"], fresh = new Set(acts.flatMap(a => sides.map(d => `${a}_${d}`))), items = [];
  for (const a of asset.animations || []) if (!fresh.has(a.id)) items.push({ a, old: true, all: cut(pic(a.file), a), ...(a.layers ? { layers: Object.fromEntries(LAYERS.map(l => [l, cut(pic(a.layers[l]), a)])) } : {}) });
  const order = [...names.keys()];
  for (const act of acts) for (const d of sides) {
    const c = work.cells?.[`${act}|${d}`];
    if (!c?.file || (c.mode !== "rig" && !views)) continue;
    const hide = defs.has(act) && C.actionWeapon(defs.get(act)) === "hide";
    items.push({ a: { id: `${act}_${d}`, name: `${act}_${d}`, action: String(names.get(act) || act).slice(0, 40), actionId: act, direction: d, directionName: C.DIRECTIONS[d].name, fps: c.fps ?? defs.get(act)?.fps ?? 8, loop: c.mode === "rig" ? c.loop !== false : Boolean(defs.get(act)?.loop), file: `anim_${act}_${d}.png`, count: c.count }, cell: c, hide, all: cut(pic(c.file), c), ...(c.layers ? { layers: Object.fromEntries(LAYERS.map(l => [l, cut(pic(c.layers[l]), c)])) } : {}) });
  }
  const was = items.find(i => i.old)?.a, need = C.canvasFor(each(items, i => now("boxes", i.all.buf, i.all.x)).flat(), 1), one = items.filter(i => i.old).every(i => ["frameW", "frameH", "cx", "base"].every(k => i.a[k] === was[k]));
  // (the old canvas when everything fits on it: then nothing else changes)
  const fits = was && one && need.cx <= was.cx && need.w - need.cx <= was.frameW - was.cx && need.base <= was.base && need.h - need.base <= was.frameH - was.base;
  const cv = fits ? { w: was.frameW, h: was.frameH, cx: was.cx, base: was.base } : need;
  const write = [], put = (file, s) => write.push([file, now("onto", s.buf, s.x, cv, null).png]);
  const anims = each(items, ({ a, old, cell, hide, all, layers }) => {
    if (old && fits) return a;
    const files = layers && Object.fromEntries(LAYERS.map(l => [l, `${a.file.replace(/\.png$/i, "")}_${l}.png`]));
    each([[a.file, all], ...(layers ? LAYERS.map(l => [files[l], layers[l]]) : [])], ([f, s]) => put(f, s));
    const at = { frameW: cv.w, frameH: cv.h, count: a.count, cx: cv.cx, base: cv.base }, mx = cv.cx - (a.cx || 0), my = cv.base - (a.base || 0);
    if (old) return { ...a, ...at, ...(a.hands ? { hands: a.hands.map(h => ({ ...h, x: Math.round(100 * (h.x + mx)) / 100, y: Math.round(100 * (h.y + my)) / 100 })) } : {}) };
    return { ...a, ...at, ...(cell.hands && !cell.noHands ? { hands: cell.hands.map(h => ({ ...handToFrame(h, cv), ...(hide || h.hidden ? { hidden: true } : {}) })) } : {}), ...(layers ? { layers: files } : {}), ...(cell.fx?.length ? { fx: cell.fx } : {}) };
  }).sort((p, q) => order.indexOf(p.actionId) - order.indexOf(q.actionId));
  if (ahead) return null;
  commit();
  for (const [f, png] of write) fs.writeFileSync(path.join(dir, f), png);
  const last = store.readAsset(id);
  fs.writeFileSync(path.join(dir, "asset.json"), JSON.stringify({ ...last, animations: anims, pivot: "bottom", kind: last.kind || "character", updatedAt: new Date().toISOString() }, null, 2));
  return { grown: !fits && Boolean(was), animations: anims.map(a => ({ id: a.id, frames: a.count, fps: a.fps })) };
}

// ─── routes ────────────────────────────────────────────────────────────────────

/** this page, or a program on this computer (no Origin); a name that isn't this computer's own could be anybody's */
function ownOrigin(req) {
  const o = req.headers.origin;
  if (o === undefined) return true;
  try { const u = new URL(o); return u.host === req.headers.host && /^(localhost|\[::1\]|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname); } catch { return false; }
}

/** of a skeleton only what a list says */
const shortRig = t => { try { const r = JSON.parse(t); return r && { body: r.body, height: r.height, anims: Object.fromEntries(Object.entries(r.anims || {}).map(([k, a]) => [k, { template: a?.template, frames: a?.frames?.length || 0, fx: a?.fx?.length || 0 }])) }; } catch { return null; } };

/** a character as it is in the list */
export function listed(ctx, a) {
  const dir = ctx.store.assetDir(a.id), rig = aboutOf(path.join(dir, "char", "rig", "rig.json"), "short", shortRig), kind = rig && kindOf(rig);
  return { id: a.id, name: a.name, skeleton: Boolean(rig), ...(rig ? { body: kind.id, body_name: kind.name, height: rig.height, actions: actionsOf(ctx, a.id).map(x => { const an = rig.anims?.[x.id]; return { id: x.id, name: x.name, motion_name: motionName(ctx, kind, an?.template || (an?.frames ? null : x.template)), ...(an?.fx ? { effects: an.fx } : {}) }; }) } : {}), updated: String(a.updatedAt || "").slice(0, 16) };
}

export const GET = {
  characters(ctx) {
    return {
      items: characters(ctx.store).slice(0, 200).map(a => listed(ctx, a))
    };
  },
  /** who is meant */
  who: (ctx, q) => { const a = find(ctx.store, q.get("who")); return { id: a.id, name: a.name }; },
  async character(ctx, q) {
    const a = find(ctx.store, q.get("who")), ready = await figureOf(ctx, a.id), { rig, kind, weapon } = ready, job = motionJob(ctx.DATA_DIR, ready, { text: "x", kind: "other" });
    return {
      id: a.id, name: a.name, rev: revOf(ctx.store.assetDir(a.id)), body: kind.id, body_name: kind.name, height: rig.height, weapon: weapon ? one(weapon.name) : null, weapon_scale: cleanScale(ready.rigJson?.weaponScale ?? 1), about: job.facts.lines,
      parts: rig.parts.map(p => ({ id: p.id, name: kind.info.get(p.id)?.name || p.id })), effect_places: F.fxPlaces(rig), actions: each(actionsOf(ctx, a.id), x => actionView(ctx, ready, x))
    };
  },
  async guide(ctx, q) {
    const a = find(ctx.store, q.get("who")), ready = await figureOf(ctx, a.id), { from: _, before: __, ...job } = motionJob(ctx.DATA_DIR, ready, { text: q.get("text") || "动作", kind: q.get("kind") || "other" });
    return { id: a.id, name: a.name, rev: revOf(ctx.store.assetDir(a.id)), job };
  },
  /** the last change that can be taken back, of one character or of all */
  undo(ctx, q) {
    const id = q.get("who") ? find(ctx.store, q.get("who")).id : null, n = entries(ctx).findLast(k => { const e = entry(ctx, k); return e && (!id || e.id === id); }), e = n && entry(ctx, n);
    return { last: e ? { n, at: e.at, text: e.text } : null };
  },
  motions(ctx, q) {
    const body = q.get("body") || "human";
    if (!isKind(body)) throw fail(400, `不认识这种体型。有：${KINDS.map(k => `${k.id}（${k.name}）`).join("、")}`);
    const kind = kindOf({ body }), KIND = { walk: "move", idle: "idle", swing: "attack", death: "death" };
    return { body, items: [...kind.templates.map(([key, name]) => ({ key, name, kind: KIND[key] || "other", about: "工作台自带的基本动作" })), ...listMotions(ctx.DATA_DIR, body, false).map(({ body: _, at: __, ...i }) => i)] };
  }
};

export const POST = {
  async picture(ctx, b) {
    const a = find(ctx.store, b.who), ready = await figureOf(ctx, a.id), { kind } = ready, rev = revOf(ctx.store.assetDir(a.id)), head = { id: a.id, name: a.name, rev };
    if (b.motion !== undefined) {
      // a script somebody is just writing, or one of the library: how it looks on this figure
      const key = typeof b.motion === "string" ? b.motion : null, src = key ? (isMotionKey(key) ? readMotion(ctx.DATA_DIR, key, kind.id) : null) : b.motion;
      if (key && !src && kind.templates.some(([t]) => t === key)) { const t = now("poses", kind.id, ready.rig, key, ready.weapon); return { ...head, motion_name: motionName(ctx, kind, key), frames: t.frames.length, fps: t.fps, loop: t.loop, hit: [], problems: [], ...await picture(ctx, a.id, ready, { poses: t.frames, fps: t.fps, loop: t.loop }) }; }
      if (key && !src) throw fail(404, `没有动作「${key.slice(0, 60)}」（${kind.name}用的）`);
      const { motion, problems } = M.cleanMotion(src && typeof src === "object" && !Array.isArray(src) ? { body: kind.id, ...src } : src, kind);
      if (!motion) throw fail(422, `这个脚本用不了：${problems.join("；") || "内容不对"}`, { problems });
      const an = now("motion", ready.rig, motion, ready.weapon);
      return { ...head, motion, frames: an.frames.length, fps: an.fps, loop: an.loop, hit: an.hit, problems: [...problems, ...now("judged", ready.rig, an, { script: true })], hints: hitHints(ready, an, motion), ...await picture(ctx, a.id, ready, { poses: an.frames, fps: an.fps, loop: an.loop, hit: an.hit }) };
    }
    const x = actionOf(ctx, a.id, b.action), v = actionView(ctx, ready, x), p = posesFor(ctx, ready, x.id);
    if (!p.poses) throw fail(404, `「${x.name}」还没有动作，先用 set_action 给它一个`);
    const { effects: list, ...view } = v;
    return { ...head, action: view, ...await picture(ctx, a.id, ready, { ...p, hit: v.hit, fx: b.effects === false ? [] : ready.rigJson.anims?.[x.id]?.fx || [] }), ...(b.effects === false && list.length ? { hidden_effects: list.length } : {}) };
  },

  async motion(ctx, b) {
    const dir = path.join(ctx.DATA_DIR, "motions"), was = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
    const { n, out } = await undoable(ctx, [], { id: null, what: "motion" }, () => { const r = saveMotion(ctx.DATA_DIR, b.motion), f = `${r.key.slice(5)}.json`, fresh = !was.has(f); return { r, fresh, files: fresh ? [path.join(dir, f)] : [], info: { text: `存了一个新动作「${r.motion.name}」` } }; });
    if (!out.fresh) { fs.rmSync(path.join(undoDir(ctx), String(n)), { recursive: true, force: true }); return { key: out.r.key, name: out.r.motion.name, already: true, problems: out.r.problems }; }
    noteChange({ by: "mcp", what: "motion", text: out.info.text, undo: n });
    return { key: out.r.key, name: out.r.motion.name, body: out.r.motion.body, undo: n, problems: out.r.problems };
  },

  async action(ctx, b) {
    const a = find(ctx.store, b.who), x = actionOf(ctx, a.id, b.action), ready = await figureOf(ctx, a.id), { kind } = ready, key = String(b.motion || ""), name = motionName(ctx, kind, key);
    if (!name) throw fail(404, `没有动作「${key.slice(0, 60)}」可以给「${kind.name}」用（先 save_motion，或者从 list_motions 里选一个 key）`);
    if (editedByHand(ready, x.id) && b.replace_edited !== true) throw fail(409, `「${x.name}」的帧是用户自己改过的，换掉就没有了。先问他，他同意了再带 replace_edited: true`, { edited: true });
    const script = isMotionKey(key) ? readMotion(ctx.DATA_DIR, key, kind.id) : null, t = script ? now("motion", ready.rig, script, ready.weapon) : now("poses", kind.id, ready.rig, key, ready.weapon);
    const was = actionView(ctx, ready, x), text = `把「${x.name}」换成了「${name}」`, dir = ctx.store.assetDir(a.id), info = { id: a.id, name: a.name, what: "action", act: x.id, actName: x.name, text };
    const { n, out } = await undoable(ctx, [path.join(dir, "char", "rig", "rig.json")], info, () => {
      const r = changeAction(ctx, a.id, x.id, old => { const fx = F.motionFx(old?.fx || [], { count: was.frames, hit: was.hit }, { count: t.frames.length, hit: t.hit || [] }); return { template: key, fps: t.fps, loop: t.loop, frames: t.frames, own: false, v: kind.templateVersion, ...(fx.length ? { fx } : {}) }; }, { base: b.base });
      return { ...r, info: { actAfter: readJson(path.join(dir, "char", "rig", "rig.json"), {}).anims?.[x.id] || null } };
    });
    noteChange({ by: "mcp", ...info, rev: out.rev, undo: n });
    const next = await figureOf(ctx, a.id);
    await posesAhead(ctx, next, [x.id]);
    return { id: a.id, name: a.name, rev: out.rev, text, undo: n, before: { motion: was.motion, motion_name: was.motion_name, frames: was.frames }, action: actionView(ctx, next, x) };
  },

  async effects(ctx, b) {
    const a = find(ctx.store, b.who), x = actionOf(ctx, a.id, b.action), ready = await figureOf(ctx, a.id), p = posesFor(ctx, ready, x.id), want = Array.isArray(b.effects) ? b.effects : [], gone = Array.isArray(b.remove) ? b.remove.map(String) : [], old = ready.rigJson.anims?.[x.id]?.fx || [];
    if (!p.poses) throw fail(400, `「${x.name}」还没有动作，先用 set_action 给它一个`);
    if (!want.length && !gone.length) throw fail(400, "没说要加、要改还是要去掉哪个特效");
    const r = want.some(f => f?.effect) ? await fetch(new URL("/api/pp/effects", ctx.vfxUrl), { signal: AbortSignal.timeout(30000) }).then(q => q.json()).catch(() => null) : { items: [] }, N = p.poses.length, places = F.fxPlaces(ready.rig).map(q => q.at), dying = x.id === "death";
    if (!r?.items) throw fail(503, "特效工作台没开，加不了特效");
    for (const id of gone) if (id !== "all" && !old.some(f => f.id === id)) throw fail(404, `「${x.name}」上没有特效 ${id}。有：${old.map(f => `${f.id}（${f.name || f.effect}，第 ${f.frame + 1} 帧）`).join("、") || "一个都没有"}`);
    let list = gone.includes("all") ? [] : old.filter(f => !gone.includes(f.id));
    const touched = [];
    for (const f of want) {
      if (!f || typeof f !== "object") throw fail(400, "effects 里每一项都要是 { effect, frame, … }");
      const was = f.id === undefined ? null : list.find(q => q.id === f.id);
      if (f.id !== undefined && !was) throw fail(404, `没有 id 是 ${String(f.id).slice(0, 30)} 的特效。加新的就不要写 id。有：${list.map(q => q.id).join("、") || "一个都没有"}`);
      const key = f.effect ?? was?.effect, item = f.effect && (r.items.find(i => i.key === f.effect) || r.items.find(i => i.name === f.effect));
      if (f.effect && !item) throw fail(404, `没有特效「${String(f.effect).slice(0, 60)}」，从 list_effects 里选一个 key`);
      if (item?.error || item?.empty) throw fail(422, item.error || `特效「${item.name}」里还没有画面`);
      const frame = f.frame ?? (was ? was.frame + 1 : undefined);
      if (!Number.isInteger(frame) || frame < 1 || frame > N) throw fail(400, `frame 要是 1 到 ${N} 的整数（「${x.name}」有 ${N} 帧）`);
      if (f.at !== undefined && !places.includes(f.at)) throw fail(400, `没有 at「${String(f.at).slice(0, 40)}」。有：${places.join("、")}`);
      const take = Object.fromEntries(["at", "dx", "dy", "angle", "follow", "turn", "align", "scale", "sound", "speed", "times"].filter(k => f[k] !== undefined && f[k] !== null).map(k => [k, f[k]]));
      for (const [k, to] of [["flip_x", "flipX"], ["flip_y", "flipY"]]) if (typeof f[k] === "boolean") take[to] = f[k];
      // (pictures are counted from 1 here; 0 = this setting goes away)
      for (const [k, to] of [["first_picture", "first"], ["last_picture", "last"]]) if (Number.isFinite(f[k])) take[to] = f[k] >= 1 ? f[k] - 1 : undefined;
      if (Number.isFinite(f.lasts)) take.lasts = f.lasts > 0 ? f.lasts : undefined;
      let id = was?.id;
      for (let n = 1; !id; n++) if (!list.some(q => q.id === `fx${n}`) && !old.some(q => q.id === `fx${n}`)) id = `fx${n}`;
      const next = { ...(was || F.fxDefaults(ready.rig, item, 0, { armed: Boolean(ready.weapon), dying })), ...(item ? { effect: item.key, name: item.name } : { effect: key }), ...take, frame: frame - 1, id };
      list = was ? list.map(q => (q === was ? next : q)) : [...list, next];
      touched.push(id);
    }
    if (list.length > F.MAX_FX) throw fail(400, `一个动作最多 ${F.MAX_FX} 个特效`);
    const nameOf = id => list.find(f => f.id === id)?.name || "特效", text = [touched.length ? `给「${x.name}」放了特效${touched.map(i => `「${nameOf(i)}」`).join("")}` : "", gone.length ? `从「${x.name}」去掉了 ${gone.includes("all") ? old.length : gone.length} 个特效` : ""].filter(Boolean).join("，");
    const dir = ctx.store.assetDir(a.id), info = { id: a.id, name: a.name, what: "effects", act: x.id, actName: x.name, text };
    const { n, out } = await undoable(ctx, [path.join(dir, "char", "rig", "rig.json")], info, () => {
      const c = changeAction(ctx, a.id, x.id, o => { const base = o || { template: x.template, fps: p.fps, loop: p.loop, frames: p.poses, own: false, v: ready.kind.templateVersion }; const { fx: _, ...rest } = base; return list.length ? { ...rest, fx: list } : rest; }, { base: b.base });
      return { ...c, info: { actAfter: readJson(path.join(dir, "char", "rig", "rig.json"), {}).anims?.[x.id] || null } };
    });
    noteChange({ by: "mcp", ...info, rev: out.rev, undo: n });
    const next = await figureOf(ctx, a.id);
    await posesAhead(ctx, next, [x.id]);
    const v = actionView(ctx, next, x), pic = await picture(ctx, a.id, next, { ...posesFor(ctx, next, x.id), hit: v.hit, fx: next.rigJson.anims?.[x.id]?.fx || [] });
    return { id: a.id, name: a.name, rev: out.rev, text, undo: n, touched, action: v, ...pic, timing: pic.effects || [] };
  },

  async bake(ctx, b) {
    const a = find(ctx.store, b.who), ready = await figureOf(ctx, a.id), all = actionsOf(ctx, a.id), has = x => { try { return Boolean(posesFor(ctx, ready, x.id).poses); } catch { return false; } };
    await posesAhead(ctx, ready, all.map(x => x.id));
    const list = Array.isArray(b.actions) && b.actions.length ? b.actions.map(q => actionOf(ctx, a.id, q)) : all.filter(has);
    if (!list.length) throw fail(400, "这个人物还没有能烘的动作");
    const state = Object.fromEntries(await Promise.all(list.map(async x => [x.id, await bakedState(ctx, a.id, ready, x.id)]))), drawn = list.filter(x => state[x.id] === "drawn"), given = Array.isArray(b.actions) && b.actions.length;
    if (drawn.length && given && b.replace_drawn !== true) throw fail(409, `${drawn.map(x => `「${x.name}」`).join("")}现在是另外画的帧（AI 生成的，或者他自己画的），烘了就换掉了。先问用户，他同意了再带 replace_drawn: true`, { drawn: drawn.map(x => x.id) });
    const todo = list.filter(x => state[x.id] !== "drawn" || b.replace_drawn === true), acts = todo.map(x => x.id);
    if (!acts.length) throw fail(409, `这些动作现在都是另外画的帧，没有动。要换成骨骼烘的：先问用户，再带 actions 和 replace_drawn: true`, { drawn: drawn.map(x => x.id) });
    const text = `把${todo.map(x => `「${x.name}」`).join("")}烘成了动画`, info = { id: a.id, name: a.name, what: "bake", act: acts.length === 1 ? acts[0] : null, actName: acts.length === 1 ? todo[0].name : null, text };
    // (everything is worked out first: from the copies for undo to the last file nobody comes in between)
    const ahead = await bakeAhead(ctx, a.id, acts);
    await intoAhead(ctx, a.id, acts, ahead);
    const { n, out } = await undoable(ctx, bakeFiles(ctx, a.id, acts), info, async () => { const r = await bakeActions(ctx, a.id, acts); return { r, saved: await intoAsset(ctx, a.id, acts) }; });
    noteChange({ by: "mcp", ...info, rev: revOf(ctx.store.assetDir(a.id)), undo: n });
    return { id: a.id, name: a.name, rev: revOf(ctx.store.assetDir(a.id)), text, undo: n, baked: todo.map(x => x.name), left_alone: drawn.filter(x => !todo.includes(x)).map(x => x.name), warnings: out.r.warnings || [], ...out.saved };
  },

  async export(ctx, b) {
    const a = find(ctx.store, b.who), engine = String(b.engine || "");
    if (!SPRITE_TARGETS.includes(engine)) throw fail(400, `engine 要是 ${SPRITE_TARGETS.join("、")} 里的一个`);
    // what the skeleton gives now, not what it gave last time: actions that were never baked or changed since are baked first. Drawn frames are never touched
    const notes = [], old = [];
    let baked = null;
    if (fs.existsSync(path.join(ctx.store.assetDir(a.id), "char", "rig", "rig.json"))) {
      const ready = await figureOf(ctx, a.id), has = new Set((a.animations || []).map(q => q.actionId));
      await posesAhead(ctx, ready, actionsOf(ctx, a.id).map(x => x.id));
      for (const x of actionsOf(ctx, a.id)) { const s = posesFor(ctx, ready, x.id).poses ? await bakedState(ctx, a.id, ready, x.id) : "good"; if (s === "old" || s === "none" || (s === "good" && !has.has(x.id))) old.push(x); }
      if (old.length) baked = await POST.bake(ctx, { who: a.id, actions: old.map(x => x.id), base: b.base });
    }
    const now = ctx.store.readAsset(a.id);
    if (!now.animations?.length) throw fail(400, "这个人物还没有动画可以导出：没有骨骼，也没有画好的帧");
    const r = await ctx.exportAsset(now, { targets: [engine], exportName: now.name });
    return { id: a.id, name: a.name, engine, folder: path.join(r.outDir, engine), files: r.files.length, some: r.files.slice(0, 12), effects: r.summary.effects || [], warnings: [...notes, ...(r.summary.warnings || [])], animations: now.animations.map(q => q.id), baked: baked ? baked.baked : [], ...(baked ? { undo: baked.undo } : {}), rev: revOf(ctx.store.assetDir(a.id)) };
  },

  undo: (ctx, b) => undo(ctx, b)
};

/** questions that only read until commit() (undoable, start, a picture that is kept): they begin again when a result was missing (heavy.mjs) */
const AGAIN = new Set(["picture", "action", "effects", "bake", "export", "atlas", "frames", "cut", "parts", "feet", "directions", "save", "cleanup", "import", "cells", "cell_draw", "cell_cut", "cell_edit"]);

export async function handleMcpApi(req, res, url, ctx) {
  const { sendJson } = ctx, what = url.pathname.slice("/api/mcp/".length), m = req.method || "GET";
  try {
    if (!ownOrigin(req)) throw fail(403, "别的网页不能用");
    // (mcp-make.mjs: new pictures, characters, skeletons; mcp-rest.mjs: the library and everything around it; mcp-clear.mjs: a skeleton away and back. A route of theirs takes the place of one here)
    const more = await Promise.all([import("./mcp-make.mjs"), import("./mcp-rest.mjs"), import("./mcp-clear.mjs")]), tables = [...more, { GET, POST }].map(t => (m === "GET" ? t.GET : m === "POST" ? t.POST : null)).filter(Boolean), run = tables.find(t => Object.hasOwn(t, what))?.[what];
    if (!run) return false;
    if (m === "POST" && !/^application\/json\b/i.test(req.headers["content-type"] || "")) throw fail(415, "要用 JSON");
    const b = m === "POST" ? await ctx.readJsonBody(req, 64 * 1024 * 1024) : null;
    if (m === "POST" && (!b || typeof b !== "object" || Array.isArray(b))) throw fail(400, "JSON 格式不对");
    const go = () => run(ctx, m === "GET" ? url.searchParams : b);
    sendJson(res, 200, { ok: true, ...await (m === "GET" || AGAIN.has(what) ? retry(async () => go()) : go()) });
  } catch (err) {
    if (!err.status) console.error(err);
    sendJson(res, err.status || 500, { ok: false, ...(err.more || {}), error: err.message || String(err) });
  }
  return true;
}
