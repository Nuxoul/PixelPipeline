// node pixel/test/ai-motion.test.mjs — motions as scripts (/api/motions…) and the AI that writes them, through both servers and all three AI channels of the VFX
// workbench. The AIs are fake (ai-motion-fakes.mjs). The VFX workbench is a copy in a temp folder with a config, a home folder and a PATH of its own: a real
// claude / codex / gemini on this computer is never found, and the test stops if it would be.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { startFakes, SCRIPT } from "./ai-motion-fakes.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const WIN = process.platform === "win32", HERE = path.dirname(fileURLToPath(import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-motion-")), DATA = path.join(TMP, "data"), VFX = path.join(TMP, "vfx", "vfx-studio"), CONFIG = path.join(TMP, "ai.json"), NOTES = path.join(TMP, "cli.txt"), BIN = path.join(TMP, "bin"), HOME = path.join(TMP, "home");
const sleep = ms => new Promise(r => setTimeout(r, ms)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const ports = [];
for (let p = 14503; p <= 14519 && ports.length < 3; p++) if (await free(p)) ports.push(p);
const [PORT, VPORT, APORT] = ports, BASE = `http://127.0.0.1:${PORT}`, VURL = `http://127.0.0.1:${VPORT}`, AI = `http://127.0.0.1:${APORT}`;

const kids = new Set();
const start = (file, env) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [file], { env, stdio: ["ignore", "pipe", "pipe"] });
  kids.add(c); c.text = "";
  const on = d => { c.text += d; if (c.text.includes("http://")) resolve(c); };
  c.stdout.on("data", on); c.stderr.on("data", on);
  c.on("exit", code => { kids.delete(c); reject(new Error(`${path.basename(file)} 没启动（${code}）：${c.text}`)); });
});
const stop = c => new Promise(ok => { if (c.exitCode !== null) return ok(); c.once("exit", ok); c.kill(); });
async function call(method, p, body, { base = BASE, headers = {}, signal } = {}) {
  const r = await fetch(base + p, { method, signal, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch { /* */ }
  return { status: r.status, body: j, text };
}
const chinese = r => r.body?.ok === false && /[一-鿿]/.test(r.body.error || "");
const url = im => "data:image/png;base64," + encodePng(im.w, im.h, im.rgba).toString("base64");
const config = c => fs.writeFileSync(CONFIG, JSON.stringify(c));
const KEY_O = "sk-openai-secret-123456", KEY_A = "zzz-anthropic-secret-777", secret = t => [KEY_O, KEY_A, "sk-ant-cli-secret-999"].some(k => t.includes(k));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

// a PATH with nothing on it but the fake claude and what finds it
const SYSTEM = WIN ? [path.join(process.env.SystemRoot || "C:\\Windows", "System32")] : ["/usr/bin", "/bin"], bare = [BIN, ...SYSTEM].join(path.delimiter);
const base = WIN ? { SystemRoot: process.env.SystemRoot, TEMP: TMP, TMP, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT } : { TMPDIR: TMP, LANG: "C.UTF-8" };
const VENV = { ...base, PATH: bare, HOME, USERPROFILE: HOME, APPDATA: HOME, LOCALAPPDATA: HOME, PORT: String(VPORT), VFX_AI_CONFIG: CONFIG, PP_MOTION_AI_MS: "2500" };

let ais;
const seen = [];
try {
  for (const d of [DATA, BIN, HOME]) fs.mkdirSync(d, { recursive: true });
  const from = path.join(HERE, "..", "..", "vfx"), skip = path.join("vfx-studio", "projects");
  fs.cpSync(from, path.join(TMP, "vfx"), { recursive: true, filter: f => !path.relative(from, f).startsWith(skip) });
  const fake = path.join(HERE, "ai-motion-fakes.mjs");
  if (WIN) fs.writeFileSync(path.join(BIN, "claude.cmd"), `@"${process.execPath}" "${fake}" cli "${NOTES}" %*\r\n`);
  else fs.writeFileSync(path.join(BIN, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${fake}" cli "${NOTES}" "$@"\n`, { mode: 0o755 });
  for (const cli of ["claude", "codex", "gemini"]) {
    let found = [];
    try { found = execFileSync(WIN ? "where" : "which", WIN ? [cli] : ["-a", cli], { env: VENV, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/).filter(Boolean); } catch { /* not there: good */ }
    if (found.some(f => !path.resolve(f).startsWith(path.resolve(BIN)))) throw new Error(`测试会找到真的 ${cli}（${found.join("、")}），停掉，不花钱`);
  }
  ais = await startFakes(APORT, { seen, key: KEY_O });
  config({});
  fs.renameSync(path.join(BIN, WIN ? "claude.cmd" : "claude"), path.join(TMP, "claude-away"));
  let vfx = await start(path.join(VFX, "server.mjs"), VENV);
  const px = await start(path.join(HERE, "..", "server.mjs"), { ...process.env, PP_DATA_DIR: DATA, PORT: String(PORT), PP_VFX_URL: `${VURL}/app/` });

  const person = (await call("POST", "/api/assets", { name: "小人", kind: "character", png: url(side.f) })).body.asset.id;
  await call("PUT", `/api/character/${person}/work`, { directions: { right: { png: url(side.f) } }, cells: {} });
  const make = (text, more = {}, opts = {}) => call("POST", "/api/motions/ai", { rigId: person, action: "attack", kind: "attack", text, ...more }, opts);

  // ─── not set up ───
  let r = await call("GET", "/api/motions/ai");
  check(r.body.ok && r.body.ready === false && /AI 通道配置/.test(r.body.why) && r.body.configUrl === `${VURL}/app/?pp-ai=1`, `没配 AI：${r.body.why}`);
  r = await make("#good");
  check(r.status === 400 && r.body.setup && r.body.configUrl && chinese(r), "没配就做：说清楚，给去配的网址");
  config({ provider: "cli", cliTool: "codex" });
  r = await call("GET", "/api/motions/ai");
  check(r.body.ready === false && /codex/.test(r.body.why), `选的本机 AI 不在：${r.body.why}`);
  fs.renameSync(path.join(TMP, "claude-away"), path.join(BIN, WIN ? "claude.cmd" : "claude"));
  config({ provider: "openai", baseUrl: `${AI}/v1`, apiKey: KEY_O, model: "mock-1" });
  r = await make("#good");
  check(r.status === 400 && /骨骼/.test(r.body.error) && !seen.length, `还没有骨骼：${r.body.error}，没去问 AI`);
  await call("POST", `/api/rig/${person}/slice`, {});

  // ─── the three channels ───
  const CLI = () => (fs.existsSync(NOTES) ? fs.readFileSync(NOTES, "utf8").trim().split("\n").map(l => JSON.parse(l)) : []);
  const channels = [
    ["OpenAI 兼容", { provider: "openai", baseUrl: `${AI}/v1`, apiKey: KEY_O, model: "mock-1" }, "OpenAI 兼容接口 · mock-1"],
    ["Anthropic 兼容", { provider: "anthropic", anthropicBaseUrl: AI, anthropicApiKey: KEY_A, anthropicModel: "mock-2" }, "Anthropic 兼容接口 · mock-2"],
    ["本机 CLI", { provider: "cli", cliTool: "claude", cliModel: "sonnet" }, "本机 CLI · claude sonnet"]
  ];
  let plain = null;
  for (const [name, cfg, label] of channels) {
    config(cfg); seen.length = 0; fs.rmSync(NOTES, { force: true });
    const cli = cfg.provider === "cli", asked = () => (cli ? CLI().length : seen.length), last = () => (cli ? CLI().at(-1).text : JSON.stringify([seen.at(-1).system, seen.at(-1).messages]));
    r = await call("GET", "/api/motions/ai");
    check(r.body.ready && r.body.label === label && !secret(r.text), `${name}：配好了，写着「${r.body.label}」，没有密钥`);
    r = await make("往后空翻再一脚踢出去 #good");
    plain ??= r.body.motion;
    check(r.status === 200 && r.body.motion?.keys.length >= 4 && r.body.motion.name === SCRIPT.name && r.body.motion.body === "human" && r.body.model === label && r.body.rounds >= 1, `${name}：做出来了，${r.body.motion?.frames} 帧（问了 ${r.body.rounds} 次${r.body.problems?.length ? `，还有：${r.body.problems.join("；")}` : ""}）`);
    check(last().includes("往后空翻再一脚踢出去") && last().includes("pixels high") && last().includes("motion/1"), `${name}：AI 拿到了他的话、这个人物的比例、格式说明`);
    for (const [tag, what] of [["#fence", "写在代码框里"], ["#talk", "前后有话、有注释、多了逗号"]]) { r = await make(tag); check(r.status === 200 && same(r.body.motion, plain), `${name}：${what}，读出来一样`); }
    let n = asked();
    r = await make("#broken");
    check(r.status === 200 && same(r.body.motion, plain) && r.body.rounds >= 2 && asked() - n >= 2 && asked() - n <= 3, `${name}：JSON 写坏了，把毛病发回去，改好了（问了 ${asked() - n} 次）`);
    n = asked();
    r = await make("#always");
    check(r.status === 422 && chinese(r) && asked() - n === 3 && last().includes("JSON 写坏了"), `${name}：一直写坏，问三次就停（${r.body.error}）`);
    n = asked();
    r = await make("#fix");
    check(r.status === 200 && same(r.body.motion, plain) && !r.body.problems.length && asked() - n === 2 && /肘/.test(last()), `${name}：肘弯反了，说给 AI 听，它改好了（问了 ${asked() - n} 次）`);
    n = asked();
    r = await make("#odd");
    check(r.status === 200 && r.body.rounds === 3 && asked() - n === 3 && r.body.problems.length === 1 && !/arm|near|\d/.test(r.body.problems[0]), `${name}：一直改不好，问三次就停，给能用的，话说得他看得懂（${r.body.problems?.[0]}）`);
    n = asked();
    r = await make("#no");
    check(r.status === 422 && /不能帮你/.test(r.body.said || "") && asked() - n === 2, `${name}：AI 不肯做，只再问一次，把它的话给他看（${r.body.said}）`);
    r = await make("#long");
    check(r.status === 502 && /太多/.test(r.body.error), `${name}：写个没完，停掉（${r.body.error}）`);
    r = await make("#key");
    check(r.status === 502 && chinese(r) && !secret(r.text), `${name}：密钥不对，报错里没有密钥（${r.body.error.slice(0, 60)}）`);
    const t0 = Date.now();
    r = await make("#slow");
    check(r.status === 504 && chinese(r) && Date.now() - t0 < 9000, `${name}：太久没答完，停掉（${((Date.now() - t0) / 1000).toFixed(1)} 秒，${r.body.error}）`);
    await sleep(300);
    check(cli ? !alive(CLI().at(-1).pid) : seen.at(-1).closed, `${name}：超时以后 AI 那边也停了`);
    // cancelled, and meanwhile one at a time
    const c = new AbortController(), p = make("#slow", {}, { signal: c.signal }).catch(e => e.name);
    n = asked();
    for (let i = 0; i < 40 && asked() === n; i++) await sleep(50);
    const now = (await call("GET", `/api/motions/ai?rigId=${person}`)).body.busy, two = await make("#good");
    check(now?.round === 1 && /AI/.test(now.text) && two.status === 409 && two.body.busy, `${name}：正在做的时候看得到（${now?.text}），同一个人物不能再来一个`);
    c.abort();
    const ended = await p;
    await sleep(500);
    check(ended === "AbortError" && (cli ? !alive(CLI().at(-1).pid) : seen.at(-1).closed) && !(await call("GET", `/api/motions/ai?rigId=${person}`)).body.busy, `${name}：取消以后 AI 停了，马上能再做`);
    check((await make("#good")).status === 200, `${name}：取消以后再做一个，好的`);
    if (cli) { const a = CLI()[0].args; check(a.includes("-p") && a[a.indexOf("--tools") + 1]?.replace(/"/g, "") === "" && a.includes("--strict-mcp-config"), "本机 CLI：什么工具都不给它"); }
    else check(seen.every(s => s.auth.includes(cfg.apiKey || cfg.anthropicApiKey)) && !JSON.stringify(seen.map(s => [s.system, s.messages])).includes(cfg.apiKey || cfg.anthropicApiKey), `${name}：密钥只在请求头里`);
  }

  // ─── "踢高一点", nothing that isn't data, who may ask ───
  config(channels[0][1]);
  r = await make("踢高一点 #good", { from: plain, before: ["往后空翻再一脚踢出去"] });
  const m = JSON.stringify(seen.at(-1).messages);
  check(r.status === 200 && m.includes("踢高一点") && m.includes("往后空翻再一脚踢出去") && m.includes("THE PRESENT SCRIPT") && m.includes("flip_kick"), "接着说「踢高一点」：现在的脚本和前面的话都带上");
  r = await make("x", { from: { keys: "坏的" } });
  check(r.status === 400 && chinese(r), `要改的那个是坏的：${r.body.error}`);
  r = await make("#evil");
  check(r.status === 200 && !("run" in r.body.motion) && !Object.hasOwn(r.body.motion, "__proto__") && !Object.hasOwn(r.body.motion, "constructor") && {}.polluted === undefined, "AI 多写的东西都不要，只留认识的");
  let n = seen.length;
  const evil = { Origin: "http://evil.example" }, mine = { Origin: BASE };
  for (const [b, p] of [[BASE, "/api/motions/ai"], [VURL, "/api/pp/ai/motion"]]) {
    const body = { rigId: person, text: "#good" }, a = await call("POST", p, body, { base: b, headers: evil }), t = await call("POST", p, JSON.stringify(body), { base: b, headers: { "Content-Type": "text/plain" } }), h = await call("POST", p, body, { base: b, headers: { Origin: "null" } });
    check(a.status === 403 && t.status === 415 && h.status === 403 && chinese(a), `${p}：别的网页、表单都用不了`);
  }
  check((await call("GET", "/api/pp/ai/motion", undefined, { base: VURL, headers: evil })).status === 403 && seen.length === n, "也看不到用的是哪个 AI，没花一次钱");
  check((await make("#good", {}, { headers: mine })).status === 200, "自己的页面可以");
  check((await make("", {})).status === 400 && (await make("#good", { rigId: "../x" })).status === 404 && (await make("#good", { rigId: "a20200101_00000000" })).status === 404, "没写话、没有这个人物：说清楚");
  check((await call("POST", "/api/pp/ai/motion", JSON.stringify({ text: "a".repeat(600000) }), { base: VURL }).catch(() => ({ status: 413 }))).status === 413, "太大的请求不收");

  // ─── the library ───
  r = await call("POST", "/api/motions", { motion: plain });
  const key = r.body.key, again = await call("POST", "/api/motions", { motion: plain }), other = await call("POST", "/api/motions", { motion: { ...plain, fps: plain.fps + 3 } });
  check(key === "mine:flip_kick" && again.body.key === key && other.body.key === "mine:flip_kick_2" && other.body.motion.name === "空翻踢 2", `存成我的动作：${key}；再存一次还是它；同名的另起一个（${other.body.motion?.name}）`);
  r = await call("GET", "/api/motions?body=human&full=1");
  const item = r.body.items.find(i => i.key === key);
  check(item && same(item.motion, (await call("GET", `/api/motions/${encodeURIComponent(key)}`)).body.motion) && item.at && item.frames === 14 && r.body.items.filter(i => i.key.startsWith("mine:")).length === 2, "列表里有，整份脚本也有");
  check(!(await call("GET", "/api/motions?body=beast")).body.items.some(i => i.key === key), "四条腿的看不到人的动作");
  for (const k of ["mine:../../services", "mine:..%2Fx", "preset:../x", "evil", "mine:", "mine:A"]) { const g = await call("GET", `/api/motions/${encodeURIComponent(k)}`), d = await call("DELETE", `/api/motions/${encodeURIComponent(k)}`); if (g.status !== 400 || d.status !== 400) check(false, `名字 ${k} 应该不让（${g.status}/${d.status}）`); }
  check((await call("DELETE", "/api/motions/preset%3Arun")).status === 403 && (await call("POST", "/api/motions", { motion: { body: "human", keys: 5 } })).status === 422 && (await call("POST", "/api/motions", { motion: { body: "??", keys: [] } })).status === 400, "自带的不能删，坏的不收");
  fs.writeFileSync(path.join(DATA, "motions", "kaputt.json"), "{ nope");
  check((await call("GET", "/api/motions?body=human")).body.items.length === r.body.items.length, "坏掉的文件不挡住别的");

  // ─── in a character's action ───
  const api = `/api/rig/${person}`, cell = async () => { await call("POST", `${api}/bake`, {}); return (await call("GET", `/api/character/${person}/work`)).body.work.cells["attack|right"]; }, one = [{ x: 0, y: 0, rot: {} }];
  const put = (a, more = {}) => call("PUT", api, { anims: { attack: { template: key, fps: 12, loop: false, frames: one, own: false, v: 1, ...a }, ...more } });
  r = await put({});
  check(r.body.rig.anims.attack.template === key && (await cell()).count === 14, "动作用这份脚本：没改过帧的，烘的时候按脚本算（14 帧）");
  await put({ own: true });
  check((await cell()).count === 1, "自己改过帧的：用他的帧");
  await put({ frames: [] });
  check((await cell()).count === 14, "没有存帧：按脚本算");
  await put({});
  check((await call("DELETE", `/api/motions/${encodeURIComponent(key)}`)).status === 200 && (await cell()).count === 1 && (await call("GET", api)).body.rig.anims.attack.template === key && (await put({})).status === 200, "脚本删了：骨骼照样能开、能存、能烘，用存下来的帧");
  r = await put({ template: "mine:../../x" });
  check(r.body.rig.anims.attack.template === null, "乱写的名字不要");
  await put({ fx: [{ effect: "tpl:attack_crescent", frame: 0, at: "hand" }] });
  r = await call("POST", `${api}/slice`, { body: "beast" });
  check(r.status === 200 && !String(r.body.rig.anims.attack?.template).startsWith("mine:"), "换成别的体型：人的脚本不跟过去");

  // ─── the VFX workbench is off ───
  await stop(vfx);
  r = await call("GET", "/api/motions/ai");
  check(r.status === 200 && r.body.ready === false && r.body.off && /没开/.test(r.body.why), `特效工作台没开：${r.body.why}`);
  r = await make("#good");
  check(r.status === 503 && r.body.off && chinese(r) && !(await call("GET", `/api/motions/ai?rigId=${person}`)).body.busy, "没开的时候做：说清楚，不卡住");
  check((await call("GET", "/api/motions?body=human")).status === 200, "动作库照样能用");
  // … and dies in the middle
  vfx = await start(path.join(VFX, "server.mjs"), VENV);
  const dying = make("#slow");
  await sleep(700); await stop(vfx);
  r = await dying;
  check([502, 503].includes(r.status) && chinese(r), `做到一半特效工作台关了：${r.body.error}`);
  check(!/Error|错/.test(px.text.replace(/动作 .* 读不出来.*/g, "").replace(/http:\S+/g, "")), `服务的窗口里没有报错`);
} catch (err) { console.error(err); fails++; } finally {
  for (const c of [...kids]) { c.removeAllListeners("exit"); await stop(c); }
  ais?.closeAllConnections(); ais?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
