// node pixel/test/mcp-rest.test.mjs — the library, weapons, export, atlas, styles and the effects' files through the MCP server (mcp/tools-rest.mjs): what they do, wrong
// input, names that try to leave their folder, and that undo_last brings everything back. Both workbenches run as copies in a temp folder; no AI, no image service.
import fs from "node:fs";
import net from "node:net";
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
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, "..", ".."), WIN = process.platform === "win32", sleep = ms => new Promise(r => setTimeout(r, ms));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-rest-")), ROOT = path.join(TMP, "我的 工作 台"), DATA = path.join(TMP, "数据"), HOME = path.join(TMP, "home"), PROJECTS = path.join(ROOT, "vfx", "vfx-studio", "projects");
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); }), ports = [];
for (let p = 14530; p <= 14539 && ports.length < 2; p++) if (await free(p)) ports.push(p);
const [PORT, VPORT] = ports, BASE = `http://127.0.0.1:${PORT}`, VURL = `http://127.0.0.1:${VPORT}`;
const env0 = { ...(WIN ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, TEMP: TMP, TMP } : { TMPDIR: TMP, LANG: "C.UTF-8" }), PATH: WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32") : "/usr/bin:/bin", HOME, USERPROFILE: HOME, APPDATA: HOME, LOCALAPPDATA: HOME, VFX_AI_CONFIG: path.join(TMP, "ai.json") };
const kids = [], start = (file, env) => new Promise((resolve, reject) => { const c = spawn(process.execPath, [file], { env: { ...env0, ...env }, stdio: ["ignore", "pipe", "pipe"] }); let t = ""; kids.push(c); const on = d => { t += d; c.log = t; if (t.includes("http://")) resolve(c); }; c.stdout.on("data", on); c.stderr.on("data", on); c.on("exit", code => reject(new Error(`${file} ${code}: ${t}`))); });
const http_ = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return r.json(); };
const url = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");
/** a sword from bottom left to top right, n × n */
const sword = (n, c = [206, 216, 236]) => { const rgba = new Uint8ClampedArray(n * n * 4); for (let i = 1; i < n - 1; i++) for (const d of [0, 1]) rgba.set([...(i < 6 ? [120, 78, 40] : c), 255], ((n - 1 - i) * n + Math.min(n - 1, i + d)) * 4); return { rgba, w: n, h: n }; };
/** everything in a folder as one number, without what undo and the trash keep */
const all = dir => { const h = createHash("sha1"), walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (["mcp", ".mcp-undo", ".mcp-trash", "exports", "logs"].includes(e.name)) continue; if (e.isDirectory()) walk(f); else h.update(path.relative(dir, f)).update(fs.readFileSync(f)); } }; walk(dir); return h.digest("hex"); };
const pictureOk = b => { try { const p = decodePng(b); return p.w > 60 && p.h > 60 && p.w <= 1600 && p.h <= 1600; } catch { return false; } };

/** another program holds this file (Windows: opened by a PowerShell that shares it with nobody; else: its folder can't be written) → the way to let go */
const hold = async file => {
  if (!WIN) { const d = path.dirname(file); fs.chmodSync(d, 0o555); return async () => fs.chmodSync(d, 0o755); }
  const p = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-Command", "$f = [IO.File]::Open($env:HOLD, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadLine(); $f.Close()"], { env: { ...process.env, HOLD: file }, stdio: ["pipe", "pipe", "inherit"] });
  kids.push(p);
  await new Promise((ok, bad) => { p.stdout.on("data", d => String(d).includes("held") && ok()); p.once("exit", () => bad(new Error("could not hold the file"))); });
  return () => new Promise(ok => { p.removeAllListeners("exit"); p.once("exit", ok); p.stdin.end("\n"); });
};

let c;
try {
  for (const d of [DATA, HOME]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(TMP, "ai.json"), JSON.stringify({ provider: "openai", apiKey: "" }));
  const own = new Set([path.join(REPO, "pixel", "data"), path.join(REPO, "pixel", "test"), path.join(REPO, "vfx", "vfx-studio", "projects")]);
  for (const d of ["mcp", "pixel", "vfx"]) fs.cpSync(path.join(REPO, d), path.join(ROOT, d), { recursive: true, filter: f => !own.has(f) });
  const vfx = await start(path.join(ROOT, "vfx", "vfx-studio", "server.mjs"), { PORT: String(VPORT) }), px = await start(path.join(ROOT, "pixel", "server.mjs"), { PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: `${VURL}/app/` });
  const add = async (name, kind, im) => (await http_("POST", "/api/assets", { name, kind, png: url(im), tags: ["测试"] })).asset.id, hero = await add("鸣人", "character", side.f), blade = await add("铁剑", "weapon", sword(24)), chest = await add("宝箱", "prop", sword(16, [200, 160, 60])); await add("宝箱盖子", "prop", sword(12));
  await http_("PUT", `/api/character/${hero}/work`, { directions: { right: { png: url(side.f) } }, cells: {} }); await http_("POST", `/api/rig/${hero}/slice`, {});
  await http_("POST", `/api/assets/${chest}/versions`, { png: url(sword(20, [90, 200, 90])), note: "绿的" });
  c = connect({ env: { PP_PIXEL_URL: `${BASE}/`, PP_VFX_URL: `${VURL}/app/` }, server: path.join(ROOT, "mcp", "server.mjs"), cwd: TMP }); await c.init();
  const ok = async (n, a) => { const r = await c.call(n, a); if (r.isError) check(false, `${n} ${JSON.stringify(a).slice(0, 140)}：${r.text}`); return r; }, no = async (n, a, re, what) => { const r = await c.call(n, a); check(r.isError && re.test(r.text), `${what}（${r.text.slice(0, 90).replace(/\n/g, " ")}）`); };
  /** does it, and says whether undo_last brings every file back as it was */
  const back = async (what, n, a, then, dir = DATA) => { const was = all(dir), vwas = all(PROJECTS), r = await ok(n, a); then?.(r); const changed = all(dir) !== was || all(PROJECTS) !== vwas; const u = await ok("undo_last", {}); check(changed && all(dir) === was && all(PROJECTS) === vwas, `${what}：改了，undo_last 以后一个字节不差（${u.text.slice(0, 60)}）`); return r; };
  const asset = id => JSON.parse(fs.readFileSync(path.join(DATA, "library", id, "asset.json"), "utf8"));
  fs.mkdirSync(PROJECTS, { recursive: true });

  // ─── the library ───
  let r = await ok("library", { action: "search" }); check(/4 found/.test(r.text) && r.text.includes(`${hero}: "鸣人", character`) && /skeleton/.test(r.text) && /version 2 of 2/.test(r.text), "素材库列出来");
  r = await ok("library", { action: "search", search: "箱 测试", kind: "prop" }); check(/2 found/.test(r.text) && !/鸣人/.test(r.text), "搜名字、标签、类型");
  check(/Kinds there are: .*weapon/.test((await ok("library", { action: "search", search: "没有的" })).text), "没找到：说有哪些类型");
  r = await ok("library", { action: "get", asset: "宝箱" }); check(pictureOk(r.images[0]) && /1 \(16x16\)/.test(r.text) && /2 \(20x20, 绿的\) = current/.test(r.text), "看一个：图和版本；名字完全一样的优先");
  await no("library", { action: "get", asset: "箱" }, /有 2 个叫这个.*id/s, "两个都像：要说清楚"); await no("library", { action: "get", asset: "../../server" }, /素材库里没有/, "路径不是名字"); await no("library", { action: "get", asset: "宝箱", version: 9 }, /没有第 9 版/, "没有的版本");
  await back("改名、标签、轴心", "library", { action: "edit", asset: "宝箱", name: "金\n宝箱", tags: ["金色", "金色", "容 器"], pivot: "bottom" }, () => { const a = asset(chest); check(a.name === "金 宝箱" && a.tags.join() === "金色,容器" && a.pivot === "bottom", "名字一行、标签不重复"); });
  await back("换回旧版本", "library", { action: "edit", asset: chest, version: 1 }, () => check(asset(chest).current === 1, "第 1 版是当前的"));
  await no("library", { action: "edit", asset: chest }, /没说要改什么/, "没说改什么"); await no("library", { action: "delete" }, /needs "asset"/, "没说删哪个");
  await back("删除", "library", { action: "delete", asset: "宝箱" }, () => check(!fs.existsSync(path.join(DATA, "library", chest)) && fs.readdirSync(path.join(DATA, "mcp", "trash")).length === 1, "挪进 data/mcp/trash"));
  await ok("library", { action: "delete", asset: "宝箱" }); r = await ok("library", { action: "trash" }); check(r.text.includes(chest) && /宝箱/.test(r.text), "回收站里看得到");
  await ok("library", { action: "restore", asset: chest }); check(asset(chest).versions.length === 2 && /The trash is empty/.test((await ok("library", { action: "trash" })).text), "拿回来，什么都不少"); await no("library", { action: "restore", asset: chest }, /回收站里没有/, "已经拿回来了");
  await http_("DELETE", `/api/assets/${chest}`); await ok("library", { action: "restore", asset: "宝箱" }); check(asset(chest).name === "宝箱", "他自己在页面上删的也能拿回来");
  await ok("library", { action: "delete", asset: "宝箱" }); fs.mkdirSync(path.join(DATA, "library", chest)); await no("undo_last", {}, /后来又改过|后来又挪过/, "那里又有东西了：不盖掉"); fs.rmdirSync(path.join(DATA, "library", chest)); await ok("undo_last", {});

  // ─── weapons ───
  r = await ok("weapon", { action: "list" }); check(r.text.includes(blade) && /guessed/.test(r.text) && !/宝箱/.test(r.text), "武器列出来");
  r = await ok("weapon", { action: "show", weapon: "铁剑" }); check(pictureOk(r.images[0]) && /points -[2-6][0-9]°/.test(r.text), `看握点和朝向（${/points [^.]+/.exec(r.text)?.[0]}）`);
  await back("握点和朝向", "weapon", { action: "set", weapon: "铁剑", grip: [4, 19], aim: -45 }, q => { const a = asset(blade); check(a.grip.x === 4 && a.grip.y === 19 && a.aim === -45 && pictureOk(q.images[0]), "存进去了，图上能看"); });
  await no("weapon", { action: "set", weapon: "铁剑", grip: [40, 5] }, /0 到 24/, "握点在图外面"); await no("weapon", { action: "set", weapon: "铁剑" }, /needs "grip" or "aim"/, "没说改什么");
  await ok("get_character", { character: "鸣人" });
  const rig = () => JSON.parse(fs.readFileSync(path.join(DATA, "library", hero, "char", "rig", "rig.json"), "utf8"));
  await back("给人物拿武器", "weapon", { action: "give", character: "鸣人", weapon: "铁剑" }, () => check(rig().weapon === blade, "骨骼里是它"));
  await no("weapon", { action: "give", character: "鸣人", weapon: "宝箱盖子" }, /不是武器/, "不是武器的不给拿"); await ok("weapon", { action: "give", character: "鸣人", weapon: "铁剑" }); check(/held by 鸣人/.test((await ok("weapon", { action: "list" })).text), "看得到谁拿着"); r = await ok("library", { action: "delete", asset: "铁剑" }); check(/weapon of 鸣人/.test(r.text), "删武器时说谁拿着它"); await ok("undo_last", {});
  await back("某个动作不显示武器", "weapon", { action: "on_action", character: "鸣人", on: "attack", show: "hide" }, () => check(JSON.parse(fs.readFileSync(path.join(DATA, "library", hero, "char", "work.json"), "utf8")).actions.find(a => a.id === "attack").weapon === "hide", "写进动作里"));
  { const now = await http_("GET", `/api/rig/${hero}`); await http_("PUT", `/api/rig/${hero}`, { weapon: null, base: now.rev }); await no("weapon", { action: "give", character: "鸣人", weapon: "铁剑" }, /get_character or look again/, "他刚改过这个人物：先看再来"); await ok("get_character", { character: "鸣人" }); }

  // ─── export, atlas ───
  r = await ok("export", { character: "宝箱", engines: ["unity", "generic"], name: "chest", scale: 4, pixels_per_unit: 20 }); let dir = r.text.split("\n")[1]; check(/A still picture/.test(r.text) && fs.existsSync(path.join(dir, "unity")) && fs.existsSync(path.join(dir, "generic")) && fs.readdirSync(path.join(dir, "unity"), { recursive: true }).some(f => String(f).endsWith(".meta") && /spritePixelsToUnits: 20/.test(fs.readFileSync(path.join(dir, "unity", String(f)), "utf8"))), "不是人物的也能导，几个引擎一起，选项有用");
  r = await ok("export", { character: "鸣人", engine: "godot", godot_folder: "res://art/hero" }); dir = r.text.split("\n")[1]; check(/Baked before/.test(r.text) && /walk_right/.test(r.text) && fs.readdirSync(dir, { recursive: true }).some(f => /\.tres$/.test(f) && fs.readFileSync(path.join(dir, String(f)), "utf8").includes("res://art/hero")), "人物：先烘再导，Godot 的文件夹照他说的");
  await no("export", { character: "鸣人", engine: "cryengine" }, /unity, godot/, "没有这个引擎"); await no("export", { character: "鸣人", engines: ["nope"] }, /unity, godot/, "一组里也不行"); await no("export", { character: "鸣人", engine: "godot", godot_folder: "res://../../x" }, /godot_folder/, "文件夹不能往外跑"); await no("export", { character: "鸣人", engine: "unity", scale: 99 }, /1 到 32/, "放大倍数太大"); await no("export", { character: "鸣人" }, /给哪个引擎/, "没说引擎"); await no("export", { engine: "unity" }, /"character" is missing/, "没说导什么"); await no("export", { character: "鸣人", engine: "mp4" }, /mp4 is for effects/, "人物没有 MP4");
  await no("export", { character: "宝箱", engine: "generic", name: "../../../evil" }, /导出名不合法/, "导出名出不了文件夹");
  r = await ok("pack_atlas", { assets: ["鸣人", "宝箱", "铁剑", chest], engines: ["generic", "unity"], name: "pack", max_size: 512, padding: 2 }); check(/of 3 assets/.test(r.text) && pictureOk(r.images[0]) && fs.existsSync(path.join(r.text.split("\n").find(l => l.includes("atlas_pack")), "unity")), `合批：${r.text.split("\n")[0]}`);
  await no("pack_atlas", { assets: ["没有的"], engines: ["unity"] }, /素材库里没有/, "合批里有不认识的"); await no("pack_atlas", { assets: ["宝箱"], engines: ["unity"], max_size: 700 }, /max_size/, "大图边长不对");
  r = await ok("pack_atlas", { assets: ["宝箱", "铁剑"], name: "all4", first_frame_only: true, power_of_two: true }); dir = r.text.split("\n").find(l => l.includes("atlas_all4")); check(["unity", "godot", "roblox", "generic"].every(e => fs.existsSync(path.join(dir, e))), "合批不说引擎：四种都出");

  // ─── styles, kinds ───
  r = await ok("styles", { action: "list" }); check(/Kinds of pictures:\n- prop/.test(r.text) && /Views: /.test(r.text), "风格、类型、视角列出来"); const team = fs.readFileSync(path.join(ROOT, "pixel", "presets", "styles.json"), "utf8");
  await back("存一个风格", "styles", { action: "save_style", name: "暗黑像素", prefix: "dark fantasy pixel art", palette: ["#1a1c2c", "5d275d"], colors: 12, outline: false, refs: ["宝箱"] }, q => { const s = JSON.parse(fs.readFileSync(path.join(DATA, "styles.local.json"), "utf8")).styles[0]; check(s.name === "暗黑像素" && s.palette.join() === "1a1c2c,5d275d" && s.refs.length === 1 && s.outline === false && /Its id/.test(q.text), "颜色、参考图都在"); });
  r = await ok("styles", { action: "save_style", name: "暗黑像素", prefix: "dark" }); const sid = /Its id: (\S+?)\./.exec(r.text)[1]; await back("改一个风格", "styles", { action: "save_style", id: sid, prefix: "darker" }, () => { const l = JSON.parse(fs.readFileSync(path.join(DATA, "styles.local.json"), "utf8")).styles; check(l.length === 1 && l[0].prefix === "darker" && l[0].name === "暗黑像素", "只改说的那一样"); }); await back("删一个风格", "styles", { action: "delete_style", id: "暗黑像素" });
  await no("styles", { action: "save_style", name: "x" }, /prefix/, "风格没有话"); await no("styles", { action: "save_style", name: "x", prefix: "y", palette: ["red"] }, /palette/, "颜色不对"); check(fs.readFileSync(path.join(ROOT, "pixel", "presets", "styles.json"), "utf8") === team, "团队的风格没动");
  await back("存一个类型", "styles", { action: "save_kind", name: "大药水", like: "prop", size: [48, 48], colors: 24 }, () => { const k = JSON.parse(fs.readFileSync(path.join(DATA, "presets.local.json"), "utf8")).kinds[0]; check(k.name === "大药水" && k.size.join() === "48,48" && k.colors === 24 && k.hint, "照着道具来，改了大小"); });
  await no("styles", { action: "delete_kind", id: "prop" }, /团队共用/, "团队的类型不能删"); await no("styles", { action: "save_kind", name: "x", view: "sideways" }, /view 是/, "没有的视角");

  // ─── the effects' files ───
  r = await ok("effect_files", { action: "list" }); check(/no effects of his own yet/.test(r.text), "还没有自己的特效"); await ok("effect_files", { action: "folder", folder: "技能/火" });
  await back("新建（复制自带的）", "effect_files", { action: "new", effect: "tpl:attack_crescent", name: "大月牙", folder: "技能/火" }, q => check(fs.existsSync(path.join(PROJECTS, "技能", "火", "大月牙.vfx.json")) && /file:技能\/火\/大月牙\.vfx\.json/.test(q.text), "在那个文件夹里"));
  await ok("effect_files", { action: "new", effect: "tpl:attack_crescent", name: "大月牙", folder: "技能/火" }); const key = "file:技能/火/大月牙.vfx.json";
  await ok("get_character", { character: "鸣人" }); await ok("set_action_effects", { character: "鸣人", action: "attack", effects: [{ effect: key, frame: 5 }] }); await ok("bake", { character: "鸣人", actions: ["attack"] });
  r = await ok("set_action_effects", { character: "鸣人", action: "attack", effects: [{ id: "fx1", scale: 0.5, angle: 30, flip_x: true }] }); { const f = rig().anims.attack.fx[0]; check(f.scale === 0.5 && f.angle === 30 && f.flipX === true && !("flipY" in f) && /turned 30, x0\.5, mirrored left to right/.test(r.text), "特效能缩小、转、翻转"); } await ok("undo_last", {});
  r = await ok("set_action_effects", { character: "鸣人", action: "attack", effects: [{ id: "fx1", speed: 2, first_picture: 2, last_picture: 9, times: 2 }] }); { const f = rig().anims.attack.fx[0]; check(f.speed === 2 && f.first === 1 && f.last === 8 && f.times === 2 && /speed x2, pictures 2 to 9, 2 times/.test(r.text) && /over after frame \d+.*, 0\.33 s/.test(r.text), "特效能变快、只放几张、放两遍"); r = await ok("set_action_effects", { character: "鸣人", action: "attack", effects: [{ id: "fx1", speed: 1, first_picture: 0, last_picture: 2, times: 1 }] }); const g = rig().anims.attack.fx[0]; check(!("speed" in g) && !("first" in g) && g.last === 1 && !("times" in g) && /the picture that hits is cut away/.test(r.text), "改回来；打中的那张截掉了会说"); } await ok("undo_last", {}); await ok("undo_last", {});
  await back("改名，人物的关键帧跟着", "library", { action: "edit", asset: key, name: "蓝月牙" }, q => { const f = rig().anims.attack.fx[0], a = asset(hero).animations.find(x => x.id === "attack_right").fx[0]; check(f.effect === "file:技能/火/蓝月牙.vfx.json" && f.name === "蓝月牙" && a.effect === f.effect && /keyframes of 鸣人 follow/.test(q.text) && JSON.parse(fs.readFileSync(path.join(PROJECTS, "技能/火/蓝月牙.vfx.json"), "utf8")).name === "蓝月牙", "文件、骨骼、烘好的动画都换了"); });
  await back("挪文件夹", "library", { action: "edit", asset: "folder:技能", name: "招式" }, () => check(rig().anims.attack.fx[0].effect === "file:招式/火/大月牙.vfx.json", "文件夹改名也跟着"));
  await back("挪到最外面", "library", { action: "edit", asset: key, folder: "" }, () => check(fs.existsSync(path.join(PROJECTS, "大月牙.vfx.json")) && rig().anims.attack.fx[0].effect === "file:大月牙.vfx.json", "在最外面"));
  await no("library", { action: "edit", asset: `folder:${"技能"}`, folder: "技能/火" }, /自己里面/, "文件夹不能进自己里面"); await no("library", { action: "edit", asset: "tpl:attack_crescent", name: "x" }, /自带的/, "自带的不能改"); await ok("effect_files", { action: "new", name: "占位", folder: "技能/火" }); await no("library", { action: "edit", asset: key, name: "占位" }, /已经有一个同名的/, "不盖掉同名的"); await ok("undo_last", {});
  for (const [f, w] of [["../外面", "文件夹往外跑"], ["exports/x", "导出的文件夹"], [".generated", "藏起来的文件夹"]]) await no("effect_files", { action: "folder", folder: f }, /名字不对/, w); for (const [a, w] of [[{ action: "delete", asset: "file:../../../pixel/server.mjs" }, "别的文件"], [{ action: "delete", asset: "folder:../../pixel" }, "别的文件夹"], [{ action: "delete", asset: "folder:" }, "整个文件夹"], [{ action: "edit", asset: key, folder: "C:/Windows" }, "盘符"], [{ action: "edit", asset: "folder:技能", name: "../x" }, "改名往外跑"], [{ action: "edit", asset: key, tags: ["x"] }, "特效没有标签"], [{ action: "edit", asset: chest, folder: "x" }, "素材没有文件夹"]]) await no("library", a, /名字不对|没有文件夹|要说是哪个|only a name|for effects|找不到/, w);
  await back("删特效", "library", { action: "delete", asset: key }, () => check(!fs.existsSync(path.join(PROJECTS, "技能/火/大月牙.vfx.json")), "进了回收站")); await ok("library", { action: "delete", asset: `folder:${"技能"}` }); r = await ok("library", { action: "trash" }); const tid = /- (effect:\d+): folder of effects "技能"/.exec(r.text)?.[1]; await ok("library", { action: "restore", asset: tid }); check(fs.existsSync(path.join(PROJECTS, "技能/火/大月牙.vfx.json")), "整个文件夹拿回来");
  r = await ok("export", { character: key, engines: ["godot", "generic"], name: "moon", scale: 2 }); check(fs.existsSync(path.join(r.text.split("\n")[1], "godot")) && path.resolve(r.text.split("\n")[1]).startsWith(path.resolve(PROJECTS, "exports")), "特效导出到引擎"); await no("export", { character: key, engines: ["x"] }, /unity/, "没有这个引擎");
  r = await c.call("export", { character: key, engine: "mp4" }); check(r.isError ? /没有 ffmpeg/.test(r.text) : fs.statSync(r.text.split("\n")[1]).size > 1000, `MP4：${r.text.split("\n")[0].slice(0, 80)}`);
  // ─── held by another program, spaces and Chinese in the names ───
  const odd = "新 技能 (一)", okey = `file:${odd}/冰 刺 & 火.vfx.json`, ofile = path.join(PROJECTS, odd, "冰 刺 & 火.vfx.json"); await ok("effect_files", { action: "folder", folder: odd }); r = await ok("effect_files", { action: "new", effect: "tpl:attack_crescent", name: "冰 刺 & 火", folder: odd }); fs.renameSync(path.join(PROJECTS, odd, /\/([^/]*\.vfx\.json)/.exec(r.text)[1]), ofile); check((await ok("effect_files", { action: "list" })).text.includes(okey), "他自己起的名字，有空格和符号");
  await ok("get_character", { character: "鸣人" }); await ok("set_action_effects", { character: "鸣人", action: "attack", effects: [{ effect: okey, frame: 5 }] });
  await back("有空格的文件夹改名", "library", { action: "edit", asset: `folder:${odd}`, name: "旧 技能 二" }, () => check(rig().anims.attack.fx.some(f => f.effect === "file:旧 技能 二/冰 刺 & 火.vfx.json"), `关键帧跟着（${JSON.stringify(rig().anims.attack.fx.map(f => f.effect))}）`));
  await back("有空格的文件夹挪进另一个", "library", { action: "edit", asset: `folder:${odd}`, folder: "技能/火" }, () => check(rig().anims.attack.fx.some(f => f.effect === `file:技能/火/${odd}/冰 刺 & 火.vfx.json`), "关键帧跟着"));
  await ok("effect_files", { action: "new", name: "abc", folder: odd }); await back("只改大小写", "library", { action: "edit", asset: `file:${odd}/abc.vfx.json`, name: "ABC" }, () => check(fs.readdirSync(path.join(PROJECTS, odd)).includes("ABC.vfx.json"), "名字换了"));
  /** refused in plain words, and not one byte is different */
  const held = async (what, file, n, a) => { const was = all(DATA), vwas = all(PROJECTS), trash = () => (fs.existsSync(path.join(PROJECTS, ".mcp-trash")) ? fs.readdirSync(path.join(PROJECTS, ".mcp-trash")).length : 0), t = trash(), go = await hold(file); let q; try { q = await c.call(n, a); } finally { await go(); } check(q.isError && /占着/.test(q.text) && all(DATA) === was && all(PROJECTS) === vwas && trash() === t, `${what}，文件被占着：说明白，什么都没变（${q.text.slice(0, 80)}）`); };
  await held("特效改名", ofile, "library", { action: "edit", asset: okey, name: "别的" }); await held("特效挪走", ofile, "library", { action: "edit", asset: okey, folder: "" }); await held("特效删除", ofile, "library", { action: "delete", asset: okey });
  await held("文件夹改名", WIN ? ofile : path.join(PROJECTS, odd), "library", { action: "edit", asset: `folder:${odd}`, name: "别的" }); await held("文件夹删除", WIN ? ofile : path.join(PROJECTS, odd), "library", { action: "delete", asset: `folder:${odd}` });
  await held("改名时人物的文件", path.join(DATA, "library", hero, "char", "rig", "rig.json"), "library", { action: "edit", asset: okey, name: "别的" });
  await held("删素材", WIN ? path.join(DATA, "library", chest, "asset.json") : path.join(DATA, "library", chest), "library", { action: "delete", asset: chest });
  await ok("library", { action: "delete", asset: okey }); { const id = fs.readdirSync(path.join(PROJECTS, ".mcp-trash")).sort().at(-1); await held("撤回删除", path.join(PROJECTS, ".mcp-trash", id, path.basename(ofile)), "undo_last", {}); } await ok("undo_last", {}); check(fs.existsSync(ofile), "放开以后能撤回");
  check(/exactly 4 points/.test((await ok("effect_files", { action: "shape_get" })).text), "曲线怎么写，问了就说");
  const curve = { mode: "bezier", points: [[20, 90], [40, 20], [90, 20], [110, 90]], frameStart: 1, frameEnd: 10, widthPeak: 14, evil: "x" };
  await back("存一条曲线", "effect_files", { action: "shape_save", name: "拱门", curves: [curve] }); r = await ok("effect_files", { action: "shape_save", name: "拱门", curves: [curve, { mode: "ellipse", cx: 64, cy: 64, rx: 20, ry: 10 }] }); const sh = /shape_\w+/.exec(r.text)[0], got = JSON.parse((await ok("effect_files", { action: "shape_get", id: sh })).text); check(got.curves.length === 2 && got.curves[0].points.length === 4 && !("evil" in got.curves[0]), "读回来，只有认识的东西"); await back("删一条曲线", "effect_files", { action: "shape_delete", id: "拱门" }); await no("effect_files", { action: "shape_save", name: "x", curves: [{ mode: "bezier", points: [[1, 2]] }] }, /4 个点/, "曲线的点不够");
  check(![vfx.log, px.log].some(t => /Error:|at .*\.mjs/.test(t)), `两个服务都没报错${[vfx.log, px.log].map(t => (t.match(/.*Error.*/) || [""])[0]).join(" ").slice(0, 200)}`);
} catch (err) { console.error(err); fails++; } finally {
  if (c && c.process.exitCode === null) c.process.kill();
  for (const k of kids) { k.removeAllListeners("exit"); if (k.exitCode === null) { k.kill(); await new Promise(r => k.once("exit", r)); } }
  await sleep(300);
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
