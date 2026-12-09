// node pixel/test/own-page.test.mjs — who may ask the two workbenches: their own pages and programs on this computer, nobody else's page. Every /api/ address that is
// written in the servers' files is tried with a foreign Origin, "null", a foreign Host and as a picture on a foreign page. And: nothing hidden is handed out, AI-written
// code can be read but not run, the page has its policy. Both run as copies in a temp folder, without any AI, image service or key.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, "..", ".."), WIN = process.platform === "win32", TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-own-")), HOME = path.join(TMP, "home"), STUDIO = path.join(TMP, "vfx", "vfx-studio");
check(fs.readFileSync(path.join(REPO, "pixel", "lib", "own-page.mjs")).equals(fs.readFileSync(path.join(REPO, "vfx", "vfx-studio", "pp-own-page.mjs"))), "both workbenches have the same rule (the two files are equal)");

for (const d of ["lib", "shared", "presets", "web", "server.mjs"]) fs.cpSync(path.join(REPO, "pixel", d), path.join(TMP, "pixel", d), { recursive: true, filter: f => !f.endsWith("seer-weights.js") });
fs.cpSync(path.join(REPO, "vfx"), path.join(TMP, "vfx"), { recursive: true, filter: f => path.resolve(f) !== path.join(REPO, "vfx", "vfx-studio", "projects") });
fs.mkdirSync(path.join(STUDIO, "projects", ".generated", "body"), { recursive: true }); fs.mkdirSync(HOME);
const SOURCE = `export default { id: "ai_x", type: "body", name: "x", durationSec: 0.4, draw(surf) { surf.disk(64, 64, 9, 5, 1, 0); return { headX: 64, headY: 64 }; } };`;
fs.writeFileSync(path.join(STUDIO, "projects", ".generated", "body", "ai_x.js"), SOURCE);
fs.writeFileSync(path.join(STUDIO, "projects", ".generated", "manifest.json"), JSON.stringify({ assets: [{ kind: "body", id: "ai_x", name: "x" }] }));
fs.writeFileSync(path.join(STUDIO, "projects", ".ai-config.json"), '{"apiKey":"made-up-key"}');

const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); }), ports = [];
for (let p = 14504; p <= 14519 && ports.length < 2; p++) if (await free(p)) ports.push(p);
const [PIXEL, VFX] = ports, kids = [], outs = [];
const start = (file, port) => new Promise((resolve, reject) => {
  const sys = process.env.SystemRoot || "C:\\Windows", c = spawn(process.execPath, [path.join(TMP, file)], { env: { ...(WIN ? { SystemRoot: sys, TEMP: TMP, TMP } : {}), PATH: WIN ? path.join(sys, "System32") : "/usr/bin:/bin", HOME, USERPROFILE: HOME, APPDATA: HOME, LOCALAPPDATA: HOME, VFX_AI_CONFIG: path.join(TMP, "ai.json"), PP_DATA_DIR: path.join(TMP, "data"), PP_VFX_URL: `http://127.0.0.1:${VFX}/app/`, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  kids.push(c); c.text = "";
  for (const s of [c.stdout, c.stderr]) s.on("data", d => { c.text += d; if (c.text.includes("http://")) resolve(c); });
  c.on("exit", code => reject(new Error(`${file}: ${code} ${c.text}`)));
});
/** raw, so that Host and Origin are what the test says */
const ask = (port, method, p, headers = {}, body = null) => new Promise((ok, bad) => { const q = http.request({ host: "127.0.0.1", port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...(body === null ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }), ...headers } }, r => { let t = ""; r.on("data", d => { t += d; }).on("end", () => ok({ status: r.statusCode, headers: r.headers, text: t })); }); q.on("error", bad); q.setTimeout(20000, () => q.destroy(new Error("too long"))); q.end(body ?? undefined); });

try {
  await start("vfx/vfx-studio/server.mjs", VFX); await start("pixel/server.mjs", PIXEL);
  const files = d => fs.readdirSync(d, { recursive: true }).filter(f => /\.mjs$/.test(f)).map(f => path.join(d, f)), routesIn = list => [...new Set(list.flatMap(f => [...fs.readFileSync(f, "utf8").matchAll(/["'`/](\/?api\\?\/[A-Za-z0-9_\-/\\]+)/g)].map(m => `/${m[1].replaceAll("\\", "").replace(/^\/+/, "").replace(/\/+$/, "")}`)))];
  for (const [name, port, list, paid] of [["pixel workbench", PIXEL, [path.join(TMP, "pixel", "server.mjs"), ...files(path.join(TMP, "pixel", "lib"))], ["/api/generate", "/api/rig/x/sheet"]], ["VFX workbench", VFX, [path.join(STUDIO, "server.mjs"), path.join(STUDIO, "pp-routes.mjs"), path.join(STUDIO, "pp-lists.mjs"), ...files(path.join(STUDIO, "ai"))], ["/api/generate", "/api/ai/config"]]]) {
    const routes = [...new Set([...paid, ...routesIn(list), "/", "/app/", "/projects/x.vfx.json", "/data/library/x.png"])], me = `127.0.0.1:${port}`;
    const tries = { "a foreign Origin": { Origin: "https://evil.example" }, 'Origin "null"': { Origin: "null" }, "the same port under another name": { Origin: `http://evil.example:${port}` }, "a foreign Host": { Host: `evil.example:${port}` }, "a foreign Host and Origin that fit": { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` }, "a Host that looks like ours": { Host: `127.0.0.1.evil.example:${port}` }, "another port of this computer": { Origin: `http://127.0.0.1:${port + 1000}` }, "https": { Origin: `https://${me}` } };
    for (const [what, h] of Object.entries(tries)) {
      const through = [];
      for (const p of routes) for (const m of ["GET", "POST", "PUT", "DELETE"]) { const r = await ask(port, m, p, h, m === "GET" ? null : "{}"); if (r.status !== 403 || r.headers["access-control-allow-origin"]) through.push(`${m} ${p} ${r.status}`); }
      check(!through.length, `${name}, ${what}: ${routes.length} addresses, 4 methods, all refused ${through.slice(0, 5).join(", ")}`);
    }
    const pic = []; for (const p of routes.filter(q => q.startsWith("/api/"))) { const r = await ask(port, "GET", p, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" }); if (r.status !== 403) pic.push(p); }
    check(!pic.length, `${name}, as a picture on a foreign page (no Origin there): refused ${pic.slice(0, 5).join(", ")}`);
    check((await ask(port, "GET", "/api/generate", { "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" })).status === 403, `${name}, as a picture on a page of another port here: refused`);
    const start = port === PIXEL ? "/" : "/app/";
    check((await ask(port, "GET", start, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" })).status === 200 && (await ask(port, "GET", start, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe" })).status === 403, `${name}: a link to the workbench opens it, a frame around it doesn't`);
    const info = port === PIXEL ? "/api/info" : "/api/pp/info";
    for (const [what, h] of Object.entries({ "a program (no Origin)": {}, "its own page": { Origin: `http://${me}`, "Sec-Fetch-Site": "same-origin" }, "its own page as localhost": { Host: `localhost:${port}`, Origin: `http://localhost:${port}` } })) check((await ask(port, "GET", info, h)).status === 200, `${name}, ${what}: let in`);
    const own = await ask(port, "POST", "/api/generate", { Origin: `http://${me}` }, "{}");
    check(own.status !== 403, `${name}: its own page gets through to AI generation (${own.status}, nothing is set up here: ${own.text.slice(0, 60).replace(/\n/g, " ")})`);
    check((await ask(port, "GET", "/%E0%A4%A")).status === 400 && (await ask(port, "GET", info)).status === 200, `${name}: an address that can't be read doesn't end it`);
  }

  // what legitimately goes from one to the other
  const vfx = `http://127.0.0.1:${VFX}`, st = await ask(PIXEL, "GET", "/api/fx/stage?id=none&act=idle", { Origin: vfx, "Sec-Fetch-Site": "same-site" });
  check(st.status === 404 && st.headers["access-control-allow-origin"] === vfx, "the VFX page may read the stage picture of the pixel workbench (404: there is no such character)");
  check((await ask(PIXEL, "GET", "/api/fx/stage?id=none", { Host: `localhost:${PIXEL}`, Origin: vfx, "Sec-Fetch-Site": "cross-site" })).status === 404, "… also when one is open as localhost and the other as 127.0.0.1");
  check((await ask(PIXEL, "GET", "/api/info", { Origin: vfx })).status === 403 && (await ask(PIXEL, "POST", "/api/fx/stage", { Origin: vfx }, "{}")).status === 403, "… that one thing, nothing else");
  const fx = await ask(PIXEL, "GET", "/api/fx/effects"), direct = await ask(VFX, "GET", "/api/pp/effects"), count = r => JSON.parse(r.text).items?.length;
  check(direct.status === 200 && fx.status === 200 && count(fx) > 0 && count(fx) === count(direct), `server to server works (${count(direct)} effects asked directly, ${count(fx)} through the pixel workbench)`);

  // files and code
  for (const p of ["/projects/.ai-config.json", "/projects/.generated/body/ai_x.js", "/projects/.generated/manifest.json", "/projects/.catalog.json", "/app/../projects/.ai-config.json", "/projects/%2eai-config.json", "/projects//.ai-config.json", "/projects/x/..%5c.ai-config.json", "/projects/AI-CON~1.JSO", "/projects/GENERA~1/manifest.json", "/projects/.ai-config.json::$DATA"]) { const r = await ask(VFX, "GET", p); check(r.status === 404 && !r.text.includes("made-up-key"), `hidden, not handed out: ${p}`); }
  const mod = await ask(VFX, "GET", "/api/generated/module?kind=body&id=ai_x");
  check(mod.status === 200 && mod.text === SOURCE && /^text\/plain/.test(mod.headers["content-type"]) && mod.headers["x-content-type-options"] === "nosniff", "AI-written code: can be read, no browser runs it (text/plain, nosniff)");
  const csp = (await ask(VFX, "GET", "/app/")).headers["content-security-policy"] || "", scripts = /script-src ([^;]*)/.exec(csp)?.[1] || "";
  check(scripts && !/unsafe|data:|blob:|\*|'self'/.test(scripts) && scripts.split(" ").every(s => /\/(app|sdk|pp-shared)\/$/.test(s)), `the page's policy: scripts only from ${scripts}`);
  const html = fs.readFileSync(path.join(STUDIO, "ui-dist", "index.html"), "utf8");
  check(!/<script(?![^>]*\bsrc=)/.test(html) && !/\son[a-z]+="/.test(html), "the page itself has no script in its HTML");
  const js = fs.readdirSync(path.join(STUDIO, "ui-dist", "assets")).filter(f => f.endsWith(".js")), text = js.map(f => fs.readFileSync(path.join(STUDIO, "ui-dist", "assets", f), "utf8")).join("\n"), got = [];
  for (const f of [...js.map(x => `/app/assets/${x}`), ...[...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map(m => `/app/${m[1]}`)]) { const r = await ask(VFX, "GET", f); got.push(r.status === 200 && r.headers["x-content-type-options"] === "nosniff"); }
  check(got.length > 2 && got.every(Boolean), `the built page and its ${js.length} scripts are handed out`);
  check(!/new Function\(|\beval\(|generated\/module/.test(text) && !/\bimport\((?!["'`](?:\.\/|\/pp-shared\/(?:life|fx-play)\.js["'`]\)))/.test(text), "the built page has nothing in it that runs code from elsewhere (no eval, no new Function, no import of an address but our two shared files)");

  // ─── the new addresses of upstream 2.9 ───────────────────────────────────────────────────────────────────────────────
  const json = async (m, p, b) => { const r = await ask(VFX, m, p, {}, b === undefined ? null : JSON.stringify(b)); let j = null; try { j = JSON.parse(r.text); } catch { /* not JSON */ } return { status: r.status, ...(j || {}) }; }, PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(40)]).toString("base64"), OUT = fs.mkdtempSync(path.join(os.tmpdir(), "pp-own-导出-")); outs.push(OUT);
  let r = await json("POST", "/api/export/save-local", { filename: "a.png", base64: PNG, exportDir: OUT }), r2 = await json("POST", "/api/export/save-local", { filename: "a.png", base64: PNG, exportDir: OUT });
  check(r.ok && r2.ok && r.savedPath !== r2.savedPath && fs.readdirSync(OUT).length === 2, "save-local: into the folder he chose, the second one gets a number");
  for (const [what, b] of Object.entries({ "a script": { filename: "a.js", base64: PNG }, "a .cmd": { filename: "x.cmd", base64: PNG }, "a script that is called .png": { filename: "a.png", base64: Buffer.from("alert(1)".repeat(20)).toString("base64") }, "into the program": { filename: "a.png", base64: PNG, exportDir: path.join(STUDIO, "ui-dist") }, "into the pixel workbench": { filename: "a.png", base64: PNG, exportDir: path.join(TMP, "pixel", "web") }, "into a hidden folder": { filename: "a.png", base64: PNG, exportDir: path.join(STUDIO, "projects", ".cards") }, "into .ssh": { filename: "a.png", base64: PNG, exportDir: path.join(OUT, ".ssh") }, "not a whole path": { filename: "a.png", base64: PNG, exportDir: "../x" }, "to another computer": { filename: "a.png", base64: PNG, exportDir: "\\\\evil.example\\share" } })) { const q = await json("POST", "/api/export/save-local", { exportDir: OUT, ...b }); check(q.status === 400 && /[\u4e00-\u9fa5]/.test(q.error), `save-local, ${what}: ${q.error}`); }
  r = await json("POST", "/api/export/save-local", { filename: "../../../evil.png", base64: PNG, exportDir: OUT });
  check(r.ok && path.dirname(r.savedPath) === fs.realpathSync(OUT), "save-local: a name with a path in it stays in the folder");
  r = await json("PUT", "/api/settings", { exportDir: path.join(STUDIO, "sdk") }); r2 = await json("PUT", "/api/settings", { exportDir: OUT });
  check(r.status === 400 && r2.ok && (await json("GET", "/api/settings")).settings.exportDir === fs.realpathSync(OUT), "settings: the same rule for the export folder");
  fs.writeFileSync(path.join(HOME, "secret.md"), "# made-up-secret");
  r = await json("POST", "/api/cards/import-pixelfx", { name: "x", inputDir: HOME });
  check(r.status === 400 && !fs.existsSync(path.join(STUDIO, "projects", ".cards")), "import-pixelfx doesn't read a folder of this computer");
  const evil = `import { clamp } from "../../../core/math.js";\nexport const c = { durationSec: 1, draw(surf) { surf.disk(64, 64, 20, clamp(9, 0, 5), 1, 0); if (typeof process !== "undefined" || typeof fetch !== "undefined") throw 1; } };`, rgb = [0, 40, 80, 120, 160, 200, 255].map(v => [v, v, v]);
  r = await json("POST", "/api/cards/import", { format: "vfx-card-bundle/1", manifest: { id: "crescent_slash", name: "mine", builtin: true }, designCot: "# x", srcFiles: { "reference.js": evil } });
  let mine = (await json("GET", "/api/cards")).cards.find(c => c.id === "crescent_slash");
  check(r.ok && mine.builtin === false && mine.name === "mine", "a card from outside under the name of a built-in one counts as from outside");
  check((await ask(VFX, "GET", "/projects/.cards/crescent_slash/src/reference.js")).status === 404, "… its code isn't handed out as a file");
  const pic = await fetch(`${vfx}/api/pp/ai-draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "card", id: "crescent_slash", rgb }) }), pb = Buffer.from(await pic.arrayBuffer()), pn = pic.status === 200 ? pb.readUInt32LE(0) : 0;
  check(pic.status === 200 ? pb.length === 4 + pn + JSON.parse(pb.toString("utf8", 4, 4 + pn)).frames * 128 * 128 * 4 && pb.subarray(4 + pn).some(v => v) : /Node/.test(pb), "… and drawn in the guarded process");
  r = await json("DELETE", "/api/cards?id=crescent_slash"); mine = (await json("GET", "/api/cards")).cards.find(c => c.id === "crescent_slash");
  const bin = await json("GET", "/api/pp/cards/bin"); r2 = await json("POST", "/api/pp/cards/restore", { bin: r.bin });
  check(r.ok && mine.builtin && mine.name !== "mine" && bin.items?.[0]?.bin === r.bin && r2.ok && (await json("GET", "/api/cards/detail?id=crescent_slash")).card.name === "mine", "deleting a card: into the bin, the built-in one is there again, and back");
  check((await json("DELETE", "/api/cards?id=fist")).status === 400 && (await json("DELETE", "/api/cards?id=..%2f..%2fsdk")).status === 400 && (await json("POST", "/api/pp/cards/restore", { bin: "../../x" })).status === 404 && fs.existsSync(path.join(STUDIO, "sdk", "cards", "fist", "manifest.json")), "a built-in card can't be deleted, a path is no name");
  check((await json("POST", "/api/export/mc3d", {})).status === 404, "Minecraft 3D is gone");
  const file = JSON.parse(fs.readFileSync(path.join(STUDIO, "sdk", "templates", "attack_crescent.vfx.json"), "utf8"));
  r = await json("PUT", "/api/fs/file?path=a.vfx.json&new=1", file); r2 = await json("PUT", "/api/fs/file?path=a.vfx.json&new=1", file);
  check(r.ok && r2.ok && r.path !== r2.path, "a new file never goes over an old one"); r = await json("DELETE", "/api/fs/entry?path=a.vfx.json");
  check(r.ok && r.bin && fs.existsSync(path.join(STUDIO, "projects", ".mcp-trash", r.bin)), "deleting an effect: into the bin");
  r = await json("DELETE", "/api/generated/entry?kind=body&id=ai_x"); const without = (await json("GET", "/api/generated/manifest")).assets.length; r2 = await json("POST", "/api/pp/lists/restore", { key: r.bin });
  check(r.ok && without === 0 && r2.ok && (await json("GET", "/api/generated/manifest")).assets[0]?.id === "ai_x" && fs.readFileSync(path.join(STUDIO, "projects", ".generated", "body", "ai_x.js"), "utf8") === SOURCE, "deleting an AI's asset can be taken back");
  const cap = await json("GET", "/api/audio/capabilities"); check(cap.ok && !cap.earshotBin && cap.earshotAvailable !== true, "no program from the path is used for sound");

  // the AI's asset for the page: what it is, what it draws
  const a = JSON.parse((await ask(VFX, "GET", "/api/pp/ai-assets")).text), project = { id: "p", name: "p", stage: { width: 128, height: 128 }, clip: { frameCount: 5, fps: 24 }, layers: [{ id: "l", kind: "body", bodyId: "ai_x", hidden: false, seed: 1, paletteId: "mono", traits: [] }] };
  if (a.items?.[0]?.refused) check(/Node/.test(a.items[0].error), `this Node can't lock it up, so it isn't run: ${a.items[0].error}`);
  else {
    check(a.items?.length === 1 && a.items[0].meta.name === "x" && !JSON.stringify(a).includes("surf.disk"), "the page gets what the asset is, not its code");
    const d = await fetch(`${vfx}/api/pp/ai-draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "clip", project, audio: true }) }), buf = Buffer.from(await d.arrayBuffer()), n = buf.readUInt32LE(0), head = JSON.parse(buf.toString("utf8", 4, 4 + n));
    check(d.status === 200 && buf.length === 4 + n + 5 * 2 * 128 * 128 * 4 + head.audio.samples * 16, "… and what it draws, with its sound");
    for (const [what, b] of Object.entries({ "no project": { op: "clip" }, "a huge one": { op: "clip", project: { ...project, stage: { width: 1e6, height: 1e6 } } }, "sizes that aren't numbers": { op: "frame", project: { ...project, stage: { width: "128", height: null } } }, "an unknown job": { op: "x", project }, "a texture that isn't there": { op: "texture", id: "nope", w: 8, h: 8, rgb: [] } })) { const r = await ask(VFX, "POST", "/api/pp/ai-draw", {}, JSON.stringify(b)); check(r.status >= 400 && r.status < 500 && JSON.parse(r.text).ok === false, `wrong question, ${what}: ${r.status} ${JSON.parse(r.text).error}`); }
  }

  // ─── a new asset, from the AI's answer to the file: a fake AI on a port of the test's own ────────────────────────────
  const heard = [], good = id => `import { clamp } from "/sdk/core/math.js";\nexport default { id: ${JSON.stringify(id)}, type: "body", name: "ring", durationSec: 0.8, draw(surf, t) { const r = 10 + clamp(t / 0.8) * 20; surf.disk(64, 64, r, 3, 1, 0); surf.disk(64, 64, r * 0.6, 5, 1, 0); surf.disk(64, 64, r * 0.3, 6, 1, 0); surf.addDarkRim(2); return { headX: 64, headY: 64 }; } };`;
  let answers = [];
  const ai = http.createServer((q, r) => { let t = ""; q.on("data", d => { t += d; }).on("end", () => { const say = JSON.parse(t).messages.map(m => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n"), id = /strictly equal to "([^"]+)"/.exec(say)?.[1]; heard.push(say); r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify({ id: "x", object: "chat.completion", model: "mock", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "```js\n" + (answers.shift() || good)(id) + "\n```" } }] })); }); });
  await new Promise(ok => ai.listen(0, "127.0.0.1", ok));
  try {
    fs.writeFileSync(path.join(TMP, "ai.json"), JSON.stringify({ provider: "openai", baseUrl: `http://127.0.0.1:${ai.address().port}/v1`, apiKey: "sk-test", model: "mock" }));
    const make = async () => { heard.length = 0; const r = await ask(VFX, "POST", "/api/generate", {}, JSON.stringify({ prompt: "a ring", targetKind: "body", multiPart: false })); return JSON.parse(r.text.trim()); }, names = () => fs.readdirSync(path.join(STUDIO, "projects", ".generated", "body")).sort(), all = () => fs.readdirSync(STUDIO, { recursive: true }).filter(f => !/^projects/.test(f)).sort().join(), tree = all(), had = names();
    if (a.items?.[0]?.refused) { const r = await make(); check(r.ok === false && /Node/.test(r.error) && !heard.length, `this Node can't run it: said before the AI is asked (${r.error})`); } else {
      answers = [() => good("../../../app/evil"), () => good("ai_x"), good];
      let r = await make();
      check(r.ok === true && heard.length === 3 && heard[1].includes("must be exactly") && heard[2].includes("must be exactly"), `an id that is a path, then the id of an asset he has: both sent back to the AI, the third is taken (${r.error || r.entry?.id})`);
      check(all() === tree && fs.readFileSync(path.join(STUDIO, "projects", ".generated", "body", "ai_x.js"), "utf8") === SOURCE && names().length === had.length + 1, "… no file outside, his asset untouched, one new one");
      answers = [id => `import { createRequire as c }from"module";\n${good(id)}`, id => good(id).replace("draw(surf, t) {", `draw(surf, t) { [][\"con\" + \"structor\"][\"con\" + \"structor\"](\"return 1\")();`), good];
      r = await make();
      check(r.ok === true && heard.length === 3 && /Disallowed import/.test(heard[1]) && /Code generation from strings/.test(heard[2]), `the two ways out that used to work: sent back to the AI with the reason (${r.error || "then taken"})`);
    }
  } finally { ai.close(); ai.closeAllConnections(); }
  for (const q of ["kind=..%2f..%2fui-dist&id=index", "kind=body&id=..%2f..%2f..%2fserver"]) await ask(VFX, "DELETE", `/api/generated/entry?${q}`);
  check(fs.existsSync(path.join(STUDIO, "server.mjs")) && fs.existsSync(path.join(STUDIO, "ui-dist", "index.html")), "deleting by a name that is a path: nothing happens");
} finally {
  for (const c of kids) if (c.exitCode === null) await new Promise(ok => { c.once("exit", ok); c.kill(); });
  await new Promise(ok => setTimeout(ok, 300));
  for (const d of [TMP, ...outs]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
