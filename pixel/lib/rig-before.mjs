/**
 * 回到以前的样子: the pages save skeletons by themselves, so before the first save of every session of work the skeleton is kept as it was. The latest 10 of each character.
 *   GET  /api/rig-before/<id>               { items: [{ key, at, rev, text: what is different from now, same }] }   the newest first
 *   GET  /api/rig-before/<id>/picture?key=  some frames of it (PNG), of the first action that is different
 *   POST /api/rig-before/<id> { key }       that one is the skeleton again → { rev, undo: the key of what was there, null = there was none }
 * A new session begins (the pages send nothing for it): the character was opened (GET /api/character/<id>/work without ?again), another window saves (X-PP-Client),
 * nobody has saved for 30 minutes, an AI has changed it since. Nothing is kept when it is the same as the latest one.
 * They lie in the character's own folder, so they go with it into the bin and back: char/before/<time>/ info.json, char/rig/ (the whole folder), char/dir_right.png
 */
import fs from "node:fs";
import path from "node:path";
import { actionsFor, figureAt, posesFor, drawPoses, revOf } from "./rig-routes.mjs";
import { busyWith, quiet } from "./busy.mjs";
import { noteChange, whoMade } from "./changes.mjs";
import { patient, copyTree } from "./boxes.mjs";
import { encodePng } from "./png.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const KEEP = 10, PAUSE = 30 * 60000, RIG = path.join("char", "rig"), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const root = (ctx, id) => path.join(ctx.store.assetDir(id), "char", "before");
const sessions = new Map(), fresh = new Set();

/** he has opened this character */
export const opened = id => { fresh.add(id); };

const keptOf = (ctx, id) => (fs.existsSync(root(ctx, id)) ? fs.readdirSync(root(ctx, id)) : []).filter(n => /^\d{10,16}$/.test(n)).map(key => ({ key, dir: path.join(root(ctx, id), key), ...readJson(path.join(root(ctx, id), key, "info.json"), {}) })).filter(x => x.rev).sort((a, b) => b.key - a.key);

/** a copy of the skeleton as it is now → its key. spare: one that has to stay */
function put(ctx, id, rev, spare = null) {
  const dir = ctx.store.assetDir(id), r = root(ctx, id);
  let at = Date.now();
  while (fs.existsSync(path.join(r, String(at)))) at++;
  const tmp = path.join(r, `new${at}`), to = path.join(r, String(at)), stand = path.join("char", "dir_right.png");
  try {
    fs.mkdirSync(path.join(tmp, "char"), { recursive: true });
    copyTree(path.join(dir, RIG), path.join(tmp, RIG));
    if (fs.existsSync(path.join(dir, stand))) fs.copyFileSync(path.join(dir, stand), path.join(tmp, stand));
    fs.writeFileSync(path.join(tmp, "info.json"), JSON.stringify({ at, rev }), "utf8");
    patient(() => fs.renameSync(tmp, to));
  } catch (err) { fs.rmSync(tmp, { recursive: true, force: true }); throw err; }
  for (const x of keptOf(ctx, id).filter(x => x.key !== spare).slice(KEEP)) try { fs.rmSync(x.dir, { recursive: true, force: true }); } catch { /* next time */ }
  return String(at);
}

/** before a page writes the skeleton. → to be called when it is written: nothing was different after all = nothing is kept */
export function keepBefore(ctx, id, client) {
  const dir = ctx.store.assetDir(id), rev = revOf(dir), s = sessions.get(id), begins = fresh.delete(id) || !s || s.client !== client || Date.now() - s.at > PAUSE || whoMade(id, rev)?.by === "mcp";
  sessions.set(id, { client, at: Date.now() });
  if (!rev || !begins || keptOf(ctx, id)[0]?.rev === rev) return null;
  let key = null;
  try { key = put(ctx, id, rev); } catch (err) { console.error(err); return null; }   // (his work is saved all the same)
  return () => { if (revOf(dir) === rev) { fresh.add(id); try { fs.rmSync(path.join(root(ctx, id), key), { recursive: true, force: true }); } catch { /* one too many */ } } };
}

const rigAt = dir => readJson(path.join(dir, RIG, "rig.json"), null);
/** what is different: { acts: [ids], text } */
function unlike(ctx, id, x) {
  const then = rigAt(x.dir), now = rigAt(ctx.store.assetDir(id)), names = actionsFor(ctx, id);
  if (!then) return { acts: [], text: "" };
  if (!now) return { acts: [], text: "现在没有骨骼" };
  const pose = r => a => { const { fx, ...p } = r.anims?.[a] || {}; return p; }, differ = names.filter(a => !same(pose(then)(a.id), pose(now)(a.id))), fx = names.filter(a => !same(then.anims?.[a.id]?.fx, now.anims?.[a.id]?.fx)), q = l => l.map(a => `「${a.name}」`).join("");
  const body = (then.body || "human") !== (now.body || "human"), parts = body || !same(then.parts, now.parts) || !same(then.slice, now.slice) || !same(then.grip, now.grip), text = [body ? "体型" : parts ? "部件或关节" : "", differ.length ? `动作${q(differ)}` : "", fx.length ? `${q(fx)}的特效` : "", !same(then.weapon, now.weapon) ? "武器" : ""].filter(Boolean);
  return { acts: [...differ, ...fx].map(a => a.id), text: text.length ? `${text.join("、")}和现在不一样` : "部件的图和现在不一样" };
}

async function pictureOf(ctx, id, x) {
  const ready = await figureAt(ctx, x.dir), acts = [...unlike(ctx, id, x).acts, ...actionsFor(ctx, id).map(a => a.id)];
  let poses = null;
  for (const a of acts) { try { poses = posesFor(ctx, ready, a).poses; } catch { /* the next one */ } if (poses) break; }
  if (!poses) poses = [{}];
  const n = Math.min(5, poses.length), v = drawPoses(ready, Array.from({ length: n }, (_, i) => poses[Math.floor(i * poses.length / n)])), W = v.w * n, out = new Uint8ClampedArray(W * v.h * 4);
  v.frames.forEach((f, i) => { for (let y = 0; y < v.h; y++) out.set(f.subarray(y * v.w * 4, (y + 1) * v.w * 4), (y * W + i * v.w) * 4); });
  return encodePng(W, v.h, out);
}

export async function goBack(ctx, id, key) {
  await quiet(id);
  const b = busyWith(id), dir = ctx.store.assetDir(id), x = keptOf(ctx, id).find(q => q.key === String(key));
  if (b) throw fail(409, `${b}，等它好了再换`);
  if (!x) throw fail(404, "这一份已经没有了");
  const rev = revOf(dir), undo = rev ? put(ctx, id, rev, x.key) : null, rdir = path.join(dir, RIG), next = `${rdir}.next`, old = `${rdir}.old`;
  for (const d of [next, old]) fs.rmSync(d, { recursive: true, force: true });
  copyTree(path.join(x.dir, RIG), next);
  try {
    if (fs.existsSync(rdir)) patient(() => fs.renameSync(rdir, old));
    try { patient(() => fs.renameSync(next, rdir)); } catch (err) { if (fs.existsSync(old)) patient(() => fs.renameSync(old, rdir)); throw err; }
  } catch (err) { fs.rmSync(next, { recursive: true, force: true }); if (undo) fs.rmSync(path.join(root(ctx, id), undo), { recursive: true, force: true }); throw err; }
  try { fs.rmSync(old, { recursive: true, force: true }); } catch { /* next time */ }
  fresh.add(id);
  return { rev: revOf(dir), undo };
}

export async function handleBeforeApi(req, res, url, ctx) {
  const m = /^\/api\/rig-before\/([a-z0-9_-]+)(\/picture)?$/i.exec(url.pathname), method = req.method || "GET";
  if (!m) return false;
  const [, id, pic] = m, asset = ctx.store.readAsset(id);
  if (!asset) throw fail(404, "找不到这个素材");
  if (pic && method === "GET") {
    const x = keptOf(ctx, id).find(q => q.key === url.searchParams.get("key"));
    if (!x) throw fail(404, "这一份已经没有了");
    const buf = await pictureOf(ctx, id, x);
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buf.length, "Cache-Control": "no-store" }); res.end(buf);
  } else if (!pic && method === "GET") {
    const rev = revOf(ctx.store.assetDir(id));
    ctx.sendJson(res, 200, { ok: true, items: keptOf(ctx, id).map(x => ({ key: x.key, at: x.at, rev: x.rev, same: x.rev === rev, text: x.rev === rev ? "和现在一模一样" : unlike(ctx, id, x).text })) });
  } else if (!pic && method === "POST") {
    const b = (await ctx.readJsonBody(req)) || {}, r = await goBack(ctx, id, b.key);
    noteChange({ by: "page", client: String(req.headers["x-pp-client"] || "").slice(0, 40) || null, id, name: asset.name, what: "rig", text: "回到了以前的骨骼", rev: r.rev });
    ctx.sendJson(res, 200, { ok: true, ...r });
  } else throw fail(405, `不支持 ${method}`);
  return true;
}
