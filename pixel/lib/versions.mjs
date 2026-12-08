/**
 * Versions of a picture, pictures an AI drew, and the library's small change, for things.mjs.
 *   versionDo(ctx, id, b)   { do: "note", v, note } | { do: "remove", v } → { key } | { do: "asset", v } → a new asset with that version
 *   rawList(ctx, { q, from, n })   every picture an AI drew (data/raw), the newest first, with what he asked for (data/raw.json, since 12-08)
 *   rawNote(ctx, files, note)      rawName(ctx, file, name)      rawRemove(ctx, file) → { key, used: [who still needs it for 重新切] }
 *   restoreVersion, restoreRaw     out of the bin (boxes.mjs)
 */
import fs from "node:fs";
import path from "node:path";
import { boxUp, patient, writeJson } from "./boxes.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const RAW = /^[a-z0-9_]+\.(png|jpe?g|webp|gif)$/i;

export function versionDo(ctx, id, b) {
  const a = ctx.store.readAsset(id), dir = ctx.store.assetDir(id), v = a?.versions.find(x => x.v === Number(b.v)), save = () => { a.updatedAt = new Date().toISOString(); writeJson(path.join(dir, "asset.json"), a); };
  if (!a) throw fail(404, "找不到这个素材");
  if (!v) throw fail(404, "这一版已经没有了");
  if (b.do === "note") { const before = v.note || ""; v.note = String(b.note || "").trim().slice(0, 80); save(); return { asset: a, before }; }
  if (b.do === "asset") {
    const buf = fs.readFileSync(path.join(dir, v.file)), made = ctx.store.createAsset({ name: `${a.name} 第 ${v.v} 版`, tags: a.tags, kind: a.kind, pivot: a.pivot, prompt: a.prompt, finalPrompt: a.finalPrompt, source: a.source, params: v.params, palette: v.palette }, buf, null, { w: v.w, h: v.h });
    if (v.raw && fs.existsSync(path.join(dir, v.raw))) { const raw = `v1_raw${path.extname(v.raw)}`; fs.copyFileSync(path.join(dir, v.raw), path.join(ctx.store.assetDir(made.id), raw)); made.versions[0].raw = raw; }
    if (a.grip && v.v === a.current) Object.assign(made, { grip: a.grip, ...(a.aim !== undefined ? { aim: a.aim } : {}) });
    writeJson(path.join(ctx.store.assetDir(made.id), "asset.json"), made);
    return { asset: made };
  }
  if (b.do !== "remove") throw fail(400, "不知道要做什么");
  if (a.versions.length < 2) throw fail(400, "只剩这一版了。不要这个素材的话，删素材");
  const left = a.versions.filter(x => x !== v), files = [v.file, ...(v.raw && !left.some(x => x.raw === v.raw) ? [v.raw] : [])], was = a.current;
  const key = boxUp(ctx, "versions", { name: `${a.name} 第 ${v.v} 版`, id, of: a.name, version: v, current: was === v.v, picture: v.file }, box => { for (const f of files) if (fs.existsSync(path.join(dir, f))) patient(() => fs.copyFileSync(path.join(dir, f), path.join(box, f))); });
  // (its number never comes back: another picture would get its file name)
  a.lastV = Math.max(a.lastV || 0, ...a.versions.map(x => x.v));
  a.versions = left;
  if (was === v.v) a.current = left.at(-1).v;
  save();
  for (const f of files) try { patient(() => fs.rmSync(path.join(dir, f), { force: true })); } catch { /* used by nothing any more */ }
  return { asset: a, key };
}
export function restoreVersion(ctx, box) {
  const { id, version: v, current, of } = box.info, a = ctx.store.readAsset(id), dir = ctx.store.assetDir(id);
  if (!a) throw fail(409, `先把「${of}」拿回来，这一版才有地方放`);
  if (a.versions.some(x => x.v === v.v)) throw fail(409, `「${a.name}」已经有第 ${v.v} 版了`);
  for (const f of [v.file, v.raw].filter(Boolean)) if (fs.existsSync(path.join(box.dir, f))) patient(() => fs.copyFileSync(path.join(box.dir, f), path.join(dir, f)));
  a.versions = [...a.versions, v].sort((p, q) => p.v - q.v);
  if (current) a.current = v.v;
  a.updatedAt = new Date().toISOString();
  writeJson(path.join(dir, "asset.json"), a);
  return { type: "version", id, name: box.name, text: `「${a.name}」的第 ${v.v} 版回来了` };
}

// ─── pictures an AI drew ───────────────────────────────────────────────────────

const notesFile = ctx => path.join(ctx.DATA_DIR, "raw.json"), notes = ctx => readJson(notesFile(ctx), {});
const textOf = v => String(v ?? "").slice(0, 4000);
/** what he asked for, as the page 出图 had it */
export function rawNote(ctx, files, note) {
  const all = notes(ctx), n = note && typeof note === "object" ? note : {};
  for (const f of Array.isArray(files) ? files.slice(0, 16) : []) if (RAW.test(f) && fs.existsSync(path.join(ctx.store.paths.raw, f))) all[f] = { ...all[f], meta: { v: 2, kind: textOf(n.kind), subject: textOf(n.subject), w: +n.w || 64, h: +n.h || 64, view: textOf(n.view), bg: textOf(n.bg), outline: n.outline !== false, colors: +n.colors || 16, pivot: n.pivot === "bottom" ? "bottom" : "center", finalPrompt: textOf(n.finalPrompt), style: n.style?.name ? { id: textOf(n.style.id), scope: textOf(n.style.scope), name: textOf(n.style.name), palette: Array.isArray(n.style.palette) ? n.style.palette.slice(0, 64).map(textOf) : [] } : null, source: { serviceId: textOf(n.source?.serviceId), serviceName: textOf(n.source?.serviceName), model: textOf(n.source?.model), style: textOf(n.source?.style) } } };
  writeJson(notesFile(ctx), all);
}
export function rawList(ctx, { q = "", from = 0, n = 60 } = {}) {
  const all = notes(ctx), words = String(q).toLowerCase().split(/\s+/).filter(Boolean), dir = ctx.store.paths.raw;
  const items = fs.readdirSync(dir).filter(f => RAW.test(f)).map(f => { const s = fs.statSync(path.join(dir, f)), x = all[f] || {}; return { file: f, url: `/data/raw/${f}`, at: s.mtimeMs, name: x.name || x.meta?.subject || "", meta: x.meta || null }; }).filter(i => words.every(w => `${i.name} ${i.meta?.subject || ""}`.toLowerCase().includes(w))).sort((a, b) => b.at - a.at);
  return { total: items.length, items: items.slice(from, from + n) };
}
const must = (ctx, file) => { if (!RAW.test(String(file)) || !fs.existsSync(path.join(ctx.store.paths.raw, file))) throw fail(404, "这张图已经没有了"); };
export function rawName(ctx, file, name) { must(ctx, file); const all = notes(ctx), before = all[file]?.name || ""; all[file] = { ...all[file], name: String(name || "").trim().slice(0, 80) }; writeJson(notesFile(ctx), all); return { before }; }
export function rawRemove(ctx, file) {
  must(ctx, file);
  const all = notes(ctx), used = ctx.store.listAssets("").filter(a => { const w = fs.existsSync(path.join(ctx.store.assetDir(a.id), "char")) ? ["work.json", "rig/rig.json"].map(f => { try { return fs.readFileSync(path.join(ctx.store.assetDir(a.id), "char", f), "utf8"); } catch { return ""; } }).join("") : ""; return w.includes(`"${file}"`); }).map(a => a.name);
  const key = boxUp(ctx, "raws", { name: all[file]?.name || all[file]?.meta?.subject || "AI 画的图", file, note: all[file] || null, picture: file, when: fs.statSync(path.join(ctx.store.paths.raw, file)).mtimeMs }, box => patient(() => fs.copyFileSync(path.join(ctx.store.paths.raw, file), path.join(box, file))));
  patient(() => fs.rmSync(path.join(ctx.store.paths.raw, file)));
  if (all[file]) { delete all[file]; writeJson(notesFile(ctx), all); }
  return { key, used };
}
export function restoreRaw(ctx, box) {
  const { file, note } = box.info, to = path.join(ctx.store.paths.raw, file);
  if (!RAW.test(String(file))) throw fail(422, "回收站里的这一条坏了");
  if (!fs.existsSync(to)) { patient(() => fs.copyFileSync(path.join(box.dir, file), to)); const t = new Date(Number(box.info.when) || box.at); try { fs.utimesSync(to, t, t); } catch { /* only its place in the list */ } }
  if (note) { const all = notes(ctx); all[file] = note; writeJson(notesFile(ctx), all); }
  return { type: "raw", id: null, name: box.name, text: "图回来了", file };
}
