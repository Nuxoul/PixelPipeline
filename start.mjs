#!/usr/bin/env node
/**
 * 一次启动两个工作台：技能特效（vfx/）和像素（pixel/），看着它们，然后打开浏览器。
 *   node start.mjs            （start.cmd / start.sh 就是调这个）
 *   node start.mjs --no-open  不自动开浏览器
 *   node start.mjs --check    只试一下代码能不能用（重启之前先跑这个），不开服务、不碰数据
 * 已经开着的话不会再开一份，只把页面打开。环境变量 PP_PIXEL_PORT、PP_VFX_PORT 换端口（平时不用）。
 *
 * Restarting (pixel/lib/restart.mjs says how the servers do their part): a page asks its server, the server asks here. First the new code is tried out in a
 * process of its own, then both servers have to say that nothing is being worked on, then both end and are started again on the same ports, so the pages
 * find them where they were. A server that dies by itself is started again too. When this file itself is newer, the new one takes over.
 *
 * Started by the program in the tray (tools/app, PP_APP=1): lines for it on stdout begin with "@@ " and are JSON: { pixel, vfx } ready, { already: url },
 * { taken: port }, { busy: [中文] }, { free: true }, { failed: 中文 }; on stdin it says "restart", "ask" (is something being worked on?), "quit" (answers busy too) or "quit now".
 * Its end of the pipe closed = it is gone, so this ends too.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const ME = fileURLToPath(import.meta.url), ROOT = path.dirname(ME), APP = process.env.PP_APP === "1", has = a => process.argv.includes(a);
const AGAIN = 75, sleep = ms => new Promise(r => setTimeout(r, ms));
const tell = obj => { if (APP) process.stdout.write(`@@ ${JSON.stringify(obj)}\n`); };
const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  const text = `需要 Node.js 20 以上，现在是 ${process.versions.node}。去 https://nodejs.org 装新版。`;
  console.error(text);
  tell({ failed: text });
  process.exit(1);
}

if (has("--check")) {
  // (an empty data folder: nothing of his is even opened)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pp-check-"));
  process.env.PP_DATA_DIR = tmp;
  let bad = 0;
  try {
    const lib = path.join(ROOT, "pixel/lib");
    for (const f of [path.join(ROOT, "pixel/server.mjs"), ...fs.readdirSync(lib).filter(n => n.endsWith(".mjs")).map(n => path.join(lib, n)), path.join(ROOT, "vfx/vfx-studio/server.mjs")]) await import(pathToFileURL(f).href);
  } catch (err) { bad = 1; console.error(String(err?.stack || err).split("\n").slice(0, 4).join("\n")); }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(bad);
}

// ─── the two servers ───────────────────────────────────────────────────────────

const { PORT: _, ...env0 } = process.env;   // (a PORT meant for something else would send both to the same one)
const SIDES = {
  vfx: { label: "特效", args: ["vfx-studio/server.mjs"], cwd: path.join(ROOT, "vfx"), url: /http:\/\/127\.0\.0\.1:(\d+)\/app\//, want: +process.env.PP_VFX_PORT || 4180, given: Boolean(process.env.PP_VFX_PORT) },
  pixel: { label: "像素", args: ["server.mjs"], cwd: path.join(ROOT, "pixel"), url: /http:\/\/127\.0\.0\.1:(\d+)\//, want: +process.env.PP_PIXEL_PORT || 4280, given: Boolean(process.env.PP_PIXEL_PORT) }
};
let quitting = false, turning = false;

const inUse = port => new Promise(r => { const s = net.connect({ port, host: "127.0.0.1" }); s.once("connect", () => { s.destroy(); r(true); }); s.once("error", () => r(false)); });

/** → its address, or null when it didn't come up */
function run(side) {
  const S = SIDES[side];
  return new Promise(resolve => {
    const p = S.child = spawn(process.execPath, S.args, {
      cwd: S.cwd, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true,
      // started again: exactly where it was, the pages are waiting there
      env: { ...env0, PP_SUPERVISED: "1", ...(S.port || S.given ? { PORT: String(S.port || S.want) } : {}), ...(side === "pixel" ? { PP_VFX_URL: process.env.PP_VFX_URL || SIDES.vfx.address || "http://127.0.0.1:4180/app/" } : {}) }
    });
    S.since = Date.now();
    let found = false;
    const timer = setTimeout(() => { if (!found) resolve(null); }, 15000);
    const onLine = line => {
      if (!line.trim()) return;
      console.log(`[${S.label}] ${line}`);
      const m = !found && S.url.exec(line);
      if (m) { found = true; clearTimeout(timer); S.port = +m[1]; S.address = m[0]; resolve(m[0]); }
    };
    for (const s of [p.stdout, p.stderr]) readline.createInterface({ input: s }).on("line", onLine);
    p.on("message", m => onMessage(side, m));
    p.on("error", err => { console.log(`[${S.label}] ${err.message}`); clearTimeout(timer); resolve(null); });
    p.on("exit", code => {
      if (S.child === p) S.child = null;
      clearTimeout(timer);
      resolve(null);
      if (quitting || turning) return;
      console.log(`[${S.label}] 已退出（${code}）`);
      fellOver(side);
    });
  });
}

/** it ended by itself: again, but not for ever */
async function fellOver(side) {
  const S = SIDES[side];
  S.falls = [...(S.falls || []).filter(t => Date.now() - t < 60000), Date.now()];
  if (!S.port) return;   // it never came up: what it said is in the window
  if (S.falls.length > 4) { const text = `${S.label}工作台一直起不来，看看上面的报错。`; console.log(text); tell({ failed: text }); return; }
  await sleep(400 * S.falls.length);
  if (!quitting && !turning && !S.child) { console.log(`[${S.label}] 重新打开…`); await run(side); }
}

// ─── restart ───────────────────────────────────────────────────────────────────

const replies = new Map();   // side → what it says to "hold"
function onMessage(side, m) {
  if (m?.pp === "held" || m?.pp === "busy") { replies.get(side)?.(m); replies.delete(side); }
  else if (m?.pp === "restart") restart(side);
  else if (m?.pp === "answered") answered?.();
}
let answered = null;

const ask = side => new Promise(r => {
  const c = SIDES[side].child;
  if (!c?.connected) return r({ pp: "held" });   // not there: nothing to wait for
  replies.set(side, r);
  c.send({ pp: "hold" });
  setTimeout(() => { if (replies.get(side) === r) { replies.delete(side); r({ pp: "busy", list: [`${SIDES[side].label}工作台正忙`] }); } }, 5000);
});
const say = (side, m) => { const c = SIDES[side].child; if (c?.connected) c.send(m); };

/** both servers stop taking work → [] , or what is being worked on (then both go on) */
async function hold() {
  const r = await Promise.all(["pixel", "vfx"].map(ask)), busy = [...new Set(r.flatMap(x => (x.pp === "busy" ? x.list : [])))];
  if (busy.length) for (const s of ["pixel", "vfx"]) say(s, { pp: "go on" });
  return busy;
}

function tryNewCode() {
  return new Promise(resolve => {
    const p = spawn(process.execPath, [ME, "--check"], { cwd: ROOT, env: { ...env0, PP_APP: "" }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", d => { err += d; });
    const t = setTimeout(() => p.kill(), 30000);
    p.on("error", e => { clearTimeout(t); resolve(e.message); });
    p.on("exit", code => { clearTimeout(t); resolve(code === 0 ? "" : err.trim() || "试跑没有通过"); });
  });
}

/** from: the server whose page asked, null = the tray */
async function restart(from) {
  const answer = a => { if (from) say(from, { pp: "answer", answer: a }); else if (a.busy) tell({ busy: a.busy }); else if (!a.ok) tell({ failed: a.error }); };
  if (turning) return answer({ ok: false, busy: ["正在重启"] });
  turning = true;
  try {
    const broken = await tryNewCode();
    if (broken) { console.log(`新的代码有问题，没有重启：\n${broken}`); return answer({ ok: false, broken: true, error: `新的代码有问题，没有重启，现在的照常能用。${broken.split("\n").find(l => /Error/.test(l)) || broken.split("\n")[0]}`.slice(0, 400) }); }
    const busy = await hold();
    if (busy.length) return answer({ ok: false, busy });
    const left = from && new Promise(r => { answered = r; });
    answer({ ok: true });
    if (left) await Promise.race([left, sleep(3000)]);
    answered = null;
    console.log("重启…");
    await stopBoth();
    if (fs.readFileSync(ME, "utf8") !== mine) return takeOver();
    await run("vfx");
    await run("pixel");
    tell({ pixel: SIDES.pixel.address, vfx: SIDES.vfx.address, again: true });
    console.log("重启好了。");
  } finally {
    turning = false;
    // one of them didn't come up (a port that isn't free yet): like one that ended by itself
    for (const s of ["vfx", "pixel"]) if (!quitting && !handed && !SIDES[s].child && SIDES[s].port) fellOver(s);
  }
}
const mine = fs.readFileSync(ME, "utf8");

/** both end; their ports are free afterwards */
async function stopBoth() {
  await Promise.all(["pixel", "vfx"].map(async s => {
    const S = SIDES[s], c = S.child;
    if (c) {
      const gone = new Promise(r => c.once("exit", r));
      say(s, { pp: "end" });
      if (await Promise.race([gone.then(() => false), sleep(4000).then(() => true)])) { c.kill(); await Promise.race([gone, sleep(3000)]); }
    }
    for (let i = 0; S.port && i < 50 && await inUse(S.port); i++) await sleep(100);
  }));
}

/** this file is newer: the new one does the work from now on, on the same ports, in the same window */
let handed = null;
function takeOver() {
  handed = spawn(process.execPath, [ME, "--no-open", "--again"], { cwd: ROOT, stdio: ["inherit", "inherit", "inherit", "ipc"], windowsHide: true, env: { ...process.env, ...(SIDES.pixel.port ? { PP_PIXEL_PORT: String(SIDES.pixel.port) } : {}), ...(SIDES.vfx.port ? { PP_VFX_PORT: String(SIDES.vfx.port) } : {}) } });
  input?.close();
  process.stdin.pause();
  handed.on("exit", code => process.exit(code ?? 0));
}

// ─── start ─────────────────────────────────────────────────────────────────────

function openBrowser(url) {
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore", windowsHide: true }).unref(); } catch { /* ignore */ }
}
const open = url => { if (url && !has("--no-open")) openBrowser(url); };

/** who answers on the pixel workbench's port: { url } = this very workbench, { other: true } = something else, null = nobody */
async function already() {
  const port = SIDES.pixel.want, url = `http://127.0.0.1:${port}/`;
  if (!(await inUse(port))) return null;
  try {
    const i = await (await fetch(`${url}api/info`, { signal: AbortSignal.timeout(4000) })).json(), same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
    if (i?.dataDir && (i.root ? same(i.root, ROOT) : same(i.dataDir, process.env.PP_DATA_DIR || path.join(ROOT, "pixel/data")))) return { url };
  } catch { /* not ours */ }
  return { other: true };
}

let input = null;
async function quit(now) {
  if (quitting) return;
  if (handed) { handed.kill("SIGTERM"); return; }   // the new one does it; this ends with it
  if (!now) { const busy = await hold(); if (busy.length) { tell({ busy, quit: true }); return; } }
  quitting = true;
  await stopBoth();
  process.exit(0);
}

const there = has("--again") ? null : await already();
if (there?.url) {
  console.log(`已经开着了：${there.url}`);
  tell({ already: there.url });
  open(there.url);
  process.exit(0);
}
if (there?.other && APP) { tell({ taken: SIDES.pixel.want }); process.exit(3); }

if (APP) {
  input = readline.createInterface({ input: process.stdin });
  input.on("line", l => { const w = l.trim(); if (w === "restart") restart(null); else if (w === "ask") hold().then(busy => { if (busy.length) tell({ busy, quit: true }); else { for (const s of ["pixel", "vfx"]) say(s, { pp: "go on" }); tell({ free: true }); } }); else if (w === "quit") quit(false); else if (w === "quit now") quit(true); });
  input.on("close", () => { if (!handed) quit(true); });
}
// taken over from an older start.mjs that is ended now: this one too
if (has("--again") && process.send) process.on("disconnect", () => quit(true));
process.on("SIGINT", () => quit(true));
process.on("SIGTERM", () => quit(true));

const vfxUrl = await run("vfx"), pixelUrl = await run("pixel");
if (!handed) {
  console.log("");
  console.log(`  像素工作台：${pixelUrl || "（没起来，看上面的报错）"}`);
  console.log(`  技能特效工作台：${vfxUrl || "（没起来，看上面的报错）"}`);
  console.log(APP ? "" : "  关掉这个窗口两个都会停。");
  if (pixelUrl) tell({ pixel: pixelUrl, vfx: vfxUrl });
  else tell({ failed: "像素工作台没起来，看日志里的报错。" });
  open(pixelUrl);
}
