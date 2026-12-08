// node pixel/test/feet-page.test.mjs — feet that point forward (docs/脚的朝向.md): what is said about them in every prompt, the frames (自动 / 原样 / 朝前), a foot from the image
// model, and the same through the MCP server (cut_skeleton feet, edit_frames feet, directions draw right). The image service is a fake one in here.
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import * as C from "../shared/character.js";
import * as D from "../shared/char-draw.js";
import * as G from "../shared/gen-prompt.js";
import * as F from "../shared/feet.js";
import * as R from "../shared/rig.js";
import { kindOf } from "../shared/bodies.js";
import { castFigure } from "./cast-figures.mjs";
import { connect } from "./mcp-client.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, "..", ".."), WIN = process.platform === "win32", sleep = ms => new Promise(r => setTimeout(r, ms));

// ─── the prompts ───
const presets = JSON.parse(fs.readFileSync(path.join(HERE, "..", "presets", "presets.json"), "utf8")), mine = [{ id: "my_a", name: "我的人物", mine: true, hint: "a game character, full body, standing idle", view: "side" }, { id: "my_b", name: "小东西", mine: true, hint: "a single game item", view: "side" }, { id: "my_c", name: "头像", mine: true, hint: "a head-and-shoulders portrait of the character", view: "side" }];
presets.kinds.push(...mine);
const gen = (id, over = {}, o = {}) => { const k = presets.kinds.find(x => x.id === id); return G.genPrompt(presets, k, G.formFor(presets, k, over), { subject: "ninja", ...o }); }, LAST = C.feetLine("right"), three = { prefix: "Three-quarter side view, both eyes visible, one foot toward the camera." };
check(["character", "lane_unit_s", "lane_boss", "my_a"].every(k => gen(k).endsWith(LAST)) && gen("my_b").endsWith(C.FEET_IF), "出图页：侧面的人物最后一句是脚尖朝前，他自己加的类别也有");
check(!["prop", "weapon", "lane_proj", "lane_bg", "my_c", "tile"].some(k => /feet/i.test(gen(k, { view: "side" }))) && !/FEET/.test(gen("character", { view: "front" })), "道具、武器、头像、正面不说脚");
check(gen("character", {}, { style: three }).endsWith(LAST) && !/pure profile/.test(gen("character", {}, { style: three })) && /head and chest turned slightly/.test(gen("character", {}, { style: three })), "四分之三侧面的风格：脸照风格，脚还是朝前");
const set = { settings: { bg: "transparent", note: "his own words", layout: "grid" }, prompts: { ...C.DEFAULT_PROMPTS, direction: "{view} my own template" }, height: 50 }, act = id => C.DEFAULT_ACTIONS.find(a => a.id === id);
check(["right", "left"].every(d => D.directionPrompt(d, { ...set, style: three }).endsWith(C.feetLine(d)) && D.stepPrompt(d, "x", set).endsWith(C.feetLine(d)) && D.stripPrompt(act("attack"), d, set).endsWith(C.feetLine(d))) && /LEFT edge/.test(C.feetLine("left")), "人物页：朝左朝右，自己改过的模板、补充说明、风格后面都还有这一句");
check(D.directionsPrompt(["down", "right"], set).includes(`View 2: ${LAST}`) && !/FEET/.test(D.directionPrompt("down", set)) && !/FEET/.test(D.directionPrompt("up", set)), "一张图出全部方向：说的是第几个；正面背面不说");
check(D.stripPrompt(act("idle"), "right", set).endsWith(C.FEET_STILL) && !/toes of BOTH feet/.test(D.stripPrompt(act("idle"), "right", set)), "待机：脚和参考图一样");

// ─── frames, and a foot from a picture ───
const K = kindOf({}); await K.ready();
const rigOf = f => { const J = K.guessJoints(f); return K.rigFromLabels(f, K.guessLabels(f, J), J).rig; }, auto = rigOf(castFigure(1).f), bare = castFigure(6).f, both = C.frameFromRegion(bare.rgba, bare.w, bare.h), out = rigOf(both);
check(F.feetOf(auto).some(f => f.side) && !F.missing(auto).length && F.missing(out).length === 2, "一只朝外：程序自己做好了；两只都朝外：缺");
{ const walk = K.animationFor(auto, "walk", {}).frames, idle = K.animationFor(auto, "idle", {}).frames, looks = R.autoLook(auto, walk, { act: "walk", loop: true }); check(walk.every((p, i) => F.modeOf(p, looks[i]) === "auto" && p.look) && idle.every(p => !p.look), "走路每一帧朝前，待机原样，都是自动");
  const still = F.setMode(auto, walk[2], "still", looks[2]), fwd = F.setMode(auto, idle[0], "side"), back = F.setMode(auto, still, "auto", looks[2]), list = walk.map((p, i) => (i === 2 ? still : { ...p, look: undefined }));
  check(F.modeOf(still, looks[2]) === "still" && !still.look && F.modeOf(fwd, {}) === "side" && F.modeOf(back, looks[2]) === "auto" && walk[2].look, "这一帧：原样、朝前、再自动；原来的不动");
  const kept = F.autoFeet(auto, list, { act: "walk", loop: true, all: false }), every = F.autoFeet(auto, list, { act: "walk", loop: true }); check(kept[2].lookOwn && !kept[2].look && kept[3].look && every[2].look && !every[2].lookOwn, "整段自动：他选过的留着，或者全部");
  const tilted = { ...idle[0], rot: { ...idle[0].rot, foot_front: 35 } }, up = F.setMode(auto, tilted, "side"), low = R.groundPose(auto, up).y; check((up.y || 0) <= low + 0.001, "换成长一点的脚，脚尖不进地里"); }
/** a shoe from the side as an image model draws it: big pixels, toes to the right */
const shoe = (k = 24, bg = null) => { const a = ["..oooo........", "..obbo........", "..obboooo.....", ".oobbbbbboooo.", ".obbbbbbbbbbbo", ".obbbbbbbbbbbo", ".oooooooooooo."], w = (a[0].length + 4) * k, h = (a.length + 4) * k, o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = a[Math.floor(y / k) - 2]?.[Math.floor(x / k) - 2], p = c === "o" ? [24, 20, 30, 255] : c === "b" ? [70, 80, 150, 255] : bg ? [...bg, 255] : [0, 0, 0, 0]; o.set(p, (y * w + x) * 4); } return { rgba: o, w, h }; };
for (const [n, bg] of [["透明", null], ["白底", [255, 255, 255]]]) { const s = F.footSides(out, shoe(24, bg), C.paletteOf(both.rgba)), withSide = { ...out, parts: out.parts.map(p => (s[p.id] ? { ...p, side: s[p.id] } : p)) }, p = out.parts.find(q => q.id === "foot_front"); check(Object.keys(s).length === 2 && Object.values(s).every(q => q.own && q.w > q.h * 0.9 && Math.abs(q.h - q.pivot.y - (p.h - p.pivot.y)) <= 3) && !F.missing(withSide).length && K.animationFor(withSide, "walk", {}).frames.every(q => q.look?.foot_front && q.look?.foot_back), `模型画的一只脚（${n}）：两只都用上，大小跟腿，走路就朝前（${s.foot_front.w}×${s.foot_front.h}）`); }
{ let e = null; try { F.footSides(out, { rgba: new Uint8ClampedArray(400 * 400 * 4), w: 400, h: 400 }, []); } catch (err) { e = err.message; } check(/没找到脚/.test(e || ""), "空的图：说没找到脚"); }
{ const o = F.footOrder(out, both); check(/ONE single foot/.test(o.prompt) && /toes point to the RIGHT/.test(o.prompt) && o.refs.length === 2 && o.refs.every(r => r.rgba.length === r.w * r.h * 4), "画脚的提示词和两张参考图"); }

// ─── skeletons saved before ───
{ const strip = g => ({ ...g, parts: g.parts.map(({ side, ...p }) => p) }), old = strip(auto), same = (a, b) => a.parts.every((p, i) => { const { side, ...q } = b.parts[i]; return JSON.stringify({ ...p, rgba: 0 }) === JSON.stringify({ ...q, rgba: 0 }) && p.rgba === q.rgba; }), byCut = F.withSides(old, auto), byFoot = F.withSides(old);
  check(F.missing(old).length === 1 && byCut.parts.some(p => p.side) && same(old, byCut), "存过的骨骼：照它自己的分法补上朝前的脚，别的一点没变"); check(!F.missing(byFoot).length && same(old, byFoot) && !byFoot.parts.find(p => p.side).side.own, "部件图做的骨骼：用另一只脚"); check(F.withSides(out) === out && F.withSides(auto) === auto, "两只都朝外、已经有了：不动"); }

// ─── through the MCP server ───
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-feet-")), DATA = path.join(TMP, "数据"), free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
let PORT = 14530; while (!(await free(PORT))) PORT++;
const BASE = `http://127.0.0.1:${PORT}`, png = im => encodePng(im.w, im.h, im.rgba), url = im => `data:image/png;base64,${png(im).toString("base64")}`, orders = [], big = (f, k = 10) => { const w = (f.w + 8) * k, h = (f.h + 8) * k, o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.floor(x / k) - 4, Y = Math.floor(y / k) - 4; if (X >= 0 && Y >= 0 && X < f.w && Y < f.h) o.set(f.rgba.subarray((Y * f.w + X) * 4, (Y * f.w + X) * 4 + 4), (y * w + x) * 4); } return { rgba: o, w, h }; };
const svc = http.createServer((q, r) => { const ch = []; q.on("data", d => ch.push(d)).on("end", () => { const t = Buffer.concat(ch).toString("utf8"), prompt = /name="prompt"\r\n\r\n([\s\S]*?)\r\n--/.exec(t)?.[1] || (() => { try { return JSON.parse(t).prompt; } catch { return ""; } })(); orders.push({ prompt, refs: (t.match(/name="image(\[\])?"; filename=/g) || []).length }); r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify({ data: [{ b64_json: png(/ONE single foot/.test(prompt) ? shoe() : big(castFigure(4).f)).toString("base64") }] })); }); });
await new Promise(ok => svc.listen(0, "127.0.0.1", ok));
let px, c;
try {
  fs.mkdirSync(path.join(TMP, "home"), { recursive: true }); fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, "services.json"), JSON.stringify({ services: [{ id: "svc_x", name: "假服务", baseUrl: `http://127.0.0.1:${svc.address().port}/v1`, format: "openai-images", apiKey: "sk-fake", models: ["gpt-image-fake"], extra: {} }] }));
  px = spawn(process.execPath, [path.join(REPO, "pixel", "server.mjs")], { env: { ...(WIN ? { SystemRoot: process.env.SystemRoot, TEMP: TMP, TMP } : { TMPDIR: TMP }), PATH: WIN ? "C:\\Windows\\System32" : "/usr/bin:/bin", HOME: path.join(TMP, "home"), USERPROFILE: path.join(TMP, "home"), PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: "http://127.0.0.1:1/app/" }, stdio: ["ignore", "pipe", "pipe"] });
  px.log = ""; await new Promise((ok, bad) => { const on = d => { px.log += d; if (px.log.includes("http://")) ok(); }; px.stdout.on("data", on); px.stderr.on("data", on); px.once("exit", () => bad(new Error(px.log))); });
  const j = async (m, p, body) => (await fetch(BASE + p, { method: m, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) })).json(), id = (await j("POST", "/api/assets", { name: "阿外", kind: "character", png: url(both) })).asset.id, dir = path.join(DATA, "library", id), rig = () => JSON.parse(fs.readFileSync(path.join(dir, "char", "rig", "rig.json"), "utf8")), foot = () => rig().parts.filter(p => p.side).map(p => p.id).sort().join();
  await j("PUT", `/api/character/${id}/work`, { directions: { right: { png: url(both), status: "done" } }, cells: {} });
  c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: "http://127.0.0.1:1/app/" }, server: path.join(REPO, "mcp", "server.mjs"), cwd: TMP }); await c.init();
  const ok = async (n, a) => { const r = await c.call(n, { character: "阿外", ...a }); if (r.isError) check(false, `${n} ${JSON.stringify(a)}：${r.text.slice(0, 300)}`); return r; }, no = async (n, a, re, what) => { const r = await c.call(n, { character: "阿外", ...a }); check(r.isError && re.test(r.text), `${what}（${r.text.slice(0, 100).replace(/\n/g, " ")}）`); };
  let r = await ok("cut_skeleton", {}); check(/"feet": "draw"/.test(r.text), "分骨骼：两只脚都朝外就说怎么做朝前的"); await no("edit_frames", { action: "walk", changes: [{ do: "feet", feet: "forward" }] }, /cut_skeleton/, "还没有朝前的脚：说先做");
  r = await ok("cut_skeleton", { feet: "order" }); check(/ONE single foot/.test(r.text) && decodePng(r.images[0]).w > both.w && orders.length === 0, "要什么样的图：给看");
  r = await ok("cut_skeleton", { feet: "draw" }); check(orders.length === 1 && orders[0].refs === 2 && /1 picture made/.test(r.text) && r.images.length === 2 && foot() === "foot_back,foot_front" && rig().parts.filter(p => p.side).every(p => p.side.own), "让出图服务画：两只脚都有了"); await ok("undo_last", {}); check(foot() === "" && !fs.existsSync(path.join(dir, "char", "rig", "part_foot_front_side.png")), "能撤回"); await ok("cut_skeleton", { feet: "draw" }); await no("cut_skeleton", { feet: "draw" }, /replace_edited/, "换过的要先问");
  r = await ok("edit_frames", { action: "walk" }); check((r.text.match(/"feet":"forward"/g) || []).length === Number(/(\d+) frames/.exec(r.text)[1]), "走路每一帧朝前"); r = await ok("edit_frames", { action: "walk", changes: [{ do: "feet", frame: 2, feet: "as_drawn" }, { do: "insert", frame: 3 }] }); { const f = rig().anims.walk.frames; check(f[1].lookOwn && !f[1].look && f[2].look && f[3].look, "第 2 帧原样，插进来的帧跟着前一帧"); } await ok("edit_frames", { action: "walk", changes: [{ do: "feet", frame: "all", feet: "auto" }] , replace_edited: true }); check(rig().anims.walk.frames.every(f => f.look && !f.lookOwn), "再全部自动"); await no("edit_frames", { action: "walk", changes: [{ do: "feet", feet: "x" }], replace_edited: true }, /auto/, "不认识的");
  await ok("bake", { actions: ["walk", "idle"] }); check(fs.existsSync(path.join(dir, "anim_walk_right.png")), "烘得出来");
  // saved before there were forward feet, with parts he painted: nothing to press, nothing cut again
  { const im = castFigure(1).f, o = (await j("POST", "/api/assets", { name: "老角色", kind: "character", png: url(im) })).asset.id, od = path.join(DATA, "library", o), rf = path.join(od, "char", "rig", "rig.json"), sf = path.join(od, "char", "rig", "part_foot_front_side.png"), read = () => JSON.parse(fs.readFileSync(rf, "utf8")), labels = () => fs.readFileSync(path.join(od, "char", "rig", "labels.png"));
    await j("PUT", `/api/character/${o}/work`, { directions: { right: { png: url(im), status: "done" } }, cells: {} }); await c.call("cut_skeleton", { character: "老角色" }); await c.call("cut_skeleton", { character: "老角色", paint: [{ part: "head", box: [14, 2, 15, 3] }] });
    const now = read(), plain = K.animationFor({ ...auto, parts: auto.parts.map(({ side, ...p }) => p) }, "walk", {}), mineF = plain.frames.map((f, i) => ({ ...f, x: i })); check(now.parts.some(p => p.side) && fs.existsSync(sf), "新切的：当时就有"); const made = fs.readFileSync(sf);
    fs.rmSync(sf); fs.writeFileSync(rf, JSON.stringify({ ...now, parts: now.parts.map(({ side, ...p }) => p), anims: { walk: { template: "walk", fps: plain.fps, loop: true, frames: plain.frames, own: false, v: 1 }, attack: { template: "walk", fps: 8, loop: true, frames: mineF, own: true, v: 1 } } }));
    const was = fs.readFileSync(rf, "utf8"), lab = labels(), g = await c.call("edit_frames", { character: "老角色", action: "walk" }), h2 = await c.call("edit_frames", { character: "老角色", action: "attack" }), bk = await c.call("bake", { character: "老角色", actions: ["walk"] });
    check(/"feet":"forward"/.test(g.text) && !/"feet":"forward"/.test(h2.text) && !bk.isError, `存过的角色：跟着模板的动作自动朝前，他改过的帧不变${bk.isError ? bk.text : ""}`); check(fs.readFileSync(rf, "utf8") === was && labels().equals(lab) && !fs.existsSync(sf), "看和烘都不改他的骨骼文件");
    // (setSides itself: the same picture from his labels; a foot of his own only goes when it is named)
    const ctx = { store: { assetDir: () => od, readAsset: () => JSON.parse(fs.readFileSync(path.join(od, "asset.json"), "utf8")) }, DATA_DIR: DATA }, { setSides } = await import("../lib/rig-routes.mjs");
    const rev = await setSides(ctx, o, { foot_front: null, foot_back: null }), a1 = read(), w0 = JSON.parse(was); check(typeof rev === "string" && fs.existsSync(sf) && fs.readFileSync(sf).equals(made) && labels().equals(lab) && JSON.stringify(a1.parts.map(({ side, ...p }) => p)) === JSON.stringify(w0.parts) && JSON.stringify(a1.anims) === JSON.stringify(w0.anims) && JSON.stringify(a1.slice) === JSON.stringify(w0.slice), "setSides：从他存的分法做出同一张，分法、关节、帧都没动");
    const q = F.footSides(auto, shoe(), []).foot_front || Object.values(F.footSides(out, shoe(), []))[0]; await setSides(ctx, o, { foot_front: { ...q, own: true } }); const his = fs.readFileSync(sf); await setSides(ctx, o, { foot_back: null }); check(read().parts.find(p => p.id === "foot_front").side.own && fs.readFileSync(sf).equals(his), "setSides：没点名的不动"); await c.call("cut_skeleton", { character: "老角色", paint: [{ part: "head", box: [14, 2, 16, 3] }], replace_edited: true }); check(read().parts.find(p => p.id === "foot_front").side?.own === true, "他自己的脚：再分部件也留着"); await setSides(ctx, o, { foot_front: null }); check(fs.readFileSync(sf).equals(made) && !read().parts.find(p => p.id === "foot_front").side.own, "setSides：点名拿掉他的，程序做的回来");
    let e = null; try { await setSides(ctx, o, { foot_front: null }, { base: "old" }); } catch (err) { e = err; } check(e?.status === 409, "setSides：别人刚改过就不写"); }
  const n = orders.length; r = await ok("directions", { draw: ["right"], dry: true }); check(orders.length === n && r.text.includes(LAST), "朝右的定稿：提示词最后是脚"); const before = fs.readFileSync(path.join(dir, "char", "dir_right.png")), vs = JSON.parse(fs.readFileSync(path.join(dir, "asset.json"), "utf8")).versions.length;
  r = await ok("directions", { draw: ["right"] }); check(orders.length === n + 1 && !fs.readFileSync(path.join(dir, "char", "dir_right.png")).equals(before) && JSON.parse(fs.readFileSync(path.join(dir, "asset.json"), "utf8")).versions.length === vs, "画了朝右的定稿，他的定稿还是原来那张"); await no("directions", { draw: ["right"] }, /replace_drawn/, "已经画过：先问"); await ok("undo_last", {}); check(fs.readFileSync(path.join(dir, "char", "dir_right.png")).equals(before), "能撤回");
  r = await c.call("generate_image", { subject: "ninja", kind: "character", dry: true }); check(r.text.includes(LAST), "generate_image 的提示词也有"); r = await c.call("generate_image", { subject: "x", kind: "character", prompt: "my own prompt", dry: true }); check(r.text.includes(`my own prompt ${C.FEET_IF}`), "AI 自己写的整段提示词也加上");
  check(!/Error:|at .*\.mjs/.test(px.log), `服务没报错${(px.log.match(/.*Error.*/) || [""])[0].slice(0, 200)}`);
} catch (err) { console.error(err); fails++; } finally {
  if (c && c.process.exitCode === null) c.process.kill();
  if (px && px.exitCode === null) { px.removeAllListeners("exit"); px.kill(); await new Promise(r => px.once("exit", r)); }
  svc.close(); svc.closeAllConnections(); await sleep(300); fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
