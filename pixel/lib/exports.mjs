/**
 * What was exported, for the export window (web/js/export-dialog.js). MCP's export goes straight to ctx.exportAsset as before.
 *   exportFrom(ctx, asset, options)   like ctx.exportAsset, and: actions: [ids] only these      ifTaken: "new" = zoro_2 when there is a zoro, "replace" = the old one goes into the bin first
 *                                     (not given: written over it, as it always was) → { …, name, replaced: the key in the bin | null }
 *   listExports(ctx)                  [{ name, relDir, at, targets, id, asset, actions }]   the newest first; from before this was written down: without id, asset, actions
 *   restoreExport(ctx, box)           out of the bin (things.mjs), under a free name when there is a new one
 * Written down in data/exports.json: { folder: { id, asset, at, actions } }
 */
import fs from "node:fs";
import path from "node:path";
import { safeFileName } from "../shared/sprite-export.js";
import { boxUp, copyTree, patient, writeJson } from "./boxes.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const notes = ctx => path.join(ctx.DATA_DIR, "exports.json"), dirOf = (ctx, name) => path.join(ctx.store.paths.exports, name);
const freeName = (ctx, name) => { const stem = name.replace(/_\d+$/, ""); let s = name; for (let n = 2; fs.existsSync(dirOf(ctx, s)); n++) s = `${stem}_${n}`; return s; };
/** (names that exportAsset makes of it) */
const folder = (asset, o) => safeFileName(String(o.exportName || "").trim() || asset.name);

export async function exportFrom(ctx, asset, options) {
  const { actions, ifTaken, ...o } = options || {};
  if (Array.isArray(actions) && asset.animations?.length) { asset = { ...asset, animations: asset.animations.filter(a => actions.includes(a.actionId || a.id)) }; if (!asset.animations.length) throw fail(400, "至少选一个动作"); }
  let name = folder(asset, o), replaced = null;
  if (!name || name.startsWith(".")) throw fail(400, "导出名不合法");
  if (fs.existsSync(dirOf(ctx, name))) {
    if (ifTaken === "new") { name = freeName(ctx, name); o.exportName = name; }
    // (a copy: what he exported for other engines stays where it is)
    if (ifTaken === "replace") replaced = boxUp(ctx, "exports", { name, note: readJson(notes(ctx), {})[name] || null }, box => patient(() => copyTree(dirOf(ctx, name), path.join(box, "files"))));
  }
  const r = await ctx.exportAsset(asset, o), all = readJson(notes(ctx), {});
  all[name] = { id: asset.id, asset: asset.name, at: Date.now(), actions: Array.isArray(asset.animations) ? [...new Set(asset.animations.map(a => a.action || a.name))] : [] };
  for (const k of Object.keys(all)) if (!fs.existsSync(dirOf(ctx, k))) delete all[k];
  try { writeJson(notes(ctx), all); } catch (err) { console.error(err); }
  return { ...r, name, replaced };
}

const TARGETS = ["generic", "roblox", "unity", "godot"];
export function listExports(ctx) {
  const all = readJson(notes(ctx), {}), dir = ctx.store.paths.exports;
  return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => {
    const n = all[e.name] || {}, subs = fs.readdirSync(path.join(dir, e.name), { withFileTypes: true }).filter(s => s.isDirectory()).map(s => s.name);
    const at = Math.max(n.at || 0, ...[path.join(dir, e.name), ...subs.map(s => path.join(dir, e.name, s))].map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));
    return { name: e.name, relDir: `exports/${e.name}`, at, targets: [...TARGETS.filter(t => subs.includes(t)), ...subs.filter(t => !TARGETS.includes(t))], id: n.id || null, asset: n.asset || "", actions: n.actions || [] };
  }).sort((a, b) => b.at - a.at);
}

export function restoreExport(ctx, box) {
  const name = freeName(ctx, box.name), note = box.info.note;
  patient(() => copyTree(path.join(box.dir, "files"), dirOf(ctx, name)));
  if (note) { const all = readJson(notes(ctx), {}); all[name] = note; writeJson(notes(ctx), all); }
  return { type: "export", id: null, name, text: `导出的「${box.name}」回来了${name === box.name ? "" : `，放在 ${name}`}` };
}
