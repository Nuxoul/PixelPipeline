// node pixel/test/heavy.test.mjs — heavy work in worker threads (lib/heavy.mjs): the same comes out with workers, without, when their file is missing and when they die;
// nobody waits for it; what is saved in the middle isn't lost; picture addresses (lib/stamp.mjs), the short list of the library. Temp folders only.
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
const sleep = ms => new Promise(r => setTimeout(r, ms)), CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-heavy-"));
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const kids = new Set();
let from = 14650;
async function server(name, code, env = {}) {
  while (!(await free(from))) from++;
  const port = from++, DATA = path.join(TMP, name), base = `http://127.0.0.1:${port}`, c = spawn(process.execPath, [path.join(code, "server.mjs")], { env: { ...process.env, PORT: String(port), PP_DATA_DIR: DATA, PP_VFX_URL: "http://127.0.0.1:9/app/", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  kids.add(c);
  let text = ""; c.stdout.on("data", d => { text += d; }); c.stderr.on("data", d => { text += d; });
  for (let i = 0; !text.includes("http://"); i++) { if (i > 150) throw new Error(`${name}: ${text}`); await sleep(100); }
  const call = async (method, p, body) => { const r = await fetch(base + p, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { name, base, DATA, call, out: () => text, stop: () => { c.kill(); kids.delete(c); } };
}
const f = side.f, png = "data:image/png;base64," + encodePng(f.w, f.h, f.rgba).toString("base64");
async function figure(s, name) {
  const id = (await s.call("POST", "/api/assets", { name, kind: "character", png })).body.asset.id, dir = path.join(s.DATA, "library", id);
  await s.call("PUT", `/api/character/${id}/work`, { settings: { v: 3, directions: 1, mirror: true }, actions: DEFAULT_ACTIONS, directions: { right: { png, status: "done" } }, cells: {} });
  return { id, dir };
}
const pictures = dir => { const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.png$/.test(e.name)) out.push(fs.readFileSync(p).toString("base64")); } }; walk(path.join(dir, "char")); return out.sort().join("\n"); };

try {
  // ── the same, whatever happens to the workers ──
  const copy = (name, worker) => { const to = path.join(TMP, `code-${name}`); fs.cpSync(CODE, path.join(to, "pixel"), { recursive: true, filter: p => !["test", "data", "node_modules", ".git"].includes(path.relative(CODE, p).split(path.sep)[0]) }); const w = path.join(to, "pixel", "lib", "heavy-worker.mjs"); if (worker === null) fs.rmSync(w); else fs.writeFileSync(w, worker); return path.join(to, "pixel"); };
  const dies = 'import { parentPort } from "node:worker_threads"; parentPort.on("message", () => process.exit(1)); parentPort.postMessage({ up: true });\n';
  const made = {};
  let S = null;
  for (const [name, code, env] of [["with", CODE, {}], ["without", CODE, { PP_WORKERS: "0" }], ["missing", copy("missing", null), {}], ["dying", copy("dying", dies), {}]]) {
    const s = await server(name, code, env), a = await figure(s, "小人"), cut = await s.call("POST", `/api/rig/${a.id}/slice`, {}), bake = await s.call("POST", `/api/rig/${a.id}/bake`, {});
    made[name] = pictures(a.dir);
    check(cut.status === 200 && bake.status === 200 && made[name].length > 1000, `${name}: cut and baked (${cut.status}, ${bake.status})`);
    if (name === "with") { S = s; const d = (await s.call("GET", "/api/doing")).body; check(d.workers > 0 && !d.off, `with: there are workers (${d.workers})`); } else s.stop();
  }
  for (const k of ["without", "missing", "dying"]) check(made[k] === made.with, `${k}: pixel for pixel the same as with workers`);

  // ── nobody waits, and nothing is lost in between ──
  const many = []; for (let i = 0; i < 4; i++) many.push(await figure(S, `忙 ${i}`));
  let worst = 0, on = true;
  const ping = (async () => { while (on) { const t = Date.now(); await (await fetch(`${S.base}/api/info`)).text(); worst = Math.max(worst, Date.now() - t); await sleep(10); } })();
  const done = await Promise.all(many.map(async a => [(await S.call("POST", `/api/rig/${a.id}/slice`, {})).status, (await S.call("POST", `/api/rig/${a.id}/bake`, {})).status]));
  on = false; await ping;
  check(done.flat().every(x => x === 200), `four at once: all cut and baked (${done.flat().join()})`);
  check(worst < 1000, `… meanwhile a small request waits ${worst} ms at most`);
  const a = many[0], R = (await S.call("GET", `/api/rig/${a.id}`)).body;
  // (an AI's cell comes while everything is being made into animations, at different moments: it is never baked over)
  const red = new Uint8ClampedArray(f.rgba); for (let i = 0; i < red.length; i += 4) if (red[i + 3]) red.set([255, 0, 0], i);
  const drawn = { png: "data:image/png;base64," + encodePng(f.w, f.h, red).toString("base64"), frameW: f.w, frameH: f.h, count: 1, cx: f.w >> 1, base: f.h - 1, status: "done", rawFile: "r20261208_abcd.png", prompt: "x" }, lost = [];
  for (const ms of [0, 10, 40, 90, 160, 300]) {
    const b = await figure(S, `中间 ${ms}`), W = `/api/character/${b.id}/work`;
    await S.call("POST", `/api/rig/${b.id}/slice`, {});
    const making = S.call("POST", `/api/character/${b.id}/ready`, {});
    await sleep(ms);
    const { work } = (await S.call("GET", `${W}?again`)).body, put = await S.call("PUT", W, { ...work, cells: { ...work.cells, "walk|right": drawn }, keep: true }), r = await making;
    const c = JSON.parse(fs.readFileSync(path.join(b.dir, "char", "work.json"))).cells["walk|right"], now = [path.join(b.dir, c.file || ""), path.join(b.dir, "char", c.file || "")].find(p => c.file && fs.existsSync(p));
    if (put.status !== 200 || ![200, 409].includes(r.status) || c.mode === "rig" || !now || c.count !== 1) lost.push(`${ms} ms: ${put.status} ${r.status} ${c.mode} ${c.count} ${c.file}`);
  }
  check(!lost.length, `a cell that is saved while it is being baked stays${lost.length ? `: ${lost.join("; ")}` : ""}`);

  // ── the same address never means another picture ──
  const part = R.rig.parts.find(p => p.url), u = new URL(part.url, S.base), file = path.join(S.DATA, decodeURIComponent(u.pathname).replace(/^\/data\//, ""));
  await sleep(300);
  const r1 = await fetch(u); await r1.arrayBuffer();
  check(r1.status === 200 && /immutable/.test(r1.headers.get("cache-control") || ""), `a picture by its address may be kept (${r1.headers.get("cache-control")})`);
  fs.writeFileSync(file, encodePng(f.w, f.h, f.rgba));
  const r2 = await fetch(u); await r2.arrayBuffer();
  check(r2.status === 409, `the file is another one now: the old address says so (${r2.status})`);

  // ── the library ──
  const l = (await S.call("GET", `/api/things/list?ids=${a.id},a_nobody`)).body, all = (await S.call("GET", "/api/things/list")).body.assets;
  check(l.assets.length === 1 && l.assets[0].id === a.id && JSON.stringify(l.gone) === '["a_nobody"]', "list?ids= gives these, and says who is gone");
  check(JSON.stringify(all.find(x => x.id === a.id)) === JSON.stringify(l.assets[0]) && l.assets[0].bones !== undefined, "… the same as in the whole list");
  check(!/Error/.test(S.out()), "the server has reported no errors");
} catch (err) { fails++; console.error(err); } finally {
  for (const c of kids) c.kill();
  await sleep(300);
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
