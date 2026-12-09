/**
 * Small things in the recycle bin: an action of a character, a version of a picture, a picture an AI drew, a motion of his, drawn cells he gave up for the skeleton's, an export. Each in a box of its own:
 *   data/trash/<type>/<time>/info.json  { type, name, at (ms), … what the one who put it there needs } and its files
 *   boxUp(ctx, type, info, fill)   fill(dir) puts the files in; it throws = nothing has happened → key "<type>:<time>"
 *   boxes(ctx)                     all of them: [{ key, type, name, at, dir, info }]      openBox(ctx, key) → one or null      dropBox(box)
 * who takes them out again: things.mjs (restore), with the functions of action-routes.mjs, versions.mjs, motion-routes.mjs, ready.mjs, exports.mjs.
 */
import fs from "node:fs";
import path from "node:path";

export const BOXES = ["actions", "versions", "raws", "motions", "cells", "exports"];
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const held = err => ["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(err.code);
/** Windows: a virus scanner holds new files for a moment, an open folder for longer */
const inUse = () => Object.assign(new Error("文件正被别的程序占着（文件夹开着？），什么都没改，等一下再试"), { status: 423 });
export function patient(f) { for (let i = 0; ; i++) try { return f(); } catch (err) { if (!held(err)) throw err; if (i >= 6) throw inUse(); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); } }
/**
 * a folder with everything in it. Never fs.cpSync: without a filter it ends the whole server on Windows (Node 24) as soon as a name in the path isn't ASCII.
 * skip: (file) → leave it out;  over: false = what is there already stays
 */
export function copyTree(from, to, { skip = null, over = true } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (skip?.(a)) continue;
    if (e.isDirectory()) copyTree(a, b, { skip, over });
    else if (e.isFile() && (over || !fs.existsSync(b))) fs.copyFileSync(a, b);
  }
}
export function writeJson(file, obj) { const tmp = `${file}.tmp${process.pid}`; try { fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8"); patient(() => fs.renameSync(tmp, file)); } catch (err) { try { fs.rmSync(tmp, { force: true }); } catch { /* it was never written */ } throw held(err) ? inUse() : err; } }

export function boxUp(ctx, type, info, fill) {
  const root = path.join(ctx.store.paths.trash, type);
  fs.mkdirSync(root, { recursive: true });
  let at = Date.now();
  for (;; at++) try { fs.mkdirSync(path.join(root, String(at))); break; } catch (err) { if (err.code !== "EEXIST") throw err; }
  const dir = path.join(root, String(at));
  try { fs.writeFileSync(path.join(dir, "info.json"), JSON.stringify({ ...info, type, at }, null, 2), "utf8"); fill?.(dir); } catch (err) { fs.rmSync(dir, { recursive: true, force: true }); throw err; }
  return `${type}:${at}`;
}
export function boxes(ctx) {
  return BOXES.flatMap(type => { const root = path.join(ctx.store.paths.trash, type); return (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(n => /^\d{10,16}$/.test(n)).map(n => { const dir = path.join(root, n), info = readJson(path.join(dir, "info.json"), null); return info && { key: `${type}:${n}`, type, name: String(info.name || ""), at: +n, dir, info }; }).filter(Boolean); });
}
export const openBox = (ctx, key) => { const m = /^([a-z]+):(\d{10,16})$/.exec(String(key)); if (!m || !BOXES.includes(m[1])) return null; const dir = path.join(ctx.store.paths.trash, m[1], m[2]), info = readJson(path.join(dir, "info.json"), null); return info && { key, type: m[1], name: String(info.name || ""), at: +m[2], dir, info }; };
export const dropBox = b => { try { fs.rmSync(b.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 }); } catch { /* an empty entry: nothing of it is used any more */ } };
