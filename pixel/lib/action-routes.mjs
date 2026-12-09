/**
 * The actions of a character (移动, 攻击 …) as things: POST /api/actions/<character> { do, …, base? }. Contract: docs/列表里的基本操作.md.
 *   add     { name?, make? … }   → { act }              a new one at the end
 *   name    { act, name }        → { before }
 *   id      { act, to }          → { act, before }      英文名: its pictures, poses, effects and saved animations go along. Taken = it gets a number
 *   copy    { acts }             → { acts: new ids }    with all of that
 *   remove  { acts }             → { keys }             into the bin, the last one stays
 *   order   { acts }             → { before }
 *   Every answer: { ok, actions, rev }. base: the skeleton's rev he saw (rig-routes.mjs); somebody else was faster → 409 { changed }.
 * An action is in three files: char/work.json (its settings, the cells of every direction), char/rig/rig.json (poses and effects) and asset.json (animations that were saved
 * for the export). The pictures' names have its id in them. Here they are always changed together: new pictures first, then the files, then the old pictures go;
 * something goes wrong = as before. Ids that were used once are never given again (shared/act-ids.js).
 */
import fs from "node:fs";
import path from "node:path";
import * as C from "../shared/character.js";
import { actNumber, freshAct, freeAct } from "../shared/act-ids.js";
import { migrateActions } from "../shared/char-draw.js";
import { kindOf } from "../shared/bodies.js";
import { revOf, sameAsSeen, TEMPLATE_OF } from "./rig-routes.mjs";
import { busyWith, quiet } from "./busy.mjs";
import { noteChange } from "./changes.mjs";
import { boxUp, patient, writeJson } from "./boxes.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const cleanId = s => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 40);
const LAYERS = ["back", "front"], copy = v => structuredClone(v), MOST = 40;
const filesOf = x => [x?.file, ...(x?.layers ? LAYERS.map(l => x.layers[l]) : [])].filter(Boolean);

/** everything about a character's actions, to be changed and written back */
function open(ctx, id) {
  const asset = ctx.store.readAsset(id);
  if (!asset) throw fail(404, "找不到这个人物");
  const dir = ctx.store.assetDir(id), files = { work: path.join(dir, "char", "work.json"), rig: path.join(dir, "char", "rig", "rig.json"), asset: path.join(dir, "asset.json") };
  const work = readJson(files.work, {}), rig = readJson(files.rig, null), kind = ctx.loadPresets().kinds.find(k => k.id === asset.kind);
  work.actions = migrateActions((work.actions?.length ? work.actions : kind?.actions?.length ? kind.actions : C.DEFAULT_ACTIONS).map(a => ({ ...a })));
  work.cells ||= {}; work.settings ||= {};
  const t = { id, dir, files, asset, work, rig, anims: asset.animations || [], made: [], gone: new Set() };
  t.used = () => new Set([...work.actions.map(a => a.id), ...Object.keys(work.cells).map(k => k.split("|")[0]), ...t.anims.map(a => a.actionId), ...Object.keys(rig?.anims || {})]);
  t.fresh = () => { const r = freshAct(t.used(), Math.max(Number(work.settings.lastAct) || 0, actNumber(t.used()))); work.settings.lastAct = r.last; return r.id; };
  t.find = act => { const a = work.actions.find(x => x.id === act); if (!a) throw fail(404, "这个动作已经没有了"); return a; };
  return t;
}

/** pictures under their new names; the old ones stay until everything is written */
function renamed(t, x, from, to) {
  const next = f => { const base = path.basename(f), n = path.posix.join(path.posix.dirname(f.replace(/\\/g, "/")), base.replace(new RegExp(`^(cell|anim)_${from}_`), `$1_${to}_`)); if (n === f || !fs.existsSync(path.join(t.dir, f))) return f; patient(() => fs.copyFileSync(path.join(t.dir, f), path.join(t.dir, n))); t.made.push(path.join(t.dir, n)); return n; };
  const out = copy(x);
  if (out.file) out.file = next(out.file);
  if (out.layers) for (const l of LAYERS) if (out.layers[l]) out.layers[l] = next(out.layers[l]);
  return out;
}
const cellsOf = (t, act) => Object.entries(t.work.cells).filter(([k]) => k.split("|")[0] === act);
/** the poses as they are saved; never saved = what its name stands for (移动 walks) */
const poseOf = (t, act) => t.rig?.anims?.[act] || (t.rig && TEMPLATE_OF[act] ? { template: TEMPLATE_OF[act], fps: C.DEFAULT_ACTIONS.find(a => a.id === act)?.fps || 8, loop: ["walk", "idle"].includes(act), frames: [] } : null);

/** what belongs to `from` once more under `to` */
function under(t, from, to, name) {
  const cells = Object.fromEntries(cellsOf(t, from).map(([k, c]) => [`${to}|${k.split("|")[1]}`, renamed(t, c, from, to)]));
  const anims = t.anims.filter(a => a.actionId === from).map(a => ({ ...renamed(t, a, from, to), id: `${to}_${a.direction}`, name: `${to}_${a.direction}`, actionId: to, action: String(name).slice(0, 40) }));
  return { cells, anims, pose: poseOf(t, from) && copy(poseOf(t, from)) };
}
/** (in their order, so that the file doesn't change where nothing did) */
const swap = (obj, from, to, v) => Object.fromEntries(Object.entries(obj).map(([k, x]) => (k === from ? [to, v] : [k, x])));

function write(t) {
  const had = Object.entries(t.files).map(([k, f]) => [k, f, fs.existsSync(f) ? fs.readFileSync(f) : null]), at = new Date().toISOString();
  try {
    fs.mkdirSync(path.dirname(t.files.work), { recursive: true });
    if (t.rig) writeJson(t.files.rig, { ...t.rig, updatedAt: at });
    writeJson(t.files.work, { ...t.work, updatedAt: at });
    writeJson(t.files.asset, { ...t.asset, ...(t.asset.animations || t.anims.length ? { animations: t.anims } : {}), updatedAt: at });
  } catch (err) {
    for (const [, f, buf] of had) try { if (buf) fs.writeFileSync(f, buf); } catch { /* it is the one that can't be written: it is as it was */ }
    throw err;
  }
  const keep = new Set([...Object.values(t.work.cells), ...t.anims].flatMap(filesOf));
  for (const f of t.gone) if (!keep.has(f)) try { patient(() => fs.rmSync(path.join(t.dir, f), { force: true })); } catch { /* used by nothing any more */ }
}
const undo = t => { for (const f of t.made) fs.rmSync(f, { force: true }); };

function away(ctx, t, act) {
  const i = t.work.actions.findIndex(a => a.id === act), a = t.find(act), cells = cellsOf(t, act), anims = t.anims.filter(x => x.actionId === act), files = [...cells.map(([, c]) => c), ...anims].flatMap(filesOf);
  const key = boxUp(ctx, "actions", { name: a.name, id: t.id, of: t.asset.name, index: i, action: a, cells: Object.fromEntries(cells), animations: anims, pose: t.rig?.anims?.[act] || null, body: t.rig ? kindOf(t.rig).id : null }, dir => { for (const f of files) if (fs.existsSync(path.join(t.dir, f))) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); patient(() => fs.copyFileSync(path.join(t.dir, f), path.join(dir, f))); } });
  t.work.actions.splice(i, 1);
  for (const [k] of cells) delete t.work.cells[k];
  t.anims = t.anims.filter(x => x.actionId !== act);
  if (t.rig?.anims) delete t.rig.anims[act];
  for (const f of files) t.gone.add(f);
  return key;
}

const DO = {
  add(ctx, t, b) {
    if (t.work.actions.length >= MOST) throw fail(400, `一个人物最多 ${MOST} 个动作`);
    const act = t.fresh(), names = new Set(t.work.actions.map(a => a.name)), want = String(b.name || "").trim().slice(0, 40) || "新动作";
    let name = want;
    for (let n = 2; names.has(name); n++) name = `${want} ${n}`;
    t.work.actions.push({ id: act, name, frames: 6, fps: 10, loop: false, make: "strip", prompt: "" });
    return { act, text: `加了动作「${name}」` };
  },
  name(ctx, t, b) {
    const a = t.find(b.act), name = String(b.name || "").trim().slice(0, 40), before = a.name;
    if (!name) throw fail(400, "名字不能是空的");
    a.name = name;
    t.anims = t.anims.map(x => (x.actionId === a.id ? { ...x, action: name } : x));
    return { act: a.id, before, text: `动作「${before}」改名叫「${name}」` };
  },
  id(ctx, t, b) {
    const a = t.find(b.act), from = a.id, want = cleanId(b.to);
    if (!want) throw fail(400, "英文名只能用字母、数字、下划线");
    if (want === from) return { act: from, before: from, same: true };
    // (also one that only has things left of it: nothing may land on top of them)
    const used = t.used(); used.delete(from);
    const to = freeAct(want, used), u = under(t, from, to, a.name);
    for (const f of [...cellsOf(t, from).map(([, c]) => c), ...t.anims.filter(x => x.actionId === from)].flatMap(filesOf)) t.gone.add(f);
    t.work.cells = Object.fromEntries(Object.entries(t.work.cells).map(([k, c]) => { const [act, d] = k.split("|"); return act === from ? [`${to}|${d}`, u.cells[`${to}|${d}`]] : [k, c]; }));
    let i = 0; t.anims = t.anims.map(x => (x.actionId === from ? u.anims[i++] : x));
    if (t.rig && u.pose) t.rig.anims = t.rig.anims?.[from] ? swap(t.rig.anims, from, to, u.pose) : { ...t.rig.anims, [to]: u.pose };
    a.id = to;
    return { act: to, before: from, text: `动作「${a.name}」的英文名改成 ${to}` };
  },
  copy(ctx, t, b) {
    const acts = [], list = Array.isArray(b.acts) ? b.acts : [b.act];
    if (t.work.actions.length + list.length > MOST) throw fail(400, `一个人物最多 ${MOST} 个动作`);
    for (const act of list) {
      const a = t.find(act), to = t.fresh(), names = new Set(t.work.actions.map(x => x.name)), stem = `${a.name.replace(/ 副本( \d+)?$/, "")} 副本`;
      let name = stem;
      for (let n = 2; names.has(name); n++) name = `${stem} ${n}`;
      const u = under(t, act, to, name);
      t.work.actions.splice(t.work.actions.indexOf(a) + 1, 0, { ...copy(a), id: to, name, ...(a.weapon ? {} : { weapon: C.actionWeapon(a) }) });
      Object.assign(t.work.cells, u.cells); t.anims.push(...u.anims);
      if (t.rig && u.pose) t.rig.anims = { ...t.rig.anims, [to]: u.pose };
      acts.push(to);
    }
    return { acts, act: acts[0], text: acts.length > 1 ? `复制了 ${acts.length} 个动作` : `复制出了动作「${t.find(acts[0]).name}」` };
  },
  remove(ctx, t, b) {
    const acts = [...new Set(Array.isArray(b.acts) ? b.acts : [b.act])], names = acts.map(a => t.find(a).name);
    if (acts.length >= t.work.actions.length) throw fail(400, "至少要留一个动作");
    return { keys: acts.map(a => away(ctx, t, a)), text: names.length > 1 ? `删掉了 ${names.length} 个动作` : `删掉了动作「${names[0]}」` };
  },
  order(ctx, t, b) {
    const before = t.work.actions.map(a => a.id), want = Array.isArray(b.acts) ? b.acts : [], at = a => (want.includes(a.id) ? want.indexOf(a.id) : want.length + before.indexOf(a.id));
    t.work.actions.sort((p, q) => at(p) - at(q));
    t.anims.sort((p, q) => t.work.actions.findIndex(a => a.id === p.actionId) - t.work.actions.findIndex(a => a.id === q.actionId));
    return { before, text: "换了动作的顺序" };
  }
};

/** one of them out of the bin (things.mjs): its place, its id if nobody has it now. Poses only onto the same kind of body */
export async function restoreAction(ctx, box) {
  await quiet(box.info.id);
  const { id, index, action, cells, animations, pose, body } = box.info, b = busyWith(id);
  if (!ctx.store.readAsset(id)) throw fail(409, `先把人物「${box.info.of}」拿回来，这个动作才有地方放`);
  if (b) throw fail(409, `${b}，等它好了再拿`);
  const t = open(ctx, id), from = action.id, to = t.used().has(from) ? t.fresh() : from;
  if (t.work.actions.length >= MOST) throw fail(400, `一个人物最多 ${MOST} 个动作`);
  const bring = x => { const o = copy(x), next = f => { const src = path.join(box.dir, f), n = path.posix.join(path.posix.dirname(f), path.posix.basename(f).replace(new RegExp(`^(cell|anim)_${from}_`), `$1_${to}_`)); if (!fs.existsSync(src)) return f; patient(() => fs.copyFileSync(src, path.join(t.dir, n))); t.made.push(path.join(t.dir, n)); return n; }; if (o.file) o.file = next(o.file); if (o.layers) for (const l of LAYERS) if (o.layers[l]) o.layers[l] = next(o.layers[l]); return o; };
  try {
    t.work.actions.splice(Math.min(index ?? 99, t.work.actions.length), 0, { ...action, id: to });
    for (const [k, c] of Object.entries(cells || {})) t.work.cells[`${to}|${k.split("|")[1]}`] = bring(c);
    for (const a of animations || []) t.anims.push({ ...bring(a), id: `${to}_${a.direction}`, name: `${to}_${a.direction}`, actionId: to });
    if (pose && t.rig && kindOf(t.rig).id === body) t.rig.anims = { ...t.rig.anims, [to]: pose };
    DO.order(ctx, t, { acts: t.work.actions.map(a => a.id) });
    write(t);
    // all saved animations share one canvas: the others may have got another one meanwhile
    const l = t.anims; if (l.some(a => ["frameW", "frameH", "cx", "base"].some(k => a[k] !== l[0][k]))) await (await import("./mcp-routes.mjs")).intoAsset(ctx, id, []);
  } catch (err) { undo(t); throw err; }
  return { type: "action", id, name: action.name, act: to, text: `「${t.asset.name}」的动作「${action.name}」回来了`, rev: revOf(t.dir) };
}

export async function handleActionsApi(req, res, url, ctx) {
  const m = /^\/api\/actions\/([a-z0-9_-]+)$/i.exec(url.pathname);
  if (!m || req.method !== "POST") return false;
  const b = (await ctx.readJsonBody(req)) || {}, id = m[1], f = Object.hasOwn(DO, b.do) ? DO[b.do] : null;
  if (!f) throw fail(400, "不知道要做什么");
  await quiet(id);
  const t = open(ctx, id), wait = busyWith(id);
  if (wait) throw fail(409, `${wait}，等它好了再改`);
  sameAsSeen(id, t.dir, b.base);
  let r;
  try { r = f(ctx, t, b); if (!r.same) write(t); } catch (err) { undo(t); throw err; }
  const rev = revOf(t.dir);
  if (!r.same) noteChange({ by: "page", client: String(req.headers["x-pp-client"] || "").slice(0, 40) || null, id, name: t.asset.name, what: "actions", list: true, ...(b.do === "id" ? { map: { [r.before]: r.act } } : {}), text: r.text, rev });
  ctx.sendJson(res, 200, { ok: true, ...r, actions: t.work.actions, rev });
  return true;
}
