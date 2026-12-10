/**
 * Baking, saving into the asset and exporting as one step. Contract: docs/新界面-约定.md.
 *   makeReady(ctx, id, { actions? })  → { baked: [action], kept: [{ action, name, why }], warnings, wrote, asset }       POST /api/character/<id>/ready
 *     what the skeleton gives differently now is baked again, then the animations of the asset are what the cells show. Nothing to do = no file is touched.
 *   useRig(ctx, id, act)              → { key, baked, asset }    「换成骨骼的」: the drawn cells go into the bin (boxes.mjs, "cells"), the skeleton's take their place     POST …/use-rig
 *   restoreCells(ctx, box)            that taken back (things.mjs)
 *
 * Baked are only actions whose cells facing right and left are empty or were baked before. One of the two drawn (by an AI, by the program, by hand) = the action is left alone:
 * he paid for it or worked on it, and half of it from the skeleton would be two different figures. Whether that is so is looked up in the moment of writing (bakeNow in rig-routes.mjs).
 * One after the other for each character; it waits for an AI's change (busy.mjs), and whoever changes the list of actions waits for it. Saved in the middle = it looks again.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as C from "../shared/character.js";
import * as D from "../shared/char-draw.js";
import { cleanHand, handToFrame } from "../shared/hands.js";
import { decodePng } from "./png.mjs";
import { now, each, calmly, commit } from "./heavy.mjs";
import { SETTINGS } from "./pictures.mjs";
import { HANDS_V, actionsFor, bakeMine, revOf } from "./rig-routes.mjs";
import { busyWith, during, QUIET, quiet } from "./busy.mjs";
import { boxUp, patient, writeJson } from "./boxes.mjs";
import { clipsFor } from "./fx-routes.mjs";
import { drawnWhy } from "./cells.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const LAYERS = ["back", "front"], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const filesOf = x => [x?.file, ...(x?.layers ? LAYERS.map(l => x.layers[l]) : [])].filter(Boolean);
const hasRig = dir => fs.existsSync(path.join(dir, "char", "rig", "rig.json"));

// ─── cells → the asset ─────────────────────────────────────────────────────────

const near = (p, q) => Math.abs((p || 0) - (q || 0)) < 0.011;
const sameHands = (p, q) => Boolean(p) === Boolean(q) && (!p || (p.length === q.length && p.every((a, i) => { const b = q[i]; return ["x", "y", "angle"].every(k => near(a[k], b[k])) && ["flip", "behind", "hidden"].every(k => Boolean(a[k]) === Boolean(b[k])); })));
/** what 「保存到素材」 was: every cell of the list of actions, in his directions, as an animation. Animations that have no cell (from before, from elsewhere) stay. only: those the asset has already, nothing new. → was anything different */
export const syncAsset = (ctx, id, o) => calmly(() => syncNow(ctx, id, o));
function syncNow(ctx, id, { only = false } = {}) {
  const { store } = ctx, dir = store.assetDir(id), asset = store.readAsset(id), work = readJson(path.join(dir, "char", "work.json"), {}), cells = work.cells || {}, had = asset.animations || [];
  if (!Object.values(cells).some(c => c?.file)) return false;
  const kind = ctx.loadPresets().kinds.find(k => k.id === asset.kind), defs = D.migrateActions((work.actions?.length ? work.actions : kind?.actions?.length ? kind.actions : C.DEFAULT_ACTIONS).map(a => ({ ...a })));
  const settings = D.migrateSettings(work.settings || (kind?.directions ? { v: SETTINGS.v, directions: kind.directions } : {}), SETTINGS), set = C.DIRECTION_SETS[settings.directions] || C.DIRECTION_SETS[4];
  const raw = f => fs.readFileSync(path.join(dir, f)), old = f => { try { return raw(f); } catch { return null; } }, at = x => ({ frameW: x.frameW, count: x.count, cx: x.cx, base: x.base });
  const usable = c => Boolean(c?.file && c.frameW > 0 && c.count > 0 && filesOf(c).every(f => fs.existsSync(path.join(dir, f))));
  // (the other side of one that faces right belongs to it, also when he only has one direction)
  const wants = (d, c, act) => set.includes(d) || (set.includes(C.MIRROR_OF[d]) && (c.mode === "rig" || had.some(a => a.id === `${act}_${d}`)));
  const load = (x, more) => ({ ...more, x: at(x), all: raw(x.file), layers: x.layers ? Object.fromEntries(LAYERS.map(l => [l, raw(x.layers[l])])) : null });
  const stand = d => { const s = work.directions?.[d]; try { const im = decodePng(raw(s.file)); return C.frameFromRegion(im.rgba, im.w, im.h).by + 1; } catch { return 0; } };
  const items = [], order = [...new Set([...set, ...Object.keys(C.DIRECTIONS)])];
  for (const a of defs) for (const d of order) {
    const c = cells[`${a.id}|${d}`];
    if (!usable(c) || (only ? !had.some(x => x.id === `${a.id}_${d}`) : !wants(d, c, a.id))) continue;
    const it = load(c, { c, a, d, id: `${a.id}_${d}` });
    it.hands = c.noHands ? null : Array.isArray(c.hands) && c.hands.length === c.count && c.handsV === HANDS_V ? c.hands.map(cleanHand) : now("handsIn", it.all, it.x, d, a, stand(d));
    items.push(it);
  }
  // an animation that nothing here stands for stays; one whose cell is there but isn't wanted (fewer directions, not in the list) goes, its cell keeps the picture
  // (so does what is left of the skeleton's on one side when the other one is drawn now)
  const half = a => (a.layers || !a.hands) && items.some(i => i.c && i.a.id === a.actionId);
  for (const a of had) if (!items.some(i => i.id === a.id) && !half(a) && !usable(cells[`${a.actionId}|${a.direction}`]) && filesOf(a).every(f => fs.existsSync(path.join(dir, f)))) items.push(load(a, { old: a, id: a.id, a: { id: a.actionId } }));
  if (!items.length) return false;
  if (only) items.sort((p, q) => had.findIndex(a => a.id === p.id) - had.findIndex(a => a.id === q.id));
  const was = had[0], one = had.every(a => ["frameW", "frameH", "cx", "base"].every(k => a[k] === was[k])), need = C.canvasFor(each(items, i => now("boxes", i.all, i.x)).flat(), 1);
  // (the old canvas when everything fits on it: then nothing else changes)
  const fits = was && one && need.cx <= was.cx && need.w - need.cx <= was.frameW - was.cx && need.base <= was.base && need.h - need.base <= was.frameH - was.base, cv = fits ? { w: was.frameW, h: was.frameH, cx: was.cx, base: was.base } : need;
  const write = [], anims = each(items, ({ c, a, d, id: key, old: kept, all, layers, hands, x }) => {
    if (kept && fits) return kept;
    const name = kept ? kept.file.replace(/\.png$/i, "") : `anim_${a.id}_${d}`, files = { file: `${name}.png`, ...(layers ? { layers: Object.fromEntries(LAYERS.map(l => [l, `${name}_${l}.png`])) } : {}) }, at = { frameW: cv.w, frameH: cv.h, count: x.count, cx: cv.cx, base: cv.base };
    const next = kept
      ? { ...kept, ...files, ...at, ...(kept.hands ? { hands: kept.hands.map(h => ({ ...h, x: Math.round(100 * (h.x + cv.cx - (kept.cx || 0))) / 100, y: Math.round(100 * (h.y + cv.base - (kept.base || 0))) / 100 })) } : {}) }
      : { id: key, name: key, action: String(a.name || a.id).slice(0, 40), actionId: a.id, direction: d, directionName: C.DIRECTIONS[d].name, fps: (c.mode === "rig" ? c.fps : null) ?? a.fps ?? 8, loop: c.mode === "rig" ? c.loop !== false : Boolean(a.loop), ...files, ...at, ...(hands ? { hands: hands.map(h => ({ ...handToFrame(h, cv), ...(C.actionWeapon(a) === "hide" ? { hidden: true } : {}) })) } : {}), ...(c.mode === "rig" && c.fx?.length ? { fx: c.fx } : {}) };
    for (const r of each([[files.file, all], ...(layers ? LAYERS.map(l => [files.layers[l], layers[l]]) : [])], ([f, buf]) => ({ f, ...now("onto", buf, x, cv, old(f)) }))) if (!r.same) write.push([r.f, r.png]);
    const prev = had.find(x => x.id === key), { hands: h1, ...p } = prev || {}, { hands: h2, ...q } = next;
    return prev && sameHands(h1, h2) && same(Object.entries(p).sort(), Object.entries(q).sort()) ? prev : next;
  });
  if (!write.length && same(anims, had)) return false;
  commit();
  for (const [f, png] of write) patient(() => fs.writeFileSync(path.join(dir, f), png));
  const last = store.readAsset(id);
  writeJson(path.join(dir, "asset.json"), { ...last, animations: anims, pivot: "bottom", kind: last.kind || "character", updatedAt: new Date().toISOString() });
  const keep = new Set(anims.flatMap(filesOf));
  for (const f of new Set(had.flatMap(filesOf))) if (/^anim_[\w-]+\.png$/i.test(f) && !keep.has(f)) try { patient(() => fs.rmSync(path.join(dir, f), { force: true })); } catch { /* used by nothing any more */ }
  return true;
}

// ─── one after the other ───────────────────────────────────────────────────────

const lines = new Map();
/** f() when everything of this kind before it is over, and no AI is at it. most: how long it waits for an AI (ms), then 409 { busy } */
function inLine(id, f, most = 20000) {
  const run = async () => {
    for (let t = 0; busyWith(id); t += 100) { if (t > most) throw fail(409, `${busyWith(id)}，等它好了再试`, { busy: true }); await new Promise(r => setTimeout(r, 100)); }
    return during(id, QUIET, f);
  }, p = (lines.get(id) || Promise.resolve()).then(run, run), end = p.catch(() => null).then(() => { if (lines.get(id) === end) lines.delete(id); });
  lines.set(id, end);
  return p;
}
/**
 * Everything the cells and animations depend on, as one word: the pages ask at every opening, and baking all actions only to see that they are the same takes a second in which the
 * server does nothing else. Only kept in memory: another version of the program looks again.
 */
async function wordOf(ctx, id) {
  const dir = ctx.store.assetDir(id), h = createHash("sha1"), rig = readJson(path.join(dir, "char", "rig", "rig.json"), null), w = rig?.weapon ? ctx.store.assetDir(rig.weapon) : null;
  const file = f => { h.update(`|${f}|`); try { h.update(fs.readFileSync(f)); } catch { h.update("none"); } }, names = d => { try { for (const n of fs.readdirSync(d).sort()) { const s = fs.statSync(path.join(d, n)); h.update(`${n} ${s.size} ${s.mtimeMs};`); } } catch { h.update("none"); } };
  h.update(String(revOf(dir)));
  for (const f of ["asset.json", "char/work.json", "char/dir_right.png"]) file(path.join(dir, f));
  for (const d of [dir, path.join(dir, "char"), path.join(ctx.DATA_DIR, "motions"), path.join(ctx.DATA_DIR, "motions", rig?.body || "human"), ...(w ? [w] : [])]) names(d);
  file(ctx.store.paths.presets);
  const keys = [...new Set(Object.values(rig?.anims || {}).flatMap(a => a?.fx || []).map(f => f.effect))];
  if (keys.length) { const { clips } = await clipsFor(ctx, dir, keys, [], { save: false }); h.update(JSON.stringify(keys.map(k => [k, clips.get(k)?.v ?? null]))); }
  return h.digest("hex");
}
const settled = new Map();   // id → { word, kept, warnings }
// (合批 of a hundred characters right after the start would look at every one of them for a minute: what was found is kept on the disk too,
//  for this version of the program only: another one looks again)
const CODE = (() => { const h = createHash("sha1"), root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."); for (const d of ["lib", "shared"]) { try { for (const n of fs.readdirSync(path.join(root, d)).sort()) { const s = fs.statSync(path.join(root, d, n)); h.update(`${d}/${n} ${s.size} ${s.mtimeMs};`); } } catch { h.update(`${d}?`); } } return h.digest("hex"); })();
let keptAt = null, saving = 0;
const keptFile = ctx => path.join(ctx.DATA_DIR, ".cache", "ready.json");
function remembered(ctx) {
  if (keptAt) return;
  keptAt = keptFile(ctx);
  const j = readJson(keptAt, null);
  if (j?.code === CODE && j.words && typeof j.words === "object") for (const [k, v] of Object.entries(j.words)) if (!settled.has(k) && typeof v?.word === "string") settled.set(k, v);
}
function remember() {
  if (!keptAt || saving) return;
  saving = setTimeout(() => { saving = 0; try { fs.mkdirSync(path.dirname(keptAt), { recursive: true }); const t = `${keptAt}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify({ code: CODE, words: Object.fromEntries(settled) })); fs.renameSync(t, keptAt); } catch (err) { console.warn("ready cache:", err.message); } }, 2000);
  saving.unref?.();
}

const must = (ctx, id) => { const a = ctx.store.readAsset(id); if (!a) throw fail(404, "找不到这个素材"); return a; };

/** only: no more than the asset has already, but that as it is now (合批) */
/** (the pages ask again by themselves when an AI is at it: they say so instead of only waiting) */
export const makeReady = (ctx, id, { actions = null, only = false, most } = {}) => inLine(id, async () => {
  const was = must(ctx, id);
  if (only) actions = [...new Set((was.animations || []).map(a => a.actionId))];
  // (only, 合批: the same, it only bakes what is there already)
  remembered(ctx);
  const key = only ? `only:${id}` : id, word = (!actions || only) && await wordOf(ctx, id), had = word && (settled.get(key)?.word === word ? settled.get(key) : only && settled.get(id));   // (all of it was as it is now: what is there, too)
  if (had?.word === word) return { baked: [], kept: had.kept, warnings: had.warnings, wrote: false, asset: ctx.store.readAsset(id) };
  const dir = ctx.store.assetDir(id), baked = new Set();
  let last = { kept: [], warnings: [] };
  for (let n = 0; n < 5 && hasRig(dir); n++) {
    const rev = revOf(dir), all = actionsFor(ctx, id).map(a => a.id), acts = Array.isArray(actions) ? all.filter(a => actions.includes(a)) : all;
    if (!acts.length) break;
    last = await bakeMine(ctx, id, acts, { dry: true });
    if (last.cells.length) { const r = await bakeMine(ctx, id, [...new Set(last.cells.map(k => k.split("|")[0]))]); last.warnings = r.warnings || []; for (const k of r.cells) baked.add(k.split("|")[0]); }
    if (revOf(dir) === rev) break;   // (else he saved meanwhile)
  }
  const wrote = await syncAsset(ctx, id, { only }), names = new Map(actionsFor(ctx, id).map(a => [a.id, a.name]));
  const kept = last.kept.map(k => ({ ...k, name: names.get(k.action) || k.action }));
  // (only what was looked at and found to be so: something written = the next one looks once more)
  if (word && !wrote && !baked.size) settled.set(key, { word, kept, warnings: last.warnings || [] }); else settled.delete(key);
  remember();
  return { baked: [...baked], kept, warnings: last.warnings || [], wrote: wrote || baked.size > 0, asset: ctx.store.readAsset(id) };
}, most);

// ─── the skeleton's instead of a drawn one ─────────────────────────────────────

export const useRig = (ctx, id, act) => inLine(id, async () => {
  const asset = must(ctx, id), dir = ctx.store.assetDir(id), x = actionsFor(ctx, id).find(a => a.id === act);
  if (!x) throw fail(404, "这个动作已经没有了");
  if (!hasRig(dir)) throw fail(400, "这个人物还没有骨骼");
  let key = null;
  const r = await bakeMine(ctx, id, [act], {
    // (in the moment of writing: what is there then goes into the bin, or nothing happens)
    over: work => {
      const cells = Object.fromEntries(["right", "left"].map(d => [`${act}|${d}`, work.cells[`${act}|${d}`]]).filter(([, c]) => c));
      key = boxUp(ctx, "cells", { name: x.name, id, of: asset.name, act, cells, empty: ["right", "left"].map(d => `${act}|${d}`).filter(k => !cells[k]), picture: cells[`${act}|right`]?.file ? path.basename(cells[`${act}|right`].file) : null }, box => { for (const f of Object.values(cells).flatMap(filesOf)) if (fs.existsSync(path.join(dir, f))) patient(() => fs.copyFileSync(path.join(dir, f), path.join(box, path.basename(f)))); });
    }
  });
  if (!r.cells.length) throw fail(422, r.kept[0]?.why || `骨骼里「${x.name}」还没有姿势，先去骨骼页给它选一个动作`);
  await syncAsset(ctx, id);
  return { key, baked: [act], warnings: r.warnings || [], asset: ctx.store.readAsset(id) };
});

export const restoreCells = (ctx, box) => inLine(box.info.id, async () => {
  const { id, act, cells, empty = [], of, name } = box.info, file = path.join(ctx.store.assetDir(id) || "", "char", "work.json");
  if (!ctx.store.readAsset(id)) throw fail(409, `先把人物「${of}」拿回来，这个动画才有地方放`);
  const dir = ctx.store.assetDir(id), work = readJson(file, {}), keys = [...Object.keys(cells), ...empty];
  if (!actionsFor(ctx, id).some(a => a.id === act)) throw fail(409, `动作「${name}」已经没有了，先把它拿回来`);
  if (keys.some(k => drawnWhy(dir, work.cells?.[k]))) throw fail(409, `「${name}」后来又画了新的，没有换回去`);
  const files = Object.values(cells).flatMap(filesOf), now = keys.flatMap(k => filesOf(work.cells?.[k]));
  for (const f of files) patient(() => fs.copyFileSync(path.join(box.dir, path.basename(f)), path.join(dir, f)));
  work.cells = { ...work.cells };
  for (const k of empty) delete work.cells[k];
  writeJson(file, { ...work, cells: { ...work.cells, ...cells }, updatedAt: new Date().toISOString() });
  for (const f of now) if (!files.includes(f)) try { patient(() => fs.rmSync(path.join(dir, f), { force: true })); } catch { /* used by nothing any more */ }
  await syncAsset(ctx, id);
  return { type: "cell", id, name, act, text: `「${of}」原来的「${name}」回来了` };
});
export { quiet };
