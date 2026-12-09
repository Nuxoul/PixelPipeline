// node pixel/test/fx-lists.test.mjs — the lists of the effects page on the server: what is deleted (effects, folders, shapes, palettes, AI assets, reference cards) is in one bin and comes back;
// names and copies of AI assets; a reference card as a part of an effect (all the built-in ones, drawn by the guarded process). A copy in a temp folder, no AI.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."), WIN = process.platform === "win32", TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-lists-")), STUDIO = path.join(TMP, "vfx", "vfx-studio"), P = path.join(STUDIO, "projects"), SRC = path.join(REPO, "vfx", "vfx-studio");
fs.cpSync(SRC, STUDIO, { recursive: true, filter: f => ![path.join(SRC, "projects"), path.join(SRC, "ui")].includes(path.resolve(f)) });
fs.mkdirSync(path.join(P, ".generated", "body"), { recursive: true });
const SOURCE = `export default { id: "ai_x", type: "body", name: "圆", durationSec: 0.5, draw(surf) { surf.disk(64, 64, 20, 5, 1, 0); return { headX: 64, headY: 64 }; } };`;
fs.writeFileSync(path.join(P, ".generated", "body", "ai_x.js"), SOURCE); fs.writeFileSync(path.join(P, ".generated", "manifest.json"), JSON.stringify({ assets: [{ kind: "body", id: "ai_x", name: "圆" }] }));

const free = p => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(p, "127.0.0.1", () => s.close(() => ok(true))); });
let port = 15150; while (!(await free(port))) port++;
const sys = process.env.SystemRoot || "C:\\Windows", kid = spawn(process.execPath, [path.join(STUDIO, "server.mjs")], { env: { ...(WIN ? { SystemRoot: sys, TEMP: TMP, TMP } : {}), PATH: WIN ? path.join(sys, "System32") : "/usr/bin:/bin", HOME: TMP, USERPROFILE: TMP, APPDATA: TMP, LOCALAPPDATA: TMP, VFX_AI_CONFIG: path.join(TMP, "ai.json"), PORT: String(port) }, stdio: ["ignore", "pipe", "inherit"] });
const json = async (method, p, body) => (await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) })).json();
const L = (name, body) => json(body ? "POST" : "GET", `/api/pp/lists/${name}`, body), bin = async () => (await L("bin")).items, tpl = JSON.parse(fs.readFileSync(path.join(SRC, "sdk", "templates", "impact_hit_burst.vfx.json"), "utf8")), curve = { id: "c1", mode: "polyline", points: [[10, 10], [90, 90]], frameStart: 1, frameEnd: 9 };
const limit = setTimeout(() => { console.log("FAIL too long"); kid.kill(); process.exit(1); }, 240000);

try {
  await new Promise((ok, no) => { kid.stdout.on("data", d => String(d).includes("http://") && ok()); kid.on("exit", c => no(new Error(`server: ${c}`))); });
  // ─── everything that is deleted is in one bin, and comes back ───
  await json("PUT", "/api/fs/file?new=1&path=" + encodeURIComponent("火/球.vfx.json"), { ...tpl, name: "球" });
  for (const n of ["甲", "乙", "丙"]) await json("POST", "/api/shapes", { shape: { id: `s_${n}`, name: n, curves: [curve] } });
  const pals = ["红", "绿", "蓝"].map((name, i) => ({ id: `cpal_${i}`, type: "palette", custom: true, name, colors: Array(7).fill("#112233") }));
  await json("PUT", "/api/catalog", { hidden: ["body:hit_burst"], customPalettes: pals });
  await json("POST", "/api/cards", { id: "mine", name: "我的卡", triggers: ["我的"], designCot: "# x", sourceFiles: { "reference.js": "export const c = { durationSec: 1, draw(s) { s.disk(64, 64, 30, 5, 1, 0); } };" } });
  check(/disk/.test(Object.values((await json("GET", "/api/cards/detail?id=mine")).card.srcFiles)[0] || ""), "a card that the page saves keeps its code");
  const del = [await json("DELETE", "/api/fs/entry?path=" + encodeURIComponent("火")), await json("DELETE", "/api/shapes?id=" + encodeURIComponent("s_乙")), await json("PUT", "/api/catalog", { customPalettes: [pals[0], pals[2]] }), await json("DELETE", "/api/generated/entry?kind=body&id=ai_x"), await json("DELETE", "/api/cards?id=mine")];
  let b = await bin();
  check(del.every(d => d.ok) && b.map(i => i.type).sort().join() === "asset,card,folder,palette,shape" && b.map(i => i.name).sort().join() === ["乙", "圆", "我的卡", "火", "绿"].sort().join(), `five things of five kinds are in it: ${b.map(i => `${i.type} ${i.name}`).join(", ")}`);
  check(!fs.existsSync(path.join(P, ".generated", "body", "ai_x.js")) && (await json("GET", "/api/generated/manifest")).assets.length === 0, "the AI asset is out of the list");
  for (const i of b) { const r = await L("restore", { key: i.key }); if (!r.ok) check(false, `${i.type}: ${r.error}`); }
  const shapes = (await json("GET", "/api/shapes")).shapes.map(s => s.name).join(), cat = (await json("GET", "/api/catalog")).catalog;
  check(shapes === "丙,乙,甲" && cat.customPalettes.map(p => p.name).join() === "红,绿,蓝" && cat.hidden.length === 1, "shapes and palettes are back in their places");
  check(fs.existsSync(path.join(P, "火", "球.vfx.json")) && fs.readFileSync(path.join(P, ".generated", "body", "ai_x.js"), "utf8") === SOURCE && (await json("GET", "/api/cards")).cards.some(c => c.id === "mine") && !(await bin()).length, "folder, AI asset and card are back, the bin is empty");
  check((await L("restore", { key: b[0].key })).ok === false && (await L("restore", { key: "list:../../x" })).ok === false && (await L("restore", {})).ok === false, "twice, or a name that isn't one: refused");
  // ─── a name that is taken meanwhile ───
  await json("DELETE", "/api/shapes?id=" + encodeURIComponent("s_甲")); await json("POST", "/api/shapes", { shape: { id: "s_甲", name: "新的甲", curves: [curve] } }); const r0 = await L("restore", { key: (await bin())[0].key }), now = (await json("GET", "/api/shapes")).shapes;
  check(r0.ok && now.length === 4 && new Set(now.map(s => s.id)).size === 4 && now.some(s => s.name === "新的甲"), "restoring doesn't replace a newer one");
  // ─── AI assets: name, copy ───
  let r = await L("asset-name", { kind: "body", id: "ai_x", name: " 大 圆\n" }); const name = async id => (await json("GET", "/api/pp/ai-assets")).items.find(i => i.id === id)?.meta?.name;
  check(r.name === "大 圆" && (await name("ai_x")) === "大 圆", "an AI asset gets another name, its code stays"); r = await L("asset-copy", { kind: "body", id: "ai_x" }); const r2 = await L("asset-copy", { kind: "body", id: r.id });
  check((await name(r.id)) === "大 圆 副本" && r2.name === "大 圆 副本 2" && r2.id !== r.id, `copies: ${r.name}, ${r2.name}`); check(!(await L("asset-name", { kind: "..", id: "x", name: "y" })).ok && !(await L("asset-copy", { kind: "body", id: "hit_burst" })).ok, "only his own");
  // ─── emptying ───
  await json("DELETE", "/api/shapes?id=" + encodeURIComponent("s_丙")); await json("DELETE", "/api/cards?id=mine"); b = await bin(); r = await L("empty", { keys: [...b.map(i => i.key), "list:../x", "card:../../x"] }); check(r.gone.length === 2 && !(await bin()).length && fs.existsSync(path.join(P, "火", "球.vfx.json")), "emptied, nothing else is touched");
  // ─── a card as a part of an effect ───
  const cards = (await json("GET", "/api/cards")).cards.filter(c => c.builtin), not = [], ids = new Set();
  const lit = async id => { const q = await fetch(`http://127.0.0.1:${port}/api/pp/ai-draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "clip", project: { id: "t", stage: { width: 128, height: 128 }, clip: { frameCount: 20, fps: 24 }, layers: [{ id: "l", kind: "body", bodyId: id, assetId: id, paletteId: "azure", traits: [], seed: 1 }] } }) }), all = new Uint8Array(await q.arrayBuffer()); if (q.status !== 200) return new TextDecoder().decode(all).slice(0, 120); const n = new DataView(all.buffer).getUint32(0, true); let k = 0; for (let i = 4 + n + 3; i < all.length; i += 4) if (all[i]) k++; return k; };
  for (const c of cards) { const u = await L("card-use", { id: c.id }); if (!u.ok) { not.push(`${c.id}: ${u.error}`); continue; } ids.add(u.id); const n = await lit(u.id); if (!(n > 200)) not.push(`${c.id}: ${n}`); }
  check(cards.length === 60 && !not.length && ids.size === 60, `all ${cards.length} built-in cards can be put into an effect and are drawn ${not.slice(0, 6).join(" | ")}`);
  const again = await L("card-use", { id: cards[0].id }); check(ids.has(again.id) && (await json("GET", "/api/generated/manifest")).assets.filter(a => a.id === again.id).length === 1, "a second time: the same one");
  await json("POST", "/api/cards", { id: "plain", name: "只有字", triggers: ["字"], designCot: "# 没有代码" }); r = await L("card-use", { id: "plain" }); check(!r.ok && /没有能画的代码/.test(r.error), `a card without code says so: ${r.error}`);
} catch (err) { fails++; console.log("FAIL", err.stack); } finally { clearTimeout(limit); kid.kill(); setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* Windows */ } console.log(fails ? `\n${fails} 个不对` : "\n全部通过"); process.exit(fails ? 1 : 0); }, 400); }
