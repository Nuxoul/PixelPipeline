// node pixel/test/mcp-cells.test.mjs — animations drawn by the image service through the MCP server (draw_animation): the walk pose by pose, an action in one picture, breathing,
// a pose drawn wrong, a service that fails in the middle, cutting again, frames and hands, how many pictures are made, undo. The image service is a fake one in here.
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { connect } from "./mcp-client.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, "..", ".."), WIN = process.platform === "win32", TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-cells-")), DATA = path.join(TMP, "数据"), sleep = ms => new Promise(r => setTimeout(r, ms));
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
let PORT = 14530; while (!(await free(PORT))) PORT++;
const BASE = `http://127.0.0.1:${PORT}`, url = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");

/** the figure as an image model draws it: big pixels, C × R times. other: another figure (a block) */
const sheet = (f, C = 1, R = 1, { k = 8, p = 4, other = false } = {}) => { const cw = f.w + 2 * p, ch = f.h + 2 * p, w = cw * C * k, h = ch * R * k, o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.floor(x / k), Y = Math.floor(y / k), sx = X % cw - p, sy = Y % ch - p; if (sx < 0 || sy < 0 || sx >= f.w || sy >= f.h) continue; const c = other ? [30, 200, 60 + (sy * 7) % 90, sx > f.w / 4 || sy > f.h / 2 ? 255 : 0] : f.rgba.subarray((sy * f.w + sx) * 4, (sy * f.w + sx) * 4 + 4); o.set(c, (y * w + x) * 4); } return encodePng(w, h, o); };
const fake = { orders: [], answer: () => ({}) };
const svc = http.createServer((q, r) => { const ch = []; q.on("data", d => ch.push(d)).on("end", async () => { const b = Buffer.concat(ch), t = b.toString("utf8"), prompt = /name="prompt"\r\n\r\n([\s\S]*?)\r\n--/.exec(t)?.[1] || "", g = /grid of (\d+) columns? and (\d+) rows?/.exec(prompt), o = { prompt, refs: (t.match(/name="image(\[\])?"; filename=/g) || []).length, n: fake.orders.length }; fake.orders.push(o); const a = fake.answer(o) || {}; if (a.wait) await sleep(a.wait); r.setHeader("Content-Type", "application/json"); if (a.fail) { r.statusCode = 500; r.end(JSON.stringify({ error: { message: "broken" } })); return; } r.end(JSON.stringify({ data: [{ b64_json: sheet(side.f, g ? +g[1] : 1, g ? +g[2] : 1, { other: a.other }).toString("base64") }] })); }); });
await new Promise(ok => svc.listen(0, "127.0.0.1", ok));

const kids = [];
let c;
try {
  fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(path.join(TMP, "home"));
  fs.writeFileSync(path.join(DATA, "services.json"), JSON.stringify({ services: [{ id: "svc_x", name: "假服务", baseUrl: `http://127.0.0.1:${svc.address().port}/v1`, format: "openai-images", apiKey: "sk-fake-123", models: ["gpt-image-fake"], extra: {} }] }));
  const env = { ...(WIN ? { SystemRoot: process.env.SystemRoot, TEMP: TMP, TMP } : { TMPDIR: TMP, LANG: "C.UTF-8" }), PATH: WIN ? "C:\\Windows\\System32" : "/usr/bin:/bin", HOME: path.join(TMP, "home"), USERPROFILE: path.join(TMP, "home"), PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: "http://127.0.0.1:1/app/" };
  const px = spawn(process.execPath, [path.join(REPO, "pixel", "server.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] }); kids.push(px); px.log = ""; await new Promise((ok, bad) => { const on = d => { px.log += d; if (px.log.includes("http://")) ok(); }; px.stdout.on("data", on); px.stderr.on("data", on); px.once("exit", () => bad(new Error(px.log))); });
  const http_ = async (m, p, body) => { const r = await fetch(BASE + p, { method: m, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return r.json(); };
  const id = (await http_("POST", "/api/assets", { name: "鸣人", kind: "character", png: url(side.f) })).asset.id, dir = path.join(DATA, "library", id), work = () => JSON.parse(fs.readFileSync(path.join(dir, "char", "work.json"), "utf8")), asset = () => JSON.parse(fs.readFileSync(path.join(dir, "asset.json"), "utf8"));
  const four = { v: 3, directions: 4, mirror: true, size: "fit", bg: "transparent", layout: "grid", dirMode: "each", keepPalette: true, matchHeight: true, note: "", parallel: 2 };
  await http_("PUT", `/api/character/${id}/work`, { settings: four, directions: Object.fromEntries(["right", "left", "down"].map(d => [d, { png: url(side.f), status: "done", mirrored: d === "left" }])), cells: {} });
  const all = () => { const h = createHash("sha1"), walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else h.update(path.relative(dir, f)).update(fs.readFileSync(f)); } }; walk(dir); return h.digest("hex"); };
  c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: "http://127.0.0.1:1/app/" }, server: path.join(REPO, "mcp", "server.mjs"), cwd: TMP }); await c.init();
  const T = (action, a = {}) => c.call("draw_animation", { action, ...(action === "guide" ? {} : { character: "鸣人" }), ...a }), paid = async fn => { const n = fake.orders.length, r = await fn(); return [r, fake.orders.length - n]; };
  const ok = async (action, a) => { const [r, n] = await paid(() => T(action, a)); if (r.isError) check(false, `${action} ${JSON.stringify(a).slice(0, 120)}：${r.text}`); return { ...r, n }; }, no = async (action, a, re, what, cost = 0) => { const [r, n] = await paid(() => T(action, a)); check(r.isError && re.test(r.text) && n === cost, `${what}（${n} 张；${r.text.slice(0, 110).replace(/\n/g, " ")}）`); return r; };
  const pictureOk = b => { try { const p = decodePng(b); return p.w > 60 && p.h > 60; } catch { return false; } };

  let r = await ok("guide"); check(/dry/.test(r.text) && /pictures/.test(r.text), "说明");
  r = await ok("look"); check(/- walk "移动": steps/.test(r.text) && /no standing picture yet: up/.test(r.text) && /right none/.test(r.text), "有哪些动作和方向，还缺什么");
  // ─── the walk ───
  r = await ok("draw", { on: "walk", dry: true }); check(r.n === 0 && /would be 4 pictures/.test(r.text) && /gpt-image-fake/.test(r.text), "dry：侧面走路 4 张，没有下单"); r = await ok("draw", { on: "walk", view: "down", dry: true }); check(r.n === 0 && /would be 2 pictures/.test(r.text), "正面 2 张");
  const empty = all(); r = await ok("draw", { on: "walk", note: "big steps" });
  let w = work(); check(r.n === 4 && /4 pictures made/.test(r.text) && /left mirrored/.test(r.text) && pictureOk(r.images[0]) && w.cells["walk|right"].rawFiles.length === 4 && w.cells["walk|left"].mirrored && w.cells["walk|right"].stepNote === "big steps", "走路画好了，左边是镜像");
  check(fake.orders.slice(-4).every(o => /big steps/.test(o.prompt)) && fake.orders.slice(-4).filter(o => o.refs === 2).length === 2, "提示词带上额外的话，收腿的两张带着腿的示意图");
  check(["walk_right", "walk_left"].every(k => asset().animations.some(a => a.id === k && a.count === 4 && a.hands?.length === 4 && a.fps === 7 && a.loop)), "存进了素材，导出带得上"); const strip = f => { const p = decodePng(fs.readFileSync(path.join(dir, f))); return [p.w, p.h]; }; { const a = asset().animations[0]; check(strip(a.file).join() === [a.frameW * a.count, a.frameH].join(), "条带大小对得上"); }
  await no("draw", { on: "walk" }, /replace_drawn/, "已经有画好的：先问用户"); await no("draw", { on: "walk", view: "up", replace_drawn: true }, /站立图/, "没有背面的站立图"); await no("draw", { on: "walk", view: "down_right" }, /没有「.*这个方向/, "不是八方向");
  await c.call("undo_last", {}); check(all() === empty, "撤回：一个字节不差");
  // ─── drawn wrong: once more, as on the page; still wrong: said ───
  let first = fake.orders.length; fake.answer = o => ({ other: o.n === first + 1 }); r = await ok("draw", { on: "walk" }); check(r.n === 5 && !/Drawn wrong/.test(r.text) && /5 pictures made/.test(r.text), "一张画错了：自动再画一次，和页面一样"); await c.call("undo_last", {});
  first = fake.orders.length; const wrongOne = {}; fake.answer = o => { wrongOne.p ??= o.n === first + 1 ? o.prompt : undefined; return { other: wrongOne.p !== undefined && o.prompt === wrongOne.p && o.n >= first + 1 && (o.n === first + 1 || o.n >= first + 4) }; }; r = await ok("draw", { on: "walk" }); check(r.n === 5 && /Drawn wrong.*pose \d/s.test(r.text), "两次都错：说是哪一张");
  const bad = Number(/pose (\d)/.exec(r.text)?.[1]), raws = work().cells["walk|right"].rawFiles; fake.answer = () => ({}); r = await ok("draw", { on: "walk", step: bad, replace_drawn: true }); w = work().cells["walk|right"].rawFiles; check(r.n === 1 && !/Drawn wrong/.test(r.text) && w.filter((f, i) => f !== raws[i]).length === 1 && w[bad - 1] !== raws[bad - 1], "只重画那一张，别的留着");
  await no("draw", { on: "walk", step: 5, replace_drawn: true }, /1 到 4/, "没有第 5 个姿势");
  // ─── the service fails in the middle: what came is kept and can be used ───
  first = fake.orders.length; fake.answer = o => ({ fail: o.n === first + 2 }); const before = all(); r = await no("draw", { on: "walk", replace_drawn: true }, /没画全.*来了 3 张.*pictures \[/s, "断了一张：说来了几张、叫什么，失败的不重试", 4); check(all() === before, "原来的没动"); fake.answer = () => ({});
  const pics = JSON.parse(/pictures (\[.*?\])/.exec(r.text)[1]); check(pics.length === 4 && pics.filter(p => !p).length === 1, `名字按顺序（${pics.map(p => (p ? "图" : "空")).join("")}）`); r = await ok("draw", { on: "walk", pictures: pics, replace_drawn: true }); check(r.n === 1, "补上缺的那一张：只画 1 张");
  r = await ok("cut", { on: "walk", pictures: work().cells["walk|right"].rawFiles, replace_drawn: true }); check(r.n === 0, "用有的图重新整理：不用画"); await no("cut", { on: "walk", pictures: pics.filter(Boolean), replace_drawn: true }, /要 4 张/, "张数不对"); await no("cut", { on: "walk", pictures: ["../../services.json", "", "", ""], replace_drawn: true }, /没有图/, "别的文件不是图");
  // ─── one picture for all frames, a new action, breathing ───
  r = await ok("draw", { on: "attack" }); check(r.n === 1 && asset().animations.some(a => a.id === "attack_right" && a.count === 6 && !a.loop), "攻击：一张图 6 帧"); await no("draw", { on: "jump" }, /没有动作「jump」/, "没有这个动作，也没说是什么样");
  r = await ok("draw", { on: "jump", name: "跳", describe: "a jump. Poses in order: crouch, push off, highest point, landing", frames: 4, fps: 9, view: "down" }); w = work(); check(r.n === 1 && /a jump/.test(fake.orders.at(-1).prompt) && w.actions.some(a => a.id === "jump" && a.name === "跳" && a.fps === 9) && w.actions.some(a => a.id === "walk") && asset().animations.some(a => a.id === "jump_down" && a.action === "跳" && a.count === 4), "新动作，正面");
  r = await ok("cut", { on: "jump", view: "down", frames: 2, replace_drawn: true }); check(r.n === 0 && work().cells["jump|down"].count === 2, "切成别的帧数：不用画"); await c.call("undo_last", {}); r = await ok("draw", { on: "idle" }); check(r.n === 0 && !/made/.test(r.text) && asset().animations.some(a => a.id === "idle_right"), "待机的呼吸：不用图");
  // ─── frames and hands ───
  const was = all(); r = await ok("edit", { on: "jump", view: "down", order: [1, 2, 2, 4, 1], shift: { 2: [3, 1] }, hands: { all: { angle: 90 }, 1: { x: -6, y: 14, behind: true } }, fps: 12, loop: true }); w = work(); const cell = w.cells["jump|down"]; check(r.n === 0 && cell.count === 5 && cell.hands[0].dx === -6 && cell.hands[0].dy === -14 && cell.hands[0].behind && cell.hands[4].angle === 90 && Math.abs(cell.hands[1].dx - cell.hands[2].dx - 3) < 0.01 && w.actions.find(a => a.id === "jump").fps === 12 && asset().animations.find(a => a.id === "jump_down").loop, "帧的顺序、挪动、挂点、速度"); check(/1: -6, 14, 90° behind/.test(r.text), "回答里的挂点和写进去的一样");
  await c.call("undo_last", {}); check(all() === was, "撤回：一个字节不差"); for (const [a, re, what] of [[{ order: [9] }, /1 到 4/, "没有的帧"], [{ shift: { 1: [1.5, 0] } }, /整数/, "半个像素"], [{ hands: { 1: { angle: "x" } } }, /angle/, "角度不对"], [{}, /没说要改什么/, "没说改什么"]]) await no("edit", { on: "jump", view: "down", ...a }, re, what);
  r = await ok("edit", { on: "attack", view: "left", hands: { 1: { x: 8, y: 20 } } }); w = work().cells; check(w["attack|right"].hands[0].dx === 8 && w["attack|left"].hands[0].dx === -8, "左边是镜像：改的是右边，两边一起");
  // ─── he changes it while it is being drawn; a long order ───
  fake.answer = () => ({ wait: 1500 }); const slow = http_("POST", "/api/mcp/cell_draw", { who: id, action: "attack", replace_drawn: true }); await sleep(500); await http_("POST", "/api/mcp/cell_edit", { who: id, action: "attack", order: [1, 2, 3] }); const s1 = await slow; check(/改过了/.test(s1.error) && s1.pictures?.[0] && s1.made === 1 && work().cells["attack|right"].count === 3, "画的时候他改了这一格：不盖掉，图留着"); r = await ok("cut", { on: "attack", pictures: s1.pictures, frames: 6, replace_drawn: true }); check(r.n === 0 && work().cells["attack|right"].count === 6, "那张图还能用");
  const j = await http_("POST", "/api/mcp/cell_draw", { who: id, action: "attack", replace_drawn: true, wait_ms: 200 }); check(j.running && j.job, "画得久：先回一个号"); const [jr, jn] = await paid(() => T("draw", { job: j.job })); check(!jr.isError && jn === 0 && /1 picture made/.test(jr.text), "再问就是等，不重画"); fake.answer = () => ({});
  // ─── a skeleton's animation, the page reads it all back ───
  await http_("POST", `/api/rig/${id}/slice`, {}); await c.call("get_character", { character: "鸣人" }); await c.call("undo_last", {}); const bk = await c.call("bake", { character: "鸣人", actions: ["death"] }); check(!bk.isError && work().cells["death|right"].mode === "rig", `骨骼烘的死亡${bk.isError ? bk.text : ""}`); await no("edit", { on: "death", order: [1] }, /edit_frames/, "骨骼做的在别处改"); const rigged = all(); r = await ok("draw", { on: "death" }); w = work().cells; check(w["death|right"].mode === undefined && w["death|left"].mirrored && !fs.existsSync(path.join(dir, "char", "cell_death_right_front.png")) && asset().animations.filter(a => a.actionId === "death").every(a => !a.layers && a.hands.every(h => h.hidden)), "换成画的：两边都换，层没有了，死亡不显示武器"); await c.call("undo_last", {}); check(all() === rigged, "撤回：骨骼的动画和层都回来");
  const pw = (await http_("GET", `/api/character/${id}/work`)).work, put = await http_("PUT", `/api/character/${id}/work`, { ...pw, cells: pw.cells }); check(put.ok !== false && ["walk|right", "attack|right", "jump|down"].every(k => put.work.cells[k].url && JSON.stringify(put.work.cells[k].hands) === JSON.stringify(pw.cells[k].hands) && JSON.stringify(put.work.cells[k].rawFiles) === JSON.stringify(pw.cells[k].rawFiles)), "页面读了再存，什么都不丢");
  { const n2 = (await http_("POST", "/api/assets", { name: "新来的", kind: "surv_hero", png: url(side.f) })).asset.id; await http_("PUT", `/api/character/${n2}/work`, { directions: { right: { png: url(side.f), status: "done" } }, cells: {} }); const wf = path.join(DATA, "library", n2, "char", "work.json"), w0 = JSON.parse(fs.readFileSync(wf, "utf8")); delete w0.settings; fs.writeFileSync(wf, JSON.stringify(w0)); const q = await c.call("draw_animation", { action: "draw", character: "新来的", on: "idle" }), w1 = JSON.parse(fs.readFileSync(wf, "utf8")); check(!q.isError && w1.settings === undefined && w1.cells["idle|left"]?.mirrored, `没在页面上设过的人物：方向数照它的类型，不替他存设置${q.isError ? q.text : ""}`); }
  const ex = await c.call("export", { character: "鸣人", engine: "generic" }); check(!ex.isError && /jump_down/.test(ex.text) && /walk_right/.test(ex.text), `导出带上画的动画${ex.isError ? ex.text : ""}`);
  check(!/sk-fake/.test(JSON.stringify(await T("draw", { on: "walk", dry: true }))) && !/Error:|at .*\.mjs/.test(px.log), `没有密钥，服务没报错${(px.log.match(/.*Error.*/) || [""])[0].slice(0, 200)}`);
} catch (err) { console.error(err); fails++; } finally {
  if (c && c.process.exitCode === null) c.process.kill();
  for (const k of kids) { k.removeAllListeners("exit"); if (k.exitCode === null) { k.kill(); await new Promise(r => k.once("exit", r)); } }
  svc.close(); svc.closeAllConnections(); await sleep(300); fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
