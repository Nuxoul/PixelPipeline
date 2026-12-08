// node pixel/test/fx-routes.test.mjs — effects on keyframes, through both servers: the list, the pictures, the copies, what happens to them when the
// skeleton changes, the exports. The VFX workbench runs as a copy in a temp folder (without projects/), the pixel workbench on a temp data folder.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import * as C from "../shared/character.js";
import * as F from "../shared/fx.js";
import { handToFrame } from "../shared/hands.js";
import { side } from "./slice-figures.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-fx-")), DATA = path.join(TMP, "data"), VFX = path.join(TMP, "vfx-studio"), PROJECTS = path.join(VFX, "projects");
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14503; p <= 14519 && ports.length < 2; p++) if (await free(p)) ports.push(p);
const [PORT, VPORT] = ports, BASE = `http://127.0.0.1:${PORT}`, VURL = `http://127.0.0.1:${VPORT}`;

const kids = new Set();
const start = (file, env, ready) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [file], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  kids.add(c);
  let text = "";
  const on = d => { text += d; if (text.includes(ready)) resolve(c); };
  c.stdout.on("data", on); c.stderr.on("data", on);
  c.on("exit", code => { kids.delete(c); reject(new Error(`${path.basename(file)} 没启动（${code}）：${text}`)); });
});
const stop = c => new Promise(ok => { c.once("exit", ok); c.kill(); });
async function call(method, p, body, { base = BASE, headers = {} } = {}) {
  const r = await fetch(base + p, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  let j = null;
  try { j = JSON.parse(buf.toString("utf8")); } catch { /* a wav */ }
  return { status: r.status, body: j, buf, headers: r.headers };
}
const chinese = r => r.body?.ok === false && /[一-鿿]/.test(r.body.error || "");
const url = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");
const startVfx = () => start(path.join(VFX, "server.mjs"), { PORT: String(VPORT), VFX_AI_CONFIG: path.join(TMP, "ai.json") }, "http://");
const key = k => encodeURIComponent(k);
const tree = dir => { const out = {}; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f)] = `${fs.statSync(f).mtimeMs}|${fs.readFileSync(f).toString("base64")}`; } }; walk(dir); return JSON.stringify(out); };

try {
  // the workbench without anything of his
  const from = path.join(HERE, "..", "..", "vfx", "vfx-studio");
  fs.cpSync(from, VFX, { recursive: true, filter: f => path.relative(from, f).split(path.sep)[0] !== "projects" });
  fs.copyFileSync(path.join(from, "..", "package.json"), path.join(TMP, "package.json"));
  const gen = path.join(PROJECTS, ".generated", "body");
  fs.mkdirSync(gen, { recursive: true });
  const ring = n => `import { clamp } from "/sdk/core/math.js";\nexport default { id: "ai_ring", type: "body", name: "圆环", durationSec: 0.5, defaultPalette: "azure",\n  draw(surf, t) { const r = 4 + clamp(t / 0.5) * ${n}; for (let a = 0; a < 200; a++) surf.put(64 + Math.cos(a / 200 * 6.2832) * r, 64 + Math.sin(a / 200 * 6.2832) * r, 5, 0, 0); return { impact: 0, energy: 1, headX: 64, headY: 64, width: 4, maxWidth: 4, erode: 0, length: 10, head: 1 }; } };\n`;
  fs.writeFileSync(path.join(gen, "ai_ring.js"), ring(20));
  fs.writeFileSync(path.join(PROJECTS, ".generated", "manifest.json"), JSON.stringify({ assets: [{ kind: "body", id: "ai_ring", name: "圆环" }] }));
  const tpl = JSON.parse(fs.readFileSync(path.join(VFX, "sdk", "templates", "impact_hit_burst.vfx.json"), "utf8"));
  const own = (name, change) => { const f = structuredClone(tpl); f.name = name; f.id = name; change(f); fs.writeFileSync(path.join(PROJECTS, `${name}.vfx.json`), JSON.stringify(f)); return f; };
  const palettes = c => fs.writeFileSync(path.join(PROJECTS, ".catalog.json"), JSON.stringify({ hidden: [], customPalettes: [{ id: "mine", name: "我的", type: "palette", colors: ["#100010", "#301030", "#602060", c, "#c060c0", "#f0a0f0", "#ffffff"] }] }));
  palettes("#904090");
  own("圆环", f => { f.graph = { nodes: [{ id: "b", type: "body", x: 0, y: 0, data: { assetId: "ai_ring", frameStart: 0 } }], wires: [] }; });
  own("我的颜色", f => { f.graph.nodes.find(n => n.type === "palette").data.assetId = "mine"; });
  fs.writeFileSync(path.join(PROJECTS, "坏的.vfx.json"), "{ not json");
  fs.writeFileSync(path.join(TMP, "outside.vfx.json"), JSON.stringify(tpl));

  let vfx = await startVfx();
  await start(path.join(HERE, "..", "server.mjs"), { PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: `${VURL}/app/` }, "http://");

  // ─── the list, the pictures, the sound ───
  let r = await call("GET", "/api/fx/effects");
  const item = k => r.body.items.find(i => i.key === k);
  check(r.status === 200 && r.body.items.filter(i => i.group === "template").length >= 15 && item("file:我的颜色.vfx.json") && item("file:圆环.vfx.json") && !item("file:圆环.vfx.json").error, `特效列表：${r.body.items.length} 个，自带的和自己的都在`);
  check(item("file:坏的.vfx.json")?.error && /坏了/.test(item("file:坏的.vfx.json").error), "坏掉的文件写清楚，不挡住别的");
  const first = r.body.items;
  for (const k of ["tpl:../server", "file:../outside.vfx.json", "file:/etc/passwd", "file:a\\..\\..\\outside.vfx.json", "file:.generated/manifest.json", "file:C:/x.vfx.json", "evil", "tpl:", ""]) {
    const a = await call("GET", `/api/fx/clip?key=${key(k)}`), b = await call("GET", `/api/pp/clip?key=${key(k)}`, undefined, { base: VURL });
    if (a.status !== 400 || b.status !== 400 || !chinese(a) || !chinese(b)) check(false, `名字 ${k} 应该不让（${a.status} / ${b.status}）`);
  }
  check(true, "出得了文件夹的名字，两边都不让");
  r = await call("GET", `/api/fx/clip?key=${key("file:圆环.vfx.json")}`);
  check(r.status === 200 && r.body.count > 5 && decodePng(Buffer.from(r.body.front.split(",")[1], "base64")).w === r.body.w * r.body.count, "AI 写的特效也有画面（只在特效工作台里跑）");
  r = await call("GET", `/api/fx/clip?key=${key("file:坏的.vfx.json")}`);
  check(r.status === 422 && chinese(r), `坏的特效：${r.body.error}`);
  r = await call("GET", `/api/fx/clip?key=${key("file:没有.vfx.json")}`);
  check(r.status === 404 && r.body.gone && chinese(r), `没有的特效：${r.body.error}`);
  r = await call("GET", `/api/fx/sound?key=${key("tpl:impact_hit_burst")}`);
  check(r.status === 200 && r.headers.get("content-type") === "audio/wav" && r.buf.subarray(0, 4).toString() === "RIFF", `声音是 wav（${r.buf.length} 字节）`);

  // ─── v: changes when the picture does ───
  const vs = async () => Object.fromEntries((await call("GET", "/api/fx/effects")).body.items.map(i => [i.key, i.v])), v0 = Object.fromEntries(first.map(i => [i.key, i.v]));
  own("我的颜色", f => { f.graph.nodes.find(n => n.type === "palette").data.assetId = "mine"; f.name = "改了名字"; f.graph.nodes[0].x += 40; });
  let v1 = await vs();
  check(v1["file:我的颜色.vfx.json"] === v0["file:我的颜色.vfx.json"], "只改名字、挪节点：画面没变，编号不变");
  palettes("#40c040"); v1 = await vs();
  check(v1["file:我的颜色.vfx.json"] !== v0["file:我的颜色.vfx.json"] && v1["file:圆环.vfx.json"] === v0["file:圆环.vfx.json"] && v1["tpl:attack_crescent"] === v0["tpl:attack_crescent"], "改了自己的颜色：用它的特效换编号，别的不变");
  fs.writeFileSync(path.join(gen, "ai_ring.js"), ring(30)); const v2 = await vs();
  check(v2["file:圆环.vfx.json"] !== v1["file:圆环.vfx.json"] && v2["file:我的颜色.vfx.json"] === v1["file:我的颜色.vfx.json"], "改了 AI 写的素材：用它的特效换编号");

  // ─── a copy to change: never over something ───
  const before = fs.readFileSync(path.join(PROJECTS, "圆环.vfx.json"), "utf8");
  const made = [];
  for (let i = 0; i < 3; i++) made.push((await call("POST", "/api/fx/new", { from: "file:圆环.vfx.json" })).body.item);
  check(new Set(made.map(m => m.key)).size === 3 && !made.some(m => m.key === "file:圆环.vfx.json") && fs.readFileSync(path.join(PROJECTS, "圆环.vfx.json"), "utf8") === before, `复制三次：${made.map(m => m.name).join("、")}，原来的没动`);
  r = await call("POST", "/api/fx/new", { from: null, name: "../../跑出去" });
  check(r.status === 200 && fs.existsSync(path.join(PROJECTS, r.body.item.key.slice(5))) && !fs.existsSync(path.join(TMP, "跑出去.vfx.json")), `新做一个，名字带路径也只在自己的文件夹里（${r.body.item?.key}）`);
  r = await call("POST", "/api/fx/new", undefined, { headers: { "Content-Type": "text/plain" } });
  check(r.status === 415 && (await call("POST", "/api/pp/effects/new", undefined, { base: VURL, headers: { "Content-Type": "text/plain" } })).status === 415, "别的网页用表单发不了");

  // ─── a character ───
  const knight = (await call("POST", "/api/assets", { name: "骑士", kind: "character", png: url(side.f) })).body.asset.id, api = `/api/rig/${knight}`, lib = path.join(DATA, "library", knight), json = f => JSON.parse(fs.readFileSync(path.join(lib, f), "utf8")), copies = () => { try { return fs.readdirSync(path.join(lib, "char", "fx")).sort(); } catch { return []; } };
  await call("PUT", `/api/character/${knight}/work`, { directions: { right: { png: url(side.f) } }, cells: {} });
  r = await call("POST", `${api}/slice`, {});
  check(r.status === 200 && r.body.rig.parts.length > 5, `切好了，${r.body.rig?.parts.length} 个部件`);
  const rig0 = r.body.rig, hasCape = rig0.parts.some(p => p.id === "cape"), leaf = hasCape ? "cape" : "arm_back_lower";
  const bare = { attack: { template: "swing", fps: 14, loop: false, frames: [] }, walk: { template: "walk", fps: 10, loop: true, frames: [] } };
  await call("PUT", api, { anims: bare });
  await call("POST", `${api}/bake`, {});
  const clean = { rig: fs.readFileSync(path.join(lib, "char/rig/rig.json"), "utf8"), work: json("char/work.json") };
  check(!clean.rig.includes('"fx"') && !JSON.stringify(clean.work).includes('"fx"') && !copies().length, "没有特效：骨骼、格子里都没有多出东西");
  const mine = "file:我的颜色.vfx.json", fxA = [{ effect: "tpl:attack_crescent", frame: 6, at: "body", align: "hit" }, { effect: "tpl:projectile_fireball", frame: 6, at: "hand" }, { effect: mine, frame: 2, at: `part:${leaf}`, follow: true }];
  r = await call("PUT", api, { anims: { attack: { ...bare.attack, fx: fxA }, walk: { ...bare.walk, fx: [{ effect: "tpl:status_burn_aura", frame: 0, at: "body", follow: true }, { effect: "evil", frame: 1 }] } } });
  check(r.status === 200 && !r.body.fxLost && r.body.rig.anims.attack.fx.length === 3 && r.body.rig.anims.walk.fx.length === 1, "存下来了，乱写的不要");
  r = await call("POST", `${api}/bake`, {});
  let work = json("char/work.json"), R = work.cells["attack|right"], L = work.cells["attack|left"];
  check(r.status === 200 && !r.body.warnings && R.fx.length === 3 && same(R.fx.map(F.mirrorFx), L.fx), "烘出来：每个特效什么时候、在哪里，朝左正好是镜像");
  check(R.fx[0].start < 6 && Math.floor(R.fx[0].hit + 1e-3) === 6 && R.fx[0].late === 0 && R.fx[2].points.length === R.count && R.fx[1].points.length === 1, `打中的那一下在第 6 帧（第 ${R.fx[0].start} 帧就开始放）`);
  check(copies().filter(f => f.endsWith(".json")).length === 4 && copies().some(f => f.endsWith(".wav")), `用到的特效留了一份在人物自己的文件夹（${copies().length} 个文件）`);

  // ─── the VFX workbench looks at the action ───
  const t0 = tree(DATA);
  const stage = (origin, act = "attack") => call("GET", `/api/fx/stage?id=${knight}&act=${act}`, undefined, { headers: origin ? { Origin: origin } : {} });
  r = await stage(VURL);
  check(r.status === 200 && r.headers.get("access-control-allow-origin") === VURL && r.body.fx.length === 3 && r.body.count === R.count && decodePng(Buffer.from(r.body.strip.split(",")[1], "base64")).w === r.body.w * r.body.count, "特效工作台能看到这个动作");
  const bad = await stage("http://evil.example"), nul = await stage("null");
  check(bad.status === 403 && nul.status === 403 && !bad.headers.get("access-control-allow-origin") && !bad.body.strip, "别的网页看不到");
  check((await stage(VURL, "nothing")).status === 404 && (await call("GET", "/api/fx/stage?id=../x&act=attack")).status === 404 && (await call("GET", "/api/assets", undefined, { headers: { Origin: VURL } })).headers.get("access-control-allow-origin") === null, "只有这一个地方给它看");
  check(tree(DATA) === t0, "看一眼什么都不改");

  // ─── the skeleton changes ───
  r = await call("PUT", api, { weapon: null });
  check(r.body.rig.anims.attack.fx.length === 3, "存别的东西，特效还在");
  r = await call("GET", api);
  const fewer = r.body.rig.parts.filter(p => p.id !== leaf && p.parent !== leaf);
  r = await call("PUT", api, { rig: { ...r.body.rig, parts: fewer } });
  check(r.status === 200 && same(r.body.fxLost?.map(l => [l.act, l.part]), [["attack", leaf]]) && r.body.rig.anims.attack.fx[2].at === "body", `部件「${leaf}」没了：特效改挂在身上，告诉他是哪一个`);
  r = await call("POST", `${api}/slice`, {});
  check(r.status === 200 && r.body.rig.anims.attack.fx.length === 3 && r.body.rig.anims.walk.fx.length === 1, "重新切：特效还在");
  r = await call("POST", `${api}/slice`, { body: "beast" });
  const beast = r.body.rig;
  if (r.status === 200 && beast?.body === "beast") {
    const acts = Object.entries(beast.anims).filter(([, a]) => a.fx?.length);
    check(acts.length >= 1 && acts.every(([, a]) => a.fx.every(f => f.at !== "hand" && f.frame < (a.frames?.length || 999))) && (r.body.report?.warnings || []).some(w => /特效/.test(w)), `换成四脚的：特效还在，原来在手上的改了地方，也说了（${(r.body.report?.warnings || []).find(w => /特效/.test(w))?.slice(0, 30)}…）`);
  } else check(false, `换成四脚的没成：${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await call("POST", `${api}/slice`, { body: "human" });
  r = await call("PUT", api, { anims: { attack: { ...bare.attack, fx: fxA }, walk: { ...bare.walk, fx: [{ effect: "tpl:status_burn_aura", frame: 0, at: "body", follow: true }] } } });
  await call("POST", `${api}/bake`, {});

  // ─── the character page saves, other speed ───
  work = (await call("GET", `/api/character/${knight}/work`)).body.work; R = work.cells["attack|right"];
  const frames = Object.fromEntries(Object.entries(work.cells).map(([k, c]) => { const s = decodePng(fs.readFileSync(path.join(lib, c.file))); return [k, C.framesFromStrip(s.rgba, s.w, s.h, c.frameW, c.count, c.cx, c.base)]; })), cv = C.canvasFor(Object.values(frames).flat(), 4);
  const pageCells = Object.fromEntries(Object.entries(work.cells).map(([k, c]) => { const { fx, ...rest } = c, s = C.stripFromFrames(frames[k], cv); void fx; return [k, { ...rest, png: url(s), frameW: cv.w, frameH: cv.h, cx: cv.cx, base: cv.base }]; }));
  r = await call("PUT", `/api/character/${knight}/work`, { ...work, cells: pageCells });
  check(r.status === 200 && same(json("char/work.json").cells["attack|right"].fx, R.fx) && same(json("char/work.json").cells["walk|left"].fx, work.cells["walk|left"].fx), "人物页存了一次（它不管特效）：格子里的特效没丢");
  const animsBody = fps => ({ animations: Object.entries(work.cells).map(([k, c]) => { const [actionId, direction] = k.split("|"), s = C.stripFromFrames(frames[k], cv); return { actionId, actionName: actionId, direction, fps: fps || c.fps, loop: c.loop, png: url(s), frameW: cv.w, count: c.count, cx: cv.cx, base: cv.base, ...(c.hands ? { hands: c.hands.map(h => handToFrame(h, cv)) } : {}) }; }) });
  r = await call("PUT", `/api/character/${knight}/animations`, animsBody(0));
  const at14 = r.body.asset.animations.find(a => a.id === "attack_right").fx;
  r = await call("PUT", `/api/character/${knight}/animations`, animsBody(7));
  const at7 = r.body.asset.animations.find(a => a.id === "attack_right").fx;
  check(at14.length === 3 && at14[0].start === R.fx[0].start && at7[0].start > at14[0].start && Math.floor(at7[0].hit + 1e-3) === 6 && same(at7[0].points, at14[0].points), `存进素材时换了速度：还是第 6 帧打中（14 帧/秒从第 ${at14[0].start} 帧开始放，7 帧/秒从第 ${at7[0].start} 帧）`);
  await call("PUT", `/api/character/${knight}/animations`, animsBody(0));

  // ─── export: workbench on, effect gone, workbench off ───
  const exp = async () => (await call("POST", `/api/assets/${knight}/export`, { options: { exportName: "K" } })).body, atlas = async () => (await call("POST", "/api/atlas", { assetIds: [knight], options: { name: "A" } })).body;
  const files = dir => { const out = {}; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f)] = fs.readFileSync(f).toString("base64"); } }; walk(dir); return out; };
  const e1 = await exp(), f1 = files(path.join(DATA, "exports", "K"));
  check(e1.ok && e1.summary.effects.length === 4 && !e1.summary.warnings && Object.keys(f1).filter(f => f.endsWith(".wav")).length >= 4, `导出：${Object.keys(f1).length} 个文件，特效 ${e1.summary.effects?.join("、")}`);
  check((await atlas()).summary?.effects?.length === 4, "合批也有");
  fs.renameSync(path.join(PROJECTS, "我的颜色.vfx.json"), path.join(TMP, "away.json"));
  r = await call("GET", `/api/fx/clip?key=${key(mine)}&id=${knight}`);
  check(r.status === 200 && r.body.saved && r.body.gone, "特效删掉了：画面用人物自己留的那份");
  const e2 = await exp(), f2 = files(path.join(DATA, "exports", "K"));
  check(e2.ok && same(f2, f1) && /找不到/.test(e2.summary.warnings?.[0] || ""), `删掉的特效照样导得出来，和原来一样，提示说清楚（${e2.summary.warnings?.[0]}）`);
  fs.renameSync(path.join(TMP, "away.json"), path.join(PROJECTS, "我的颜色.vfx.json"));
  await stop(vfx);
  r = await call("GET", "/api/fx/effects");
  check(r.status === 503 && r.body.off && chinese(r), `特效工作台没开：${r.body.error}`);
  r = await call("GET", `/api/fx/clip?key=${key("tpl:aoe_nuclear")}&id=${knight}`);
  check(r.status === 503 && r.body.off, "没留过的画面：也说没开");
  r = await call("GET", `/api/fx/clip?key=${key("tpl:attack_crescent")}&id=${knight}`);
  check(r.status === 200 && r.body.saved && r.body.off && r.body.count > 0, "留过的照样看得到");
  const e3 = await exp(), f3 = files(path.join(DATA, "exports", "K"));
  check(e3.ok && same(f3, f1) && /没开/.test(e3.summary.warnings?.[0] || ""), `没开也能导出，一模一样，有提示（${e3.summary.warnings?.[0]}）`);
  r = await call("POST", `${api}/bake`, {});
  check(r.status === 200 && same(json("char/work.json").cells["attack|right"].fx, R.fx), `没开也能烘（${r.body.warnings?.[0] || "没有提示"}）`);
  vfx = await startVfx();

  // ─── all taken away again ───
  await call("PUT", api, { anims: bare });
  await call("POST", `${api}/bake`, {});
  const end = json("char/work.json");
  check(!JSON.stringify(end).includes('"fx"') && !JSON.stringify(json("char/rig/rig.json").anims).includes('"fx"') && copies().length === 7, "特效都去掉：骨骼和格子里都没有了；存进素材的动画还在用，留的那份先不删");
  await call("PUT", `/api/character/${knight}/animations`, animsBody(0));
  await call("POST", `${api}/bake`, {});
  check(!copies().length && !fs.existsSync(path.join(lib, "char", "fx")), "素材也存过以后：留的那份也删了");
  check(!JSON.stringify(json("asset.json")).includes('"fx"') && !Object.keys((await exp(), files(path.join(DATA, "exports", "K")))).some(f => /fx/i.test(f)), "再导出也没有特效的文件");
} catch (err) { console.error(err); fails++; } finally {
  for (const c of [...kids]) { c.removeAllListeners("exit"); await stop(c); }
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
