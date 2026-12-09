/**
 * PixelPipeline: what upstream's host (host/core-handlers.mjs) does with the disk and with things from outside, in the way this workbench does it. Not part of upstream.
 *   saveExport(body, { settings, projectsDir })   POST /api/export/save-local: pictures, sounds, films, zips and JSON into the export folder, never over a file, never into
 *                                                 the program or a hidden folder, and only what its name says it is
 *   exportFolder(dir, projectsDir)                the same rules for the folder in the settings → the path, or an Error with a sentence for him
 *   cardBin(projectsDir)                          { drop(id), restore(bin), list() }: deleted reference cards, in projects/.cards/.trash
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), PROGRAM = path.resolve(HERE, "..", ".."), WIN = process.platform === "win32", fail = (status, message) => Object.assign(new Error(message), { status });
const under = (parent, child) => { const a = WIN ? parent.toLowerCase() : parent, b = WIN ? child.toLowerCase() : child, rel = path.relative(a, b); return !rel || (!rel.startsWith("..") && !path.isAbsolute(rel)); };
/** (a folder that isn't there yet: the nearest one that is, by its real name) */
const real = p => { let d = p, rest = []; for (;;) { try { return path.join(fs.realpathSync.native(d), ...rest); } catch { const up = path.dirname(d); if (up === d) return p; rest.unshift(path.basename(d)); d = up; } } };

export function exportFolder(dir, projectsDir) {
  const s = String(dir ?? "").trim();
  if (!path.isAbsolute(s) || s.includes("\u0000")) throw fail(400, "导出文件夹要写完整路径，比如 D:\\导出");
  if (/^[\\/]{2}/.test(s)) throw fail(400, "导出文件夹要在这台电脑上，不能是网络地址");
  const full = real(path.resolve(s)), projects = real(projectsDir), root = real(PROGRAM);
  if (under(projects, full) ? path.relative(projects, full).split(/[\\/]/).some(p => p.startsWith(".")) : under(root, full)) throw fail(400, "不能导出到工作台自己的程序文件夹里，换一个文件夹");
  if (full.split(/[\\/]/).some(p => /^\.[^.]/.test(p)) && !under(projects, full)) throw fail(400, "不能导出到隐藏的文件夹里，换一个");
  if (fs.existsSync(full) && !fs.statSync(full).isDirectory()) throw fail(400, "那不是文件夹");
  return full;
}

const is = (b, at, text) => b.toString("latin1", at, at + text.length) === text, TYPES = {
  png: b => b.length > 33 && b.readUInt32BE(0) === 0x89504e47, gif: b => is(b, 0, "GIF8"), webp: b => is(b, 0, "RIFF") && is(b, 8, "WEBP"), wav: b => is(b, 0, "RIFF") && is(b, 8, "WAVE"), mp4: b => is(b, 4, "ftyp"), mov: b => is(b, 4, "ftyp"), zip: b => is(b, 0, "PK"),
  json: b => { try { JSON.parse(b.toString("utf8")); return true; } catch { return false; } }, txt: b => !b.includes(0)
};
export function saveExport(body, { settings, projectsDir }) {
  const raw = path.basename(String(body?.filename || "").replace(/\\/g, "/")).replace(/[\u0000-\u001f\\/:*?"<>|]+/g, "_").replace(/^\.+|[. ]+$/g, "").slice(-120), ext = path.extname(raw).slice(1).toLowerCase(), base = raw.slice(0, raw.length - ext.length - 1);
  if (!base || !Object.hasOwn(TYPES, ext)) throw fail(400, `只能导出 ${Object.keys(TYPES).join("、")} 文件`);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) throw fail(400, "这个名字 Windows 不让用，换一个");
  const buf = Buffer.from(String(body?.base64 || "").replace(/^data:[^,]*;base64,/, ""), "base64");
  if (!buf.length || !TYPES[ext](buf)) throw fail(400, `内容不是 ${ext} 文件，没有存`);
  const sub = typeof body?.subdir === "string" ? body.subdir.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) : "", dir = exportFolder(path.join(exportFolder(typeof body?.exportDir === "string" && body.exportDir.trim() ? body.exportDir : settings.exportDir, projectsDir), sub), projectsDir);
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; n < 10000; n++) {
    const to = path.join(dir, `${base}${n === 1 ? "" : ` ${n}`}.${ext}`);
    try { fs.writeFileSync(to, buf, { flag: "wx" }); return { ok: true, savedPath: to, exportDir: dir }; } catch (err) { if (err.code !== "EEXIST") throw fail(400, `存不进「${dir}」：${err.code === "EACCES" || err.code === "EPERM" ? "没有权限" : err.message}`); }
  }
  throw fail(409, "同名的文件太多了，换个名字");
}

export function cardBin(projectsDir) {
  const root = path.join(projectsDir, ".cards"), trash = path.join(root, ".trash"), NAME = /^[a-z0-9_]{1,64}$/, BIN = /^(\d{10,16})_([a-z0-9_]{1,64})$/, nameOf = d => { try { return String(JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")).name || "").slice(0, 80); } catch { return ""; } };
  return {
    drop(id) {
      const full = path.join(root, id);
      if (!NAME.test(id) || !fs.existsSync(full)) throw fail(400, "自带的参考卡不能删，只能删自己加的");
      fs.mkdirSync(trash, { recursive: true });
      let at = Date.now();
      while (fs.existsSync(path.join(trash, `${at}_${id}`))) at++;
      fs.renameSync(full, path.join(trash, `${at}_${id}`));
      return { ok: true, deleted: id, bin: `${at}_${id}` };
    },
    list: () => ({ ok: true, items: (fs.existsSync(trash) ? fs.readdirSync(trash) : []).map(n => BIN.exec(n)).filter(Boolean).sort((a, b) => b[1] - a[1]).map(m => ({ bin: m[0], id: m[2], name: nameOf(path.join(trash, m[0])) || m[2], at: new Date(+m[1]).toISOString() })) }),
    restore(bin) {
      const m = BIN.exec(String(bin || "")), from = m && path.join(trash, m[0]);
      if (!m || !fs.existsSync(from)) throw fail(404, "回收站里没有这张卡了");
      if (fs.existsSync(path.join(root, m[2]))) throw fail(409, "已经有一张同名的卡了，先删掉或者改名");
      fs.renameSync(from, path.join(root, m[2]));
      return { ok: true, id: m[2] };
    }
  };
}
