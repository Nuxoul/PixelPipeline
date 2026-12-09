/**
 * Character animation API (/api/character/...).
 *   GET  /api/character/<id>/work         working state of the character page (directions, every action × direction)
 *   PUT  /api/character/<id>/work         save it (pictures as PNG data URLs; omitted pictures keep the saved file)
 *                                         keep: true = drawn cells that the page doesn't know (an AI made them since) stay. GET with ?again: not opened, only read once more (rig-before.mjs)
 *                                         GET also: skeleton: null | { weapon, rev, body, hands }
 *   POST /api/character/<id>/ready        { actions? } → { baked, kept, warnings, wrote, asset }      bakes what the skeleton changed, writes the animations (ready.mjs)
 *   POST /api/character/<id>/use-rig      { action } → { key, baked, asset }                          the skeleton's instead of a drawn one, the drawn one into the bin
 *   PUT  /api/character/<id>/animations   write the finished animations into the asset (asset.animations + strip PNGs)
 *
 * Hand anchor points (挂点): work cells keep `hands` (one per frame, { dx, dy, angle, flip, behind } from the frame
 * anchor); saved animations keep `hands` (one per frame, { x, y, angle, flip, behind } in frame pixels).
 *
 * Cells baked from the 2D skeleton (mode: "rig", see lib/rig-routes.mjs) also have the body in two layers, strips of the
 * same size and anchor as the cell's: back, then the weapon, then front. They also keep their own fps / loop, set in the
 * skeleton editor. The page sends such a cell back without a picture, its files stay as they are. A saved animation is
 * on the page's shared canvas (one for all cells), so there the layers are moved onto that canvas too (fitLayers).
 *
 * Effects on them (cell.fx, shared/fx.js, set in the skeleton editor) are the server's: the page doesn't send them, they stay as baked and go into the
 * saved animation (animation.fx, points from the anchor { dx, dy } like in the cell, start / hit for the speed it is saved with).
 *
 * Files inside the asset folder:
 *   char/work.json, char/dir_<dir>.png, char/cell_<action>_<dir>.png   working state
 *   char/cell_<action>_<dir>_back.png / _front.png                       its layers (mode: "rig" only)
 *   anim_<action>_<dir>.png                                              saved animations (read by the exporter)
 *   anim_<action>_<dir>_back.png / _front.png                            their layers (animation.layers = { back, front })
 *
 * ctx = { store, sendJson, readJsonBody, pngFromDataUrl, assetAnimations, DATA_DIR }
 */
import fs from "node:fs";
import path from "node:path";
import { cleanHand, normAngle } from "../shared/hands.js";
import { timeFx } from "../shared/fx.js";
import { encodePng, decodePng } from "./png.mjs";
import { kindOf } from "../shared/bodies.js";
import { revOf } from "./rig-routes.mjs";
import { opened } from "./rig-before.mjs";
import { drawnWhy } from "./cells.mjs";
import { noteChange } from "./changes.mjs";
import { stampOf } from "./stamp.mjs";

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

// ─── layers of rig cells ───

/** the saved layers of a rig cell: { back, front, w, h (strip), frameW, count, cx, base }; null when there are none */
function savedLayers(dir, cell) {
  if (cell?.mode !== "rig" || !cell.layers || !(cell.frameW > 0) || !(cell.count > 0)) return null;
  try {
    const [back, front] = ["back", "front"].map(k => decodePng(fs.readFileSync(path.join(dir, cell.file.replace(/\.png$/, `_${k}.png`)))));
    if (back.w !== cell.frameW * cell.count || front.w !== back.w || front.h !== back.h) return null;
    return { back: back.rgba, front: front.rgba, w: back.w, h: back.h, frameW: cell.frameW, count: cell.count, cx: cell.cx, base: cell.base };
  } catch { return null; }
}

/**
 * Layers for a strip of the whole body sent by the page (png { rgba, w, h }, at { frameW, count, cx, base }), from the
 * saved ones: moved onto the page's canvas, frames found again when they were reordered, copied or deleted. Pixels
 * changed by hand go to the layer that shows there, so back + front is always exactly the strip.
 * null when the strip is another picture altogether (e.g. made again by AI).
 */
function fitLayers(png, at, src) {
  const { w: W, h: H } = png, fw = at.frameW, sx0 = src.cx - at.cx, sy0 = src.base - at.base;
  const whole = new Uint32Array(png.rgba.buffer, png.rgba.byteOffset, W * H);
  const back = new Uint32Array(src.back.buffer, src.back.byteOffset, src.w * src.h), front = new Uint32Array(src.front.buffer, src.front.byteOffset, src.w * src.h);
  const alpha = new Uint8Array(png.rgba.buffer, png.rgba.byteOffset, W * H * 4);
  const out = { back: new Uint32Array(W * H), front: new Uint32Array(W * H) };
  // pixel of source frame j under pixel (x, y) of a frame on the new canvas (−1 = outside)
  const under = (j, x, y) => { const sx = x + sx0, sy = y + sy0; return sx >= 0 && sy >= 0 && sx < src.frameW && sy < src.h ? sy * src.w + j * src.frameW + sx : -1; };
  const drawn = new Uint32Array(src.w * src.h);
  for (let i = 0; i < drawn.length; i++) drawn[i] = front[i] || back[i];
  const pixel = (i, x, y) => { const p = y * W + i * fw + x; return alpha[p * 4 + 3] ? whole[p] : 0; };
  const same = (i, j) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < fw; x++) { const s = under(j, x, y); if (pixel(i, x, y) !== (s < 0 ? 0 : drawn[s])) return false; }
    return true;
  };
  let solid = 0, changed = 0;
  for (let i = 0; i < at.count; i++) {
    let j = i < src.count && same(i, i) ? i : -1;
    for (let k = 0; j < 0 && k < src.count; k++) if (k !== i && same(i, k)) j = k;
    if (j < 0) j = Math.min(i, src.count - 1);
    let backUsed = false;
    for (let y = 0; y < src.h && !backUsed; y++) for (let x = 0; x < src.frameW; x++) if (back[y * src.w + j * src.frameW + x]) { backUsed = true; break; }
    for (let y = 0; y < H; y++) for (let x = 0; x < fw; x++) {
      const v = pixel(i, x, y), s = under(j, x, y), p = y * W + i * fw + x;
      let b = s < 0 ? 0 : back[s], f = s < 0 ? 0 : front[s];
      if (v) solid++;
      if (v !== (f || b)) {
        changed++;
        if (!v) b = f = 0;
        else if (f || !backUsed) f = v;   // (back empty = the weapon is behind the whole body on this frame)
        else b = v;
      }
      out.back[p] = b; out.front[p] = f;
    }
  }
  if (changed > solid * 0.4) return null;
  return { back: encodePng(W, H, out.back), front: encodePng(W, H, out.front) };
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
  const v = stampOf(path.join(dir, rel));
  return v && `/data/library/${id}/${rel}?v=${v}`;
};

function withUrls(id, dir, work) {
  const out = structuredClone(work);
  for (const d of Object.values(out.directions || {})) if (d.file) d.url = fileUrl(id, d.file, dir);
  for (const c of Object.values(out.cells || {})) {
    if (c.file) c.url = fileUrl(id, c.file, dir);
    if (c.layers) c.layerUrls = { back: fileUrl(id, c.layers.back, dir), front: fileUrl(id, c.layers.front, dir) };
  }
  return out;
}

/** every action id something is kept under, also of actions that were deleted: a new one must not get it (shared/act-ids.js) */
const usedActs = (dir, asset, work) => [...new Set([...(work.actions || []).map(a => a?.id), ...Object.keys(work.cells || {}).map(k => k.split("|")[0]), ...(asset.animations || []).map(a => a.actionId), ...Object.keys(readJson(path.join(dir, "char", "rig", "rig.json"), {}).anims || {})].filter(Boolean).map(String))];

const pictureOf = (id, dir, a) => fileUrl(id, (a.versions.find(v => v.v === a.current) || a.versions.at(-1)).file, dir);
/** what the overview has to know of it */
function skeletonOf(dir) { const r = readJson(path.join(dir, "char", "rig", "rig.json"), null), k = r && kindOf(r); return r && { weapon: r.weapon || null, rev: revOf(dir), body: k.name, hands: Boolean(k.hands) }; }

// keep only plain settings fields (no pictures) in work.json
function cleanMeta(o, allow) {
  const r = {};
  for (const k of allow) if (o[k] !== undefined) r[k] = o[k];
  return r;
}

export async function handleCharacterApi(req, res, url, ctx) {
  const { store, sendJson, readJsonBody, pngFromDataUrl } = ctx;
  const m = /^\/api\/character\/([a-z0-9_-]+)\/(work|animations|ready|use-rig)$/i.exec(url.pathname);
  if (!m) return false;
  const [, id, what] = m;
  const method = req.method || "GET";
  const asset = store.readAsset(id);
  if (!asset) { sendJson(res, 404, { ok: false, error: "找不到这个素材" }); return true; }
  const dir = store.assetDir(id);
  const workFile = path.join(dir, "char", "work.json");

  if (what === "work" && method === "GET") {
    const w = readJson(workFile, {});
    if (!url.searchParams.has("again")) opened(id);
    sendJson(res, 200, { ok: true, asset, work: withUrls(id, dir, w), usedActs: usedActs(dir, asset, w), skeleton: skeletonOf(dir), picture: pictureOf(id, dir, asset) });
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
    for (let [key, v] of Object.entries(b.cells || {})) {
      const [act, d] = String(key).split("|");
      const a = cleanId(act);
      if (!a || !DIRS.has(d) || !v) continue;
      const rel = `char/cell_${a}_${d}.png`;
      if (v.mode === "rig" && !v.png && !old.cells?.[`${a}|${d}`]) continue;   // cleared with its skeleton since the page read it (rig-clear.mjs)
      // since the page read it the cell was baked, or drawn: what is there stays as it is, the page has no picture to put in its place
      const there = old.cells?.[`${a}|${d}`];
      if (!v.png && there?.file && (v.mode === "rig") !== (there.mode === "rig") && fs.existsSync(path.join(dir, there.file))) {
        work.cells[`${a}|${d}`] = there;
        for (const f of [there.file, there.layers?.back, there.layers?.front]) if (f) keepFiles.add(f);
        continue;
      }
      const was = v.mode === "rig" ? old.cells?.[`${a}|${d}`] : null, src = was && savedLayers(dir, was);
      // baked again since the page read it: the files are the new ones, so are the sizes, hands and speed
      if ((src || was?.noHands) && !v.png && (Boolean(v.noHands) !== Boolean(was.noHands) || ["frameW", "frameH", "count", "cx", "base"].some(k => v[k] !== was[k]))) v = was;
      let layers = src && !v.png ? { back: null, front: null } : null;   // no new picture: the layer files stay as they are
      if (v.png) {
        const png = pngFromDataUrl(v.png);
        if (v.frameW > 0 && v.count > 0 && png.w !== v.frameW * v.count) { sendJson(res, 400, { ok: false, error: `${key} 的条带宽度和帧数对不上` }); return true; }
        if (src && v.frameW > 0 && v.count > 0) layers = fitLayers(png, { frameW: v.frameW, count: v.count, cx: num(v.cx, 0, v.frameW, src.cx), base: num(v.base, 0, png.h, src.base) }, src);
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
      // baked from the 2D skeleton: its two layers and its own speed
      if (v.mode === "rig") {
        const cell = work.cells[`${a}|${d}`];
        cell.mode = "rig";
        if (v.noHands) cell.noHands = true;   // (a body without hands: nobody guesses where they are)
        const fps = v.fps ?? was?.fps, loop = v.loop ?? was?.loop;
        if (fps !== undefined) cell.fps = num(fps, 1, 60, 8);
        if (loop !== undefined) cell.loop = Boolean(loop);
        if (has && was?.fx && was.count === cell.count) cell.fx = was.fx;
        if (has && layers) {
          cell.layers = {};
          for (const k of ["back", "front"]) {
            const file = `char/cell_${a}_${d}_${k}.png`;
            if (layers[k]) fs.writeFileSync(path.join(dir, file), layers[k]);
            cell.layers[k] = file;
            keepFiles.add(file);
          }
        }
      }
      if (Number.isInteger(v.handsV)) work.cells[`${a}|${d}`].handsV = v.handsV;
      const hands = has && !work.cells[`${a}|${d}`].noHands ? workHands(v.hands, Math.round(num(v.count, 0, 256, 0))) : undefined;
      if (hands) work.cells[`${a}|${d}`].hands = hands;
      if (has) keepFiles.add(rel);
    }
    // drawn since the page read it: the page would throw away what it has never seen
    if (b.keep === true) for (const [k, c] of Object.entries(old.cells || {})) if (!work.cells[k] && drawnWhy(dir, c)) { work.cells[k] = c; if (c.file) keepFiles.add(c.file); }
    // drop pictures of directions / cells that no longer exist
    for (const f of fs.readdirSync(path.join(dir, "char"))) if (!keepFiles.has(`char/${f}`) && /\.png$/i.test(f)) fs.rmSync(path.join(dir, "char", f), { force: true });
    writeJson(workFile, work);
    sendJson(res, 200, { ok: true, work: withUrls(id, dir, work) });
    return true;
  }

  if ((what === "ready" || what === "use-rig") && method === "POST") {
    const b = (await readJsonBody(req)) || {}, R = await import("./ready.mjs"), r = what === "ready" ? await R.makeReady(ctx, id, { actions: b.actions, most: 400 }) : await R.useRig(ctx, id, String(b.action || ""));
    if (r.baked.length) noteChange({ by: "page", client: String(req.headers["x-pp-client"] || "").slice(0, 40) || null, id, name: asset.name, what: "bake", rev: revOf(dir) });
    sendJson(res, 200, { ok: true, ...r });
    return true;
  }

  if (what === "animations" && method === "PUT") {
    const b = await readJsonBody(req);
    const list = Array.isArray(b.animations) ? b.animations : [];
    if (!list.length) { sendJson(res, 400, { ok: false, error: "没有可保存的动画" }); return true; }
    const anims = [];
    const files = new Set();
    const work = readJson(workFile, {});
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
      const hands = work.cells?.[`${act}|${d}`]?.noHands ? null : animationHands(a.hands, count, frameW, png.h);
      const cx = Math.round(num(a.cx, 0, frameW, frameW / 2)), base = Math.round(num(a.base, 0, png.h, png.h - 1));
      // baked from the 2D skeleton: the body in two layers as well, the weapon goes between them
      const src = savedLayers(dir, work.cells?.[`${act}|${d}`]), lay = src && fitLayers(png, { frameW, count, cx, base }, src);
      const layers = lay && { back: `anim_${act}_${d}_back.png`, front: `anim_${act}_${d}_front.png` };
      if (lay) for (const k of ["back", "front"]) { fs.writeFileSync(path.join(dir, layers[k]), lay[k]); files.add(layers[k]); }
      const cell = work.cells?.[`${act}|${d}`], fps = num(a.fps, 1, 60, 8);
      // (an effect's hit is so many seconds after its start: at another speed that is another number of frames)
      const fx = cell?.mode === "rig" && cell.fx && cell.count === count ? cell.fx.map(e => timeFx(e, { played: true, v: e.v, name: e.name, loop: e.loop, fps: 1, hitFrame: e.hit === null ? -1 : (e.hit - e.start) / (cell.fps || fps) }, { fps })) : null;
      anims.push({
        id: `${act}_${d}`, name: `${act}_${d}`,
        action: String(a.actionName || act).slice(0, 40), actionId: act,
        direction: d, directionName: String(a.directionName || d).slice(0, 20),
        fps, loop: a.loop !== false,
        file, frameW, frameH: png.h, count,
        cx, base,
        ...(hands ? { hands } : {}),
        ...(layers ? { layers } : {}),
        ...(fx ? { fx } : {})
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
