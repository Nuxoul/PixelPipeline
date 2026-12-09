// node pixel/test/ready.test.mjs — baking, saving into the asset and exporting as one step (lib/ready.mjs), 「换成骨骼的」, 回到以前的样子 (lib/rig-before.mjs), exports (lib/exports.mjs).
// Above all: what an AI or he himself has drawn survives everything. Temp data folder, a copy of the VFX workbench without projects, behind a door that can be slow.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { slimeFigure } from "./bodies/slime-figures.mjs";
import { connect } from "./mcp-client.mjs";
import { DEFAULT_ACTIONS } from "../shared/character.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), sleep = ms => new Promise(r => setTimeout(r, ms));
const HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-ready-")), DATA = path.join(TMP, "数据"), VFX = path.join(TMP, "vfx-studio");
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14600; p <= 14640 && ports.length < 3; p++) if (await free(p)) ports.push(p);
const [PORT, VPORT, DOOR] = ports, BASE = `http://127.0.0.1:${PORT}`, kids = new Set();
const start = (file, env, ready) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [file], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  kids.add(c);
  let text = "";
  const on = d => { text += d; if (text.includes(ready)) resolve(c); };
  c.stdout.on("data", on); c.stderr.on("data", on);
  c.on("exit", code => { kids.delete(c); reject(new Error(`${path.basename(file)} 没启动（${code}）：${text}`)); });
});
async function call(method, p, body, headers = {}) {
  const r = await fetch(BASE + p, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const url = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");
const tree = dir => { const out = {}; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f).replace(/\\/g, "/")] = `${fs.statSync(f).mtimeMs} ${fs.readFileSync(f).toString("base64")}`; } }; if (fs.existsSync(dir)) walk(dir); return out; };
const bytes = f => { try { return fs.readFileSync(f).toString("base64"); } catch { return null; } };
let slow = 0, door = null;

try {
  const from = path.join(HERE, "..", "..", "vfx", "vfx-studio");
  fs.cpSync(from, VFX, { recursive: true, filter: f => path.relative(from, f).split(path.sep)[0] !== "projects" });
  fs.copyFileSync(path.join(from, "..", "package.json"), path.join(TMP, "package.json"));
  await start(path.join(VFX, "server.mjs"), { PORT: String(VPORT), VFX_AI_CONFIG: path.join(TMP, "ai.json") }, "http://");
  door = http.createServer(async (q, a) => { if (slow) await sleep(slow); const p = http.request({ host: "127.0.0.1", port: VPORT, path: q.url, method: q.method, headers: { ...q.headers, host: `127.0.0.1:${VPORT}` } }, r => { a.writeHead(r.statusCode, r.headers); r.pipe(a); }); p.on("error", () => a.destroy()); q.pipe(p); }).listen(DOOR, "127.0.0.1");
  await start(path.join(HERE, "..", "server.mjs"), { PORT: String(PORT), PP_DATA_DIR: DATA, PP_VFX_URL: `http://127.0.0.1:${DOOR}/app/` }, "http://");

  const make = async (name, f, body) => {
    const id = (await call("POST", "/api/assets", { name, kind: "character", png: url(f) })).body.asset.id;
    await call("PUT", `/api/character/${id}/work`, { settings: { v: 3, directions: 1, mirror: true }, actions: DEFAULT_ACTIONS, directions: { right: { png: url(f), status: "done" } }, cells: {} });
    if (body !== null) await call("POST", `/api/rig/${id}/slice`, body ? { body } : {});
    return id;
  };
  const strip = (n, f, tint = 0) => { const rgba = new Uint8ClampedArray(f.w * n * f.h * 4); for (let i = 0; i < n; i++) for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const s = (y * f.w + x) * 4, o = (y * f.w * n + i * f.w + x) * 4; if (f.rgba[s + 3]) rgba.set([f.rgba[s] ^ tint, f.rgba[s + 1], f.rgba[s + 2], 255], o); } return { rgba, w: f.w * n, h: f.h }; };
  const ai = (f, n, more = {}) => ({ png: url(strip(n, f, 64)), frameW: f.w, frameH: f.h, count: n, cx: f.w >> 1, base: f.h - 1, status: "done", rawFile: "r20261208_abcd.png", prompt: "my words", ...more });
  const id = await make("骑士", side.f), lib = path.join(DATA, "library", id), json = f => JSON.parse(fs.readFileSync(path.join(lib, f), "utf8")), R = `/api/rig/${id}`, W = `/api/character/${id}/work`;
  const ready = (body = {}, who = id) => call("POST", `/api/character/${who}/ready`, body), put = async (cells, more = {}) => { const { work } = (await call("GET", `${W}?again`)).body; return call("PUT", W, { ...work, cells: { ...work.cells, ...cells }, keep: true, ...more }); };
  const anims = () => json("asset.json").animations.map(a => a.id), whole = (l = lib) => { const w = JSON.parse(bytes(path.join(l, "char/work.json")) ? fs.readFileSync(path.join(l, "char/work.json")) : "{}"), a = JSON.parse(fs.readFileSync(path.join(l, "asset.json"))); return [...Object.values(w.cells || {}), ...(a.animations || [])].flatMap(x => [x.file, x.layers?.back, x.layers?.front]).filter(Boolean).every(f => fs.existsSync(path.join(l, f))); };

  // ─── from nothing, and again ───
  let r = await ready();
  check(r.status === 200 && same([...r.body.baked].sort(), ["attack", "death", "idle", "walk"]) && !r.body.kept.length && anims().length === 8 && whole(), `第一次：烘了 ${r.body.baked}，素材里 ${r.body.asset.animations.length} 段`);
  check(json("asset.json").animations.filter(a => a.actionId === "death").every(a => a.hands.every(h => h.hidden)) && json("asset.json").animations.filter(a => a.actionId === "walk").every(a => a.layers && a.hands.length === a.count && !a.hands[0].hidden), "挂点、分层都在，死亡不显示武器");
  let t = tree(lib);
  r = await ready();
  check(!r.body.baked.length && r.body.wrote === false && same(tree(lib), t), "没有变：一个文件都没写，时间也没变");
  { const t0 = Date.now(); await ready(); const t1 = Date.now() - t0; check(t1 < 250, `再问一次很快：${t1} 毫秒`); }
  const two = await Promise.all([ready(), ready(), ready()]);
  check(two.every(x => x.status === 200 && !x.body.wrote) && same(tree(lib), t), "三个一起来也一样");

  // ─── what makes a cell old: poses, speed, order of the parts, effects, weapon ───
  const rig = () => json("char/rig/rig.json"), save = async change => { const g = rig(); change(g); return call("PUT", R, { rig: g, anims: g.anims, weapon: g.weapon, base: (await call("GET", R)).body.rev }, { "X-PP-Client": "page1" }); };
  const only = async (what, change, acts) => { const s = await save(change); r = await ready(); const again = await ready(); check(s.status === 200 && same([...r.body.baked].sort(), [...acts].sort()) && !again.body.wrote && whole(), `${what}：只重新烘 ${r.body.baked.join("、") || "（没有）"}`); };
  const frames = Array.from({ length: 4 }, (_, i) => ({ x: i, y: 0, rot: { head: i * 5 } }));
  await only("改了姿势", g => { g.anims.attack = { template: "swing", fps: 14, loop: false, frames, own: true }; }, ["attack"]);
  await only("改了速度", g => { g.anims.attack.fps = 9; }, ["attack"]);
  check(json("asset.json").animations.find(a => a.id === "attack_left").fps === 9, "素材里的速度也跟着变了");
  await only("加了特效", g => { g.anims.attack.fx = [{ effect: "tpl:attack_crescent", frame: 1, at: "body" }, { effect: "tpl:projectile_fireball", frame: 2, at: "hand" }]; }, ["attack"]);
  check(json("asset.json").animations.find(a => a.id === "attack_right").fx.length === 2, "素材的动画里有特效");
  await only("剑放到身体后面（画面一样，分层不一样）", g => { g.anims.attack.frames = g.anims.attack.frames.map(p => ({ ...p, weaponBehind: true })); }, ["attack"]);
  await only("换了武器前后的顺序", g => { g.weaponZ = -5; }, ["walk", "attack", "death", "idle"].filter(a => a !== "attack"));
  // a weapon of the library
  { const n = 22, w = new Uint8ClampedArray(n * n * 4); for (let i = 2; i < 20; i++) w.set([210, 220, 240, 255], ((n - 1 - i) * n + i) * 4); const sword = (await call("POST", "/api/assets", { name: "剑", kind: "weapon", png: url({ rgba: w, w: n, h: n }) })).body.asset.id; await save(g => { g.weapon = sword; }); r = await ready(); const again = await ready(); check(r.status === 200 && !again.body.wrote && whole(), `拿上武器：${r.body.baked.join("、") || "画面没变"}，再来一次不写`); }

  // ─── an AI cell survives everything ───
  const f = side.f, drawn = () => ["char/cell_walk_right.png", "anim_walk_right.png"].map(q => bytes(path.join(lib, q)));
  await put({ "walk|right": ai(f, 3), "idle|right": ai(f, 4, { mode: "breathe", rawFile: null, prompt: "" }), "walk|left": undefined, "idle|left": undefined });
  { const w = json("char/work.json"); check(w.cells["walk|right"].mode === undefined && !w.cells["walk|left"] && w.cells["idle|right"].mode === "breathe", "移动换成 AI 画的，待机换成程序做的呼吸"); }
  const cell0 = json("char/work.json").cells["walk|right"], pic0 = bytes(path.join(lib, "char/cell_walk_right.png"));
  const alive = () => same(json("char/work.json").cells["walk|right"], cell0) && bytes(path.join(lib, "char/cell_walk_right.png")) === pic0;
  r = await ready();
  check(alive() && !json("char/work.json").cells["walk|left"] && same(r.body.kept.map(k => [k.action, k.why]), [["walk", "AI 画的"], ["idle", "程序做的呼吸"]]) && !r.body.baked.length, `没动它们，空着的另一边也不补骨骼的：${r.body.kept.map(k => `${k.name}（${k.why}）`).join("、")}`);
  check(anims().includes("walk_right") && !anims().includes("walk_left") && json("asset.json").animations.find(a => a.id === "walk_right").count === 3 && whole(), "素材里现在是 AI 画的那段");
  await save(g => { g.anims.walk = { template: "walk", fps: 5, loop: true, frames, own: true }; });
  for (const b of [{}, { actions: ["walk"] }, { actions: ["walk", "idle", "nope"] }]) { r = await ready(b); check(alive() && r.status === 200 && r.body.kept.some(k => k.action === "walk"), `改了骨骼里的移动，再来一次 ${JSON.stringify(b)}：还是 AI 画的`); }
  t = drawn(); await Promise.all([ready(), ready({ actions: ["walk"] }), save(g => { g.anims.walk.fps = 6; }), ready()]); check(alive() && same(drawn(), t), "几个一起，还有保存夹在中间：还是 AI 画的");
  // it is drawn while the baking is under way: the moment of writing counts
  await put({ "death|right": undefined, "death|left": undefined }); await save(g => { g.anims.death = { template: "death", fps: 7, loop: false, frames: [], fx: [{ effect: "tpl:status_burn_aura", frame: 0, at: "body" }] }; });
  slow = 700; const going = ready(); await sleep(900); await put({ "death|right": ai(f, 5) }); const mid = bytes(path.join(lib, "char/cell_death_right.png")); slow = 0; r = await going;
  check(json("char/work.json").cells["death|right"].mode === undefined && json("char/work.json").cells["death|right"].count === 5 && bytes(path.join(lib, "char/cell_death_right.png")) === mid && json("asset.json").animations.find(a => a.id === "death_right").count === 5, "正在烘的时候 AI 的图到了：留下的是 AI 的");
  // saved while it is baking: what comes out is the last one
  await save(g => { g.anims.attack.fps = 10; }); slow = 400; const late = ready(); await sleep(500); await save(g => { g.anims.attack.fps = 13; }); r = await late; slow = 0;
  check(json("char/work.json").cells["attack|right"].fps === 13 && json("asset.json").animations.find(a => a.id === "attack_right").fps === 13 && !(await ready()).body.wrote, "烘的时候又存了一次：出来的是最后那次");
  // another window that knows nothing of it
  { const stale = { settings: json("char/work.json").settings, actions: [], directions: { right: { status: "done" } }, cells: { "walk|right": { mode: "rig", frameW: 9, frameH: 9, count: 2, cx: 4, base: 8, layers: {}, status: "done" }, "attack|right": { status: "idle" } }, keep: true }; const a0 = json("char/work.json").cells["attack|right"]; await call("PUT", W, stale); const w = json("char/work.json"); check(alive() && same(w.cells["attack|right"], a0) && w.cells["idle|right"].mode === "breathe" && w.cells["death|right"].count === 5 && whole(), "另一个窗口拿着旧的存了一下：AI 画的都在，骨骼烘的没有变样"); }
  // only the big picture is left of it
  { const w = json("char/work.json"); fs.rmSync(path.join(lib, "char/cell_walk_right.png")); r = await ready(); check(!fs.existsSync(path.join(lib, "char/cell_walk_right.png")) && same(json("char/work.json").cells["walk|right"], w.cells["walk|right"]) && r.body.kept.some(k => k.action === "walk"), "切好的图丢了、AI 原图还在：也不占它的位置"); fs.writeFileSync(path.join(lib, "char/cell_walk_right.png"), Buffer.from(pic0, "base64")); await ready(); }
  await call("POST", `/api/rig-clear/${id}`, { baked: true }); check(alive() && anims().includes("walk_right"), "清掉骨骼（连烘好的）：还在"); await call("POST", `/api/rig-clear/${id}/restore`, {}); await ready(); check(alive(), "恢复骨骼：还在");
  await call("POST", `${R}/slice`, { body: "human" }); await ready(); check(alive(), "重新切部件：还在");
  await call("POST", "/api/atlas", { assetIds: [id], options: { name: "x", targets: ["godot"] } }); check(alive(), "合批：还在");

  // ─── 换成骨骼的, and back ───
  const before = { w: json("char/work.json").cells, a: json("asset.json").animations, p: drawn() };
  r = await call("POST", `/api/character/${id}/use-rig`, { action: "walk" });
  { const w = json("char/work.json").cells; check(r.status === 200 && r.body.key && w["walk|right"].mode === "rig" && w["walk|left"].mode === "rig" && w["walk|right"].prompt === "my words" && anims().includes("walk_left") && same(w["idle|right"], before.w["idle|right"]) && whole(), "换成骨骼的：左右都有，写给 AI 的话留着，别的格子没动"); }
  check((await call("GET", "/api/things/bin")).body.items.some(i => i.key === r.body.key && i.type === "cell" && i.picture), "AI 画的进了回收站，看得到图");
  const key = r.body.key; check(!(await ready()).body.wrote, "换完不用再烘");
  r = await call("POST", "/api/things/restore", { keys: [key] });
  check(!r.body.failed.length && alive() && !json("char/work.json").cells["walk|left"] && same(drawn(), before.p) && same(anims().sort(), before.a.map(a => a.id).sort()) && whole(), "撤销：格子、图、素材里的动画都和原来一样"); await ready(); check(alive(), "撤销以后再更新：还是 AI 画的");
  r = await call("POST", `/api/character/${id}/use-rig`, { action: "walk" }); await put({ "walk|right": ai(f, 6), "walk|left": undefined }); r = await call("POST", "/api/things/restore", { keys: [r.body.key] }); check(r.body.failed.length === 1 && /又画了新的/.test(r.body.failed[0].error) && json("char/work.json").cells["walk|right"].count === 6, `后来又画了一段，再撤销：${r.body.failed[0]?.error}`);
  r = await call("POST", `/api/character/${id}/use-rig`, { action: "nope" }); check(r.status === 404, "没有的动作"); { const act = (await call("POST", `/api/actions/${id}`, { do: "add", name: "跳" })).body.act; await put({ [`${act}|right`]: ai(f, 2) }); const b = (await call("GET", "/api/things/bin")).body.items.length; r = await call("POST", `/api/character/${id}/use-rig`, { action: act }); check(r.status === 422 && json("char/work.json").cells[`${act}|right`].count === 2 && (await call("GET", "/api/things/bin")).body.items.length === b, `骨骼里没有姿势：${r.body.error}，什么都没动`); }
  // the list of actions doesn't have to wait for it
  slow = 500; await save(g => { g.anims.attack.fps = 8; }); const busy = ready(); await sleep(100); r = await call("POST", `/api/actions/${id}`, { do: "name", act: "attack", name: "砍" }); slow = 0; await busy; check(r.status === 200 && (await ready()).status === 200 && json("asset.json").animations.find(a => a.actionId === "attack").action === "砍", "正在更新的时候改动作名字：等一下就好，不报错");

  // ─── others ───
  const plain = await make("没有骨骼", side.f, null), pl = path.join(DATA, "library", plain); t = tree(pl); r = await ready({}, plain); check(r.status === 200 && !r.body.wrote && same(tree(pl), t), "没有骨骼、没有动画：什么都不做");
  { const w = (await call("GET", `/api/character/${plain}/work`)).body.work; await call("PUT", `/api/character/${plain}/work`, { ...w, settings: { v: 3, directions: 4, mirror: true }, cells: { "walk|right": ai(f, 3), "walk|down": ai(f, 3), "walk|left": ai(f, 3, { mirrored: true }) } }); r = await ready({}, plain); check(same(r.body.asset.animations.map(a => a.id).sort(), ["walk_down", "walk_left", "walk_right"]) && r.body.asset.animations.every(a => a.hands.length === 3), "没有骨骼：AI 画的几个方向都进了素材"); const w2 = (await call("GET", `/api/character/${plain}/work`)).body.work; await call("PUT", `/api/character/${plain}/work`, { ...w2, settings: { ...w2.settings, directions: 1 }, keep: true }); r = await ready({}, plain); check(!r.body.asset.animations.some(a => a.direction === "down") && fs.existsSync(path.join(pl, "char/cell_walk_down.png")), "改成一个方向：素材里只剩左右，画好的正面还留着"); }
  const blob = await make("史莱姆", slimeFigure(3).f, "slime"); r = await ready({}, blob); check(r.body.baked.length >= 2 && r.body.asset.animations.every(a => !a.hands && !a.layers) && !(await ready({}, blob)).body.wrote, "没有手的体型也一样，第二次不写");
  check((await ready({}, "a_nothing_here")).status === 404, "没有的人物");
  { const cur = (await call("GET", "/api/changes")).body.cursor; await save(g => { g.anims.attack.fps = 11; }); await call("POST", `/api/character/${id}/ready`, {}, { "X-PP-Client": "me" }); await call("POST", `/api/character/${id}/ready`, {}, { "X-PP-Client": "me" }); const l = (await call("GET", `/api/changes?since=${cur}`)).body.changes.filter(c => c.what === "bake"); check(l.length === 1 && l[0].client === "me" && l[0].id === id, "别的窗口听得到，没烘就不说"); }

  // ─── MCP: the same cells, its undo still works ───
  const c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: `http://127.0.0.1:${DOOR}/app/` } }); await c.init();
  { const m = await make("给 AI 的", side.f), ml = path.join(DATA, "library", m); r = await c.call("export", { character: "给 AI 的", engine: "godot" }); const l1 = tree(ml); const g = await ready({}, m); check(!r.isError && !g.body.wrote && same(tree(ml), l1), `AI 导出以后（它自己烘的）：没有要做的${r.isError ? r.text : ""}`); }
  await c.close();

  // ─── 回到以前的样子 ───
  const B = `/api/rig-before/`, h = await make("回去", side.f), hl = path.join(DATA, "library", h), revOf = async () => (await call("GET", `/api/rig/${h}`)).body.rev, hput = async (n, who) => { const g = JSON.parse(fs.readFileSync(path.join(hl, "char/rig/rig.json"))); return call("PUT", `/api/rig/${h}`, { anims: { ...g.anims, walk: { template: "walk", fps: n, loop: true, frames, own: true } }, base: await revOf() }, { "X-PP-Client": who }); }, items = async () => (await call("GET", B + h)).body.items, open = () => call("GET", `/api/character/${h}/work`);
  await open(); const rev0 = await revOf(), rig0 = tree(path.join(hl, "char", "rig"));
  for (const n of [5, 6, 7, 8]) await hput(n, "w1");
  let l = await items(); check(l.length === 1 && l[0].rev === rev0 && /移动/.test(l[0].text), `打开以后存了 4 次：留了一份原来的（${l[0]?.text}）`);
  await call("GET", `/api/character/${h}/work?again`); await hput(9, "w1"); check((await items()).length === 1, "只是再读一次：不算重新打开");
  const rev1 = await revOf(); await open(); await hput(10, "w1"); await hput(11, "w1"); l = await items(); check(l.length === 2 && l[0].rev === rev1, "重新打开：又留一份");
  const rev2 = await revOf(); await hput(12, "w2"); await hput(13, "w2"); l = await items(); check(l.length === 3 && l[0].rev === rev2, "另一个窗口开始改：又留一份");
  { const x = await fetch(`${BASE}${B}${h}/picture?key=${l.at(-1).key}`), im = decodePng(Buffer.from(await x.arrayBuffer())); check(x.status === 200 && im.w > im.h && im.rgba.some((v, i) => i % 4 === 3 && v), `每份都看得到画面（${im.w}×${im.h}）`); }
  const rev3 = await revOf(), n3 = l.length; r = await call("POST", B + h, { key: l.at(-1).key }); const contents = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.split(" ")[1]]));
  check(r.status === 200 && r.body.rev === rev0 && same(contents(tree(path.join(hl, "char", "rig"))), contents(rig0)) && (await items()).length === n3 + 1, "换回最早那份：每个文件都一样，刚才的也留着");
  r = await call("POST", B + h, { key: r.body.undo }); check(r.body.rev === rev3, "撤销：又是刚才的");
  await open(); const same0 = (await items()).length; { const g = JSON.parse(fs.readFileSync(path.join(hl, "char/rig/rig.json"))); await call("PUT", `/api/rig/${h}`, { anims: g.anims, base: await revOf() }, { "X-PP-Client": "w2" }); } check((await items()).length === same0, "存了但是什么都没变：不留");
  for (let i = 0; i < 14; i++) { await open(); await hput(20 + i, "w2"); } l = await items(); check(l.length === 10 && new Set(l.map(x => x.rev)).size === 10, "只留最近 10 份");
  { const oldest = l.at(-1); r = await call("POST", B + h, { key: oldest.key }); check(r.status === 200 && r.body.rev === oldest.rev, "换回最老的一份也行"); }
  await call("POST", `/api/rig-clear/${h}`, {}); r = await call("POST", B + h, { key: (await items())[0].key }); check(r.status === 200 && r.body.undo === null && (await call("GET", `/api/rig/${h}`)).body.rig, "骨骼清掉了也换得回来");
  check((await call("POST", B + h, { key: "../../x" })).status === 404 && (await call("GET", `${B}a_nothing_here`)).status === 404 && (await call("DELETE", B + h)).status === 405, "乱写的");
  { const made = (await call("POST", "/api/things/copy", { ids: [h] })).body.made[0].id; check(!(await call("GET", B + made)).body.items.length, "复制出来的人物不带以前的"); }

  // ─── exports ───
  const E = (options, who = id) => call("POST", `/api/assets/${who}/export`, { options: { targets: ["godot"], ...options } }), ex = path.join(DATA, "exports"), has = n => fs.existsSync(path.join(ex, n));
  r = await E({ exportName: "zoro", actions: ["attack"], ifTaken: "new" }); check(r.status === 200 && r.body.name === "zoro" && r.body.summary.animations.every(a => /attack/.test(a.name)), `只导出攻击：${r.body.summary?.animations.map(a => a.name)}`);
  const z = contents(tree(path.join(ex, "zoro"))); r = await E({ exportName: "zoro", ifTaken: "new" }); check(r.body.name === "zoro_2" && has("zoro_2") && same(contents(tree(path.join(ex, "zoro"))), z), "名字用过了：存成 zoro_2，原来的没动"); r = await E({ exportName: "zoro", ifTaken: "new" }); check(r.body.name === "zoro_3", "再来就是 zoro_3");
  await E({ exportName: "zoro", targets: ["generic"] }); const z2 = contents(tree(path.join(ex, "zoro"))); r = await E({ exportName: "zoro", ifTaken: "replace", targets: ["generic"] }); check(r.status === 200 && r.body.replaced && has("zoro/godot"), "覆盖：旧的进回收站，别的引擎的文件夹还在");
  { const b = await call("POST", "/api/things/restore", { keys: [r.body.replaced] }); check(b.body.back.length === 1 && same(contents(tree(path.join(ex, "zoro_4"))), z2), `旧的拿得回来：${b.body.back[0]?.text}`); }
  l = (await call("GET", "/api/exports")).body.items; check(l[0].at >= l.at(-1).at && l.find(x => x.name === "zoro_2").id === id && l.find(x => x.name === "zoro").targets.includes("godot"), `导出记录：${l.map(x => x.name).join("、")}`);
  check((await E({ exportName: "zoro", actions: [] })).status === 400 && (await E({ exportName: ".." })).status === 400, "一个动作都没选、名字不对：不做");
} catch (err) { console.error(err); fails++; } finally {
  for (const k of kids) k.kill();
  door?.close();
  await sleep(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* Windows */ }
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
