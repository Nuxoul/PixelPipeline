#!/usr/bin/env node
/**
 * 打一个能发给同事的包：node tools/pack/pack.mjs [输出文件夹，默认 out/release]
 * Windows, with the .NET Framework (it is part of Windows) and git. → 像素工作台-<日期>-<提交>.zip: unpack, double click, nothing to install (Node.js is in it).
 *
 * Only files that are committed go in, and only from the folders below: never pixel/data (pictures, the keys), vfx/vfx-studio/projects (his effects, the AI key), out, docs, tests.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "..", ".."), OUT = path.resolve(process.argv[2] || path.join(ROOT, "out", "release")), NAME = "像素工作台";
const git = (...a) => execFileSync("git", ["-c", "core.quotepath=off", ...a], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 });
const TAKE = /^(start\.mjs|start\.cmd|mcp\/|pixel\/(server\.mjs|lib\/|presets\/|shared\/|web\/)|vfx\/)/, LEAVE = /^vfx\/(docs\/|\.git)|(^|\/)(projects|data|test|tests|node_modules)\/|(^|\/)(services\.json|\.ai-config\.json|[^/]*\.local\.json)$|\.log$/;

if (process.platform !== "win32") throw new Error("要在 Windows 上打包：里面有给 Windows 编的程序");
const dirty = git("status", "--porcelain").trim();
if (dirty) throw new Error(`还有没提交的改动，先提交再打包：\n${dirty}`);

const dir = path.join(OUT, NAME);
fs.rmSync(dir, { recursive: true, force: true });
const put = (from, to) => { const f = path.join(dir, to); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(from, f); };
for (const f of git("ls-files", "-z").split("\0").filter(f => f && TAKE.test(f) && !LEAVE.test(f))) put(path.join(ROOT, f), f);
put(process.execPath, "runtime/node.exe");
put(path.join(HERE, "node-LICENSE.txt"), "runtime/LICENSE.txt");
fs.writeFileSync(path.join(dir, "使用说明.txt"), `\ufeff${fs.readFileSync(path.join(HERE, "使用说明.txt"), "utf8").replace(/^\ufeff/, "").replace(/\r?\n/g, "\r\n")}`);

// the program, from the source that is committed (build.cmd writes it two folders up)
for (const f of ["app.ico", "app.manifest", "build.cmd", "launcher.cs"]) put(path.join(ROOT, "tools", "app", f), `tools/app/${f}`);
execFileSync("cmd.exe", ["/d", "/c", path.join(dir, "tools", "app", "build.cmd")], { stdio: "inherit" });
fs.rmSync(path.join(dir, "tools"), { recursive: true });
if (!fs.existsSync(path.join(dir, `${NAME}.exe`))) throw new Error("没编出 exe");

// ─── zip (names in UTF-8) ──────────────────────────────────────────────────────
const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort();
const now = new Date(), p2 = n => String(n).padStart(2, "0"), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
const parts = [], central = []; let at = 0;
for (const f of files) {
  const data = fs.readFileSync(f), z = zlib.deflateRawSync(data, { level: 9 }), name = Buffer.from(`${NAME}/${path.relative(dir, f).split(path.sep).join("/")}`, "utf8"), h = Buffer.alloc(26);
  h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8); h.writeUInt32LE(zlib.crc32(data), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 22);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(at, 42);
  parts.push(Buffer.from("PK\x03\x04", "latin1"), h, name, z); central.push(c, name); at += 4 + h.length + name.length + z.length;
}
const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
const zip = path.join(OUT, `${NAME}-${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${git("rev-parse", "--short", "HEAD").trim()}.zip`);
fs.writeFileSync(zip, Buffer.concat([...parts, cd, end]));
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${files.length} 个文件，${(fs.statSync(zip).size / 1048576).toFixed(1)} MB\n${zip}`);
