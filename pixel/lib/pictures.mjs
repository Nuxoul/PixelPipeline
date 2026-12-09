/**
 * Pictures for other AIs (mcp-make.mjs, mcp-rest.mjs): out of the image service, out of a file, out of rows of letters, and what they look like.
 *   readPicture(buf)                 PNG or JPEG → { rgba, w, h }.  WebP goes through readable() first
 *   readable(buf)                    → Promise<Buffer>: a WebP as PNG (webp.mjs), anything else as it is
 *   readableRaw(ctx, file)           a raw picture that is WebP → the name of its PNG (made once); anything else as it is
 *   drawImages(ctx, { prompt, n (1 to 4), size, refImages: [data URL], service, model, transparent, meta }, signal)
 *                                    the user's image service → { images: [{ file, w, h, png }], service, model, asked, got, errors, note }
 *   keepPicture(ctx, buf, meta)      a picture from somewhere else, like one of the service's → { file, w, h, png }
 *   picture(ctx, id)                 one of them: { id, rgba, w, h, meta, clean } (clean: it is real pixels already)
 *   keepClean(ctx, { rgba, w, h }, meta) → id
 *   dataUrl(im), shrink(im, max), enlarge(im, target)
 *   start(run, wait)                 paid work that goes on when the other side hangs up: run(job) → result; → the result, or { job, running, seconds } after `wait` ms.
 *                                    waitFor(job) waits on (POST /api/mcp/generated does, for every job)
 *   SETTINGS, directionsOf(ctx, id)  the character page's settings and the standing pictures there are: { dir, work, settings, frames: { direction: { f, mirrored } } }
 * A generated or imported picture is data/raw/r….png (like the page's), what is known about it data/mcp/pictures/<name>.json; cleaned ones are data/mcp/pictures/c….png.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { decodePng, encodePng, sniffImage } from "./png.mjs";
import { decodeJpeg } from "./jpeg.mjs";
import { webpToPng } from "./webp.mjs";
import { generateImages } from "./ai.mjs";
import { ask, now, commit } from "./heavy.mjs";
import { frameFromRegion } from "../shared/character.js";

const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const dirOf = ctx => { const d = path.join(ctx.DATA_DIR, "mcp", "pictures"); fs.mkdirSync(d, { recursive: true }); return d; };
const ID = /^[rc]\d{8}_[0-9a-f]{8}(\.(png|jpg|webp|gif))?$/, MAX_SIDE = 8192, KEEP = 400;

export const readable = async buf => (Buffer.isBuffer(buf) && sniffImage(buf)?.ext === "webp" ? webpToPng(buf) : buf);
/** the original stays; its PNG stands beside it, and what is known about the picture goes along */
export async function readableRaw(ctx, file) {
  const s = String(file || "").trim(), full = ctx.store.rawPath(s);
  if (!full || !fs.existsSync(full) || sniffImage(fs.readFileSync(full))?.ext !== "webp") return file;
  const at = path.join(dirOf(ctx), `${s}.json`);
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(at, "utf8")); } catch { /* made on the page */ }
  if (meta.png && fs.existsSync(path.join(ctx.store.paths.raw, meta.png))) return meta.png;
  const { at: _, ...known } = meta, png = ctx.store.saveRaw(await webpToPng(fs.readFileSync(full)), "png");
  note(ctx, png, { ...known, original: s });
  note(ctx, s, { ...known, png });
  return png;
}

export function readPicture(buf) {
  const t = sniffImage(buf)?.ext;
  let im;
  if (t === "png") { if (buf.length < 33 || buf.readUInt32BE(16) * buf.readUInt32BE(20) > 64e6) throw fail(400, "图太大或者不完整"); try { im = decodePng(buf); } catch (err) { throw fail(400, /^不/.test(err.message) ? `${err.message}，存成普通的 8 位 PNG 再来` : "PNG 打不开，文件不完整"); } }
  else if (t === "jpg") { try { im = decodeJpeg(buf); } catch (err) { throw fail(400, /JPEG/.test(err.message) ? err.message : "JPEG 打不开"); } }
  else throw fail(400, t ? `这是 ${t.toUpperCase()}，这里只读 PNG 和 JPEG，先转成 PNG` : "这不是图片（要 PNG 或 JPEG）");
  if (Math.max(im.w, im.h) > MAX_SIDE) throw fail(400, `图是 ${im.w}×${im.h}，最大 ${MAX_SIDE}`);
  return im;
}

/** smaller by averaging, never bigger */
export function shrink(im, max) {
  const k = Math.max(im.w, im.h) / max;
  if (k <= 1) return im;
  const w = Math.max(1, Math.round(im.w / k)), h = Math.max(1, Math.round(im.h / k)), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * im.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * im.w / w)), y0 = Math.floor(y * im.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * im.h / h));
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const s = (j * im.w + i) * 4, q = im.rgba[s + 3]; r += im.rgba[s] * q; g += im.rgba[s + 1] * q; b += im.rgba[s + 2] * q; a += q; }
    const o = (y * w + x) * 4;
    if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a / ((x1 - x0) * (y1 - y0)); }
  }
  return { rgba: out, w, h };
}
/** real pixels → big hard ones, for an image model */
export function enlarge(im, target = 512) {
  const s = Math.max(1, Math.floor(target / Math.max(im.w, im.h))), w = im.w * s, h = im.h * s, out = new Uint32Array(w * h), src = new Uint32Array(Uint8ClampedArray.from(im.rgba).buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = src[Math.floor(y / s) * im.w + Math.floor(x / s)];
  return { rgba: new Uint8ClampedArray(out.buffer), w, h };
}
export const dataUrl = im => `data:image/png;base64,${encodePng(im.w, im.h, im.rgba).toString("base64")}`;

/** what somebody who can't open the page sees of a big picture */
export function small(im) {
  const s = shrink(im, 640), out = new Uint8ClampedArray(s.rgba.length);
  for (let i = 0; i < out.length; i += 4) { const a = s.rgba[i + 3] / 255, c = ((i / 4 % s.w) >> 4) + ((i / 4 / s.w) >> 4) & 1 ? 74 : 62; for (let k = 0; k < 3; k++) out[i + k] = s.rgba[i + k] * a + c * (1 - a); out[i + 3] = 255; }
  return encodePng(s.w, s.h, out);
}

function note(ctx, id, meta) {
  const d = dirOf(ctx);
  fs.writeFileSync(path.join(d, `${id}.json`), JSON.stringify({ at: new Date().toISOString(), ...meta }));
  const old = fs.readdirSync(d).filter(f => f.endsWith(".json")).map(f => [f, fs.statSync(path.join(d, f)).mtimeMs]).sort((a, b) => b[1] - a[1]).slice(KEEP);
  for (const [f] of old) { fs.rmSync(path.join(d, f), { force: true }); if (f.startsWith("c")) fs.rmSync(path.join(d, f.replace(/json$/, "png")), { force: true }); }
}

export function keepPicture(ctx, buf, meta = {}) {
  const im = now("smaller", buf);
  commit();
  const file = ctx.store.saveRaw(buf, sniffImage(buf).ext);
  note(ctx, file, meta);
  return { file, w: im.w, h: im.h, png: Buffer.from(im.png) };
}
export function keepClean(ctx, im, meta = {}) {
  commit();
  const id = `c${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${randomBytes(4).toString("hex")}`;
  fs.writeFileSync(path.join(dirOf(ctx), `${id}.png`), encodePng(im.w, im.h, im.rgba));
  note(ctx, id, meta);
  return id;
}
export function picture(ctx, id) {
  const s = String(id || "").trim();
  if (!ID.test(s)) throw fail(404, `没有图「${s.slice(0, 40)}」。要 generate_image、import_image 或 cleanup_image 给的名字，比如 r20261208_1a2b3c4d.png`);
  const clean = s.startsWith("c"), file = clean ? path.join(dirOf(ctx), `${s.replace(/\.png$/, "")}.png`) : path.join(ctx.store.paths.raw, s);
  if (!fs.existsSync(file)) throw fail(404, `没有图「${s}」，可能是太久以前的`);
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dirOf(ctx), `${s.replace(clean ? /\.png$/ : /$^/, "")}.json`), "utf8")); } catch { /* made on the page */ }
  return { id: s, ...now("read", fs.readFileSync(file)), meta, clean };
}

// ─── his image service ─────────────────────────────────────────────────────────

/** what he used last: on this page (the newest picture that says so), else in the settings that came along from his browser, else the first one with a key */
export function pickService(ctx, service, model) {
  const all = ctx.store.readServices(), low = s => String(s || "").trim().toLowerCase(), names = () => all.map(s => `「${s.name}」`).join("、");
  if (!all.length) throw fail(400, "用户还没有配出图服务：让他打开像素工作台的「设置」，加一个 AI 服务。没有服务也能做：自己画一张，用 import_image 交进来");
  let s = null, m = null;
  if (service) { s = all.find(x => x.id === service) || all.find(x => low(x.name) === low(service)) || all.find(x => low(x.name).includes(low(service))); if (!s) throw fail(404, `没有叫「${String(service).slice(0, 40)}」的出图服务。有：${names()}`); }
  const last = () => { let p = null; const used = ctx.store.listAssets("").filter(a => a.source?.serviceId && a.source.model).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]?.source; try { p = JSON.parse(JSON.parse(fs.readFileSync(path.join(ctx.DATA_DIR, "page-settings.json"), "utf8")).items["pp.pickedModel"]); } catch { /* none */ } return [used, p].filter(Boolean); };
  for (const u of last()) if (!m) { const x = all.find(q => q.id === u.serviceId && (!s || q === s)); if (x?.apiKey && x.models?.includes(u.model)) { s ||= x; m = u.model; } }
  s ||= all.find(x => x.apiKey && x.models?.length) || all[0];
  if (model) { m = s.models?.find(x => low(x) === low(model)) || s.models?.find(x => low(x).includes(low(model))); if (!m) throw fail(404, `「${s.name}」里没有模型「${String(model).slice(0, 60)}」。有：${(s.models || []).slice(0, 30).join("、") || "一个都没选"}`); }
  m ||= s.models?.find(x => /image|banana|dall|flux|seedream|imagen/i.test(x)) || s.models?.[0];
  if (!s.apiKey) throw fail(400, `出图服务「${s.name}」还没填密钥，让用户在「设置」里填`);
  if (!m) throw fail(400, `出图服务「${s.name}」还没选模型，让用户在「设置」里选`);
  return { service: s, model: m };
}

/** (never twice: it is paid for) */
export async function drawImages(ctx, { prompt, n = 1, size = "1024x1024", refImages = [], service, model, transparent = true, meta = {} }, signal) {
  commit();
  const pick = pickService(ctx, service, model), asked = Math.max(1, Math.min(4, Math.round(Number(n) || 1)));
  const r = await generateImages({ service: pick.service, model: pick.model, prompt, n: asked, size, refImages: refImages.slice(0, 8), extra: transparent && pick.service.format !== "openai-chat" ? { background: "transparent", output_format: "png" } : {}, signal });
  const source = { serviceId: pick.service.id, serviceName: pick.service.name, model: pick.model, ...(meta.source || {}) }, errors = [...(r.errors || [])];
  // (paid for: whatever came is kept, also what can't be read here)
  const files = r.images.map(im => { const file = ctx.store.saveRaw(im.buf, im.ext); note(ctx, file, { ...meta, finalPrompt: prompt, source }); return file; }), images = [];
  for (const original of files) { try { const file = await readableRaw(ctx, original), p = await ask("smaller", fs.readFileSync(path.join(ctx.store.paths.raw, file))); images.push({ file, w: p.w, h: p.h, png: Buffer.from(p.png) }); } catch (err) { errors.push(`${original}：${err.message}`); images.push({ file: original, unreadable: true }); } }
  return { images, service: pick.service.name, model: pick.model, asked, got: images.length, errors, note: r.note || "" };
}

// ─── paid work that outlives the connection ────────────────────────────────────

const jobs = new Map(), WAIT_MS = 45000;
let jobN = 0;
/** → its result, or that it still runs */
/** something paid for, not tied to the connection: what comes is kept, also when the other side has hung up */
export function start(run, wait) {
  commit();
  for (const [k, j] of jobs) if (j.over && Date.now() - j.at > 3600e3) jobs.delete(k);
  const id = `g${++jobN}`, j = { at: Date.now(), over: false };
  j.end = run(j).then(v => { j.result = v; }).catch(err => { j.error = err.more ? err : fail(502, `出图没成：${err.message}`); }).finally(() => { j.over = true; });
  jobs.set(id, j);
  return waitFor(id, Number(wait) > 0 ? Number(wait) : WAIT_MS);
}
export async function waitFor(id, wait = WAIT_MS) {
  const j = jobs.get(id);
  if (!j) throw fail(404, `没有「${String(id).slice(0, 20)}」这次出图。出好的图在 making 的 pictures 里`);
  let timer;
  await Promise.race([j.end, new Promise(ok => { timer = setTimeout(ok, Math.min(WAIT_MS, wait)); })]);
  clearTimeout(timer);
  if (!j.over) return { job: id, running: true, seconds: Math.round((Date.now() - j.at) / 1000) };
  if (j.error) throw j.error;
  return j.result;
}

// ─── the views of a character ──────────────────────────────────────────────────

/** as the character page has it, for a character nobody has set up there */
export const SETTINGS = { v: 3, directions: 1, mirror: true, size: "fit", bg: "transparent", layout: "grid", dirMode: "each", keepPalette: true, matchHeight: true, note: "", parallel: 2 };

/** what there is: { dir, work, settings, frames: { direction: frame } } */
export function directionsOf(ctx, id) {
  const dir = ctx.store.assetDir(id), work = readJson(path.join(dir, "char", "work.json"), {}), frames = {};
  for (const [d, m] of Object.entries(work.directions || {})) { const f = m?.file && path.join(dir, m.file); if (f && fs.existsSync(f)) { const im = decodePng(fs.readFileSync(f)); frames[d] = { f: frameFromRegion(im.rgba, im.w, im.h), mirrored: Boolean(m.mirrored) }; } }
  return { dir, work, settings: { ...SETTINGS, ...(work.settings || {}) }, frames };
}
