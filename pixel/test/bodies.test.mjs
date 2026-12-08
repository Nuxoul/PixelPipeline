// node pixel/test/bodies.test.mjs — the kinds of body (shared/bodies.js): the list, whose picture is it, the human seen through it, another size in a
// pose (rig-spec.md `size`), a net for another kind, and the API with the real server (temp data folder, made-up pictures, no image service)
import fs from "node:fs"; import net from "node:net"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process"; import { fileURLToPath } from "node:url";
import * as R from "../shared/rig.js";
import * as S from "../shared/slice.js";
import * as C from "../shared/character.js";
import { KINDS, kindOf, isKind, bodyTypeOf, animationFor, guessKind } from "../shared/bodies.js";
import { HUMAN, SIZE, placing, seen, seerOf } from "../shared/seer.js";
import { look } from "../shared/cut.js";
import { pack, flat } from "../tools/seer/pack.mjs";
import { load } from "../tools/seer/kinds.mjs";
import { cleanPose } from "../lib/rig-routes.mjs";
import { encodePng, decodePng } from "../lib/png.mjs";
import { castFigure } from "./cast-figures.mjs";
import { slimeFigure } from "./bodies/slime-figures.mjs";
import { checkKind, cutOf, differ } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), human = KINDS[0], slime = kindOf({ body: "slime" });

// ── the list ──
check(human.id === "human" && new Set(KINDS.map(k => k.id)).size === KINDS.length && KINDS.every(k => isKind(k.id) && kindOf({ body: k.id }) === k), `${KINDS.length} 种体型：${KINDS.map(k => k.name).join("、")}，人在第一个`);
check([undefined, null, {}, { body: null }, { body: "robot" }, { body: "toString" }].every(r => kindOf(r) === human && bodyTypeOf(r) === "human") && !isKind("toString") && !isKind(undefined), "没写、不认识的体型都当人");
check(same(human.parts, S.SLICE_PARTS) && same(human.joints.map(({ id, name, part }) => ({ id, name, part })), S.SLICE_JOINTS) && same(HUMAN.parts, S.SLICE_PARTS.map(p => p.id).filter(id => !/^foot_/.test(id))) && S.SLICE_PARTS.slice(13).map(p => p.id).join() === "foot_back,foot_front,held_front,mantle", "人的部件和关节还是原来那张表，后面加了两只脚、近侧手里的第二样、披风前片（小模型不认脚）");

// ── the human, seen through its module: the same as without it ──
await human.ready();
const people = [3, 12, 31, 47, 101, 222].map(s => ({ f: castFigure(s).f, name: `#${s}` }));
const { cuts } = await checkKind(check, human, people, { strict: false });
check(cuts.every(c => { const J = S.guessJoints(c.f), l = S.guessLabels(c.f, J); return same(J, c.J) && same([...l], [...c.lab]) && same(S.rigFromLabels(c.f, l, J).rig, c.rig) && !("body" in c.rig); }), "人：经过体型模块切，和直接切一样，骨骼里不写体型");
check(cuts.every(c => ["walk", "idle", "swing", "death"].every(id => same(animationFor(c.rig, id, { weapon: { aim: -45, reach: 20 } }), R.animationFor(c.rig, id, { weapon: { aim: -45, reach: 20 } })))), "人：动作也一样");
{
  // (#47: its hand is at the very end of the forearm, whichever weights are installed)
  const c = cuts[3], v = human.label.arm_front_lower, had = c.lab, now = had.slice(), hand = c.J.hand_front;
  // the last pixels of the forearm go to the body: the hand moves up the arm
  if (hand) [...had].map((l, i) => [l, i]).filter(([l]) => l === v).sort(([, a], [, b]) => b - a).slice(0, 9).forEach(([, i]) => { now[i] = human.label.torso; });
  const theirs = human.follow(c.f, had, now, c.J, () => true), his = human.follow(c.f, had, now, { ...c.J, hand_front: { x: 1, y: 1 } }, () => false);
  check(Boolean(hand && theirs.hand_front) && !his.hand_front && !same(theirs.hand_front, hand), "涂掉手以后握点跟着走，他自己放的不动");
}

// ── whose picture is it ──
{
  const N = 400; let wrong = 0, unsure = 0;
  for (let s = 20001; s <= 20000 + N; s++) { const r = guessKind(castFigure(s).f); if (r.id !== "human") wrong++; else if (!r.sure) unsure++; }
  check(wrong === 0 && unsure <= 0.02 * N, `${N} 个假人：${wrong} 个认成别的，${unsure} 个说拿不准`);
  const e = { w: 8, h: 8, rgba: new Uint8ClampedArray(256) }, g = guessKind(e), big = guessKind(slimeFigure(7, { H: 36, shape: "dome", line: 1 }).f);
  check(g.id === "human" && !g.sure && /[一-鿿]/.test(g.why) && big.id === "slime" && big.sure && /[一-鿿]/.test(big.why) && big.scores.slime > big.scores.human - 1, "空图说拿不准；史莱姆说得出为什么");
}

// ── another size in a pose ──
{
  const c = cutOf(slime, slimeFigure(7, { H: 36, shape: "dome", line: 1, eyes: "oval", mouth: "open" }).f), draw = p => R.renderPose(c.rig, p, { margin: 0 }).all;
  const q = cleanPose({ x: 0, y: 0, rot: {}, size: { body: { w: 4.4, h: "-3", lean: NaN, round: -5, junk: 1 }, eyes: { shut: true }, mouth: { shut: 2 }, core: { w: 0 }, "bad id!": { w: 3 }, shine: 5 } });
  check(same(q.size, { body: { w: 4, h: -3 }, eyes: { shut: 1 }, mouth: { shut: 2 } }), `存的时候只留认识的、不是 0 的：${JSON.stringify(q.size)}`);
  check(!("size" in cleanPose({ size: {} })) && !("size" in cleanPose({ size: { body: { w: 0 } } })) && !("size" in cleanPose({ x: 1 })), "没有 size 的姿势存出来还是没有");
  check(differ(draw({}), draw({ size: {} })) === 0 && differ(draw({ rot: { body: 10 } }), draw({ rot: { body: 10 }, size: { body: {} } })) === 0, "空的 size 什么都不变");
  const eyes = p => R.posePlacements(c.rig, p).map.get("eyes"), e0 = eyes({}), e1 = eyes({ size: { eyes: { shut: 1 } } }), e2 = eyes({ size: { eyes: { shut: 2 } } });
  check(e1.spr.h <= 2 && e1.spr.w === e0.spr.w && e1.y > e0.y && e1.y < e0.y + e0.spr.h && e2.spr.w === 0, "闭上是一条线，在眼睛中间；看不见就没有");
  const m = cuts[1], arm = { rot: { arm_front_upper: 30 } }, B = p => R.renderPose(m.rig, p, { margin: 0 }).all;
  check(differ(B(arm), B({ ...arm, size: { nobody: { w: 3 } } })) === 0 && differ(B(arm), B({ ...arm, size: { head: { h: 3 } } })) > 0, "人的部件也能变大小；不认识的部件不管");
}

// ── a net for another kind (tools/seer) ──
{
  const other = seerOf({ type: "beast", parts: ["body", "head", "leg"], joints: ["neck"], file: "./none.js", fit: "all" }), n = other.layers.reduce((s, [, a, b, k]) => s + a * b * k * k + b, 0), f = Float32Array.from({ length: n }, (_, i) => Math.sin(i));
  const text = pack(f, other), m = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  check(m.BODY.type === "beast" && String(m.BODY.parts) === "body,head,leg" && pack(flat(m.WEIGHTS, other), other) === text && other.layers.at(-1)[2] === 13, "别的体型的数据能打包、解开，大小照它的部件算");
  let err = ""; try { await HUMAN.wake(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`); await seerOf({ type: "human", parts: HUMAN.parts.slice(), joints: HUMAN.joints.slice(), file: "" }).wake(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`); } catch (e) { err = e.message; }
  check(/other parts/.test(err), "别的体型的数据不会拿来给人用");
  const wide = { w: 100, h: 40, rgba: new Uint8ClampedArray(16000).fill(200).map((v, i) => (i % 4 === 3 ? 255 : v)) }, P = look(wide), at = other.placing(P), pic = seen(P, at), on = (x, y) => pic[(y * SIZE + x) * 5 + 3] > 0;
  check(on(0, SIZE - 1) && on(SIZE - 1, SIZE - 1) && !on(0, 0) && same(placing(P), HUMAN.placing(P)) && placing(P).k === SIZE / 40, "比高还宽的也整个看得见，站在下边上；人还是按身高");
  const h = await load("human"), no = []; for (const id of ["slime", "robot", "../x"]) await load(id).catch(e => no.push(e.message));
  check(h.net === HUMAN && h.label("cape") === 1 && typeof h.figure === "function" && no.length === 3, `训练工具按体型找：${no.join("；")}`);
}

// ── the API ──
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "pp-bodies-")), PORT = await new Promise(ok => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); }), BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server.mjs")], { env: { ...process.env, PP_DATA_DIR: DATA, PORT: String(PORT) }, stdio: ["ignore", "ignore", "pipe"] });
let log = ""; srv.stderr.on("data", d => { log += d; });
try {
  for (let i = 0; ; i++) { try { await fetch(`${BASE}/api/assets`); break; } catch (e) { if (i > 100) throw e; await new Promise(r => setTimeout(r, 100)); } }
  const call = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const url = f => "data:image/png;base64," + encodePng(f.w, f.h, f.rgba).toString("base64"), dir = (id, rel) => path.join(DATA, "library", id, rel), json = (id, rel) => JSON.parse(fs.readFileSync(dir(id, rel), "utf8"));
  const make = async (name, f) => {
    const id = (await call("POST", "/api/assets", { name, kind: "character", png: url(f) })).body.asset.id; let base = 0;
    for (let i = 3; i < f.rgba.length; i += 4) if (f.rgba[i]) base = Math.floor(i / 4 / f.w);
    await call("PUT", `/api/character/${id}/work`, { settings: { directions: 4 }, directions: { right: { png: url(f), status: "done", cx: C.bodyCenterX(f.rgba, f.w, f.h), base } }, cells: {} });
    return id;
  };
  const blob = await make("史莱姆", slimeFigure(7, { H: 36, shape: "dome", line: 1, core: "ball", top: "crown" }).f), man = await make("人", castFigure(12).f);
  const blade = { w: 12, h: 12, rgba: new Uint8ClampedArray(576) }; for (let i = 1; i < 11; i++) blade.rgba.set([220, 220, 240, 255], ((11 - i) * 12 + i) * 4);
  const sword = (await call("POST", "/api/assets", { name: "剑", kind: "weapon", png: url(blade) })).body.asset.id;
  let r = await call("POST", `/api/rig/${blob}/slice`, { body: "robot" });
  check(r.status === 400 && /体型/.test(r.body.error) && !fs.existsSync(dir(blob, "char/rig/rig.json")), `不认识的体型：${r.body.error}`);
  r = await call("POST", `/api/rig/${blob}/slice`, {});
  check(r.body.rig.body === "slime" && r.body.report.match === 1 && json(blob, "char/rig/rig.json").body === "slime" && r.body.slice.own === false && r.body.slice.v === slime.cutVersion(), "没说体型、也没有骨骼：看图决定，记下来");
  r = await call("POST", `/api/rig/${man}/slice`, {});
  check(!("body" in r.body.rig) && !fs.readFileSync(dir(man, "char/rig/rig.json"), "utf8").includes('"body"'), "人：文件里不写体型");
  r = await call("POST", `/api/rig/${blob}/recut`, { png: url({ w: 64, h: 64, rgba: new Uint8ClampedArray(64 * 64 * 4) }) });
  check(r.status === 400 && /一团的/.test(r.body.error), `AI 部件图只有人能用：${r.body.error}`);

  // save: size stays, the kind can't be changed this way
  const rig = r2 => ({ ...r2.rig, parts: r2.rig.parts.map(({ url: _, ...p }) => p) }), got = (await call("GET", `/api/rig/${blob}`)).body, frames = [{ x: 0, y: 0, rot: {}, size: { body: { w: 6, h: -5 } } }, { x: 2, y: -4, rot: {}, size: { body: { w: -4, h: 4, lean: 3, round: 8 } } }];
  r = await call("PUT", `/api/rig/${blob}`, { rig: { ...rig(got), body: "human" }, anims: { walk: { template: "walk", fps: 9, loop: true, frames, own: true, v: 1 } }, weapon: null });
  check(r.body.rig.body === "slime" && same(r.body.rig.anims.walk.frames, frames), "存：姿势里的大小一个不少，体型不会被顺手改掉");
  r = await call("POST", `/api/rig/${blob}/slice`, {});
  check(r.body.rig.body === "slime" && same(r.body.rig.anims.walk.frames, frames), "重新切：还是原来的体型，动作留着");

  // bake
  r = await call("POST", `/api/rig/${blob}/bake`, { actions: ["walk", "death"], weapon: sword });
  let work = json(blob, "char/work.json"), files = fs.readdirSync(dir(blob, "char")).filter(f => /^cell_/.test(f)).sort();
  check(r.body.cells.length === 4 && files.length === 4 && Object.values(work.cells).every(c => c.noHands === true && !("layers" in c) && !("hands" in c) && !("handsV" in c)), "烘：没有手就没有分层和挂点");
  check((() => { const c = work.cells["walk|right"], im = decodePng(fs.readFileSync(dir(blob, c.file))); return c.count === 2 && c.fps === 9 && im.w === c.frameW * 2; })(), "烘出来的是他存的两帧");
  // the character page sends its cells back; somebody baked again since
  const cells = structuredClone(work.cells);
  await call("PUT", `/api/rig/${blob}`, { anims: { walk: { template: "walk", fps: 7, loop: true, frames: [...frames, { x: 30, y: 0, rot: {} }], own: true } } }); await call("POST", `/api/rig/${blob}/bake`, { actions: ["walk"] });
  r = await call("PUT", `/api/character/${blob}/work`, { settings: {}, directions: { right: {} }, cells: Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, { ...c, hands: [{ dx: 1, dy: 1, angle: 0 }] }])) });
  work = json(blob, "char/work.json");
  check(work.cells["walk|right"].count === 3 && work.cells["walk|right"].fps === 7 && Object.values(work.cells).every(c => c.noHands && !c.hands), "人物动画页存旧的格子：新烘的不会被盖掉，也不会多出手来");
  { const c = work.cells["death|right"]; r = await call("PUT", `/api/character/${blob}/animations`, { animations: [{ actionId: "death", direction: "right", fps: c.fps, loop: false, png: "data:image/png;base64," + fs.readFileSync(dir(blob, c.file)).toString("base64"), frameW: c.frameW, count: c.count, cx: c.cx, base: c.base, hands: Array.from({ length: c.count }, () => ({ x: 1, y: 1, angle: 0 })) }] }); }
  check(r.body.asset?.animations.length === 1 && !r.body.asset.animations[0].hands && !r.body.asset.animations[0].layers, "存进素材：没有挂点");
  r = await call("POST", `/api/assets/${blob}/export`, { options: {} });
  check(r.body.ok && ["generic", "roblox", "unity", "godot"].every(t => r.body.files.some(f => f.startsWith(`${t}/`))), `四种导出都有（${r.body.files?.length} 个文件）`);

  // another kind, there and back
  await call("PUT", `/api/rig/${man}`, { anims: { walk: { template: "walk", fps: 8, loop: true, frames: [{ x: 0, y: 0, rot: { head: 9 } }], own: true } }, weapon: sword }); await call("POST", `/api/rig/${man}/bake`, { actions: ["walk"] });
  check(fs.existsSync(dir(man, "char/cell_walk_right_back.png")) && json(man, "char/work.json").cells["walk|right"].layers && !("noHands" in json(man, "char/work.json").cells["walk|right"]), "人照旧分层");
  const was = fs.readFileSync(dir(man, "char/rig/rig.json"), "utf8");
  r = await call("POST", `/api/rig/${man}/slice`, { body: "slime" });
  const prev = json(man, "char/rig/rig.prev.json");
  check(r.body.rig.body === "slime" && same(r.body.rig.anims, {}) && r.body.rig.weapon === null && !("body" in prev) && prev.anims.walk.frames[0].rot.head === 9 && prev.weapon === sword && prev.parts.every(p => fs.existsSync(dir(man, p.file))), "换体型：动作从头来，原来那套整个留在 rig.prev.json");
  await call("POST", `/api/rig/${man}/bake`, { actions: ["walk"] });
  check(json(man, "char/work.json").cells["walk|right"].noHands && !fs.existsSync(dir(man, "char/cell_walk_right_back.png")), "重新烘：以前的分层图删掉了");
  r = await call("POST", `/api/rig/${man}/slice`, { body: "human" });
  const now = JSON.parse(was), back = json(man, "char/rig/rig.json");
  check(!("body" in back) && same(back.parts, now.parts) && same(back.slice, now.slice) && same(back.grip, now.grip), "换回人：部件和原来一样");
  check(!log, `服务端没有报错${log ? `：${log.slice(0, 300)}` : ""}`);
} catch (err) { check(false, `停了：${err.stack}`); } finally { srv.kill(); await new Promise(r => setTimeout(r, 200)); fs.rmSync(DATA, { recursive: true, force: true }); }

console.log(fails ? `\n${fails} 项没通过` : "\n全部通过");
process.exit(fails ? 1 : 0);
