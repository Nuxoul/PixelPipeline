// node pixel/test/actions.test.mjs — actions of a character as things (lib/action-routes.mjs), versions, pictures an AI drew, his own motions, the key of a deleted service.
// Temp data folder; no VFX workbench, no AI.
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
const HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-actions-")), DATA = path.join(TMP, "data"), VFX = path.join(TMP, "vfx-studio"), WIN = process.platform === "win32";
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14640; p <= 14670 && ports.length < 3; p++) if (await free(p)) ports.push(p);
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

const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
const post = (p, b) => call("POST", p, b).then(r => ({ ...r.body, status: r.status })), dot = (n, c) => { const rgba = new Uint8ClampedArray(n * n * 4); for (let i = 0; i < n * n; i++) rgba.set([...c, 255], i * 4); return { w: n, h: n, rgba }; };
try {
  await start(path.join(HERE, "..", "server.mjs"), { PORT: String(PORT), PP_DATA_DIR: DATA, PP_VFX_URL: "http://127.0.0.1:9/app/" }, "http://");
  const f = side.f, id = (await post("/api/assets", { name: "鸣人", kind: "character", png: url(f) })).asset.id, LIB = path.join(DATA, "library", id), json = p => JSON.parse(fs.readFileSync(path.join(LIB, p), "utf8")), A = b => post(`/api/actions/${id}`, b), clean = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, /(work|asset|rig)\.json$/.test(k) ? JSON.stringify(sorted({ ...JSON.parse(Buffer.from(v, "base64")), updatedAt: 0 })) : v]));
  await call("PUT", `/api/character/${id}/work`, { directions: { right: { png: url(f), status: "done" } }, cells: {} }); await post(`/api/rig/${id}/slice`, {});
  const rig0 = (await call("GET", `/api/rig/${id}`)).body; await call("PUT", `/api/rig/${id}`, { anims: { attack: { template: "swing", fps: 14, loop: false, frames: null, fx: [{ effect: "tpl:attack_crescent", frame: 2, at: "body" }] } } }); await post(`/api/rig/${id}/bake`, { actions: ["walk", "attack"] });
  // saved for the export too
  { const { intoAsset } = await import("../lib/mcp-routes.mjs"); check(typeof intoAsset === "function", "有存动画的办法"); const w = json("char/work.json"); const anims = []; for (const [k, c] of Object.entries(w.cells)) { const [act, d] = k.split("|"); anims.push({ actionId: act, actionName: act === "walk" ? "移动" : "攻击", direction: d, directionName: d, fps: c.fps, loop: c.loop, frameW: c.frameW, count: c.count, cx: c.cx, base: c.base, png: `data:image/png;base64,${fs.readFileSync(path.join(LIB, c.file)).toString("base64")}` }); } const same_ = anims.filter(a => a.actionId === "attack"); const r = await call("PUT", `/api/character/${id}/animations`, { animations: same_ }); check(r.body.ok && json("asset.json").animations.length === same_.length, `存了 ${same_.length} 段动画`); }
  const acts = () => json("char/work.json").actions.map(a => a.id).join(), missing = () => { const w = json("char/work.json"), a = json("asset.json"); return [...Object.values(w.cells), ...(a.animations || [])].flatMap(x => [x.file, x.layers?.back, x.layers?.front]).filter(x => x && !fs.existsSync(path.join(LIB, x))); }, stray = () => fs.readdirSync(path.join(LIB, "char")).filter(n => /^cell_/.test(n)).filter(n => !JSON.stringify(json("char/work.json").cells).includes(n));

  // ─── 英文名: everything goes along ───
  const t0 = clean(tree(LIB)), cell0 = json("char/work.json").cells["attack|right"], pic = p => fs.readFileSync(path.join(LIB, p)).toString("base64"), was = pic(cell0.file);
  let r = await A({ do: "id", act: "attack", to: "Big Slash!" }); check(r.ok && r.act === "big_slash" && r.before === "attack", `英文名改成 ${r.act}`);
  { const w = json("char/work.json"), g = json("char/rig/rig.json"), a = json("asset.json"); check(w.cells["big_slash|right"] && !w.cells["attack|right"] && pic(w.cells["big_slash|right"].file) === was && /cell_big_slash_/.test(w.cells["big_slash|right"].layers.back), "格子和图跟着走"); check(g.anims.big_slash?.template === "swing" && g.anims.big_slash.fx.length === 1 && !g.anims.attack, "姿势和特效跟着走"); check(a.animations.every(x => x.actionId === "big_slash" && x.id.startsWith("big_slash_") && /anim_big_slash_/.test(x.file)), "存好的动画跟着走"); check(!missing().length && !stray().length, "没有少图，也没有剩下的"); }
  check((await post(`/api/rig/${id}/bake`, { actions: ["big_slash"] })).ok, "改了名还能烘");
  r = await A({ do: "id", act: "big_slash", to: "attack" }); { const t = clean(tree(LIB)), k = Object.keys({ ...t, ...t0 }).filter(x => t[x] !== t0[x] && !/work\.json$/.test(x)); check(r.act === "attack" && !k.length, `改回来：和原来一模一样 ${k.join(" ")}`); }
  r = await A({ do: "id", act: "attack", to: "walk" }); check(r.act === "walk_2" && json("char/work.json").cells["walk|right"], "名字有了就加编号，不盖掉"); await A({ do: "id", act: "walk_2", to: "attack" });
  r = await A({ do: "id", act: "idle", to: "breathe" }); check(json("char/rig/rig.json").anims.breathe?.template === "idle", "从没存过姿势的「待机」：换了名还是待机的动作"); await A({ do: "id", act: "breathe", to: "idle" });

  // ─── add, name, copy, order ───
  r = await A({ do: "add" }); const jump = r.act; check(/^act\d+$/.test(jump) && r.actions.at(-1).name === "新动作", `加一个：${jump}`); r = await A({ do: "name", act: jump, name: "跳跃" }); check(r.before === "新动作" && r.actions.at(-1).name === "跳跃", "改名"); check((await A({ do: "name", act: jump, name: " " })).status === 400, "空名字不收");
  r = await A({ do: "copy", acts: ["attack"] }); const twin = r.acts[0]; { const w = json("char/work.json"), g = json("char/rig/rig.json"); check(w.actions.findIndex(a => a.id === twin) === w.actions.findIndex(a => a.id === "attack") + 1 && w.cells[`${twin}|right`].file !== w.cells["attack|right"].file && pic(w.cells[`${twin}|right`].file) === pic(w.cells["attack|right"].file) && g.anims[twin].fx.length === 1 && json("asset.json").animations.some(a => a.actionId === twin), "复制：排在后面，图、姿势、特效、动画各一份"); }
  check((await post(`/api/rig/${id}/bake`, { actions: [twin] })).ok && !missing().length, "副本能烘"); { const b = (await call("GET", `/api/rig/${id}`)).body; check(b.actions.some(a => a.id === twin && a.name === "攻击 副本"), "骨骼页也看得到"); }
  r = await A({ do: "order", acts: [jump, "death"] }); check(acts().startsWith(`${jump},death,`) && r.before.length === 6, "换顺序，没说到的排后面"); await A({ do: "order", acts: r.before });

  // ─── delete, and back ───
  const t1 = clean(tree(LIB)); r = await A({ do: "remove", acts: ["attack", jump] }); check(r.keys.length === 2 && !acts().includes("attack") && !json("char/rig/rig.json").anims.attack && !stray().length && !missing().length, "删两个：图也不留");
  let bin = (await call("GET", "/api/things/bin")).body; check(bin.items.filter(x => x.type === "action").length === 2 && bin.items.some(x => x.name === "鸣人：攻击"), "在回收站里"); r = await post("/api/things/restore", { keys: r.keys }); { const t = clean(tree(LIB)), k = Object.keys({ ...t, ...t1 }).filter(x => t[x] !== t1[x]); check(r.back.length === 2 && !k.length, `拿回来：和原来一模一样 ${k.join(" ")}`); }
  r = await A({ do: "add" }); check(r.act !== jump && +r.act.slice(3) > +twin.slice(3), `编号不会用第二次：${r.act}`); const all = json("char/work.json").actions.map(a => a.id); check((await A({ do: "remove", acts: all })).status === 400, "最后一个留着"); check((await A({ do: "remove", acts: ["没有"] })).status === 404 && (await A({ do: "nothing" })).status === 400, "没有的动作、不认识的命令");
  // somebody else was faster; a file that is held
  r = await A({ do: "name", act: "attack", name: "重击", base: "0000" }); check(r.status === 409 && r.changed, "别处先改了：说一声，不动"); if (!WIN && process.getuid?.() !== 0) { const t = clean(tree(LIB)); fs.chmodSync(path.join(LIB, "char", "rig"), 0o555); r = await A({ do: "id", act: "attack", to: "zzz" }); fs.chmodSync(path.join(LIB, "char", "rig"), 0o755); const n = clean(tree(LIB)); check(!r.ok && same(Object.keys(n), Object.keys(t)) && n["char/work.json"] === t["char/work.json"], `写不进去：什么都没改（${r.error}）`); check(!r.error.includes("/") && /占着/.test(r.error), "说人话"); }
  // a deleted action whose character is gone, and one whose id somebody typed since
  r = await A({ do: "remove", acts: ["attack"] }); const k1 = r.keys; await A({ do: "id", act: twin, to: "attack" }); r = await post("/api/things/restore", { keys: k1 }); check(r.back.length === 1 && r.back[0].act !== "attack" && json("char/work.json").cells[`${r.back[0].act}|right`] && !missing().length, `英文名被占了：回来叫 ${r.back[0]?.act}`);

  // ─── versions ───
  const box = (await post("/api/assets", { name: "宝箱", kind: "prop", png: url(dot(16, [200, 160, 60])) })).asset.id, V = b => post("/api/things/version", { id: box, ...b }); await post(`/api/assets/${box}/versions`, { png: url(dot(20, [90, 200, 90])), note: "绿的" }); await post(`/api/assets/${box}/versions`, { png: url(dot(22, [90, 90, 200])) });
  r = await V({ do: "note", v: 3, note: "蓝的" }); check(r.before === "" && r.asset.versions[2].note === "蓝的", "写备注"); r = await V({ do: "asset", v: 2 }); check(r.asset.id !== box && r.asset.versions.length === 1 && r.asset.versions[0].w === 20, "旧版本存成新素材");
  r = await V({ do: "remove", v: 3 }); const vk = r.key; check(r.asset.current === 2 && r.asset.versions.length === 2 && !fs.existsSync(path.join(DATA, "library", box, "v3.png")), "删当前版：换成上一版"); await post(`/api/assets/${box}/versions`, { png: url(dot(24, [9, 9, 9])) }); check((await call("GET", `/api/assets/${box}`)).body.asset.current === 4, "版本号不会用第二次"); r = await post("/api/things/restore", { keys: [vk] }); { const a = (await call("GET", `/api/assets/${box}`)).body.asset; check(a.versions.map(v => v.v).join() === "1,2,3,4" && a.current === 3 && fs.existsSync(path.join(DATA, "library", box, "v3.png")), "拿回来，还在原来的位置"); } check((await (async () => { const one = (await post("/api/assets", { name: "一版", kind: "prop", png: url(dot(8, [1, 2, 3])) })).asset.id; return post("/api/things/version", { id: one, do: "remove", v: 1 }); })()).status === 400, "只剩一版不能删");

  // ─── pictures an AI drew ───
  const RAW = path.join(DATA, "raw"), old = new Date(Date.now() - 86400000); for (const [n, c] of [["r20261207_aaaaaaaa.png", [1, 1, 1]], ["r20261208_bbbbbbbb.png", [2, 2, 2]]]) { const im = dot(64, c); fs.writeFileSync(path.join(RAW, n), encodePng(im.w, im.h, im.rgba)); } fs.utimesSync(path.join(RAW, "r20261207_aaaaaaaa.png"), old, old);
  const { rawNote } = await import("../lib/versions.mjs"); rawNote({ DATA_DIR: DATA, store: { paths: { raw: RAW } } }, ["r20261208_bbbbbbbb.png", "../x.png"], { subject: "红药水", kind: "prop", w: 32, h: 32, colors: 12, apiKey: "sk-no" }); check(!fs.readFileSync(path.join(DATA, "raw.json"), "utf8").includes("sk-no"), "只记要记的"); const raws = async (q = "") => (await call("GET", `/api/things/raws?q=${encodeURIComponent(q)}`)).body; r = await raws(); check(r.total === 2 && r.items[0].meta.subject === "红药水" && !r.items[1].meta, "以前画的也找得到，新的在前"); check((await raws("红药")).total === 1, "能搜");
  await post("/api/things/raw", { do: "name", file: "r20261207_aaaaaaaa.png", name: "老图" }); check((await raws("老图")).total === 1, "改名"); { const w = json("char/work.json"); w.cells["attack|right"] && (w.cells["attack|right"].rawFile = "r20261207_aaaaaaaa.png"); fs.writeFileSync(path.join(LIB, "char/work.json"), JSON.stringify(w)); } r = await post("/api/things/raw", { do: "remove", file: "r20261207_aaaaaaaa.png" }); check(same(r.used, ["鸣人"]) && (await raws()).total === 1, `删掉，说谁还要用：${r.used}`); r = await post("/api/things/restore", { keys: [r.key] }); { const l = (await raws()).items; check(l.length === 2 && l[1].name === "老图" && Math.abs(l[1].at - old) < 2000, "拿回来，名字和时间都在"); } check((await post("/api/things/raw", { do: "remove", file: "../services.json" })).status === 404, "别的文件碰不到");

  // ─── his own motions ───
  const preset = (await call("GET", "/api/motions?body=human&full=1")).body.items.find(i => i.motion), mk = (await post("/api/motions", { motion: { ...preset.motion, name: "我的踢腿" } })).key, M = `/api/motions/${encodeURIComponent(mk)}`; r = (await call("PATCH", M, { name: "大力踢" })).body; check(r.before === "我的踢腿" && (await call("GET", M)).body.motion.name === "大力踢", "动作改名，钥匙不变"); check((await call("PATCH", `/api/motions/${encodeURIComponent(preset.key)}`, { name: "x" })).status === 403, "自带的不能改"); r = (await call("DELETE", M)).body; check(r.bin && (await call("GET", M)).status === 404, "删掉"); r = await post("/api/things/restore", { keys: [r.bin] }); check(r.back[0].motion === mk && (await call("GET", M)).body.motion.name === "大力踢", "拿回来还是那个钥匙");

  // ─── services: the key ───
  const SF = path.join(DATA, "services.json"), S = async l => (await call("PUT", "/api/services", { services: l })).body.services, key = "sk-test-key-123456", where = () => { const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.readFileSync(p).includes(key)) out.push(path.relative(DATA, p)); } }; walk(DATA); return out; };
  let sv = await S([{ name: "甲", baseUrl: "http://127.0.0.1:9/v1", apiKey: key, models: ["m"] }, { name: "乙", baseUrl: "http://127.0.0.1:9/v2", apiKey: "other", models: [] }]); const [a1, b1] = sv; check(sv[0].hasKey && !("apiKey" in sv[0]), "密钥不发给页面"); sv = await S([b1]); check(!where().length, "删掉服务：硬盘上没有它的密钥了"); sv = await S([a1, b1]); check(sv[0].hasKey && JSON.parse(fs.readFileSync(SF)).services[0].apiKey === key && same(where(), ["services.json"]), "撤销：密钥还在，只在 services.json 里"); await S([b1]); sv = await S([{ ...a1, baseUrl: "http://127.0.0.1:8/evil" }, b1]); check(!sv[0].hasKey, "换了地址的不给密钥"); await S([{ ...a1, apiKey: key }, b1]); sv = await S([a1, { ...a1, id: "", copyOf: a1.id, name: "甲 副本" }, b1]); check(sv.length === 3 && sv[1].hasKey && sv[1].id !== a1.id, "复制一份带密钥");
  check(rig0.ok, "完");
} catch (err) { console.error(err); fails++; } finally {
  for (const k of kids) { k.removeAllListeners("exit"); k.kill(); }
  await sleep(300); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
