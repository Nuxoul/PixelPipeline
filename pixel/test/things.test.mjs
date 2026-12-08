// node pixel/test/things.test.mjs — the basics of every list (lib/things.mjs, docs/列表里的基本操作.md): copy, delete, tags, the recycle bin; new effects never over old ones; ids of actions.
// Temp data folder, a copy of the VFX workbench without projects.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng, decodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { connect } from "./mcp-client.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), sleep = ms => new Promise(r => setTimeout(r, ms));
const HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-things-")), DATA = path.join(TMP, "data"), VFX = path.join(TMP, "vfx-studio"), WIN = process.platform === "win32";
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14600; p <= 14630 && ports.length < 3; p++) if (await free(p)) ports.push(p);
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

const { actNumber, freshAct, freeAct } = await import("../shared/act-ids.js");
const names = async () => (await call("GET", "/api/things/list")).body.assets.map(a => a.name).sort(), post = (n, b) => call("POST", `/api/things/${n}`, b).then(r => ({ ...r.body, status: r.status }));
const vcall = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${VPORT}${p}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, ...await r.json().catch(() => ({})) }; };
const dot = (n, c) => { const rgba = new Uint8ClampedArray(n * n * 4); for (let i = 0; i < n * n; i++) rgba.set([...c, 255], i * 4); return { w: n, h: n, rgba }; };

try {
  // ─── ids of actions ───
  check(actNumber(["walk", "act5", "act12", "acting9"]) === 12 && actNumber([]) === 0, "最大的编号");
  { let last = 0; const used = new Set(["walk", "attack", "death", "idle"]), add = () => { const r = freshAct(used, last); last = r.last; used.add(r.id); return r.id; }, a = add(), b = add(); used.delete(a); const c = add(); used.delete(c); const d = add(); check(a === "act5" && b === "act6" && c === "act7" && d === "act8", `加两个、删一个、再加：编号不会用第二次（${a} ${b} ${c} ${d}）`); }
  check(freeAct("jump", ["walk"]) === "jump" && freeAct("jump", ["jump"]) === "jump_2" && freeAct("jump_2", ["jump", "jump_2"]) === "jump_3", "自己填的英文名和别的一样：加编号");

  const from = path.join(HERE, "..", "..", "vfx", "vfx-studio");
  fs.cpSync(from, VFX, { recursive: true, filter: f => path.relative(from, f).split(path.sep)[0] !== "projects" });
  fs.copyFileSync(path.join(from, "..", "package.json"), path.join(TMP, "package.json")); fs.writeFileSync(path.join(TMP, "ai.json"), JSON.stringify({ provider: "openai", apiKey: "" }));
  const v = await start(path.join(VFX, "server.mjs"), { PORT: String(VPORT), VFX_AI_CONFIG: path.join(TMP, "ai.json") }, "http://");
  await start(path.join(HERE, "..", "server.mjs"), { PORT: String(PORT), PP_DATA_DIR: DATA, PP_VFX_URL: `http://127.0.0.1:${VPORT}/app/` }, "http://");
  const PROJ = path.join(VFX, "projects"), has = f => fs.existsSync(path.join(PROJ, f)), read = f => JSON.parse(fs.readFileSync(path.join(PROJ, f), "utf8"));

  // ─── the VFX workbench: new files, and the bin ───
  const tpl = (await vcall("GET", "/api/templates")).templates[0].data, put = (p, d, q = "&new=1") => vcall("PUT", `/api/fs/file?path=${encodeURIComponent(p)}${q}`, d), file = (name, mark) => ({ ...structuredClone(tpl), name, mark }), del = p => vcall("DELETE", `/api/fs/entry?path=${encodeURIComponent(p)}`);
  let r = await put("甲.vfx.json", file("甲", 1)); check(r.path === "甲.vfx.json", "新特效");
  r = await put("甲.vfx.json", file("甲", 2)); check(r.path === "甲 2.vfx.json" && r.name === "甲 2" && read("甲.vfx.json").mark === 1 && read("甲 2.vfx.json").name === "甲 2", "同名的新特效：加编号，原来的一个字没动");
  r = await put("甲 2.vfx.json", file("甲 2", 3)); check(r.path === "甲 3.vfx.json", "已经带编号的往上数");
  { const l = await Promise.all(Array.from({ length: 8 }, (_, i) => put("同时.vfx.json", file("同时", i)))); check(new Set(l.map(x => x.path)).size === 8, "两个窗口同时新建：各是各的"); }
  r = await put("甲.vfx.json", file("甲", 9), ""); check(r.path === "甲.vfx.json" && read("甲.vfx.json").mark === 9, "平常的保存还是存回自己");
  await put("火/球.vfx.json", file("球", 1)); await put("火/大/球.vfx.json", file("球", 2));
  r = await del("甲.vfx.json"); const b1 = r.bin; check(r.ok && /^\d+$/.test(b1) && !has("甲.vfx.json") && JSON.parse(fs.readFileSync(path.join(PROJ, ".mcp-trash", b1, "甲.vfx.json"))).mark === 9, "删特效：进了回收站，没有真删");
  r = await del("火"); const b2 = r.bin; check(!has("火") && fs.existsSync(path.join(PROJ, ".mcp-trash", b2, "火", "大", "球.vfx.json")), "删文件夹：里面的也在回收站");
  check((await del("没有.vfx.json")).status === 404 && (await del("../x")).status === 403 && (await del(".mcp-trash")).status === 403, "没有的、外面的、回收站自己：删不了");
  check((await vcall("GET", "/api/pp/mcp/undo")).last === null, "AI 的撤回里没有他自己删的");

  // ─── the library ───
  const f = side.f, hero = (await call("POST", "/api/assets", { name: "鸣人", kind: "character", png: url(f), tags: ["忍者"] })).body.asset.id, box = (await call("POST", "/api/assets", { name: "宝箱", kind: "prop", png: url(dot(16, [200, 160, 60])) })).body.asset.id, sword = (await call("POST", "/api/assets", { name: "铁剑", kind: "weapon", png: url(dot(20, [180, 190, 210])) })).body.asset.id;
  await call("PUT", `/api/character/${hero}/work`, { settings: { lastAct: 7 }, directions: { right: { png: url(f), status: "done" } }, cells: {} }); await call("POST", `/api/rig/${hero}/slice`, {});
  let rig = (await call("GET", `/api/rig/${hero}`)).body; await call("PUT", `/api/rig/${hero}`, { weapon: sword, anims: { attack: { template: "swing", fps: 12, loop: false, frames: null, fx: [] }, act9: { template: "walk", fps: 8, loop: true, frames: null, fx: [] } } }); await call("POST", `/api/rig/${hero}/bake`, { actions: ["walk", "attack"] });
  const w = (await call("GET", `/api/character/${hero}/work`)).body; check(w.usedActs.includes("attack") && w.usedActs.includes("walk") && w.work.settings.lastAct === 7, `用过的动作编号都报给页面：${w.usedActs}`);
  let l = (await call("GET", "/api/things/list")).body; check(l.assets.length === 3 && l.assets.find(a => a.id === hero).skeleton && !l.assets.find(a => a.id === box).skeleton && l.assets.find(a => a.id === hero).moves === 2 && l.assets.find(a => a.id === box).moves === 0, "列表：谁有骨骼，谁有几个动作");

  // copy
  r = await post("copy", { ids: [hero, box, "a20261208_nothere1"] }); const twin = r.made[0]; check(r.made.length === 2 && twin.name === "鸣人 副本" && r.failed.length === 1, "复制几个；一个不在了不耽误别的");
  { const A = tree(path.join(DATA, "library", hero)), B = tree(path.join(DATA, "library", twin.id)), rest = t => { const { "asset.json": _, ...o } = t; return o; }; check(same(rest(A), rest(B)) && Object.keys(B).some(k => k.endsWith("rig/rig.json")) && Object.keys(B).some(k => k.includes("cell_")) && twin.id !== hero, `人物的副本：骨骼、动作、烘好的动画都在（${Object.keys(B).length} 个文件）`); }
  { const a = (await call("GET", `/api/rig/${twin.id}`)).body; check(a.ok && a.rig && (await call("POST", `/api/rig/${twin.id}/bake`, { actions: ["attack"] })).body.ok, "副本能打开、能再烘"); const before = tree(path.join(DATA, "library", hero)); await call("PUT", `/api/rig/${twin.id}`, { anims: {} }); check(same(before, tree(path.join(DATA, "library", hero))), "改副本，原来的不动"); }
  r = await post("copy", { ids: [hero] }); check(r.made[0].name === "鸣人 副本 2", "再复制：名字往下数"); await post("copy", { ids: [r.made[0].id] }); check((await names()).includes("鸣人 副本 3"), "复制副本：不会叠成「副本 副本」");
  check((await post("copy", {})).status === 400 && (await post("copy", { ids: ["../../x"] })).failed.length === 1, "没说哪个、乱写的 id");

  // edit several, and back
  r = await post("edit", { list: [{ id: hero, tags: ["忍者", "主角"] }, { id: box, tags: ["木头"], name: "大宝箱", kind: "icon" }] }); check(r.assets.length === 2 && r.before.length === 2 && (await call("GET", `/api/assets/${box}`)).body.asset.kind === "icon", "一次改几个：名字、标签、类型");
  await post("edit", { list: r.before }); { const a = (await call("GET", `/api/assets/${box}`)).body.asset, h = (await call("GET", `/api/assets/${hero}`)).body.asset; check(a.name === "宝箱" && a.kind === "prop" && same(a.tags, []) && same(h.tags, ["忍者"]), "把 before 发回去就是原样"); }
  check((await post("edit", { list: [{ id: box, name: "  " }] })).failed.length === 1 && (await post("edit", { list: [{ id: box, kind: "../x" }] })).assets[0].kind === "prop", "空名字、乱写的类型不收");

  // pictures dropped in
  r = await post("add", { name: "截图", kind: "prop", png: url(dot(24, [10, 200, 90])), raw: url(dot(300, [10, 200, 90])) }); check(r.asset.versions[0].raw === "v1_raw.png" && fs.existsSync(path.join(DATA, "library", r.asset.id, "v1_raw.png")), "拖进来的大图：原图留着，能重新整理"); const shotId = r.asset.id;

  // delete several, the bin
  r = await post("remove", { ids: [sword, box, shotId] }); const keys = r.gone.map(g => g.key); check(r.gone.length === 3 && r.held.includes("鸣人") && r.held.includes("鸣人 副本") && !(await names()).includes("铁剑"), `删几个，说谁正拿着：${r.held}`);
  await call("POST", `/api/rig-clear/${twin.id}`, {}); await call("POST", "/api/mcp/remove", { who: "鸣人 副本 3" });
  let bin = (await call("GET", "/api/things/bin")).body; const types = t => bin.items.filter(x => x.type === t).length; check(bin.vfx && types("asset") === 4 && types("rig") === 1 && types("effect") === 1 && types("folder") === 1, `回收站里什么都有：素材 ${types("asset")}（AI 删的也在）、骨骼 ${types("rig")}、特效 ${types("effect")}、文件夹 ${types("folder")}`);
  check(bin.items.every((x, i) => !i || bin.items[i - 1].at >= x.at) && !JSON.stringify(bin).includes(TMP.replace(/\\/g, "\\\\")), "新的在前，不说硬盘上的路径");
  { const p = bin.items.find(x => x.key === keys[0]).picture, g = await fetch(BASE + p); check(g.status === 200 && decodePng(Buffer.from(await g.arrayBuffer())).w === 20 && (await fetch(`${BASE}/api/things/bin-picture?key=${encodeURIComponent("asset:../../services")}`)).status === 404, "删掉的素材还看得到图；别的文件拿不到"); }
  r = await post("restore", { keys: keys.slice(0, 2) }); check(r.back.length === 2 && (await names()).includes("铁剑") && (await post("restore", { keys: [keys[0]] })).failed.length === 1, "拿回来；拿第二次说已经不在了");
  const rigKey = bin.items.find(x => x.type === "rig").key, fxKey = bin.items.find(x => x.type === "effect").key, dirKey = bin.items.find(x => x.type === "folder").key;
  await call("POST", `/api/rig/${twin.id}/slice`, {}); r = await post("restore", { keys: [rigKey] }); check(r.failed[0]?.exists === true, "骨骼：后来又做了新的，先问"); r = await post("restore", { keys: [rigKey], replace: true }); check(r.back.length === 1 && (await call("GET", "/api/things/bin")).body.items.filter(x => x.type === "rig").length === 1, "换回以前的，新的进回收站");
  { const left = (await call("GET", "/api/things/bin")).body.items.find(x => x.type === "rig"); await post("remove", { ids: [twin.id] }); r = await post("restore", { keys: [left.key] }); check(/先把人物/.test(r.failed[0]?.error || ""), `人物也删了：${r.failed[0]?.error}`); }
  await put("甲.vfx.json", file("甲", 50)); r = await post("restore", { keys: [fxKey, dirKey] }); check(r.back.length === 2 && read("甲.vfx.json").mark === 50 && read("甲 4.vfx.json").mark === 9 && read("甲 4.vfx.json").name === "甲 4" && read("火/大/球.vfx.json").mark === 2, `特效拿回来：名字被占了就加编号（${r.back[0].text}）`);

  // for good
  await del("甲 2.vfx.json"); bin = (await call("GET", "/api/things/bin")).body; check((await post("empty", { keys: bin.items.map(x => x.key) })).status === 400 && (await call("GET", "/api/things/bin")).body.items.length === bin.items.length, "没问过就不清空");
  const before = tree(path.join(DATA, "library")); r = await post("empty", { keys: [...bin.items.map(x => x.key), "asset:../library", "rig:..", "fx:../甲"], sure: true }); check(r.gone >= bin.items.length && !(await call("GET", "/api/things/bin")).body.items.length && same(before, tree(path.join(DATA, "library"))) && has("甲.vfx.json"), `清空：${bin.items.length} 个都没了，别的不动`);

  // the VFX workbench isn't there
  await del("甲 3.vfx.json"); v.removeAllListeners("exit"); v.kill(); await new Promise(ok => v.once("exit", ok)); kids.delete(v);
  await post("remove", { ids: [box] }); bin = (await call("GET", "/api/things/bin")).body; check(bin.ok && bin.vfx === false && bin.items.length === 1, "特效工作台没开：素材照样看得到，说一声"); r = await post("restore", { keys: ["fx:1796000000000", bin.items[0].key] }); check(r.back.length === 1 && /没开/.test(r.failed[0].error), "特效拿不回来也说清楚");
  check((await call("POST", "/api/things/nothing", {})).status === 404 && (await call("DELETE", "/api/things/list")).status === 404, "没有的地址");
} catch (err) { console.error(err); fails++; } finally {
  for (const k of kids) { k.removeAllListeners("exit"); k.kill(); }
  await sleep(300); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
