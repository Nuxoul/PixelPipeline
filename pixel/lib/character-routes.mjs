/**
 * Character animation API (/api/character/...).
 *   GET  /api/character/<id>/work         working state of the character page (directions, every action × direction)
 *   PUT  /api/character/<id>/work         save it (pictures as PNG data URLs; omitted pictures keep the saved file)
 *   PUT  /api/character/<id>/animations   write the finished animations into the asset (asset.animations + strip PNGs)
 *
 * Hand anchor points (挂点): work cells keep `hands` (one per frame, { dx, dy, angle, flip, behind } from the frame
 * anchor); saved animations keep `hands` (one per frame, { x, y, angle, flip, behind } in frame pixels).
 *
 * Files inside the asset folder:
 *   char/work.json, char/dir_<dir>.png, char/cell_<action>_<dir>.png   working state
 *   anim_<action>_<dir>.png                                              saved animations (read by the exporter)
 *
 * ctx = { store, sendJson, readJsonBody, pngFromDataUrl, assetAnimations, DATA_DIR }
 */
import fs from "node:fs";
import path from "node:path";
import { cleanHand, normAngle } from "../shared/hands.js";

const DIRS = new Set(["down", "up", "left", "right", "down_right", "down_left", "up_right", "up_left"]);
const cleanId = s => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 40);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const round2 = v => Math.round(v * 100) / 100;

// hand anchor points (挂点, see shared/hands.js) of a work cell: one per frame, relative to the frame anchor
function workHands(list, count) {
  if (!Array.isArray(list) || !(count > 0)) return undefined;
  return list.slice(0, count).map(x => {
    const c = cleanHand(x);
    return c && { ...c, dx: round2(num(c.dx, -4096, 4096, 0)), dy: round2(num(c.dy, -4096, 4096, 0)) };
  });
}

// hands of a saved animation: exactly one per frame, frame pixel coordinates (a little outside the frame is allowed)
function animationHands(list, count, fw, fh) {
  if (!Array.isArray(list) || list.length !== count) return null;
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== "object") return null;
    out.push({ x: round2(num(p.x, -fw, fw * 2, fw / 2)), y: round2(num(p.y, -fh, fh * 2, fh / 2)), angle: normAngle(p.angle), flip: Boolean(p.flip), behind: Boolean(p.behind), ...(p.hidden === true ? { hidden: true } : {}) });
  }
  return out;
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  try { fs.renameSync(tmp, file); } catch { fs.copyFileSync(tmp, file); fs.rmSync(tmp, { force: true }); }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

const fileUrl = (id, rel, dir) => {
  let v = 0;
  try { v = Math.round(fs.statSync(path.join(dir, rel)).mtimeMs); } catch { return null; }
  return `/data/library/${id}/${rel}?v=${v}`;
};

function withUrls(id, dir, work) {
  const out = structuredClone(work);
  for (const d of Object.values(out.directions || {})) if (d.file) d.url = fileUrl(id, d.file, dir);
  for (const c of Object.values(out.cells || {})) if (c.file) c.url = fileUrl(id, c.file, dir);
  return out;
}

// keep only plain settings fields (no pictures) in work.json
function cleanMeta(o, allow) {
  const r = {};
  for (const k of allow) if (o[k] !== undefined) r[k] = o[k];
  return r;
}

export async function handleCharacterApi(req, res, url, ctx) {
  const { store, sendJson, readJsonBody, pngFromDataUrl } = ctx;
  const m = /^\/api\/character\/([a-z0-9_-]+)\/(work|animations)$/i.exec(url.pathname);
  if (!m) return false;
  const [, id, what] = m;
  const method = req.method || "GET";
  const asset = store.readAsset(id);
  if (!asset) { sendJson(res, 404, { ok: false, error: "找不到这个素材" }); return true; }
  const dir = store.assetDir(id);
  const workFile = path.join(dir, "char", "work.json");

  if (what === "work" && method === "GET") {
    sendJson(res, 200, { ok: true, asset, work: withUrls(id, dir, readJson(workFile, {})) });
    return true;
  }

  if (what === "work" && method === "PUT") {
    const b = await readJsonBody(req);
    const old = readJson(workFile, {});
    const work = {
      settings: b.settings && typeof b.settings === "object" ? b.settings : old.settings || {},
      actions: Array.isArray(b.actions) ? b.actions.slice(0, 40) : old.actions || [],
      prompts: b.prompts && typeof b.prompts === "object" ? b.prompts : old.prompts || {},
      directions: {},
      cells: {},
      updatedAt: new Date().toISOString()
    };
    fs.mkdirSync(path.join(dir, "char"), { recursive: true });
    const keepFiles = new Set(["char/work.json"]);
    for (const [d, v] of Object.entries(b.directions || {})) {
      if (!DIRS.has(d) || !v) continue;
      const rel = `char/dir_${d}.png`;
      if (v.png) fs.writeFileSync(path.join(dir, rel), pngFromDataUrl(v.png).buf);
      const has = fs.existsSync(path.join(dir, rel));
      work.directions[d] = { ...cleanMeta(v, ["rawFile", "mirrored", "warnings", "status", "error", "cx", "base", "prompt"]), file: has ? rel : null };
      if (has) keepFiles.add(rel);
    }
    for (const [key, v] of Object.entries(b.cells || {})) {
      const [act, d] = String(key).split("|");
      const a = cleanId(act);
      if (!a || !DIRS.has(d) || !v) continue;
      const rel = `char/cell_${a}_${d}.png`;
      if (v.png) {
        const png = pngFromDataUrl(v.png);
        if (v.frameW > 0 && v.count > 0 && png.w !== v.frameW * v.count) { sendJson(res, 400, { ok: false, error: `${key} 的条带宽度和帧数对不上` }); return true; }
        fs.writeFileSync(path.join(dir, rel), png.buf);
      }
      const has = fs.existsSync(path.join(dir, rel));
      work.cells[`${a}|${d}`] = { ...cleanMeta(v, ["rawFile", "rows", "mirrored", "warnings", "status", "error", "frameW", "frameH", "count", "cx", "base", "prompt"]), file: has ? rel : null };
      // 站立 + 两步: the two step pictures and this cell's extra words
      if (v.mode === "steps" && Array.isArray(v.rawFiles) && [2, 4].includes(v.rawFiles.length) && v.rawFiles.every(f => typeof f === "string" && /^[\w.-]+\.(png|jpe?g|webp)$/i.test(f))) {
        Object.assign(work.cells[`${a}|${d}`], { mode: "steps", rawFiles: v.rawFiles.slice() });
      }
      if (typeof v.stepNote === "string" && v.stepNote.trim()) work.cells[`${a}|${d}`].stepNote = v.stepNote.slice(0, 2000);
      if (v.mode === "breathe") work.cells[`${a}|${d}`].mode = "breathe";
      if (Number.isInteger(v.handsV)) work.cells[`${a}|${d}`].handsV = v.handsV;
      const hands = has ? workHands(v.hands, Math.round(num(v.count, 0, 256, 0))) : undefined;
      if (hands) work.cells[`${a}|${d}`].hands = hands;
      if (has) keepFiles.add(rel);
    }
    // drop pictures of directions / cells that no longer exist
    for (const f of fs.readdirSync(path.join(dir, "char"))) if (!keepFiles.has(`char/${f}`) && /\.png$/i.test(f)) fs.rmSync(path.join(dir, "char", f), { force: true });
    writeJson(workFile, work);
    sendJson(res, 200, { ok: true, work: withUrls(id, dir, work) });
    return true;
  }

  if (what === "animations" && method === "PUT") {
    const b = await readJsonBody(req);
    const list = Array.isArray(b.animations) ? b.animations : [];
    if (!list.length) { sendJson(res, 400, { ok: false, error: "没有可保存的动画" }); return true; }
    const anims = [];
    const files = new Set();
    for (const a of list) {
      const act = cleanId(a.actionId || a.action);
      const d = DIRS.has(a.direction) ? a.direction : cleanId(a.direction);
      if (!act || !d) { sendJson(res, 400, { ok: false, error: "动作或方向的名字不对" }); return true; }
      const png = pngFromDataUrl(a.png);
      const frameW = Math.round(num(a.frameW, 1, 4096, 0)), count = Math.round(num(a.count, 1, 256, 0));
      if (!frameW || !count || png.w !== frameW * count) { sendJson(res, 400, { ok: false, error: `${act}_${d}：条带宽 ${png.w}，和 ${count} 帧 × ${frameW} 对不上` }); return true; }
      const file = `anim_${act}_${d}.png`;
      if (files.has(file)) { sendJson(res, 400, { ok: false, error: `重复的动画：${act}_${d}` }); return true; }
      files.add(file);
      fs.writeFileSync(path.join(dir, file), png.buf);
      const hands = animationHands(a.hands, count, frameW, png.h);
      anims.push({
        id: `${act}_${d}`, name: `${act}_${d}`,
        action: String(a.actionName || act).slice(0, 40), actionId: act,
        direction: d, directionName: String(a.directionName || d).slice(0, 20),
        fps: num(a.fps, 1, 60, 8), loop: a.loop !== false,
        file, frameW, frameH: png.h, count,
        cx: Math.round(num(a.cx, 0, frameW, frameW / 2)), base: Math.round(num(a.base, 0, png.h, png.h - 1)),
        ...(hands ? { hands } : {})
      });
    }
    for (const f of fs.readdirSync(dir)) if (/^anim_.+\.png$/i.test(f) && !files.has(f)) fs.rmSync(path.join(dir, f), { force: true });
    const fresh = store.readAsset(id);
    fresh.animations = anims;
    fresh.pivot = "bottom";
    if (!fresh.kind) fresh.kind = "character";
    fresh.updatedAt = new Date().toISOString();
    writeJson(path.join(dir, "asset.json"), fresh);
    sendJson(res, 200, { ok: true, asset: fresh });
    return true;
  }

  sendJson(res, 405, { ok: false, error: `不支持 ${method}` });
  return true;
}
