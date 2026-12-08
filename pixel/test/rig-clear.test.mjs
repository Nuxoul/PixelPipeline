// node pixel/test/rig-clear.test.mjs — 清除骨骼 (lib/rig-clear.mjs, docs/清除骨骼.md): what goes, what stays, back again, files that are held, other work at the same time, and the same through MCP.
// Temp data folder, a copy of the VFX workbench without projects, behind a door that can be slow.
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

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), sleep = ms => new Promise(r => setTimeout(r, ms));
const HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-clear-")), DATA = path.join(TMP, "data"), VFX = path.join(TMP, "vfx-studio"), WIN = process.platform === "win32";
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14560; p <= 14590 && ports.length < 3; p++) if (await free(p)) ports.push(p);
const [PORT, VPORT, DOOR] = ports, BASE = `http://127.0.0.1:${PORT}`;
const kids = new Set();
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
/** every file of a folder and what is in it */
const tree = dir => { const out = {}; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f).replace(/\\/g, "/")] = fs.readFileSync(f).toString("base64"); } }; if (fs.existsSync(dir)) walk(dir); return out; };
/** everything the two files of a character point to is there */
const whole = lib => {
  const work = JSON.parse(fs.readFileSync(path.join(lib, "char/work.json"))), asset = JSON.parse(fs.readFileSync(path.join(lib, "asset.json"))), files = [...Object.values(work.cells || {}), ...Object.values(work.directions || {}), ...(asset.animations || [])].flatMap(x => [x.file, x.layers?.back, x.layers?.front]).filter(Boolean);
  return files.every(f => fs.existsSync(path.join(lib, f)));
};
const noTime = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, /work\.json$|asset\.json$/.test(k) ? JSON.stringify({ ...JSON.parse(Buffer.from(v, "base64")), updatedAt: 0 }) : v]));
let slow = 0, door = null;

try {
  const from = path.join(HERE, "..", "..", "vfx", "vfx-studio");
  fs.cpSync(from, VFX, { recursive: true, filter: f => path.relative(from, f).split(path.sep)[0] !== "projects" });
  fs.copyFileSync(path.join(from, "..", "package.json"), path.join(TMP, "package.json"));
  await start(path.join(VFX, "server.mjs"), { PORT: String(VPORT), VFX_AI_CONFIG: path.join(TMP, "ai.json") }, "http://");
  door = http.createServer(async (q, a) => { if (slow) await sleep(slow); const p = http.request({ host: "127.0.0.1", port: VPORT, path: q.url, method: q.method, headers: { ...q.headers, host: `127.0.0.1:${VPORT}` } }, r => { a.writeHead(r.statusCode, r.headers); r.pipe(a); }); p.on("error", () => a.destroy()); q.pipe(p); }).listen(DOOR, "127.0.0.1");
  await start(path.join(HERE, "..", "server.mjs"), { PORT: String(PORT), PP_DATA_DIR: DATA, PP_VFX_URL: `http://127.0.0.1:${DOOR}/app/` }, "http://");

  // ─── a character with everything: painted, posed, an effect, two baked actions, one animation drawn by AI ───
  const make = async (name, f, body) => {
    const id = (await call("POST", "/api/assets", { name, kind: "character", png: url(f) })).body.asset.id;
    await call("PUT", `/api/character/${id}/work`, { directions: { right: { png: url(f), status: "done" } }, cells: {} });
    await call("POST", `/api/rig/${id}/slice`, body ? { body } : {});
    return id;
  };
  const strip = (n, f) => { const rgba = new Uint8ClampedArray(f.w * n * f.h * 4); for (let i = 0; i < n; i++) for (let y = 0; y < f.h; y++) rgba.set(f.rgba.subarray(y * f.w * 4, (y + 1) * f.w * 4), (y * f.w * n + i * f.w) * 4); return { rgba, w: f.w * n, h: f.h }; };
  /** what the character page sends: its cells without pictures, and one that an AI drew */
  const page = async (id, f) => {
    const { work } = (await call("GET", `/api/character/${id}/work`)).body, st = strip(3, f);
    return { ...work, cells: { ...work.cells, "jump|right": { png: url(st), frameW: f.w, frameH: f.h, count: 3, cx: f.w >> 1, base: f.h - 1, status: "done", rawFile: null } } };
  };
  /** 保存到素材, on one canvas */
  const save = async id => {
    const lib = path.join(DATA, "library", id), { work } = (await call("GET", `/api/character/${id}/work`)).body, W = Math.max(...Object.values(work.cells).map(c => c.frameW)) * 2, H = Math.max(...Object.values(work.cells).map(c => c.frameH)) * 2, cx = W >> 1, base = H - 4;
    const animations = Object.entries(work.cells).filter(([, c]) => c.file).map(([k, c]) => {
      const [actionId, direction] = k.split("|"), im = decodePng(fs.readFileSync(path.join(lib, c.file))), out = new Uint8ClampedArray(W * c.count * H * 4);
      for (let i = 0; i < c.count; i++) for (let y = 0; y < im.h; y++) for (let x = 0; x < c.frameW; x++) { const s = (y * im.w + i * c.frameW + x) * 4, X = x + cx - c.cx, Y = y + base - c.base; if (im.rgba[s + 3] && X >= 0 && X < W && Y >= 0 && Y < H) out.set(im.rgba.subarray(s, s + 4), (Y * W * c.count + i * W + X) * 4); }
      return { actionId, actionName: actionId, direction, directionName: direction, fps: c.fps || 8, loop: true, png: url({ rgba: out, w: W * c.count, h: H }), frameW: W, count: c.count, cx, base, hands: c.noHands ? undefined : Array.from({ length: c.count }, () => ({ x: 5, y: 5, angle: 0 })) };
    });
    return call("PUT", `/api/character/${id}/animations`, { animations });
  };
  const id = await make("骑士", side.f), lib = path.join(DATA, "library", id), api = `/api/rig/${id}`, clr = `/api/rig-clear/${id}`, json = f => JSON.parse(fs.readFileSync(path.join(lib, f), "utf8")), trash = path.join(DATA, "trash", "rigs"), rigTree = () => tree(path.join(lib, "char", "rig"));
  let r = await call("GET", clr);
  check(r.status === 200 && r.body.rig.edited.length === 0 && !r.body.baked.length && r.body.last === null, "刚切好：没有改过的动作，没有烘好的，没有能恢复的");
  const frames = Array.from({ length: 4 }, (_, i) => ({ x: i, y: 0, rot: { head: i * 3 } }));
  r = await call("PUT", api, { anims: { attack: { template: "swing", fps: 14, loop: false, frames, own: true, fx: [{ effect: "tpl:attack_crescent", frame: 2, at: "body" }, { effect: "tpl:projectile_fireball", frame: 2, at: "hand" }] }, walk: { template: "walk", fps: 10, loop: true, frames: [] } } });
  await call("POST", `${api}/bake`, {});
  await call("PUT", `/api/character/${id}/work`, await page(id, side.f));
  r = await save(id);
  check(r.status === 200 && r.body.asset.animations.length === 5 && whole(lib), `准备好了：${r.body.asset?.animations.map(a => a.id).join("、")}`);
  r = await call("GET", clr);
  check(same(r.body.rig.edited, ["攻击"]) && r.body.rig.effects === 2 && r.body.baked.length === 2 && r.body.baked.every(b => b.dirs.length === 2 && b.saved), `清之前说得清楚：${JSON.stringify(r.body)}`);

  // ─── only the skeleton ───
  const all0 = tree(lib), rev0 = (await call("GET", api)).body.rev;
  check((await call("POST", clr, { base: "0123456789abcdef" })).status === 409 && same(tree(lib), all0), "别人刚改过：不清");
  r = await call("POST", clr, { base: rev0 });
  check(r.status === 200 && r.body.key && !fs.existsSync(path.join(lib, "char", "rig")), "清掉了，char/rig 整个没有了");
  const now = (await call("GET", api)).body;
  check(now.rig === null && now.slice === null && now.rev === null && now.stand, "骨骼页回到开头，站立图还在");
  check(same(Object.fromEntries(Object.entries(all0).filter(([k]) => !k.startsWith("char/rig/"))), tree(lib)) && whole(lib), "别的文件一个没动，烘好的和画的都在");
  r = await call("POST", `/api/assets/${id}/export`, { options: { targets: ["generic", "godot"] } });
  check(r.status === 200 && r.body.files.length > 4, "还能导出");
  check((await call("POST", `${api}/bake`, {})).status === 400 && (await call("POST", clr, {})).status === 400, "没有骨骼：烘不了，也没有能清的，都有话说");
  r = await call("PUT", api, { anims: {}, rig: { parts: [{ id: "torso" }] }, base: rev0 });
  check(r.status === 409 && !fs.existsSync(path.join(lib, "char", "rig")), "开着的旧页面存不进来，不会留下半个骨骼");
  r = await call("POST", `${api}/recut`, {});
  check(r.status === 400, "以前的部件图也不会自己回来");
  r = await call("POST", `${clr}/restore`, {});
  check(r.status === 200 && r.body.rev === rev0 && !r.body.left.length && same(tree(lib), all0) && !fs.readdirSync(trash).length, "恢复：每个文件和原来一模一样");
  check((await call("POST", `${clr}/restore`, {})).status === 404 && (await call("GET", `${clr}?last=1`)).body.last === null, "恢复过的不能再恢复一次");

  // ─── with the baked animations ───
  const pageBefore = (await call("GET", `/api/character/${id}/work`)).body.work;
  r = await call("POST", clr, { baked: true });
  let work = json("char/work.json"), asset = json("asset.json");
  check(r.status === 200 && same(Object.keys(work.cells), ["jump|right"]) && same(asset.animations.map(a => a.id), ["jump_right"]) && whole(lib), "连烘好的一起清：只剩 AI 画的那段");
  check(!Object.keys(tree(lib)).some(f => /attack|walk|char\/fx/.test(f)) && tree(lib)["char/cell_jump_right.png"] === all0["char/cell_jump_right.png"] && tree(lib)["anim_jump_right.png"] === all0["anim_jump_right.png"], "没有剩下的图，画的那段一个像素没动");
  r = await call("POST", `/api/assets/${id}/export`, { options: { targets: ["generic"] } });
  check(r.status === 200 && !r.body.files.some(f => /attack|walk/.test(f)), "导出里也没有了");
  r = await call("PUT", `/api/character/${id}/work`, pageBefore);
  check(r.status === 200 && same(Object.keys(json("char/work.json").cells), ["jump|right"]) && whole(lib), "另一个窗口的人物动画页存一下：清掉的格子不会回来");
  r = await call("POST", `${clr}/restore`, {});
  check(r.status === 200 && same(Object.keys(json("char/work.json").cells).sort(), Object.keys(pageBefore.cells).sort()) && same(json("asset.json").animations, JSON.parse(Buffer.from(all0["asset.json"], "base64")).animations) && same(Object.keys(tree(lib)), Object.keys(all0)) && Object.entries(tree(lib)).every(([k, v]) => /json$/.test(k) || v === all0[k]), "恢复：烘好的动画、特效的画面都回来");

  // ─── something new came meanwhile ───
  await call("POST", clr, { baked: true });
  { const w = (await call("GET", `/api/character/${id}/work`)).body.work, st = strip(2, side.f); await call("PUT", `/api/character/${id}/work`, { ...w, cells: { ...w.cells, "walk|right": { png: url(st), frameW: side.f.w, frameH: side.f.h, count: 2, cx: side.f.w >> 1, base: side.f.h - 1, status: "done" } } }); }
  const drawn = tree(lib)["char/cell_walk_right.png"];
  r = await call("POST", `${api}/slice`, { base: null });
  check(r.status === 200 && r.body.slice.own === false && !Object.keys(r.body.rig.anims).length && !r.body.rig.weapon, "重新切：什么旧的都没带进来");
  const fresh = rigTree(), revNew = r.body.rev;
  check((await call("POST", `${api}/slice`, { base: null })).status === 409 && same(rigTree(), fresh), "另一个窗口还停在开头那一页：盖不掉刚做好的");
  r = await call("POST", `${clr}/restore`, {});
  check(r.status === 409 && r.body.exists && same(rigTree(), fresh), "又做了一套新的：先问，什么都没动");
  r = await call("POST", `${clr}/restore`, { replace: true });
  check(r.status === 200 && r.body.rev === rev0 && r.body.replaced && r.body.left.length === 1 && tree(lib)["char/cell_walk_right.png"] === drawn && whole(lib), `换回旧的：后来画的走路留着（${r.body.left}）`);
  r = await call("POST", `${clr}/restore`, { replace: true });
  check(r.status === 200 && r.body.rev === revNew && same(rigTree(), fresh), "新的那套在回收站里，也换得回来");
  await call("POST", `${clr}/restore`, { replace: true });

  // ─── held files, other work ───
  const t1 = tree(lib), n1 = fs.readdirSync(trash).length;
  let hold = null;
  if (WIN) { hold = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { cwd: path.join(lib, "char", "rig"), stdio: "ignore" }); await sleep(600); } else fs.chmodSync(path.join(lib, "char"), 0o555);
  r = await call("POST", clr, { baked: true });
  if (WIN) { hold.kill(); await sleep(400); } else fs.chmodSync(path.join(lib, "char"), 0o755);
  check(r.status === 423 && /什么都没改/.test(r.body.error) && same(tree(lib), t1) && fs.readdirSync(trash).length === n1, `文件被占着：${r.body.error}`);
  if (!WIN) {
    fs.chmodSync(lib, 0o555);
    r = await call("POST", clr, { baked: true });
    fs.chmodSync(lib, 0o755);
    check(r.status === 423 && same(noTime(tree(lib)), noTime(t1)) && fs.readdirSync(trash).length === n1, "骨骼挪走以后才碰上占着的文件：全部放回原处");
  }
  slow = 1500;
  const baking = call("POST", `${api}/bake`, { actions: ["attack"] });
  await sleep(400);
  r = await call("POST", clr, { baked: true });
  check(r.status === 409 && r.body.busy && /正在烘动画/.test(r.body.error) && fs.existsSync(path.join(lib, "char/rig/rig.json")), `正在烘：${r.body.error}`);
  const b1 = await baking;
  slow = 0;
  check(b1.status === 200 && (await call("POST", clr, {})).status === 200, "烘完就能清");
  await call("POST", `${clr}/restore`, {});

  // ─── a body without hands: its animations have no layers ───
  const bf = slimeFigure(3).f, blob = await make("史莱姆", bf, "slime"), blib = path.join(DATA, "library", blob);
  await call("POST", `/api/rig/${blob}/bake`, { actions: ["walk", "idle"] });
  await call("PUT", `/api/character/${blob}/work`, await page(blob, bf));
  r = await save(blob);
  const saved = r.body.asset.animations.map(a => a.id);
  r = await call("GET", `/api/rig-clear/${blob}`);
  check(saved.length === 5 && r.body.rig.body !== "人" && r.body.baked.length === 2 && r.body.baked.every(b => b.saved), `史莱姆（${r.body.rig.body}，${saved.length} 段）：${r.body.baked.map(b => b.name).join("、")} 是骨骼烘的`);
  await call("POST", `/api/rig-clear/${blob}`, { baked: true });
  check(same(JSON.parse(fs.readFileSync(path.join(blib, "asset.json"))).animations.map(a => a.id), ["jump_right"]) && whole(blib), "清完只剩画的那段");

  // ─── told to the others ───
  const cur = (await call("GET", "/api/changes")).body.cursor;
  await call("POST", `/api/rig-clear/${blob}/restore`, {}, { "X-PP-Client": "me" });
  await call("POST", `/api/rig-clear/${blob}`, {}, { "X-PP-Client": "me" });
  r = (await call("GET", `/api/changes?since=${cur}`)).body.changes;
  check(r.map(c => c.what).join() === "restore,clear" && r.every(c => c.id === blob && c.client === "me") && r[1].rev === null, "别的窗口都听得到");
  check((await call("GET", "/api/rig-clear/nope_1234")).status === 404 && (await call("DELETE", clr)).status === 405 && (await call("POST", `${clr}/restore`, { key: `${blob}_${Date.now()}` })).status === 404 && (await call("POST", `${clr}/restore`, { key: "../../x" })).status === 404, "乱写的地址和名字");
  check(!(await call("GET", "/api/mcp/trash")).body.items.length, "素材的回收站里没有混进骨骼");

  // ─── MCP ───
  const c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: `http://127.0.0.1:${DOOR}/app/` } });
  await c.init();
  await c.call("get_character", { character: "骑士" });
  const t2 = tree(lib);
  r = await c.call("clear_skeleton", { character: "骑士", baked_too: true });
  check(!r.isError && /no skeleton any more/.test(r.text) && /攻击/.test(r.text) && !fs.existsSync(path.join(lib, "char", "rig")) && whole(lib), `MCP 清掉：${r.text.split("\n")[0]}`);
  r = await c.call("undo_last", { character: "骑士" });
  check(!r.isError && same(rigTree(), tree(path.join(lib, "char", "rig"))) && same(Object.keys(tree(lib)), Object.keys(t2)) && (await call("GET", api)).body.rev === rev0, `undo_last：${r.text}`);
  await c.call("clear_skeleton", { character: "骑士" });
  r = await c.call("cut_skeleton", { character: "骑士" });
  check(!r.isError, `清完能接着重新分${r.isError ? r.text : ""}`);
  r = await c.call("clear_skeleton", { character: "骑士", restore: true });
  check(r.isError && /replace/.test(r.text), "有新的：说要带 replace");
  r = await c.call("clear_skeleton", { character: "骑士", restore: true, replace: true });
  check(!r.isError && (await call("GET", api)).body.rev === rev0, `恢复：${r.text}`);
  r = await c.call("undo_last", { character: "骑士" });
  check(!r.isError && (await call("GET", api)).body.rev !== rev0 && (await call("GET", api)).body.rig, "再撤回：又是新的那套");
  r = await c.call("undo_last", { character: "骑士" });
  check(!r.isError && (await call("GET", api)).body.rig === null, "再撤回：分骨骼之前，没有骨骼");
  r = await c.call("undo_last", { character: "骑士" });
  check(!r.isError && (await call("GET", api)).body.rev === rev0, "再撤回：最开始的那套");
  // he clears it on the page, the AI still knows the old one
  await c.call("get_character", { character: "骑士" }); await call("POST", clr, {});
  r = await c.call("cut_skeleton", { character: "骑士" }); const seen = r.isError && /has cleared the skeleton/.test(r.text); r = await c.call("cut_skeleton", { character: "骑士" });
  check(seen && !r.isError, `他在页面上清了：AI 知道是他清的，要做就能接着做${r.isError ? `（${r.text}）` : ""}`);
  r = await c.call("clear_skeleton", { character: "没有的人" }); check(r.isError, "没有这个人物");
  await c.close();
} catch (err) { console.error(err); fails++; } finally {
  for (const k of kids) k.kill();
  door?.close();
  await sleep(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* Windows */ }
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
