// node pixel/test/rig-routes.test.mjs — the skeleton API (/api/rig/...) and what the character routes do with baked cells.
// The real server and the fake image service (mock-ai.mjs) run as child processes: temp data folder, made-up pictures, no money.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import * as C from "../shared/character.js";
import { handToFrame, mirrorHand } from "../shared/hands.js";
import { FIGURE, standingPicture, partsSheet } from "./parts-figure.mjs";
import { cleanAnims } from "../lib/rig-routes.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "pp-rig-"));
// two free ports between 14412 and 14419 (several of these may run at once)
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14412; p <= 14419 && ports.length < 2; p++) if (await free(p)) ports.push(p);
const [PORT, MOCK] = ports, BASE = `http://127.0.0.1:${PORT}`;

// ─── helpers ───
const kids = [];
const start = (file, args, env, ready) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [file, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  kids.push(c);
  let text = "";
  const on = d => { text += d; if (text.includes(ready)) resolve(c); };
  c.stdout.on("data", on); c.stderr.on("data", on);
  c.on("exit", code => reject(new Error(`${path.basename(file)} 没启动（${code}）：${text}`)));
});
async function call(method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const pngUrl = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");
const block = (w, h, c = [200, 80, 60, 255]) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) rgba.set(c, i * 4); return { rgba, w, h }; };
const chinese = r => r.body?.ok === false && /[一-鿿]/.test(r.body.error || "");
const libDir = id => path.join(DATA, "library", id);
const has = (id, rel) => fs.existsSync(path.join(libDir(id), rel));
const png = (id, rel) => decodePng(fs.readFileSync(path.join(libDir(id), rel)));
const bytes = (id, rel) => fs.readFileSync(path.join(libDir(id), rel)).toString("base64");
const json = (id, rel) => JSON.parse(fs.readFileSync(path.join(libDir(id), rel), "utf8"));
const px = (im, x, y) => { const i = (y * im.w + x) * 4; return im.rgba[i + 3] ? im.rgba.slice(i, i + 4).join() : ""; };

/** back, then front on top: the same as the whole strip, pixel by pixel */
function layersMakeWhole(whole, back, front) {
  if (back.w !== whole.w || back.h !== whole.h || front.w !== whole.w || front.h !== whole.h) return false;
  for (let y = 0; y < whole.h; y++) for (let x = 0; x < whole.w; x++) if ((px(front, x, y) || px(back, x, y)) !== px(whole, x, y)) return false;
  return true;
}
/** strip b = strip a with every frame mirrored around the anchor column */
function isMirror(a, b, { frameW, count, cx }) {
  for (let i = 0; i < count; i++) for (let y = 0; y < a.h; y++) for (let x = 0; x < frameW; x++) {
    const m = 2 * cx - x, v = px(a, i * frameW + x, y);
    if (m >= 0 && m < frameW ? px(b, i * frameW + m, y) !== v : v) return false;
  }
  return true;
}
/** lowest drawn row of every frame */
const lowest = (im, frameW, count) => Array.from({ length: count }, (_, i) => {
  for (let y = im.h - 1; y >= 0; y--) for (let x = 0; x < frameW; x++) if (px(im, i * frameW + x, y)) return y;
  return -1;
});
const pixels = im => { let n = 0; for (let i = 3; i < im.rgba.length; i += 4) if (im.rgba[i]) n++; return n; };
const strips = (id, stem) => [png(id, `${stem}.png`), png(id, `${stem}_back.png`), png(id, `${stem}_front.png`)];

/** what web/js/character.js does: cells → frames, everything on one shared canvas again */
function pageState(id, work) {
  const frames = {};
  for (const [k, c] of Object.entries(work.cells)) { const s = png(id, c.file); frames[k] = C.framesFromStrip(s.rgba, s.w, s.h, c.frameW, c.count, c.cx, c.base); }
  const dirs = {};
  for (const [d, m] of Object.entries(work.directions || {})) { const s = png(id, m.file); dirs[d] = C.framesFromStrip(s.rgba, s.w, s.h, s.w, 1, m.cx, m.base)[0]; }
  // a wide pose somewhere else makes the page's canvas bigger than the baked ones
  const wide = { ...block(61, 50), ax: 20, by: 47 };
  return { frames, dirs, cv: C.canvasFor([...Object.values(frames).flat(), ...Object.values(dirs), wide], 1) };
}
const RIG_FIELDS = ["mode", "layers", "fps", "loop", "frameW", "frameH", "count", "cx", "base", "hands", "handsV", "mirrored", "status", "warnings"];
const rigCell = c => Object.fromEntries(RIG_FIELDS.map(k => [k, c[k]]));
const animOf = (st, work, k, extra = {}) => {
  const [actionId, direction] = k.split("|"), c = work.cells[k], s = C.stripFromFrames(st.frames[k], st.cv);
  return { actionId, actionName: actionId, direction, directionName: direction, fps: c.fps, loop: c.loop, png: pngUrl(s), frameW: st.cv.w, frameH: st.cv.h, count: st.frames[k].length, cx: st.cv.cx, base: st.cv.base, hands: c.hands.map(h => handToFrame(h, st.cv)), ...extra };
};

try {
  await start(path.join(HERE, "..", "server.mjs"), [], { PP_DATA_DIR: DATA, PORT: String(PORT) }, "http://");
  await start(path.join(HERE, "mock-ai.mjs"), [String(MOCK)], {}, "mock image AI");

  const stand = standingPicture(), cx = C.bodyCenterX(stand.rgba, stand.w, stand.h), base = 36;
  const make = async (name, kind, im) => (await call("POST", "/api/assets", { name, kind, png: pngUrl(im) })).body.asset.id;
  const hero = await make("小人", "character", stand), bare = await make("只有定稿图", "character", stand);
  const sword = { ...block(16, 16, [0, 0, 0, 0]) };
  for (let i = 1; i < 15; i++) sword.rgba.set([220, 220, 240, 255], ((15 - i) * 16 + i) * 4);
  const blade = await make("剑", "weapon", sword);
  await call("PATCH", `/api/assets/${blade}`, { grip: { x: 2.5, y: 13.5 }, aim: -45 });
  await call("PUT", `/api/character/${hero}/work`, { settings: { directions: 4, mirror: true }, directions: { right: { png: pngUrl(stand), status: "done", cx, base } }, cells: {} });
  const rigApi = `/api/rig/${hero}`, charApi = `/api/character/${hero}`;

  // ─── nothing there yet ───
  let r = await call("GET", `/api/rig/${bare}`);
  check(r.status === 200 && r.body.ok && r.body.stand === null && r.body.rig === null && r.body.actions.length === 4, "没有朝右站立图：GET 照样能答，stand 和 rig 都是空");
  for (const [sub, body] of [["slice", {}], ["sheet", {}], ["recut", {}], ["recut", { png: pngUrl(partsSheet()) }], ["bake", {}]]) {
    r = await call("POST", `/api/rig/${bare}/${sub}`, body);
    check(r.status === 400 && chinese(r) && /站立图/.test(r.body.error), `没有朝右站立图：${sub} 说清楚（${r.body.error}）`);
  }
  check(fs.readdirSync(path.join(DATA, "raw")).length === 0, "被拒绝的部件图不留在 raw 里");
  r = await call("GET", "/api/rig/a20200101_00000000");
  check(r.status === 404 && chinese(r), "没有这个素材：404");
  r = await call("GET", rigApi);
  check(r.body.rig === null && r.body.stand?.w === 28 && r.body.stand.cx === cx && r.body.stand.base === base, "还没有骨骼：rig 是空，站立图有大小和锚点");
  check(r.body.actions.map(a => `${a.id}:${a.template}`).join() === "walk:walk,attack:swing,death:death,idle:idle", "四个默认动作和各自的模板");
  check(r.body.weapons.length === 1 && r.body.weapons[0].id === blade && r.body.weapons[0].aim === -45 && r.body.weapons[0].grip.x === 2.5, "武器列表有剑的握点和朝向");
  for (const [m, p, b] of [["POST", "/bake", {}], ["POST", "/recut", {}], ["PUT", "", {}], ["PUT", "", null], ["PUT", "", { rig: { parts: [] } }]]) {
    r = await call(m, rigApi + p, b);
    check(r.status === 400 && chinese(r), `还没有骨骼：${m} ${p || "存"} 说清楚（${r.body.error}）`);
  }

  // ─── the fake service ───
  r = await call("POST", `${rigApi}/sheet`, { serviceId: "nope" });
  check(r.status === 400 && chinese(r), `没有出图服务：${r.body.error}`);
  await call("PUT", "/api/services", { services: [{ id: "svc_mock", name: "假的", baseUrl: `http://127.0.0.1:${MOCK}/v1`, format: "openai-images", apiKey: "sk-test", models: ["gpt-image-mock"] }] });
  r = await call("POST", `${rigApi}/sheet`, { serviceId: "svc_mock", model: "gpt-image-mock" });
  check(r.status === 200 && r.body.rig?.parts.length === 11 && r.body.report?.match > 0.8 && Array.isArray(r.body.report.warnings), `AI 部件图切成 11 个部件（像 ${Math.round(r.body.report?.match * 100)}%）`);
  const raw1 = r.body.rig.sheet.raw;
  check(raw1 === r.body.raw && fs.existsSync(path.join(DATA, "raw", raw1)) && !has(hero, "char/rig/rig.prev.json"), "原图留在 raw 里");
  check(r.body.rig.parts.every(p => p.url && p.file === `char/rig/part_${p.id}.png` && has(hero, p.file) && !("rgba" in p)), "每个部件一张图，rig.json 里不放像素");
  check((await fetch(BASE + r.body.rig.parts[0].url)).status === 200, "部件图的网址打得开");

  // ─── recut ───
  for (const raw of ["../services.json", "..\\..\\x.png", "/etc/passwd", "nope.png"]) {
    r = await call("POST", `${rigApi}/recut`, { raw });
    check(r.status === 400 && chinese(r), `原图名字不对：${raw}`);
  }
  for (const p of ["data:image/png;base64,AAAA", "hello", pngUrl(block(20, 20))]) {
    r = await call("POST", `${rigApi}/recut`, { png: p });
    check(r.status === 400 && chinese(r), `选来的部件图不行：${r.body.error}`);
  }
  const before = bytes(hero, "char/rig/rig.json");
  r = await call("POST", `${rigApi}/recut`, { png: pngUrl(block(300, 200)) });
  check(r.status === 422 && chinese(r) && r.body.report && bytes(hero, "char/rig/rig.json") === before, `切不出部件：旧骨骼不动（${r.body.error}）`);
  r = await call("POST", `${rigApi}/recut`, { png: pngUrl(partsSheet(7)) });
  check(r.status === 200 && r.body.raw !== raw1 && r.body.rig.sheet.raw === r.body.raw && fs.existsSync(path.join(DATA, "raw", r.body.raw)), "从硬盘选的部件图：存成原图再切");
  check(json(hero, "char/rig/rig.prev.json").sheet.raw === raw1 && json(hero, "char/rig/rig.prev.json").parts.every(p => has(hero, p.file)), "上一副骨骼连图一起留着");
  r = await call("POST", `${rigApi}/recut`, { raw: raw1 });
  check(r.status === 200 && r.body.rig.sheet.raw === raw1, "指定原图重切");
  r = await call("POST", `${rigApi}/recut`, {});
  check(r.status === 200 && r.body.raw === raw1, "不指定就用骨骼自己的原图");

  // ─── PUT ───
  const rig = r.body.rig, part = (id, extra) => rig.parts.map(p => (p.id === id ? { ...p, ...extra } : p));
  for (const [parts, why] of [
    [part("head", { id: "../../evil" }), "名字带路径"], [part("head", { id: "Head" }), "名字大写"], [[...rig.parts, rig.parts[0]], "重复"],
    [[...rig.parts, { id: "hat", parent: "head" }], "新部件没图"], [part("head", { png: "data:image/png;base64,AAAA" }), "图坏了"],
    [part("head", { png: pngUrl(block(600, 4)) }), "图太大"], [part("torso", { parent: "head" }), "没有根"]
  ]) {
    r = await call("PUT", rigApi, { rig: { ...rig, parts } });
    check(r.status === 400 && chinese(r), `存骨骼，部件${why}：${r.body.error}`);
  }
  check(!fs.existsSync(path.join(DATA, "library", "evil.png")) && !has(hero, "evil.png") && !has(hero, "char/evil.png"), "没有写到别的地方去");
  const stampBefore = bytes(hero, "char/rig/part_head.png");
  // straight pose, bent pose with a wrist, sword behind the body; plus rubbish
  const bad = [{ x: "abc", y: null, rot: { head: "x", torso: 1e9, "../a": 5, weapon: 30 }, shift: { head: 3, torso: { x: 1 } }, weaponBehind: 1, evil: 1 }, null, "nope"];
  r = await call("PUT", rigApi, {
    rig: { ...rig, parts: part("arm_front_lower", { pivot: { x: 2, y: 2.5 } }) }, weapon: blade,
    anims: {
      walk: { template: "walk", fps: 12, loop: true, frames: [] },
      attack: { template: "swing", fps: 14, loop: false, frames: [{ x: 0, y: 0, rot: {} }, { x: 2, y: 0, rot: { torso: 10, arm_front_upper: -60, weapon: 20 } }, { x: 0, y: 0, rot: { arm_front_upper: -150 }, weaponBehind: true }] },
      idle: { template: "../x", fps: 1e9, frames: bad }, "../../up": { frames: [{}] }
    }
  });
  const sv = r.body.rig;
  check(r.status === 200 && sv.weapon === blade && sv.parts.find(p => p.id === "arm_front_lower").pivot.y === 2.5 && sv.sheet.raw === raw1, "存下来了：关节、武器，原图的名字还在");
  check(bytes(hero, "char/rig/part_head.png") === stampBefore, "没带 png 的部件图不动");
  const q = sv.anims.idle;
  check(q.fps === 60 && q.template === null && q.frames.length === 3 && q.frames[0].x === 0 && q.frames[0].rot.torso === 3600 && q.frames[0].rot.weapon === 30 && !("head" in q.frames[0].rot) && !("../a" in q.frames[0].rot) && q.frames[0].shift.torso.x === 1 && q.frames[0].weaponBehind === true && !("evil" in q.frames[0]), "乱七八糟的姿势整理好了");
  check(Object.keys(sv.anims).join() === "walk,attack,idle,up", "动作名字里的路径去掉了");
  {
    const c = cleanAnims({ a: { template: "walk", frames: [{}], own: false, v: 2 }, b: { template: "walk", frames: [{}], own: true, v: 1 }, c: { frames: [{}], own: "x", v: -3 } });
    check(c.a.own === false && c.a.v === 2 && c.b.own === true && c.b.v === 1 && !("own" in c.c) && !("v" in c.c), "模板版本和「自己改过没有」跟着动作存，乱写的不要");
  }
  r = await call("PUT", rigApi, { rig: { ...sv, anims: undefined, parts: [...sv.parts, { id: "hat", parent: "head", z: 9, pivot: { x: 1, y: 1 }, at: { x: 5, y: 0 }, png: pngUrl(FIGURE.cape) }] } });
  check(r.body.rig.anims.attack.frames.length === 3 && has(hero, "char/rig/part_hat.png") && r.body.rig.parts.find(p => p.id === "hat").w === FIGURE.cape.w, "不带动画就留着旧的；新部件带图");
  r = await call("PUT", rigApi, { rig: { ...r.body.rig, parts: r.body.rig.parts.filter(p => p.id !== "hat") } });
  check(!has(hero, "char/rig/part_hat.png"), "去掉的部件，图也删掉");

  // ─── bake ───
  r = await call("POST", `${rigApi}/bake`, { actions: ["walk", "attack", "../x"] });
  check(r.status === 200 && r.body.cells.join() === "walk|right,walk|left,attack|right,attack|left" && r.body.skipped.join() === "x", `烘好了：${r.body.cells?.join("、")}`);
  const baked = json(hero, "char/work.json");
  check(baked.settings.directions === 4 && baked.directions.right?.file === "char/dir_right.png", "人物页的设置和方向图没动");
  for (const a of ["walk", "attack"]) {
    const R = baked.cells[`${a}|right`], L = baked.cells[`${a}|left`], SR = strips(hero, `char/cell_${a}_right`), SL = strips(hero, `char/cell_${a}_left`);
    check(R.mode === "rig" && R.fps === (a === "walk" ? 12 : 14) && R.loop === (a === "walk") && SR[0].w === R.frameW * R.count && SR[0].h === R.frameH && R.layers.back === `char/cell_${a}_right_back.png`, `${a}：格子的大小、帧率、分层都对（${R.count} 帧 ${R.frameW}×${R.frameH}）`);
    check(layersMakeWhole(...SR) && layersMakeWhole(...SL), `${a}：身后层 + 前手层 = 整张，每一帧都一样`);
    check(SR.every((s, i) => isMirror(s, SL[i], R)), `${a}：朝左 = 朝右左右翻（三张都是）`);
    check(R.hands?.length === R.count && R.handsV === 3 && JSON.stringify(R.hands.map(mirrorHand)) === JSON.stringify(L.hands) && L.hands.every(h => h.flip) && L.mirrored, `${a}：每帧一个挂点，朝左的也翻过来了`);
    check(lowest(SR[0], R.frameW, R.count).every(y => y === R.base), `${a}：脚踩在脚底线上（${lowest(SR[0], R.frameW, R.count)}，线 ${R.base}）`);
  }
  {
    const R = baked.cells["attack|right"], [, b, f] = strips(hero, "char/cell_attack_right"), one = (s, i) => ({ ...s, rgba: s.rgba.filter((_, k) => { const x = (k >> 2) % s.w; return x >= i * R.frameW && x < (i + 1) * R.frameW; }) });
    check(pixels(one(b, 0)) > 0 && pixels(one(f, 0)) > 0 && pixels(one(b, 2)) === 0 && R.hands[2].behind && !R.hands[0].behind, "「剑在身后」的帧：身后层是空的，挂点写着 behind");
  }
  const strip0 = bytes(hero, "char/cell_walk_right.png"), w0 = bytes(hero, "char/work.json");
  r = await call("POST", `${rigApi}/bake`, { weapon: "a20200101_00000000" });
  check(r.status === 400 && chinese(r), `烘的时候武器不存在：${r.body.error}`);
  r = await call("PUT", rigApi, { anims: { ...sv.anims, far: { frames: Array(60).fill({}).map((_, i) => ({ x: i * 60 })) } } });
  r = await call("POST", `${rigApi}/bake`, { actions: ["walk", "far"] });
  check(r.status === 400 && chinese(r) && bytes(hero, "char/work.json") === w0 && bytes(hero, "char/cell_walk_right.png") === strip0, `画面太大：说清楚，什么都没改（${r.body.error}）`);
  r = await call("POST", `${rigApi}/bake`, { actions: ["walk"], weapon: null });
  check(r.status === 200 && r.body.cells.length === 2, "不拿武器也能烘");
  await call("POST", `${rigApi}/bake`, { actions: ["walk", "attack"] });

  // ─── the character page: reads the work, saves it (rig cells without a picture), writes the animations ───
  let { work } = (await call("GET", `${charApi}/work`)).body;
  check(work.cells["walk|right"].layerUrls?.back && (await fetch(BASE + work.cells["walk|right"].layerUrls.back)).status === 200, "人物页读得到分层图的网址");
  const st = pageState(hero, work), files = ["", "_back", "_front"].flatMap(s => ["walk_right", "walk_left", "attack_right", "attack_left"].map(k => `char/cell_${k}${s}.png`));
  const same0 = files.map(f => bytes(hero, f)).join();
  check(st.cv.w > work.cells["walk|right"].frameW, `人物页的画布更大（${st.cv.w}×${st.cv.h}，烘的是 ${work.cells["walk|right"].frameW}×${work.cells["walk|right"].frameH}）`);
  const rightPic = C.placeFrame(st.dirs.right, st.cv), directions = { right: { png: pngUrl(rightPic), status: "done", cx: st.cv.cx, base: st.cv.base } };
  const aiStrip = block(12, 6), ai = { png: pngUrl(aiStrip), frameW: 6, frameH: 6, count: 2, cx: 3, base: 5, status: "done", rawFile: null };
  const cells = Object.fromEntries(Object.entries(work.cells).map(([k, c]) => [k, rigCell(c)]));
  r = await call("PUT", `${charApi}/work`, { settings: work.settings, actions: [], directions, cells: { ...cells, "idle|down": ai } });
  let now = json(hero, "char/work.json");
  check(r.status === 200 && files.every(f => has(hero, f)) && files.map(f => bytes(hero, f)).join() === same0, "人物页保存（不带图）：烘好的三张图原样留着");
  check(RIG_FIELDS.every(k => JSON.stringify(now.cells["walk|left"][k]) === JSON.stringify(work.cells["walk|left"][k])), "格子的 mode、layers、帧率、大小、锚点、挂点都留着");
  check(now.cells["idle|down"].file && !("mode" in now.cells["idle|down"]) && !("layers" in now.cells["idle|down"]) && !("fps" in now.cells["idle|down"]), "普通格子和以前一样");

  const all = Object.keys(work.cells);
  r = await call("PUT", `${charApi}/animations`, { animations: all.map(k => animOf(st, work, k)) });
  check(r.status === 200, `存动画（${r.body.error || "成功"}）`);
  const saved = json(hero, "asset.json").animations;
  for (const a of saved) {
    const S = strips(hero, `anim_${a.id}`), cell = work.cells[`${a.actionId}|${a.direction}`];
    check(a.layers?.back === `anim_${a.id}_back.png` && a.layers.front === `anim_${a.id}_front.png` && S[0].w === a.frameW * a.count && a.frameW === st.cv.w && layersMakeWhole(...S), `动画 ${a.id}：分层和整张一样大，叠起来一样`);
    const was = strips(hero, `char/cell_${a.actionId}_${a.direction}`);
    check(pixels(was[1]) === pixels(S[1]) && pixels(was[2]) === pixels(S[2]) && a.fps === cell.fps && a.loop === cell.loop && a.hands.length === a.count, `动画 ${a.id}：挪画布没丢像素，帧率是骨骼的`);
  }
  {
    const a = saved.find(x => x.id === "walk_right");
    check(lowest(png(hero, a.file), a.frameW, a.count).every(y => y === a.base), `存好的走路，脚还在脚底线上（${a.base}）`);
  }

  // ─── baked again while the page still had the old cell ───
  await call("PUT", rigApi, { anims: { attack: { fps: 9, loop: false, frames: [{}, { x: 12, rot: { arm_front_upper: -90 } }] } } });
  await call("POST", `${rigApi}/bake`, { actions: ["attack"] });
  await call("PUT", `${charApi}/work`, { settings: work.settings, directions, cells });
  now = json(hero, "char/work.json");
  check(now.cells["attack|right"].count === 2 && now.cells["attack|right"].fps === 9 && png(hero, "char/cell_attack_right.png").w === now.cells["attack|right"].frameW * 2 && now.cells["attack|right"].hands.length === 2, "页面手里是旧的格子：以后来烘的为准");

  // ─── a rig cell sent with a picture: frames swapped, one pixel painted ───
  work = (await call("GET", `${charApi}/work`)).body.work;
  const s2 = pageState(hero, work), fr = s2.frames["walk|right"];
  [fr[0], fr[1]] = [fr[1], fr[0]];
  fr[3] = C.cloneFrame(fr[3]);
  const solid = fr[3].rgba.findIndex((v, i) => i % 4 === 3 && v) - 3;
  fr[3].rgba.set([1, 2, 3, 255], solid);
  const edited = C.stripFromFrames(fr, s2.cv);
  await call("PUT", `${charApi}/work`, { settings: work.settings, directions, cells: { "walk|right": { ...rigCell(work.cells["walk|right"]), png: pngUrl(edited), frameW: s2.cv.w, frameH: s2.cv.h, cx: s2.cv.cx, base: s2.cv.base } } });
  now = json(hero, "char/work.json");
  {
    const S = strips(hero, "char/cell_walk_right");
    check(now.cells["walk|right"].layers && S[0].w === edited.w && layersMakeWhole(...S), "骨骼格子带着改过的图来：分层跟着改");
    const old = strips(hero, "anim_walk_right")[2], n = im => pixels({ rgba: im.rgba.filter((_, k) => (k >> 2) % im.w < im.w / 8) }), second = pixels({ rgba: old.rgba.filter((_, k) => { const x = (k >> 2) % old.w; return x >= old.w / 8 && x < old.w / 4; }) });
    check(n(S[2]) === second, "换了顺序的帧，前手层也换过来");
  }
  check(!has(hero, "char/cell_walk_left.png") && !has(hero, "char/cell_walk_left_back.png") && !has(hero, "char/cell_attack_right_front.png"), "没了的格子，三张图都删掉");

  // ─── stops being a rig cell ───
  work = (await call("GET", `${charApi}/work`)).body.work;
  const other = C.stripFromFrames(Array(work.cells["walk|right"].count).fill({ ...block(20, 30, [9, 200, 9, 255]), ax: 10, by: 29 }), s2.cv);
  const otherAnim = { ...animOf(s2, work, "walk|right"), png: pngUrl(other) };
  r = await call("PUT", `${charApi}/animations`, { animations: [otherAnim] });
  check(r.status === 200 && !("layers" in r.body.asset.animations[0]) && !has(hero, "anim_walk_right_back.png") && !has(hero, "anim_attack_left_front.png"), "动画换成了别的图（还没存工作）：不配旧的分层，旧分层图删掉");
  await call("PUT", `${charApi}/work`, { settings: work.settings, directions, cells: { "walk|right": { png: pngUrl(other), frameW: s2.cv.w, frameH: s2.cv.h, count: fr.length, cx: s2.cv.cx, base: s2.cv.base, status: "done" } } });
  now = json(hero, "char/work.json");
  check(!("mode" in now.cells["walk|right"]) && !("layers" in now.cells["walk|right"]) && has(hero, "char/cell_walk_right.png") && !has(hero, "char/cell_walk_right_back.png") && !has(hero, "char/cell_walk_right_front.png"), "改回普通格子：分层图删掉");
  check(has(hero, "char/rig/rig.json") && has(hero, "char/rig/part_head.png"), "骨骼自己的文件一直都在");

  // ─── cut from the standing picture ───
  {
    const f = C.frameFromRegion(stand.rgba, stand.w, stand.h), n = f.w * f.h, rigFile = () => json(hero, "char/rig/rig.json"), view = async () => (await call("GET", rigApi)).body;
    const animsOf = b => JSON.stringify(b.rig.anims);
    let v = await view();
    const was = v.rig.sheet.raw, anims0 = animsOf(v);
    check(v.slice === null, "AI 部件图切的骨骼：slice 是空");
    r = await call("POST", `${rigApi}/slice`, {});
    const lab = Buffer.from(r.body.slice?.labels || "", "base64");
    check(r.status === 200 && r.body.report.match === 1 && r.body.slice.w === f.w && r.body.slice.h === f.h && lab.length === n && lab.every((x, i) => (f.rgba[i * 4 + 3] >= 128) === (x > 0)), "什么都不给：自己猜，每个像素都有部件，站着 = 站立图");
    check(r.body.rig.sheet === null && r.body.rig.slice.labels === "char/rig/labels.png" && has(hero, "char/rig/labels.png") && r.body.rig.parts.every(p => has(hero, p.file)) && animsOf(r.body) === anims0, "存成骨骼：labels.png 和部件图都在，编辑过的动画还在");
    const prev = () => json(hero, "char/rig/rig.prev.json");
    check(prev().sheet.raw === was && prev().parts.every(p => has(hero, p.file)), "原来的骨骼留在 rig.prev.json");
    // corrected by hand and saved again
    check(r.body.slice.v === 8 && r.body.slice.own === false && r.body.rig.slice.own === false, "记下是哪一版自动分的、他没动过");
    r = await call("POST", `${rigApi}/slice`, { joints: r.body.slice.joints, labels: [...lab] });
    check(r.body.slice.own === false, "原样存一遍：还是没动过");
    // a cut from before there were feet, saved by version 4: it comes back as it was, so the page can still offer the new one
    {
      const rj = json(hero, "char/rig/rig.json"), file = path.join(libDir(hero), "char/rig/rig.json"), png = path.join(libDir(hero), "char/rig/labels.png"), keep = [fs.readFileSync(file), fs.readFileSync(png)], auto = r.body.slice.joints;
      const old = lab.map(x => (x === 14 ? 5 : x === 15 ? 8 : x)), { ankle_front, ankle_back, ...joints } = auto, px = new Uint8ClampedArray(n * 4);
      for (let i = 0; i < n; i++) { px[i * 4] = old[i]; px[i * 4 + 3] = 255; }
      fs.writeFileSync(png, encodePng(f.w, f.h, px)); fs.writeFileSync(file, JSON.stringify({ ...rj, slice: { ...rj.slice, joints, v: 4, own: false } }));
      const was4 = (await view()).slice, again = await call("POST", `${rigApi}/slice`, { joints: was4.joints, labels: was4.labels });
      check(lab.some(x => x === 14 || x === 15) && was4.v === 4 && again.status === 200 && again.body.slice.v === 4 && again.body.slice.own === false && !again.body.slice.joints.ankle_front && !again.body.rig.parts.some(p => /^foot_/.test(p.id)) && again.body.slice.labels === was4.labels, "没有脚的旧划分原样存一遍：还是第 4 版、没动过、没有脚");
      fs.writeFileSync(file, keep[0]); fs.writeFileSync(png, keep[1]);
      r = await call("POST", `${rigApi}/slice`, { joints: auto, labels: [...lab] });
      check(r.body.slice.v === 8 && r.body.rig.parts.some(p => p.id === "foot_front" && has(hero, p.file)) && Boolean(r.body.slice.joints.ankle_front), "新切的：脚和脚踝都存下来");
    }
    // the second picture of a foot: his own one is saved, read, kept when he cuts again, and taken away
    {
      const sideFile = "char/rig/part_foot_front_side.png", foot = b => b.rig.parts.find(p => p.id === "foot_front"), plain = b => b.rig.parts.map(({ url, side, ...p }) => p), pic = { w: 6, h: 4, rgba: new Uint8ClampedArray(96).fill(255) }, rig0 = r.body.rig, rev0 = (await view()).rev, put = side => call("PUT", rigApi, { rig: { ...rig0, parts: plain(r.body).map(p => (p.id === "foot_front" && side !== undefined ? { ...p, side } : p)) } });
      const auto = foot(r.body).side || null, a = await put({ pivot: { x: 2.5, y: 1.5 }, own: true, png: pngUrl(pic) }), s = foot(await view()).side;
      check(a.status === 200 && s.w === 6 && s.h === 4 && s.own === true && s.pivot.x === 2.5 && /part_foot_front_side\.png\?v=/.test(s.url) && has(hero, sideFile) && (await view()).rev !== rev0, "他自己的朝前的脚：存下来，读得到，版本号变了");
      await put(undefined); check(foot(await view()).side?.own === true && has(hero, sideFile), "存别的东西没带这张图：还在");
      const again = await call("POST", `${rigApi}/slice`, { joints: r.body.slice.joints, labels: [...lab] }), q = foot(again.body);
      check(q.side?.own === true && q.side.w === 6 && q.side.h - q.side.pivot.y === q.h - q.pivot.y && has(hero, sideFile), "重切一遍：他自己的那张不动，还踩在地上");
      check((await put({ own: true, png: "data:image/png;base64,AAAA" })).status === 400 && foot(await view()).side?.w === 6, "坏的图：说一声，原来的还在");
      await put(null); check(!foot(await view()).side && !has(hero, sideFile), "不要了：图和记录都没了");
      r = await call("POST", `${rigApi}/slice`, { joints: r.body.slice.joints, labels: [...lab] }); check(JSON.stringify(foot(r.body).side?.pivot ?? null) === JSON.stringify(auto?.pivot ?? null), "再切一遍：程序自己做的回来了（本来没有就没有）");
      const c = cleanAnims({ walk: { template: "walk", frames: [{ look: { foot_front: "side", foot_back: "x", head: "side" }, lookOwn: true }, { look: {}, lookOwn: 1 }] } }).walk.frames;
      check(JSON.stringify(c[0].look) === '{"foot_front":"side"}' && c[0].lookOwn === true && !("look" in c[1]) && !("lookOwn" in c[1]), "姿势里用哪张脚：只留认识的");
    }
    const mine = [...lab].map(x => (x === 4 || x === 5 ? x + 3 : x)), at = mine.indexOf(6), j = { ...r.body.slice.joints, hip_back: null, knee_back: null, hand_front: { x: 10.5, y: 20.5 } };
    mine[at] = 9;
    r = await call("POST", `${rigApi}/slice`, { joints: j, labels: mine });
    v = await view();
    check(r.status === 200 && Buffer.from(v.slice.labels, "base64")[at] === 9 && v.slice.joints.hip_back === null && v.slice.joints.hand_front.x === 10.5 && !v.rig.parts.some(p => p.id === "leg_back_upper"), "改过的划分和关节点：存下来，读回来一样");
    check(prev().sheet.raw === was, "再切一次：更早的那副骨骼还留着，没被盖掉");
    check(v.slice.own === true, "涂过、挪过关节：记下是他改的");
    r = await call("POST", `${rigApi}/slice`, { joints: j, labels: Buffer.from(mine).toString("base64") });
    check(r.status === 200 && r.body.slice.labels === v.slice.labels, "划分也能用 base64 给");
    const keep0 = bytes(hero, "char/rig/rig.json") + bytes(hero, "char/rig/labels.png");
    for (const [b, why] of [[{ labels: mine.slice(1) }, "少一个像素"], [{ labels: mine.map(() => 77) }, "编号不认识"], [{ labels: 5 }, "不是列表"], [{ joints: { neck: { x: "a", y: 1 } } }, "关节点不是数"], [{ joints: [] }, "关节点是列表"]]) {
      r = await call("POST", `${rigApi}/slice`, b);
      check(r.status === 400 && chinese(r), `划分不对（${why}）：${r.body.error}`);
    }
    check(bytes(hero, "char/rig/rig.json") + bytes(hero, "char/rig/labels.png") === keep0, "被拒绝的什么都没改");
    r = await call("PUT", rigApi, { rig: { ...v.rig, parts: v.rig.parts.map(p => (p.id === "head" ? { ...p, z: 8.2 } : p)) } });
    check(r.status === 200 && r.body.slice && r.body.rig.slice.labels && r.body.rig.parts.find(p => p.id === "head").z === 8.2, "普通保存（先后、姿势）：划分还留着");
    r = await call("POST", `${rigApi}/bake`, { actions: ["death"] });
    check(r.status === 200 && r.body.cells.length === 2, "切出来的骨骼能烘");

    // an AI sheet of somebody else: not used
    const alien = partsSheet(3);
    for (let i = 0; i < alien.rgba.length; i += 4) { const q = alien.rgba; [q[i], q[i + 1], q[i + 2]] = [255 - q[i + 2], 255 - q[i], 255 - q[i + 1]]; }
    const before2 = bytes(hero, "char/rig/rig.json") + bytes(hero, "char/rig/labels.png") + bytes(hero, "char/rig/part_head.png") + bytes(hero, "char/rig/rig.prev.json");
    r = await call("POST", `${rigApi}/recut`, { png: pngUrl(alien) });
    check(r.status === 200 && r.body.ok && r.body.rejected === true && r.body.report.match < 0.5 && /对不上/.test(r.body.report.warnings[0]) && r.body.rig?.slice && r.body.raw, `AI 部件图对不上（${Math.round(r.body.report?.match * 100)}%）：不用，说清楚（${r.body.report?.warnings[0]}）`);
    check(bytes(hero, "char/rig/rig.json") + bytes(hero, "char/rig/labels.png") + bytes(hero, "char/rig/part_head.png") + bytes(hero, "char/rig/rig.prev.json") === before2, "原来的骨骼一个字节都没动");
    check(rigFile().sheet === null, "切出来的骨骼没有 AI 原图");
    r = await call("POST", `${rigApi}/recut`, {});
    check(r.status === 200 && !r.body.rejected && r.body.raw === was && r.body.slice === null && !has(hero, "char/rig/labels.png") && prev().slice?.labels === "char/rig/prev/labels.png" && has(hero, "char/rig/prev/labels.png"), "不指定原图：用切之前那张；对得上就换，切好的连划分一起留在 prev");
  }

  // ─── the saved weapon was deleted from the library ───
  await call("DELETE", `/api/assets/${blade}`);
  r = await call("POST", `${rigApi}/bake`, { actions: ["walk"] });
  check(r.status === 200 && r.body.cells.length === 2, "存着的武器被删了：当没拿武器，照样能烘");
  r = await call("DELETE", rigApi);
  check(r.status === 405 && chinese(r), "别的请求：405");
} catch (e) { fails++; console.log("ERR", e.stack); }
finally {
  await Promise.all(kids.map(k => new Promise(done => { if (k.exitCode !== null) return done(); k.once("exit", done); k.kill(); })));
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
