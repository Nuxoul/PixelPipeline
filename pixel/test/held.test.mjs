// node pixel/test/held.test.mjs — something drawn in his hand and a weapon of the library (shared/held.js): never two in one hand, in the pictures an AI gets, in baking and in
// export; the skeleton keeps the part; actions nobody changed by hand follow. The server runs on an empty data folder, no service in reach.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import * as C from "../shared/character.js";
import { kindOf } from "../shared/bodies.js";
import { isThing, nearThing, withWeapon } from "../shared/held.js";
import { castFigure } from "./cast-figures.mjs";
import { connect } from "./mcp-client.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, "..", ".."), WIN = process.platform === "win32", sleep = ms => new Promise(r => setTimeout(r, ms));
const K = kindOf({}); await K.ready();

// ─── a figure with a sword in the near hand, one in each, or one in the far hand: painted on and labelled, so it doesn't depend on what the program recognizes ───
const PINK = [255, 0, 200], LIME = [0, 255, 60], bare = (() => { const f = castFigure(4).f; return C.frameFromRegion(f.rgba, f.w, f.h); })(), J0 = K.guessJoints(bare), L0 = K.guessLabels(bare, J0), num = id => K.parts.findIndex(p => p.id === id) + 1;
function armed(list) {
  const pad = 30, w = bare.w + 2 * pad, h = bare.h + 2 * pad, rgba = new Uint8ClampedArray(w * h * 4), lab = new Uint8Array(w * h), J = {};
  for (let y = 0; y < bare.h; y++) for (let x = 0; x < bare.w; x++) { const s = y * bare.w + x, d = (y + pad) * w + x + pad; if (bare.rgba[s * 4 + 3] >= 128) { rgba.set([...bare.rgba.subarray(s * 4, s * 4 + 3), 255], d * 4); lab[d] = isThing(K.parts[L0[s] - 1]?.id) ? num("torso") : L0[s]; } }
  for (const [k, v] of Object.entries(J0)) J[k] = v && !isThing(k) ? { x: v.x + pad, y: v.y + pad } : null;
  for (const { part, hand, color } of list) { const at = J[hand]; J[part] = { ...at }; for (let i = -2; i < 24; i++) for (const t of [0, 1, 2]) { const x = Math.floor(at.x) + i, y = Math.floor(at.y) - 1 + t; if (x >= 0 && x < w) { rgba.set([...color, 255], (y * w + x) * 4); lab[y * w + x] = num(part); } } }
  const b = C.frameFromRegion(rgba, w, h); let x0 = w, y0 = h; for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3]) { x0 = Math.min(x0, i % w); y0 = Math.min(y0, (i / w) | 0); }
  const labels = new Uint8Array(b.w * b.h); for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) labels[y * b.w + x] = lab[(y + y0) * w + x + x0];
  return { f: b, labels, joints: Object.fromEntries(Object.entries(J).map(([k, v]) => [k, v && { x: v.x - x0, y: v.y - y0 }])) };
}
const near = armed([{ part: "held", hand: "hand_front", color: PINK }]), far = armed([{ part: "held", hand: "hand_back", color: LIME }]), both = armed([{ part: "held", hand: "hand_back", color: LIME }, { part: "held_front", hand: "hand_front", color: PINK }]);
const rigOf = a => K.rigFromLabels(a.f, a.labels, a.joints).rig, W = { w: 1 };
{ const r = rigOf(both), n = rigOf(near), o = rigOf(far); check(nearThing(r)?.id === "held_front" && nearThing(n)?.id === "held" && nearThing(o) === null, `近侧手里的是哪件（${[r, n, o].map(q => q.parts.filter(p => isThing(p.id)).map(p => `${p.id}@${p.parent}`).join("+")).join("；")}）`); check(withWeapon(r, null) === r && withWeapon(o, W) === o && withWeapon(r, W).parts.filter(p => isThing(p.id)).map(p => p.id).join() === "held" && !withWeapon(n, W).parts.some(p => isThing(p.id)) && r.parts.some(p => p.id === "held_front"), "拿了素材库的武器：只收起那只手里的，骨骼本身不变"); }

// ─── on the server ───
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-held-")), DATA = path.join(TMP, "数据"), free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
let PORT = 14530; while (!(await free(PORT))) PORT++;
const BASE = `http://127.0.0.1:${PORT}`, url = im => `data:image/png;base64,${encodePng(im.w, im.h, im.rgba).toString("base64")}`;
let px, c;
try {
  for (const d of [DATA, path.join(TMP, "home")]) fs.mkdirSync(d, { recursive: true });
  px = spawn(process.execPath, [path.join(REPO, "pixel", "server.mjs")], { env: { ...(WIN ? { SystemRoot: process.env.SystemRoot, TEMP: TMP, TMP } : { TMPDIR: TMP }), PATH: WIN ? "C:\\Windows\\System32" : "/usr/bin:/bin", HOME: path.join(TMP, "home"), USERPROFILE: path.join(TMP, "home"), PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: "http://127.0.0.1:1/app/" }, stdio: ["ignore", "pipe", "pipe"] });
  px.log = ""; await new Promise((ok, bad) => { const on = d => { px.log += d; if (px.log.includes("http://")) ok(); }; px.stdout.on("data", on); px.stderr.on("data", on); px.once("exit", () => bad(new Error(px.log))); });
  const j = async (m, p, body) => { const r = await (await fetch(BASE + p, { method: m, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) })).json(); if (r.ok === false) throw new Error(`${p}: ${r.error}`); return r; }, colour = (file, q) => { const im = decodePng(fs.readFileSync(file)); let n = 0; for (let i = 0; i < im.rgba.length; i += 4) if (im.rgba[i + 3] && Math.abs(im.rgba[i] - q[0]) + Math.abs(im.rgba[i + 1] - q[1]) + Math.abs(im.rgba[i + 2] - q[2]) < 12) n++; return n; };
  const n = 24, w = { w: n, h: n, rgba: new Uint8ClampedArray(n * n * 4) }; for (let i = 1; i < n - 1; i++) w.rgba.set([40, 90, 255, 255], ((n - 1 - i) * n + i) * 4); await j("POST", "/api/assets", { name: "蓝剑", kind: "weapon", png: url(w) });
  c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: "http://127.0.0.1:1/app/" }, server: path.join(REPO, "mcp", "server.mjs"), cwd: TMP }); await c.init(); const ok = async (t, a) => { const r = await c.call(t, a); if (r.isError) check(false, `${t} ${JSON.stringify(a)}：${r.text.slice(0, 300)}`); return r; };
  for (const [name, a, keeps] of [["近侧一把", near, null], ["远侧一把", far, LIME], ["两把", both, LIME]]) {
    const id = (await j("POST", "/api/assets", { name, kind: "character", png: url(a.f) })).asset.id, dir = path.join(DATA, "library", id), strip = act => path.join(dir, "char", `cell_${act}_right.png`), rf = path.join(dir, "char", "rig", "rig.json"), rig = () => JSON.parse(fs.readFileSync(rf, "utf8")), count = () => rig().parts.filter(p => isThing(p.id)).length;
    await j("PUT", `/api/character/${id}/work`, { directions: { right: { png: url(a.f), status: "done" } }, cells: {} }); await j("POST", `/api/rig/${id}/slice`, { body: "human", joints: a.joints, labels: Buffer.from(a.labels).toString("base64") }); const parts = count(), nearC = name === "远侧一把" ? null : PINK;
    // (as the page saves it: the frames of the template, made with what he held then)
    const r0 = rigOf(a), sw = K.animationFor(r0, "swing", {}); await j("PUT", `/api/rig/${id}`, { anims: { attack: { template: "swing", fps: sw.fps, loop: false, frames: sw.frames, own: false, v: K.templateVersion } } });
    await ok("bake", { character: name, actions: ["attack", "death"] }); const p0 = nearC && colour(strip("attack"), PINK), h0 = createHash("sha1").update(fs.readFileSync(strip("attack"))).digest("hex"); check((!nearC || p0 > 20) && (!keeps || colour(strip("attack"), keeps) > 20), `${name}：空手时画上去的都在`);
    const g = await ok("weapon", { action: "give", character: name, weapon: "蓝剑" }); check(nearC ? /put away/.test(g.text) : /other hand/.test(g.text), `${name}：给武器时说清楚（${g.text.slice(0, 110)}）`); await ok("bake", { character: name, actions: ["attack", "death"] });
    check((!nearC || (colour(strip("attack"), PINK) === 0 && colour(strip("death"), PINK) === 0)) && (!keeps || colour(strip("attack"), keeps) > 20) && count() === parts, `${name}：烘出来那只手里只有素材库的（画的 ${nearC ? `${p0} → ${colour(strip("attack"), PINK)}` : "不在这只手"}），骨骼里还有`);
    const look = await ok("edit_frames", { character: name, action: "attack" }); check((!nearC || !new RegExp(name === "两把" ? "held_front <" : "held <").test(look.text)) && (!keeps || /held < arm_back_lower/.test(look.text)), `${name}：AI 看到的部件也是这样`);
    await ok("weapon", { action: "give", character: name }); await ok("bake", { character: name, actions: ["attack"] }); check(createHash("sha1").update(fs.readFileSync(strip("attack"))).digest("hex") === h0, `${name}：空手以后和原来一个像素不差`);
  }
  check(!/Error:|at .*\.mjs/.test(px.log), `服务没报错${(px.log.match(/.*Error.*/) || [""])[0].slice(0, 200)}`);
} catch (err) { console.error(err); fails++; } finally {
  if (c && c.process.exitCode === null) c.process.kill();
  if (px && px.exitCode === null) { px.removeAllListeners("exit"); px.kill(); await new Promise(r => px.once("exit", r)); }
  await sleep(300); fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
