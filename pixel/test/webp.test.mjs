// node pixel/test/webp.test.mjs — WebP pictures, everywhere one can come in: they are turned into PNG by the browser of this computer (lib/webp.mjs). Lossless, lossy, with and
// without transparent pixels; paid answers of the image service (a fake one), files, base64, references; no browser, a broken file, one that hangs. Nothing is left behind.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodePng, encodePng } from "../lib/png.mjs";
import { side } from "./slice-figures.mjs";
import { standingPicture } from "./parts-figure.mjs";
import { connect } from "./mcp-client.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), WIN = process.platform === "win32", TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-wtest-")), INNER = path.join(TMP, "临时 文件夹"), DATA = path.join(TMP, "data"), sleep = ms => new Promise(r => setTimeout(r, ms)), read = n => fs.readFileSync(path.join(HERE, n));
fs.mkdirSync(INNER); process.env.TEMP = process.env.TMP = process.env.TMPDIR = INNER;
const { webpToPng, webpSize, findBrowser } = await import(pathToFileURL(path.join(HERE, "..", "lib", "webp.mjs")).href), left = () => fs.readdirSync(INNER).filter(f => f.startsWith("pp-webp-"));
const free = port => new Promise(ok => { const s = net.createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
let PORT = 14504; while (!await free(PORT)) PORT++;
const kids = [], clients = [], start = env => new Promise((ok, bad) => { const c = spawn(process.execPath, [path.join(HERE, "..", "server.mjs")], { env: { ...process.env, HOME: TMP, USERPROFILE: TMP, PP_DATA_DIR: DATA, PP_VFX_URL: "http://127.0.0.1:1/app/", PORT: String(PORT), ...env }, stdio: ["ignore", "pipe", "pipe"] }); kids.push(c); c.text = ""; for (const s of [c.stdout, c.stderr]) s.on("data", d => { c.text += d; if (c.text.includes("http://")) ok(c); }); c.on("exit", x => bad(new Error(`${x} ${c.text}`))); }), stop = c => new Promise(ok => { c.removeAllListeners("exit"); if (c.exitCode !== null || c.signalCode) return ok(); c.once("exit", ok); c.kill(); });

/** the same figure, pixel for pixel? (lossy ones: nearly the same colours) */
const like = (im, f, tolerance) => { if (im.w !== f.w || im.h !== f.h) return false; for (let i = 0; i < im.rgba.length; i += 4) { const a = im.rgba[i + 3] > 128, b = f.rgba[i + 3] > 128; if (a !== b || (a && [0, 1, 2].some(k => Math.abs(im.rgba[i + k] - f.rgba[i + k]) > tolerance))) return false; } return true; };
const FILES = [["side-clear.webp", "VP8L", "无损、透明"], ["side-lossy.webp", "VP8X", "有损、透明"], ["side-white.webp", "VP8 ", "有损、白底"]];
let svc = null;

try {
  check(Boolean(findBrowser()), `找到浏览器：${findBrowser()}`);
  for (const [f, kind, what] of FILES) {
    const b = read(f), s = webpSize(b), t = performance.now(), im = decodePng(await webpToPng(b)), ms = performance.now() - t, at = (x, y) => [...im.rgba.subarray((y * im.w + x) * 4, (y * im.w + x) * 4 + 4)], clear = at(0, 0)[3] === 0;
    let worst = 0; for (let y = 0; y < side.f.h; y++) for (let x = 0; x < side.f.w; x++) { const p = (y * side.f.w + x) * 4, q = at((x + 3) * 10 + 5, (y + 3) * 10 + 5); if (side.f.rgba[p + 3] > 128) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(q[k] - side.f.rgba[p + k])); else if (f !== "side-white.webp" && q[3] !== 0) worst = 999; }
    check(b.toString("latin1", 12, 16) === kind && im.w === 260 && im.h === 690 && s.w === 260 && s.h === 690 && clear === (f !== "side-white.webp") && worst <= (kind === "VP8L" ? 0 : 24), `${what}：${im.w}×${im.h}，颜色最多差 ${worst}${clear ? "，透明的还是透明" : ""}（${Math.round(ms)} 毫秒）`);
  }
  check((await Promise.all(FILES.map(([f]) => webpToPng(read(f))))).length === 3 && left().length === 0, "三张一起来：一张一张转，临时文件夹都收拾干净");
  const no = async (buf, re, what) => { let m = ""; try { await webpToPng(buf); } catch (e) { m = e.message; } check(re.test(m) && left().length === 0, `${what}：${m}`); };
  const bad = Buffer.from(read("side-lossy.webp")); bad.fill(0xa5, 60); const huge = Buffer.from(read("side-lossy.webp")); huge.writeUIntLE(0xffffff, 24, 3);
  await no(bad, /坏了|没转成/, "坏的文件"); await no(huge, /太大/, "说自己大得吓人的"); await no(Buffer.from("<script>alert(1)</script>".repeat(9)), /不是 WebP/, "根本不是图");
  process.env.PP_BROWSER = "none"; await no(read("side-clear.webp"), /没找到/, "没有浏览器");
  delete process.env.PP_BROWSER;

  // ─── through the tools, with a fake image service ───
  const orders = []; let answer = read("side-lossy.webp"), picky = false;
  svc = http.createServer((q, s) => { const ch = []; q.on("data", d => ch.push(d)).on("end", () => { const t = Buffer.concat(ch).toString("latin1"); orders.push({ url: q.url, t }); s.setHeader("Content-Type", "application/json"); if (picky && /output_format/.test(t)) { s.writeHead(422); s.end('{"error":{"message":"bad field"}}'); return; } s.end(JSON.stringify({ data: [{ b64_json: answer.toString("base64") }] })); }); });
  await new Promise(ok => svc.listen(0, "127.0.0.1", ok)); fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, "services.json"), JSON.stringify({ services: [{ id: "svc_x", name: "假服务", baseUrl: `http://127.0.0.1:${svc.address().port}/v1`, format: "openai-images", apiKey: "sk-fake", models: ["m-image"], extra: {} }] }));
  let px = await start({});
  const c = connect({ env: { PP_PIXEL_URL: `http://127.0.0.1:${PORT}/`, PP_VFX_URL: "http://127.0.0.1:1/app/" } }); clients.push(c); await c.init();
  const ok = async (n, a) => { const r = await c.call(n, a); if (r.isError) check(false, `${n}：${r.text.slice(0, 300)}`); return r; }, cleanOf = r => /"(c\d{8}_[0-9a-f]{8})"/.exec(r.text)?.[1], clean = id => decodePng(fs.readFileSync(path.join(DATA, "mcp", "pictures", `${id}.png`))), raws = e => fs.readdirSync(path.join(DATA, "raw")).filter(f => f.endsWith(e));
  let r = await ok("generate_image", { subject: "兔子" });
  check(r.images.length === 2 && /r\d{8}_[0-9a-f]{8}\.png: 260x690/.test(r.text) && like(clean(cleanOf(r)), side.f, 24) && orders.length === 1 && /"output_format":"png"/.test(orders[0].t), "花钱的图是 WebP：转好、整理好，向服务要的是 PNG");
  check(raws(".webp").length === 1 && fs.readFileSync(path.join(DATA, "raw", raws(".webp")[0])).equals(answer) && raws(".png").length === 1, "原来的文件一个字节不差地留着");
  r = await ok("save_character", { picture: cleanOf(r), name: "兔" }); await ok("cut_skeleton", { character: "兔" });
  answer = read("side-clear.webp"); r = await ok("directions", { character: "兔", draw: ["down"] }); check(r.images.length === 1 && /1 pictures? made/.test(r.text) && !/Didn't work/.test(r.text) && fs.existsSync(path.join(DATA, "library", fs.readdirSync(path.join(DATA, "library"))[0], "char", "dir_down.png")), "画方向回来的是 WebP");
  { const st = standingPicture(); r = await ok("import_image", { image: encodePng(st.w, st.h, st.rgba).toString("base64").length > 500 ? encodePng(st.w, st.h, st.rgba).toString("base64") : `data:image/png;base64,${encodePng(st.w, st.h, st.rgba).toString("base64")}` }); await ok("save_character", { picture: cleanOf(r), name: "拆" }); await ok("cut_skeleton", { character: "拆", body: "human" }); answer = read("parts.webp"); r = await ok("cut_skeleton", { character: "拆", parts_sheet: "draw" }); check(/% like the standing picture/.test(r.text), `部件图是 WebP：${/\d+% like/.exec(r.text)?.[0]}`); }
  for (const [f, , what] of FILES) { const file = path.join(TMP, `图 ${f}`); fs.copyFileSync(path.join(HERE, f), file); r = await ok("import_image", { image: file }); check(like(clean(cleanOf(r)), side.f, 24), `本机文件，${what}`); }
  r = await ok("import_image", { image: read("side-lossy.webp").toString("base64") }); check(like(clean(cleanOf(r)), side.f, 24), "base64");
  { const n = orders.length, file = path.join(TMP, "参考.webp"); fs.copyFileSync(path.join(HERE, "side-clear.webp"), file); answer = read("side-clear.webp"); await ok("generate_image", { subject: "像它", references: [file] }); check(orders.length === n + 1 && orders.at(-1).url.endsWith("/edits") && orders.at(-1).t.includes("image/png") && !orders.at(-1).t.includes("image/webp"), "参考图是 WebP：发给服务的是 PNG"); }
  picky = true; { const n = orders.length, bg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "presets", "presets.json"), "utf8")).backgrounds.find(b => b.id !== "transparent").id, q = await (await fetch(`http://127.0.0.1:${PORT}/api/mcp/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject: "挑剔", background: bg }) })).json(); check(q.ok && q.got === 1 && orders.length === n + 2 && /output_format/.test(orders.at(-2).t) && !/output_format/.test(orders.at(-1).t), "服务不认 PNG 这个设置（拒绝，没花钱）：不带它再问一次就成"); } picky = false;
  fs.writeFileSync(path.join(TMP, "假.webp"), "not a picture at all, really not"); r = await c.call("import_image", { image: path.join(TMP, "假.webp") }); check(r.isError && /isn't one/.test(r.text), "名字像 WebP、里面不是");

  // ─── no browser: nothing paid is lost ───
  await stop(px); px = await start({ PP_BROWSER: "none" });
  { const had = new Set(raws(".webp")); answer = read("side-lossy.webp"); r = await c.call("generate_image", { subject: "没有浏览器" }); const kept = raws(".webp").find(f => !had.has(f)); check(!r.isError && /没找到/.test(r.text) && r.text.includes(kept) && /1 pictures? made/.test(r.text) && fs.readFileSync(path.join(DATA, "raw", kept)).equals(answer), "没有浏览器：花钱的图留着，说明白为什么看不了");
    r = await c.call("import_image", { image: path.join(HERE, "side-clear.webp") }); check(r.isError && /没找到/.test(r.text) && /存下来了/.test(r.text), "自己给的图也留着");
    await stop(px); px = await start({}); r = await c.call("character_guide", {}); check(r.text.includes(kept), "以后在说明里还找得到它"); r = await ok("cleanup_image", { picture: kept }); check(like(clean(cleanOf(r)), side.f, 24), "有了浏览器，同一张图接着用，不用再花钱"); }
  if (!WIN) { const slow = path.join(TMP, "slow.sh"); fs.writeFileSync(slow, "#!/bin/sh\nsleep 60\n", { mode: 0o755 }); await stop(px); px = await start({ PP_BROWSER: slow, PP_WEBP_MS: "1200" }); const t = performance.now(); r = await c.call("import_image", { image: path.join(HERE, "side-clear.webp") }); check(r.isError && /太慢/.test(r.text) && performance.now() - t < 6000, "浏览器卡住：到时间就停"); }
  await sleep(500);
  check(left().length === 0, "临时文件夹里什么都没剩");
  check(!/Error|at .*\.mjs/.test(px.text), `服务没有报错${/Error/.test(px.text) ? `：${px.text.slice(0, 300)}` : ""}`);
} catch (err) { console.error(err); fails++; } finally {
  for (const c of clients) if (c.process.exitCode === null) c.process.kill();
  for (const k of kids) await stop(k);
  svc?.close(); svc?.closeAllConnections();
  await sleep(300);
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
