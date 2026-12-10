// node pixel/test/atlas-job.test.mjs — 合批 as a job (lib/atlas-job.mjs, atlas-build.mjs): the same bytes as in one go, how far it is, 停下, a worker that is missing,
// dies or hangs: a plain message, the server goes on, the last atlas stays as it was. Temp folders, own ports.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { DEFAULT_ACTIONS } from "../shared/character.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-atlasjob-"));
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const kids = new Set();
let from = 14670;
async function server(code, DATA, env = {}) {
  while (!(await free(from))) from++;
  const port = from++, base = `http://127.0.0.1:${port}`, c = spawn(process.execPath, [path.join(code, "server.mjs")], { env: { ...process.env, PORT: String(port), PP_DATA_DIR: DATA, PP_VFX_URL: "http://127.0.0.1:9/app/", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  kids.add(c);
  let text = ""; c.stdout.on("data", d => { text += d; }); c.stderr.on("data", d => { text += d; });
  for (let i = 0; !text.includes("http://"); i++) { if (i > 150) throw new Error(text); await sleep(100); }
  const call = async (method, p, body) => { const r = await fetch(base + p, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { base, call, out: () => text, alive: () => c.exitCode === null, stop: () => { c.kill(); kids.delete(c); } };
}
const url = f => "data:image/png;base64," + encodePng(f.w, f.h, f.rgba).toString("base64");
const tree = dir => { const o = {}; const w = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) w(p); else o[path.relative(dir, p).replace(/\\/g, "/")] = fs.readFileSync(p).toString("base64"); } }; if (fs.existsSync(dir)) w(dir); return o; };
const OPTIONS = { name: "test", targets: ["generic", "roblox", "unity", "godot"], padding: 1, maxSize: 256, pow2: true, frames: "all", unity: { pixelsPerUnit: 16 }, godot: { resDir: "res://pixel_assets" } };
async function follow(S, j, seen = []) { while (["waiting", "running"].includes(j.state)) { seen.push(j.step); await sleep(60); j = (await S.call("GET", `/api/atlas/job/${j.id}`)).body.job; } return j; }

try {
  // ── characters with baked animations (with layers), and a plain picture ──
  const DATA = path.join(TMP, "数据"), S = await server(CODE, DATA), ids = [];
  for (let i = 0; i < 3; i++) {
    const id = (await S.call("POST", "/api/assets", { name: `骑士 ${i}`, kind: "character", png: url(side.f) })).body.asset.id;
    await S.call("PUT", `/api/character/${id}/work`, { settings: { v: 3, directions: 1, mirror: true }, actions: DEFAULT_ACTIONS, directions: { right: { png: url(side.f), status: "done" } }, cells: {} });
    await S.call("POST", `/api/rig/${id}/slice`, {});
    await S.call("POST", `/api/character/${id}/ready`, {});
    ids.push(id);
  }
  ids.push((await S.call("POST", "/api/assets", { name: "石头", kind: "prop", png: url(side.f) })).body.asset.id);
  const assets = ids.map(id => JSON.parse(fs.readFileSync(path.join(DATA, "library", id, "asset.json"), "utf8")));
  check(assets.slice(0, 3).every(a => a.animations?.length && a.animations.some(x => x.layers)), `3 个人物有动画（分层），1 张单图`);

  // ── the same bytes as all in one go (heavy-jobs.mjs atlas, the way before) ──
  const J = await import("../lib/heavy-jobs.mjs");
  const packed = a => { const files = (a.animations?.length ? a.animations.flatMap(x => [x.file, x.layers?.back, x.layers?.front]) : [a.versions.at(-1).file]).filter(Boolean); return { asset: a, files: new Map(files.map(f => [f, fs.readFileSync(path.join(DATA, "library", a.id, f))])) }; };
  const before = J.atlas(assets.map(packed), { name: "test", options: OPTIONS }), want = Object.fromEntries(before.files.map(f => [f.path, Buffer.from(f.data ?? f.text).toString("base64")]));
  const r = await S.call("POST", "/api/atlas", { assetIds: ids, options: OPTIONS }), out = path.join(DATA, "exports", "atlas_test"), got = tree(out);
  check(r.status === 200 && r.body.summary.pages.length > 1, `等它做完：${r.body.summary?.sprites} 张小图、${r.body.summary?.pages.length} 张大图`);
  check(JSON.stringify(Object.keys(got).sort()) === JSON.stringify(Object.keys(want).sort()) && Object.keys(want).every(k => got[k] === want[k]), `和以前一次做完的一字不差（${Object.keys(want).length} 个文件）`);
  check(JSON.stringify(r.body.files) === JSON.stringify(before.files.map(f => f.path)) && JSON.stringify(r.body.summary) === JSON.stringify(before.summary), "文件的顺序、汇总也一样");

  // ── how far it is ──
  let j = (await S.call("POST", "/api/atlas", { assetIds: ids, options: OPTIONS, start: true })).body.job;
  check(j && j.id && ["waiting", "running"].includes(j.state), `start：马上回答（${j?.state}）`);
  const seen = []; j = await follow(S, j, seen);
  check(j.state === "done" && j.result.files.length === Object.keys(want).length && JSON.stringify(tree(out)) === JSON.stringify(got), `跟着它到做完：${[...new Set(seen)].join(" → ")}`);
  check(/合批好了/.test(j.text) && j.result.relDir === "exports/atlas_test", `说文件在哪：${j.result.relDir}`);
  check((await S.call("GET", "/api/atlas/job/atlas_nobody")).status === 404, "没有的合批：404，说清楚");

  // ── 停下: the last one stays ──
  const was = tree(out);
  j = (await S.call("POST", "/api/atlas", { assetIds: ids, options: { ...OPTIONS, padding: 3 }, start: true })).body.job;
  const st = (await S.call("POST", `/api/atlas/job/${j.id}/stop`, {})).body.job;
  j = await follow(S, st);
  check(j.state === "stopped" && /停下了/.test(j.text), `停下：${j.state}，「${j.text}」`);
  check(JSON.stringify(tree(out)) === JSON.stringify(was), "上次合批的文件一个没动");
  check(!fs.existsSync(path.join(DATA, ".atlas-tmp")) || !fs.readdirSync(path.join(DATA, ".atlas-tmp")).length || (await sleep(800), !fs.readdirSync(path.join(DATA, ".atlas-tmp")).length), "临时文件夹清掉了");
  // two at once: one after the other
  const a1 = (await S.call("POST", "/api/atlas", { assetIds: ids, options: OPTIONS, start: true })).body.job, a2 = (await S.call("POST", "/api/atlas", { assetIds: ids.slice(0, 2), options: { ...OPTIONS, name: "two" }, start: true })).body.job;
  const [e1, e2] = await Promise.all([follow(S, a1), follow(S, a2)]);
  check(e1.state === "done" && e2.state === "done" && a2.state === "waiting", `两个一起：第二个先排队（${a2.state}），都做完`);
  S.stop();

  // ── workers that are missing, die, hang ──
  const copy = (name, worker) => { const to = path.join(TMP, `code-${name}`, "pixel"); fs.cpSync(CODE, to, { recursive: true, filter: p => !["test", "data", "node_modules", ".git"].includes(path.relative(CODE, p).split(path.sep)[0]) }); const w = path.join(to, "lib", "atlas-worker.mjs"); if (worker === null) fs.rmSync(w); else fs.writeFileSync(w, worker); return to; };
  const again = async (code, env = {}) => { const D = path.join(TMP, `d${from}`); fs.cpSync(DATA, D, { recursive: true, filter: () => true }); /* (a filter: without one Node 24 on Windows ends the process on non-ASCII paths) */ const s = await server(code, D, env); const x = await follow(s, (await s.call("POST", "/api/atlas", { assetIds: ids, options: { ...OPTIONS, padding: 2 }, start: true })).body.job); const info = await s.call("GET", "/api/info"); s.stop(); return { j: x, alive: info.status === 200, same: JSON.stringify(tree(path.join(D, "exports", "atlas_test"))) === JSON.stringify(got), out: s.out() }; };
  let x = await again(copy("missing", null));
  check(x.j.state === "done" && x.alive, `合批的线程没有（文件丢了）：在主线程做完（${x.j.state}）`);
  x = await again(copy("dies", 'import { parentPort } from "node:worker_threads"; parentPort.on("message", () => process.exit(1)); parentPort.postMessage({ up: true });\n'));
  check(x.j.state === "failed" && /内存不够/.test(x.j.error) && /少选一些/.test(x.j.error) && x.alive && x.same, `线程死了：「${x.j.error?.slice(0, 40)}…」，工作台还在，上次的文件没动`);
  x = await again(copy("hangs", 'import { parentPort } from "node:worker_threads"; parentPort.on("message", () => {}); parentPort.postMessage({ up: true });\n'), { PP_ATLAS_STALL: "1500" });
  check(x.j.state === "failed" && /卡住了/.test(x.j.error) && /没有进展/.test(x.j.error) && x.alive && x.same, `卡住不动：「${x.j.error?.slice(0, 40)}…」，工作台还在，上次的文件没动`);
  x = await again(CODE, { PP_WORKERS: "0" });
  check(x.j.state === "done", "PP_WORKERS=0 也能合");
} catch (err) { fails++; console.error(err); } finally {
  for (const c of kids) c.kill();
  await sleep(400);
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\n全部通过");
process.exit(fails ? 1 : 0);
