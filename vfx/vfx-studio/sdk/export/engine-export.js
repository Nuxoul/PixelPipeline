/**
 * Engine export for 2D pixel VFX — PixelPipeline addition (not in upstream anormal-vfx-pix).
 *
 * Pure ESM with no node: imports, so it runs in Node and in the browser.
 * Input : renderClip() result + compiled project (+ the .vfx.json file for playback/anchor info)
 * Output: { files: [...], summary } where every file is one of
 *   { path, kind: "image", width, height, rgba }   → caller encodes PNG
 *   { path, kind: "text", text }                    → UTF-8 text
 *   { path, kind: "audio" }                         → caller writes the baked WAV here
 *
 * Targets: generic (PNG sheet + per-frame PNG + Aseprite-style JSON), roblox (flipbook grid +
 * .rbxmx + player module), unity (sheet + .meta with sliced sprites + .anim), godot (sheet +
 * SpriteFrames .tres + AnimatedSprite2D .tscn).
 */

export const ENGINE_TARGETS = ["generic", "roblox", "unity", "godot"];

export const DEFAULT_ENGINE_OPTIONS = Object.freeze({
  targets: ["generic"],
  layers: "auto",      // auto | merged | split   (auto: split only for roblox when the back layer has pixels)
  anchor: "auto",      // auto | head | centroid | none   (auto: head for travel effects, otherwise none)
  trim: "center",      // center | none   (center: cut empty borders symmetrically, keeps the anchor in the middle)
  margin: 1,           // px kept around the content when trimming (before scaling)
  scale: 1,            // integer nearest-neighbour scale for generic / unity / godot
  maxFrames: 0,        // 0 = keep every frame (generic / unity / godot)
  trimFrames: true,    // drop fully empty frames at the start / end (not for loops); timings shift with it
  padding: 2,          // px between cells, after scaling
  audio: true,
  exportName: "",      // file / folder name; Unity · Godot · Roblox instance names use its ASCII form
  // layout: auto | 2x2 | 4x4 | 8x8 | custom (Roblox FlipbookLayout.Custom, cols x rows picked to fit the frames)
  // maxScale: nearest-neighbour scale cap (Roblox filters particle textures; past ~8x there is nothing left to gain)
  roblox: { layout: "auto", maxTexture: 1024, maxScale: 8, pixelsPerStud: 6, lightEmission: 0, brightness: 1, zOffsetFront: 1, zOffsetBack: -1 },
  unity: { pixelsPerUnit: 32 },
  godot: { resDir: "res://pixel_vfx" }
});

// @section opts | 合并用户选项与默认值
export function resolveEngineOptions(user = {}) {
  const d = DEFAULT_ENGINE_OPTIONS;
  const o = { ...d, ...user };
  o.roblox = { ...d.roblox, ...(user.roblox || {}) };
  o.unity = { ...d.unity, ...(user.unity || {}) };
  o.godot = { ...d.godot, ...(user.godot || {}) };
  o.targets = (Array.isArray(o.targets) ? o.targets : [o.targets]).filter(t => ENGINE_TARGETS.includes(t));
  if (!o.targets.length) o.targets = ["generic"];
  o.scale = clampInt(o.scale, 1, 16, 1);
  o.margin = clampInt(o.margin, 0, 64, 1);
  o.padding = clampInt(o.padding, 0, 64, 2);
  o.maxFrames = clampInt(o.maxFrames, 0, 999, 0);
  o.trimFrames = o.trimFrames !== false && o.trimFrames !== "false";
  o.roblox.maxScale = clampInt(o.roblox.maxScale, 1, 32, 8);
  return o;
}

function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
}

// ─────────────────────────────────────────────────────────────────────────────
// Frame preparation
// ─────────────────────────────────────────────────────────────────────────────

// @section frames:composite | back 在下、front 在上的直通 alpha 合成
function compositeOver(front, back, n) {
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const fa = front[o + 3] / 255, ba = back[o + 3] / 255;
    const a = fa + ba * (1 - fa);
    if (a <= 0) continue;
    out[o + 3] = Math.round(a * 255);
    for (let c = 0; c < 3; c++) out[o + c] = Math.round((front[o + c] * fa + back[o + c] * ba * (1 - fa)) / a);
  }
  return out;
}

function hasPixels(buf) {
  for (let i = 3; i < buf.length; i += 4) if (buf[i]) return true;
  return false;
}

// @section frames:head | 弹道 / 光束层的弹头遥测 → 逐帧锚点（前后填充）
export function buildHeadTargets(render, project) {
  const N = render.frameCount;
  const kinds = new Set((project?.layers || []).filter(l => l.kind === "projectile" || l.kind === "beam").map(l => l.id));
  const raw = new Array(N).fill(null);
  const acc = new Map();
  for (const t of render.telemetry || []) {
    if (t.headX == null || t.headY == null || !kinds.has(t.layerId)) continue;
    const i = t.frame;   // 0-based like render.frames (pipeline.js / clip-audio.js use it that way)
    if (i < 0 || i >= N) continue;
    const a = acc.get(i) || { x: 0, y: 0, n: 0 };
    a.x += t.headX; a.y += t.headY; a.n++;
    acc.set(i, a);
  }
  for (const [i, a] of acc) raw[i] = { x: a.x / a.n, y: a.y / a.n };
  const first = raw.findIndex(Boolean);
  let lastHeadFrame = -1;
  raw.forEach((v, i) => { if (v) lastHeadFrame = i; });
  if (first < 0) return { targets: raw, lastHeadFrame };
  const out = new Array(N).fill(null);
  let last = raw[first];
  for (let i = 0; i < N; i++) {
    if (raw[i]) last = raw[i];
    out[i] = i < first ? raw[first] : last;
  }
  return { targets: out, lastHeadFrame };
}

function alphaCentroid(rgba, W, H) {
  let sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const a = rgba[(y * W + x) * 4 + 3];
      if (!a) continue;
      sx += x * a; sy += y * a; sw += a;
    }
  }
  return sw ? { x: sx / sw, y: sy / sw } : null;
}

// @section frames:translate | 整数像素平移（越界裁掉，保持锐利）
function translateFrame(rgba, W, H, dx, dy) {
  const ix = Math.round(dx), iy = Math.round(dy);
  if (!ix && !iy) return rgba;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = y - iy;
    if (sy < 0 || sy >= H) continue;
    for (let x = 0; x < W; x++) {
      const sx = x - ix;
      if (sx < 0 || sx >= W) continue;
      const so = (sy * W + sx) * 4, o = (y * W + x) * 4;
      out[o] = rgba[so]; out[o + 1] = rgba[so + 1]; out[o + 2] = rgba[so + 2]; out[o + 3] = rgba[so + 3];
    }
  }
  return out;
}

// @section frames:crop | 以画布中心为准裁成 S×S（S 可大于画布，超出部分透明）
function cropCentered(buf, W, H, S) {
  const out = new Uint8Array(S * S * 4);
  const ox = Math.round(W / 2 - S / 2), oy = Math.round(H / 2 - S / 2);
  for (let y = 0; y < S; y++) {
    const sy = oy + y;
    if (sy < 0 || sy >= H) continue;
    for (let x = 0; x < S; x++) {
      const sx = ox + x;
      if (sx < 0 || sx >= W) continue;
      const so = (sy * W + sx) * 4, o = (y * S + x) * 4;
      out[o] = buf[so]; out[o + 1] = buf[so + 1]; out[o + 2] = buf[so + 2]; out[o + 3] = buf[so + 3];
    }
  }
  return out;
}

function centeredExtent(bufs, W, H) {
  // largest distance (in px) of any visible pixel from the canvas centre, per axis
  let ex = 0, ey = 0, any = false;
  for (const buf of bufs) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!buf[(y * W + x) * 4 + 3]) continue;
        any = true;
        ex = Math.max(ex, Math.abs(x + 0.5 - W / 2));
        ey = Math.max(ey, Math.abs(y + 0.5 - H / 2));
      }
    }
  }
  return any ? Math.ceil(Math.max(ex, ey)) : 0;
}

// @section frames:scale | 最近邻整数放大
export function scaleNearest(buf, w, h, s) {
  if (s === 1) return buf;
  const W = w * s, H = h * s;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = (y / s) | 0;
    for (let x = 0; x < W; x++) {
      const so = (sy * w + ((x / s) | 0)) * 4, o = (y * W + x) * 4;
      out[o] = buf[so]; out[o + 1] = buf[so + 1]; out[o + 2] = buf[so + 2]; out[o + 3] = buf[so + 3];
    }
  }
  return out;
}

/** every s-th pixel, the one in the middle of its s × s (for pictures that are too big for a cell) */
function shrinkNearest(buf, size, s) {
  const n = Math.floor(size / s), out = new Uint8Array(n * n * 4), m = s >> 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const so = ((y * s + m) * size + x * s + m) * 4; out.set(buf.subarray(so, so + 4), (y * n + x) * 4); }
  return out;
}

// @section frames:pick | 从 N 帧里均匀挑 M 帧（保留首尾）
export function pickFrameIndices(N, M) {
  if (!M || M >= N) return Array.from({ length: N }, (_, i) => i);
  if (M === 1) return [0];
  return Array.from({ length: M }, (_, i) => Math.round(i * (N - 1) / (M - 1)));
}

/**
 * @section frames:resample | 把 M 帧均匀铺进 C 个格子（每格时长相同）：格子 k 放第 floor(k·M/C) 帧
 * C > M 时有的帧放两格（时间不变），C < M 时抽帧；keep 帧（命中帧）抽帧时一定留下。
 */
export function resampleIndices(M, C, keep = -1) {
  const idx = Array.from({ length: C }, (_, k) => Math.min(M - 1, Math.floor(k * M / C)));
  if (keep >= 0 && keep < M && C < M && !idx.includes(keep)) idx[Math.min(C - 1, Math.floor(keep * C / M))] = keep;
  return idx;
}

// @section frames:hit-time | 输出帧序列 idx（每帧 frameSec 秒）里，源帧 f 第一次出现的时间
export function timeOfFrame(idx, frameSec, f) {
  if (f < 0) return -1;
  const j = idx.findIndex(i => i >= f);
  return num((j < 0 ? idx.length - 1 : j) * frameSec);
}

/**
 * @section frames:hit | 命中帧：遥测 impact ≥ 0.7 的峰（预览的受击闪白、音效的冲击点也用它）；
 * 没有就用预览的「触发帧」（stage.triggerFrame，循环特效不用）；都没有 = -1。
 */
export function findHitFrames(render, file, N, mode) {
  const imp = new Float32Array(N);
  for (const t of render.telemetry || []) {
    const f = t.frame;
    if (f >= 0 && f < N) imp[f] = Math.max(imp[f], +t.impact || 0);
  }
  const frames = [];
  for (let f = 0; f < N; f++) {
    if (imp[f] < 0.7) continue;
    const prev = frames[frames.length - 1];
    if (prev !== undefined && f - prev < 3) { if (imp[f] > imp[prev]) frames[frames.length - 1] = f; continue; }
    frames.push(f);
  }
  if (frames.length) {
    const frame = frames.reduce((a, f) => (imp[f] > imp[a] ? f : a), frames[0]);
    return { frame, frames, source: "impact" };
  }
  const trig = file?.stage?.triggerFrame;
  if (mode !== "loop" && Number.isInteger(trig) && trig >= 0 && trig < N) return { frame: trig, frames: [trig], source: "trigger" };
  return { frame: -1, frames: [], source: "none" };
}

/**
 * @section frames:prepare | 合成 / 对齐 / 去首尾空帧 / 裁空白，得到每帧的 merged、front、back
 */
export function prepareFrames(render, project, file, opts) {
  const W = render.width, H = render.height, N = render.frameCount;
  const fps = render.fps || project?.clip?.fps || 24;
  const mode = file?.playback?.mode || "oneshot";
  const anchorType = file?.anchor?.type || "body";
  const anchorMode = opts.anchor === "auto" ? (mode === "travel" ? "head" : "none") : opts.anchor;
  const { targets, lastHeadFrame } = buildHeadTargets(render, project);

  const front = [], back = [], merged = [];
  const shifts = [];   // whole pixels each frame was moved by the alignment (pp-clip.js puts the flight back with it)
  for (let i = 0; i < N; i++) {
    shifts.push([0, 0]);
    let f = render.frames[i].front, b = render.frames[i].back;
    let m = compositeOver(f, b, W * H);
    if (anchorMode !== "none") {
      let target = (anchorMode === "head") ? targets[i] : null;
      if (!target && anchorMode !== "none") target = alphaCentroid(m, W, H);
      if (target) {
        const dx = W / 2 - target.x, dy = H / 2 - target.y;
        shifts[i] = [Math.round(dx), Math.round(dy)];
        f = translateFrame(f, W, H, dx, dy);
        b = translateFrame(b, W, H, dx, dy);
        m = translateFrame(m, W, H, dx, dy);
      }
    }
    front.push(f); back.push(b); merged.push(m);
  }

  // drop fully empty frames at the start / end; loops keep them (they are part of the cycle)
  let first = 0, last = N - 1;
  if (opts.trimFrames !== false && mode !== "loop") {
    const has = merged.map(hasPixels);
    if (has.includes(true)) { first = has.indexOf(true); last = has.lastIndexOf(true); }
  }
  const M = last - first + 1;
  const keep = arr => (first === 0 && last === N - 1) ? arr : arr.slice(first, last + 1);
  const keptMerged = keep(merged);

  // hit / peak frame(s), shifted to the trimmed timeline
  const hitSrc = findHitFrames(render, file, N, mode);
  const shift = f => Math.max(0, Math.min(M - 1, f - first));
  const hitFrame = hitSrc.frame >= 0 ? shift(hitSrc.frame) : -1;
  const hitFrames = [...new Set(hitSrc.frames.map(shift))];

  let S = Math.max(W, H);
  if (opts.trim === "center") {
    const ext = centeredExtent(keptMerged, W, H);
    S = Math.max(2, 2 * (ext + opts.margin));
  }
  const crop = buf => (S === W && S === H) ? buf : cropCentered(buf, W, H, S);
  const keptFront = keep(front), keptBack = keep(back);
  return {
    W, H, N: M, sourceN: N, trimStart: first, trimEnd: N - 1 - last, fps, mode, anchorType, anchorMode, size: S,
    durationSec: M / fps,
    trimStartSec: first / fps,
    travelSec: mode === "travel" && lastHeadFrame >= 0 ? Math.max(0, Math.min(M, lastHeadFrame + 1 - first)) / fps : 0,
    hitFrame, hitFrames, hitSource: hitSrc.source,
    hasBack: keptBack.some(hasPixels),
    hasFront: keptFront.some(hasPixels),
    shifts: keep(shifts),
    merged: keptMerged.map(crop), front: keptFront.map(crop), back: keptBack.map(crop)
  };
}

// hit info for an output sequence idx (indices into prep frames), each output frame lasting frameSec
function hitInfo(prep, idx, frameSec) {
  const at = f => { const j = idx.findIndex(i => i >= f); return j < 0 ? idx.length - 1 : j; };
  return {
    hitTime: prep.hitFrame < 0 ? -1 : num(at(prep.hitFrame) * frameSec),
    hitFrame: prep.hitFrame < 0 ? -1 : at(prep.hitFrame),
    hitTimes: prep.hitFrames.map(f => num(at(f) * frameSec))
  };
}

// shared timing block for JSON / README: what was trimmed and where the hit is
function timingMeta(prep, hit) {
  return {
    hitTime: hit.hitTime, hitFrame: hit.hitFrame, hitTimes: hit.hitTimes, hitSource: prep.hitSource,
    trimmedStartFrames: prep.trimStart, trimmedEndFrames: prep.trimEnd, trimmedStartSec: num(prep.trimStartSec)
  };
}

function hitText(prep, hit) {
  if (hit.hitTime < 0) return "命中时间：没有（循环 / 没有冲击帧），HitTime = -1。";
  const src = prep.hitSource === "impact" ? "按特效里的冲击帧" : "按预览的「触发帧」";
  return `命中时间：开始后 ${hit.hitTime} 秒（第 ${hit.hitFrame + 1} 帧，${src}）${hit.hitTimes.length > 1 ? `；多段命中：${hit.hitTimes.join(" / ")} 秒` : ""}。做顿帧 / 震屏就在这个时间点。`;
}

function trimText(prep) {
  if (!prep.trimStart && !prep.trimEnd) return "";
  return `去掉了开头 ${prep.trimStart} 帧、结尾 ${prep.trimEnd} 帧空白帧（原来 ${prep.sourceN} 帧），所有时间都从去掉之后算起${prep.trimStart ? `，音效也去掉了开头 ${num(prep.trimStartSec)} 秒` : ""}。`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Packing
// ─────────────────────────────────────────────────────────────────────────────

// @section pack:grid | 把帧放进 cols×rows 格子；cell 为格子边长，内容居中
function packGrid(frames, size, { cols, rows, cell, gap, texW, texH, border }) {
  const out = new Uint8Array(texW * texH * 4);
  const rects = [];
  const inset = Math.floor((cell - size) / 2);
  frames.forEach((buf, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    const x0 = border + cx * (cell + gap), y0 = border + cy * (cell + gap);
    rects.push({ x: x0, y: y0, w: cell, h: cell });
    for (let y = 0; y < size; y++) {
      const ty = y0 + inset + y;
      if (ty < 0 || ty >= texH) continue;
      for (let x = 0; x < size; x++) {
        const tx = x0 + inset + x;
        if (tx < 0 || tx >= texW) continue;
        const so = (y * size + x) * 4, o = (ty * texW + tx) * 4;
        out[o] = buf[so]; out[o + 1] = buf[so + 1]; out[o + 2] = buf[so + 2]; out[o + 3] = buf[so + 3];
      }
    }
  });
  return { rgba: out, rects };
}

function simpleSheet(frames, size, scale, gap) {
  const M = frames.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(M)));
  const rows = Math.max(1, Math.ceil(M / cols));
  const cell = size * scale;
  const texW = cols * cell + (cols - 1) * gap;
  const texH = rows * cell + (rows - 1) * gap;
  const scaled = frames.map(f => scaleNearest(f, size, size, scale));
  const { rgba, rects } = packGrid(scaled, cell, { cols, rows, cell, gap, texW, texH, border: 0 });
  return { rgba, rects, cols, rows, cell, texW, texH, scaled };
}

function layerSets(prep, opts, target) {
  const split = opts.layers === "split" || (opts.layers === "auto" && target === "roblox" && prep.hasBack);
  if (!split) return [{ key: "", label: "merged", frames: prep.merged }];
  const sets = [];
  if (prep.hasFront || !prep.hasBack) sets.push({ key: "_front", label: "front", frames: prep.front });
  if (prep.hasBack) sets.push({ key: "_back", label: "back", frames: prep.back });
  return sets;
}

// ─────────────────────────────────────────────────────────────────────────────
// Small utilities
// ─────────────────────────────────────────────────────────────────────────────

export function safeBaseName(name) {
  const s = String(name || "vfx").normalize("NFKC").replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "");
  return s || "vfx";
}

// ASCII identifier for engines that dislike non-ASCII names (Unity sprite names, Godot ids)
function asciiId(name, fallback) {
  const s = String(name || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return s || fallback;
}

// deterministic 128-bit hash → 32 hex (Unity GUID stays stable across re-exports)
function hash128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1].map(v => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

const num = v => +(+v).toFixed(6);
const xmlEsc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ─────────────────────────────────────────────────────────────────────────────
// Targets
// ─────────────────────────────────────────────────────────────────────────────

// @section target:generic | PNG 图集 + 单帧 PNG + Aseprite 风格 JSON
function exportGeneric(prep, opts, base, ctx) {
  const files = [];
  const idx = pickFrameIndices(prep.N, opts.maxFrames);
  const fpsOut = idx.length / prep.durationSec;
  const durMs = Math.round(1000 / fpsOut);
  const hit = hitInfo(prep, idx, 1 / fpsOut);
  const layers = layerSets(prep, opts, "generic");
  const sheets = [];
  for (const L of layers) {
    const frames = idx.map(i => L.frames[i]);
    const sh = simpleSheet(frames, prep.size, opts.scale, opts.padding);
    const img = `${base}${L.key}.png`;
    files.push({ path: `generic/${img}`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
    sh.scaled.forEach((buf, i) => files.push({
      path: `generic/frames${L.key}/${base}${L.key}_${String(i).padStart(3, "0")}.png`,
      kind: "image", width: sh.cell, height: sh.cell, rgba: buf
    }));
    const json = {
      frames: sh.rects.map((r, i) => ({
        filename: `${base}${L.key}_${String(i).padStart(3, "0")}`,
        frame: { x: r.x, y: r.y, w: r.w, h: r.h },
        rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: r.w, h: r.h },
        sourceSize: { w: r.w, h: r.h },
        duration: durMs
      })),
      meta: {
        app: "PixelPipeline / anormal-vfx-pix",
        image: img,
        format: "RGBA8888",
        size: { w: sh.texW, h: sh.texH },
        scale: String(opts.scale),
        frameTags: [{ name: base, from: 0, to: idx.length - 1, direction: "forward" }],
        pixelVfx: {
          name: ctx.displayName, layer: L.label, mode: prep.mode, anchorType: prep.anchorType,
          fps: num(fpsOut), durationSec: num(prep.durationSec), travelSec: num(prep.travelSec),
          frameCount: idx.length, sourceFrameCount: prep.sourceN, cell: sh.cell, columns: sh.cols, rows: sh.rows,
          pivot: { x: 0.5, y: 0.5 }, sourcePixelSize: prep.size, scale: opts.scale,
          ...timingMeta(prep, hit)
        }
      }
    };
    files.push({ path: `generic/${base}${L.key}.json`, kind: "text", text: JSON.stringify(json, null, 2) });
    sheets.push({ layer: L.label, image: img, size: [sh.texW, sh.texH], frames: idx.length });
  }
  if (opts.audio && ctx.hasAudio) files.push({ path: `generic/${base}.wav`, kind: "audio" });
  return { files, info: { target: "generic", fps: num(fpsOut), frames: idx.length, hitTime: hit.hitTime, sheets } };
}

// @section target:roblox-layout | 选 Roblox flipbook 格子、放大倍数和贴图大小
// Roblox 的 flipbook 规则（create.roblox.com ParticleEmitter 文档）：贴图按 FlipbookLayout 切成格子，
// 不管格子里有没有画，所有格子都会按顺序播。OneShot：粒子一生（Lifetime）平均分给所有格子，FlipbookFramerate 不管用；
// Loop：每秒 FlipbookFramerate 格（最多 30）。所以这里让「格子数 = 要播的帧数」：帧少于格子就把帧均匀铺满
// （有的帧占两格，总时长不变），帧多于格子就均匀抽帧（命中帧一定留下）—— 永远不会播到空格子。
// Custom（FlipbookSizeX × FlipbookSizeY，各 1–64，2025-10 上线的新布局）可以让格子数正好等于帧数。
const RBX_MAX_RATE = 30;

function rbxFit(prep, opts, max, cols, rows, pow2) {
  const cellMax = Math.floor(Math.min(max / cols, max / rows));
  const maxScale = opts.roblox.maxScale || 8;
  let size = prep.size, crop = 0;
  // a picture bigger than the old 128 x 128 that doesn't fit: smaller as a whole, not with its edges cut off
  const less = Math.max(prep.W, prep.H) > 128 ? Math.ceil(size / cellMax) : 1;
  if (less > 1) {
    const px = Math.min(cellMax, Math.ceil(size / less)), cell = pow2 ? Math.min(cellMax, 2 ** Math.ceil(Math.log2(px))) : px;
    return { cols, rows, cells: cols * rows, cellMax, size: px * less, pad: 0, crop: 0, less, scale: 1 / less, cell, texW: cell * cols, texH: cell * rows };
  }
  if (size > cellMax) { crop = size - cellMax; size = cellMax; }
  const pad0 = Math.max(0, Math.min(opts.padding, Math.floor((cellMax - size) / 2)));
  // biggest nearest-neighbour scale; padding may shrink for one more step (frames already keep a transparent margin)
  let scale = Math.max(1, Math.floor((cellMax - 2 * pad0) / size));
  const tight = Math.floor(cellMax / size);
  if (tight > scale) scale = tight;
  // with trim=center the outer `margin` px are known to be empty: cutting them may buy one more scale step
  if (opts.trim === "center" && !crop) {
    const core = Math.max(1, size - 2 * opts.margin);
    const sCore = Math.min(maxScale, Math.floor(cellMax / core));
    if (sCore > scale) { scale = sCore; size = Math.max(core, Math.min(size, Math.floor(cellMax / scale))); }
  }
  scale = Math.max(1, Math.min(maxScale, scale));
  const pad = Math.max(0, Math.min(opts.padding, Math.floor((cellMax - size * scale) / 2)));
  let cell = size * scale + 2 * pad;
  if (pow2) { let c = 8; while (c < cell && c < cellMax) c *= 2; cell = Math.max(cell, Math.min(c, cellMax)); }
  return { cols, rows, cells: cols * rows, cellMax, size, pad, crop, scale, cell, texW: cell * cols, texH: cell * rows };
}

function robloxPlan(prep, opts, warnings) {
  const max = [64, 128, 256, 512, 1024].includes(+opts.roblox.maxTexture) ? +opts.roblox.maxTexture : 1024;
  const M = prep.N, D = prep.durationSec, isLoop = prep.mode === "loop";
  // Loop plays at most 30 cells / s: allow ~10% slower loops before falling back to fewer cells
  const rateOk = cells => !isLoop || cells <= RBX_MAX_RATE * D * 1.1 + 1e-6;
  const want = opts.roblox.layout;
  let g;
  if (want === "custom") {
    const F = isLoop ? Math.max(1, Math.min(M, Math.floor(RBX_MAX_RATE * D * 1.1 + 1e-6))) : M;
    let best = null, bestScore = -Infinity;
    for (let cols = 1; cols <= Math.min(64, F); cols++) {
      const rows = Math.ceil(F / cols);
      if (rows > 64) continue;
      const c = rbxFit(prep, opts, max, cols, rows, false);
      if (!rateOk(c.cells)) continue;
      // sharpness first (up to 4x), then as few repeated cells as possible, then a squarer sheet
      const score = Math.min(c.scale, 4) * 1000 - (c.cells - F) * 10 - Math.abs(cols - rows) - (c.crop || c.less ? 100000 * (c.less || 1) : 0);
      if (score > bestScore) { best = c; bestScore = score; }
    }
    g = { ...(best || rbxFit(prep, opts, max, Math.min(64, F), Math.ceil(F / Math.min(64, F)), false)), custom: true };
  } else {
    const fixed = { "2x2": 2, "4x4": 4, "8x8": 8 }[want];
    if (fixed) g = rbxFit(prep, opts, max, fixed, fixed, true);
    else {
      const c2 = rbxFit(prep, opts, max, 2, 2, true);
      const c4 = rbxFit(prep, opts, max, 4, 4, true);
      const c8 = rbxFit(prep, opts, max, 8, 8, true);
      if (M <= 4 || !rateOk(16)) g = c2;
      else if (M <= 16 || !rateOk(64)) g = c4;
      // more than 16 frames: 8x8 keeps them all, 4x4 has 4x the pixels per cell — keep frames unless 8x8 would be blurry
      else g = (!c8.crop && !c8.less && (c8.scale >= 2 || c4.scale < 2)) ? c8 : c4;
    }
  }
  const layoutName = g.custom ? `Custom ${g.cols}x${g.rows}` : `Grid${g.cols}x${g.rows}`;
  const idx = resampleIndices(M, g.cells, prep.hitFrame);
  let rate = g.cells / D;
  if (isLoop && rate > RBX_MAX_RATE) {
    rate = RBX_MAX_RATE;
    warnings.push(`Roblox 循环最快每秒 ${RBX_MAX_RATE} 格，循环一圈从 ${num(D)} 秒变成 ${num(g.cells / rate)} 秒`);
  }
  const distinct = new Set(idx).size;
  if (distinct < M) {
    warnings.push(`Roblox ${layoutName} 只有 ${g.cells} 格，${M} 帧均匀抽成 ${distinct} 帧（命中帧保留）${g.custom ? "" : "；想多留帧可以试「自定义格子」"}`);
  }
  if (g.crop) warnings.push(`Roblox ${layoutName} 每格最多 ${g.cellMax}px，特效内容 ${prep.size}px 放不下，四周各裁掉 ${Math.ceil(g.crop / 2)}px`);
  if (g.less) warnings.push(`Roblox ${layoutName} 每格最多 ${g.cellMax}px，特效有 ${prep.size}px，整个缩到 1/${g.less} 放进去，细节会少一些${g.cols > 2 && !g.custom ? "；帧不多的话选 2×2 会清楚一些" : ""}`);
  else if (g.scale < 2) warnings.push(`Roblox ${layoutName} 每格 ${g.cellMax}px，只能按 1 倍放进去，在游戏里会有点糊（Roblox 会平滑粒子贴图）`);
  return {
    ...g, idx, rate, cellSec: 1 / rate, cycleSec: g.cells / rate, distinct, layoutName,
    enumValue: g.custom ? 4 : { 2: 1, 4: 2, 8: 3 }[g.cols],
    hit: hitInfo(prep, idx, 1 / rate)
  };
}

function rbxNumberSeq(v) { return `0 ${num(v)} 0 1 ${num(v)} 0 `; }

function rbxEmitterXml(ref, name, p) {
  return `
    <Item class="ParticleEmitter" referent="${ref}">
      <Properties>
        <string name="Name">${xmlEsc(name)}</string>
        <bool name="Enabled">false</bool>
        <float name="Rate">0</float>
        <NumberRange name="Lifetime">${num(p.lifetime)} ${num(p.lifetime)} </NumberRange>
        <NumberRange name="Speed">0 0 </NumberRange>
        <Vector2 name="SpreadAngle"><X>0</X><Y>0</Y></Vector2>
        <NumberRange name="Rotation">0 0 </NumberRange>
        <NumberRange name="RotSpeed">0 0 </NumberRange>
        <float name="Drag">0</float>
        <Vector3 name="Acceleration"><X>0</X><Y>0</Y><Z>0</Z></Vector3>
        <NumberSequence name="Size">${rbxNumberSeq(p.size)}</NumberSequence>
        <NumberSequence name="Transparency">${rbxNumberSeq(0)}</NumberSequence>
        <NumberSequence name="Squash">${rbxNumberSeq(0)}</NumberSequence>
        <ColorSequence name="Color">0 1 1 1 0 1 1 1 1 0 </ColorSequence>
${p.texture ? `        <Content name="Texture"><url>${xmlEsc(p.texture)}</url></Content>
` : ""}        <token name="FlipbookLayout">${p.layout}</token>
${p.sizeX ? `        <int name="FlipbookSizeX">${p.sizeX}</int>
        <int name="FlipbookSizeY">${p.sizeY}</int>
` : ""}        <token name="FlipbookMode">${p.mode}</token>
        <NumberRange name="FlipbookFramerate">${num(p.framerate)} ${num(p.framerate)} </NumberRange>
        <bool name="FlipbookStartRandom">false</bool>
        <float name="LightEmission">${num(p.lightEmission)}</float>
        <float name="LightInfluence">0</float>
        <float name="Brightness">${num(p.brightness)}</float>
        <float name="ZOffset">${num(p.zOffset)}</float>
        <bool name="LockedToPart">true</bool>
        <token name="Orientation">0</token>
        <token name="EmissionDirection">1</token>
        <float name="TimeScale">1</float>
      </Properties>
    </Item>`;
}

function rbxValueXml(cls, ref, name, tag, value) {
  return `
      <Item class="${cls}" referent="${ref}">
        <Properties>
          <string name="Name">${xmlEsc(name)}</string>
          <${tag} name="Value">${xmlEsc(value)}</${tag}>
        </Properties>
      </Item>`;
}

// @section target:roblox | flipbook 格子图 + .rbxmx（Attachment + ParticleEmitter + Config）+ 播放模块
function exportRoblox(prep, opts, base, ctx) {
  const files = [];
  const warnings = [];
  const plan = robloxPlan(prep, opts, warnings);
  const layers = layerSets(prep, opts, "roblox");
  const dir = `roblox/${base}`;
  const sheetInfo = [];
  const crop = buf => (plan.size === prep.size) ? buf : cropCentered(buf, prep.size, prep.size, plan.size);
  for (const L of layers) {
    const scaled = new Map();   // repeated cells reuse the same scaled frame
    const frames = plan.idx.map(i => {
      if (!scaled.has(i)) scaled.set(i, plan.less ? shrinkNearest(crop(L.frames[i]), plan.size, plan.less) : scaleNearest(crop(L.frames[i]), plan.size, plan.size, plan.scale));
      return scaled.get(i);
    });
    const { rgba } = packGrid(frames, Math.round(plan.size * plan.scale), {
      cols: plan.cols, rows: plan.rows, cell: plan.cell, gap: 0, texW: plan.texW, texH: plan.texH, border: 0
    });
    const img = `${base}${L.key}.png`;
    files.push({ path: `${dir}/${img}`, kind: "image", width: plan.texW, height: plan.texH, rgba });
    sheetInfo.push({ layer: L.label, image: img });
  }

  const isLoop = prep.mode === "loop";
  const C = plan.cells;
  const cycle = plan.cycleSec;                       // = trimmed duration unless a loop had to slow down
  const lifetime = isLoop ? Math.max(cycle, Math.min(20, cycle * Math.ceil(10 / cycle))) : cycle;
  const hit = plan.hit;
  // visible studs: the whole quad (cell) maps to cell / scale source pixels
  const sizeStuds = (plan.cell / plan.scale) / Math.max(0.1, +opts.roblox.pixelsPerStud || 6);
  const emitters = layers.map((L, i) => rbxEmitterXml(`RBX${20 + i}`, L.label === "back" ? "Back" : (L.label === "front" ? "Front" : "Main"), {
    lifetime,
    size: sizeStuds,
    texture: "",
    layout: plan.enumValue,
    sizeX: plan.custom ? plan.cols : 0,
    sizeY: plan.custom ? plan.rows : 0,
    mode: isLoop ? 0 : 1,                            // Loop : OneShot (OneShot spreads all cells over Lifetime)
    framerate: Math.min(RBX_MAX_RATE, plan.rate),    // used by Loop; OneShot ignores it
    lightEmission: +opts.roblox.lightEmission || 0,
    brightness: +opts.roblox.brightness || 1,
    zOffset: L.label === "back" ? +opts.roblox.zOffsetBack : (L.label === "front" ? +opts.roblox.zOffsetFront : 0)
  })).join("");

  const config = [
    rbxValueXml("StringValue", "RBX2", "Mode", "string", prep.mode),
    rbxValueXml("StringValue", "RBX3", "AnchorType", "string", prep.anchorType),
    rbxValueXml("NumberValue", "RBX4", "Duration", "double", num(cycle)),
    rbxValueXml("NumberValue", "RBX5", "TravelTime", "double", num(Math.min(cycle, prep.travelSec))),
    rbxValueXml("NumberValue", "RBX6", "LoopCycle", "double", num(isLoop ? cycle : 0)),
    rbxValueXml("NumberValue", "RBX7", "HitTime", "double", hit.hitTime),
    rbxValueXml("StringValue", "RBX8", "HitTimes", "string", hit.hitTimes.join(",")),
    rbxValueXml("StringValue", "RBX9", "Source", "string", ctx.displayName)
  ].join("");

  const attName = ctx.asciiBase;
  const rbxmx = `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
  <Item class="Attachment" referent="RBX0">
    <Properties>
      <string name="Name">${xmlEsc(attName)}</string>
    </Properties>
    <Item class="Configuration" referent="RBX1">
      <Properties>
        <string name="Name">PixelVfx</string>
      </Properties>${config}
    </Item>${emitters}
  </Item>
</roblox>
`;
  files.push({ path: `${dir}/${base}.rbxmx`, kind: "text", text: rbxmx });
  files.push({ path: `${dir}/PixelVfxPlayer.lua`, kind: "text", text: ROBLOX_PLAYER_LUA });
  if (opts.audio && ctx.hasAudio) files.push({ path: `${dir}/${base}.wav`, kind: "audio" });

  const sheetDesc = `${plan.texW}x${plan.texH}，${plan.layoutName}，每格 ${plan.cell}px，像素${plan.less ? `缩到 1/${plan.less}` : `放大 ${plan.scale} 倍`}，${C} 格 = ${plan.distinct} 个不同的帧`;
  const readme = [
    `${ctx.displayName} → Roblox`,
    ``,
    `贴图：${sheetInfo.map(s => s.image).join("、")}（${sheetDesc}）`,
    `模型：${base}.rbxmx —— 一个 Attachment，里面是 ParticleEmitter（${layers.map(l => l.label).join(" / ")}）和 PixelVfx 配置`,
    `播放：PixelVfxPlayer.lua（ModuleScript）`,
    ``,
    `用法：`,
    `1. 把 PNG 上传到 Roblox（Image 类型），拿到编号，填到对应 ParticleEmitter 的 Texture（rbxassetid://编号）。`,
    `   Front = 角色前面那层，Back = 角色后面那层，Main = 合并的一层。`,
    `2. 把 ${base}.rbxmx 拖进 Studio，放到 ReplicatedStorage 的某个文件夹里当模板。`,
    `3. 把 PixelVfxPlayer.lua 建成 ModuleScript，然后：`,
    `   local PixelVfx = require(路径.PixelVfxPlayer)`,
    `   PixelVfx.play(模板, 角色.HumanoidRootPart)                       -- 一次性 / 光环`,
    `   PixelVfx.play(模板, 起点部件, { to = 目标部件 })                  -- 飞行类（${prep.mode === "travel" ? "本特效就是" : "本特效不是"}）`,
    `   PixelVfx.play(模板, 部件, { onHit = function() 顿帧 / 震屏 end })  -- 到命中时间时调用`,
    ``,
    hitText(prep, hit) + `（PixelVfx 配置里的 HitTime；多段命中在 HitTimes，逗号分开）`,
    `大小：每格画面 ${plan.cell / plan.scale} 个原始像素 = ${+sizeStuds.toFixed(2)} 格（按 ${opts.roblox.pixelsPerStud} 像素 = 1 格换算，可在 ParticleEmitter.Size 改）。`,
    `时长：${num(cycle)} 秒${isLoop ? `，循环一圈 ${num(cycle)} 秒（Loop，每秒 ${num(Math.min(RBX_MAX_RATE, plan.rate))} 格）` : `（OneShot：粒子 Lifetime ${num(lifetime)} 秒平均分给 ${C} 格）`}。`,
    trimText(prep) || null,
    `格子：Roblox 会按顺序播完贴图里的「所有」格子，所以导出时让每一格都有画面（帧少就均匀重复，帧多就均匀抽），不会播到空格子。`,
    plan.custom ? `注意：用的是 Roblox 的自定义格子（FlipbookLayout = Custom，FlipbookSizeX = ${plan.cols}，FlipbookSizeY = ${plan.rows}），老版本 Studio 不认这两个属性。` : null,
    `注意：Roblox 的粒子贴图会做平滑处理，${plan.less ? "缩小过的会有点糊。" : `所以导出时已经按最近邻放大了 ${plan.scale} 倍来减轻发糊。`}`,
    ...(warnings.length ? ["", "提示：", ...warnings.map(w => `- ${w}`)] : [])
  ].filter(l => l !== null).join("\n");
  files.push({ path: `${dir}/README.txt`, kind: "text", text: readme });

  return {
    files,
    info: {
      target: "roblox", layout: plan.layoutName, texture: plan.texW, textureSize: [plan.texW, plan.texH], cell: plan.cell, scale: plan.scale, ...(plan.less ? { less: plan.less } : {}), contentPx: plan.size,
      cells: C, frames: plan.distinct, fps: num(Math.min(RBX_MAX_RATE, plan.rate)), duration: num(cycle), hitTime: hit.hitTime,
      sizeStuds: num(sizeStuds), layers: layers.map(l => l.label), warnings
    }
  };
}

// @section target:unity-meta | Unity TextureImporter .meta（Sprite / Multiple / Point / 不压缩）
function unityTextureMeta({ guid, sprites, ppu, texW, texH }) {
  const maxSize = [32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].find(s => s >= Math.max(texW, texH)) || 16384;
  const spriteYaml = sprites.map(s => `    - serializedVersion: 2
      name: ${s.name}
      rect:
        serializedVersion: 2
        x: ${s.x}
        y: ${s.y}
        width: ${s.w}
        height: ${s.h}
      alignment: 0
      pivot: {x: 0.5, y: 0.5}
      border: {x: 0, y: 0, z: 0, w: 0}
      outline: []
      physicsShape: []
      tessellationDetail: 0
      bones: []
      spriteID: ${s.spriteId}
      internalID: ${s.internalId}
      vertices: []
      indices:
      edges: []
      weights: []`).join("\n");
  const table = sprites.map(s => `      ${s.name}: ${s.internalId}`).join("\n");
  return `fileFormatVersion: 2
guid: ${guid}
TextureImporter:
  internalIDToNameTable: []
  externalObjects: {}
  serializedVersion: 12
  mipmaps:
    mipMapMode: 0
    enableMipMap: 0
    sRGBTexture: 1
    linearTexture: 0
    fadeOut: 0
    borderMipMap: 0
    mipMapsPreserveCoverage: 0
    alphaTestReferenceValue: 0.5
    mipMapFadeDistanceStart: 1
    mipMapFadeDistanceEnd: 3
  bumpmap:
    convertToNormalMap: 0
    externalNormalMap: 0
    heightScale: 0.25
    normalMapFilter: 0
  isReadable: 0
  streamingMipmaps: 0
  streamingMipmapsPriority: 0
  vTOnly: 0
  ignoreMasterTextureLimit: 0
  grayScaleToAlpha: 0
  generateCubemap: 6
  cubemapConvolution: 0
  seamlessCubemap: 0
  textureFormat: 1
  maxTextureSize: 2048
  textureSettings:
    serializedVersion: 2
    filterMode: 0
    aniso: 1
    mipBias: 0
    wrapU: 1
    wrapV: 1
    wrapW: 1
  nPOTScale: 0
  lightmap: 0
  compressionQuality: 50
  spriteMode: 2
  spriteExtrude: 1
  spriteMeshType: 0
  alignment: 0
  spritePivot: {x: 0.5, y: 0.5}
  spritePixelsToUnits: ${ppu}
  spriteBorder: {x: 0, y: 0, z: 0, w: 0}
  spriteGenerateFallbackPhysicsShape: 0
  alphaUsage: 1
  alphaIsTransparency: 1
  spriteTessellationDetail: -1
  textureType: 8
  textureShape: 1
  singleChannelComponent: 0
  flipbookRows: 1
  flipbookColumns: 1
  maxTextureSizeSet: 0
  compressionQualitySet: 0
  textureFormatSet: 0
  ignorePngGamma: 0
  applyGammaDecoding: 0
  swizzle: 50462976
  cookieLightType: 0
  platformSettings:
  - serializedVersion: 3
    buildTarget: DefaultTexturePlatform
    maxTextureSize: ${maxSize}
    resizeAlgorithm: 0
    textureFormat: -1
    textureCompression: 0
    compressionQuality: 50
    crunchedCompression: 0
    allowsAlphaSplitting: 0
    overridden: 0
    androidETC2FallbackOverride: 0
    forceMaximumCompressionQuality_BC6H_BC7: 0
  spriteSheet:
    serializedVersion: 2
    sprites:
${spriteYaml}
    outline: []
    physicsShape: []
    bones: []
    spriteID:
    internalID: 0
    vertices: []
    indices:
    edges: []
    weights: []
    secondaryTextures: []
    nameFileIdTable:
${table}
  spritePackingTag:
  pSDRemoveMatte: 0
  pSDShowRemoveMatteOption: 0
  userData:
  assetBundleName:
  assetBundleVariant:
`;
}

// @section target:unity-anim | SpriteRenderer.m_Sprite 逐帧 AnimationClip
function unityAnimClip({ name, texGuid, sprites, fps, loop }) {
  const ref = s => `{fileID: ${s.internalId}, guid: ${texGuid}, type: 3}`;
  const keys = sprites.map((s, i) => `    - time: ${num(i / fps)}
      value: ${ref(s)}`).join("\n");
  const mapping = sprites.map(s => `    - ${ref(s)}`).join("\n");
  const stop = num(sprites.length / fps);
  return `%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!74 &7400000
AnimationClip:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${name}
  serializedVersion: 6
  m_Legacy: 0
  m_Compressed: 0
  m_UseHighQualityCurve: 1
  m_RotationCurves: []
  m_CompressedRotationCurves: []
  m_EulerCurves: []
  m_PositionCurves: []
  m_ScaleCurves: []
  m_FloatCurves: []
  m_PPtrCurves:
  - curve:
${keys}
    attribute: m_Sprite
    path:
    classID: 212
    script: {fileID: 0}
  m_SampleRate: ${num(fps)}
  m_WrapMode: 0
  m_Bounds:
    m_Center: {x: 0, y: 0, z: 0}
    m_Extent: {x: 0, y: 0, z: 0}
  m_ClipBindingConstant:
    genericBindings:
    - serializedVersion: 2
      path: 0
      attribute: 0
      script: {fileID: 0}
      typeID: 212
      customType: 23
      isPPtrCurve: 1
    pptrCurveMapping:
${mapping}
  m_AnimationClipSettings:
    serializedVersion: 2
    m_AdditiveReferencePoseClip: {fileID: 0}
    m_AdditiveReferencePoseTime: 0
    m_StartTime: 0
    m_StopTime: ${stop}
    m_OrientationOffsetY: 0
    m_Level: 0
    m_CycleOffset: 0
    m_HasAdditiveReferencePose: 0
    m_LoopTime: ${loop ? 1 : 0}
    m_LoopBlend: 0
    m_LoopBlendOrientation: 0
    m_LoopBlendPositionY: 0
    m_LoopBlendPositionXZ: 0
    m_KeepOriginalOrientation: 0
    m_KeepOriginalPositionY: 1
    m_KeepOriginalPositionXZ: 0
    m_HeightFromFeet: 0
    m_Mirror: 0
  m_EditorCurves: []
  m_EulerEditorCurves: []
  m_HasGenericRootTransform: 0
  m_HasMotionFloatCurves: 0
  m_Events: []
`;
}

// @section target:unity | 图集 + .meta（切好的 Sprite）+ .anim
function exportUnity(prep, opts, base, ctx) {
  const files = [];
  const idx = pickFrameIndices(prep.N, opts.maxFrames);
  const fpsOut = idx.length / prep.durationSec;
  const ppu = Math.max(1, +opts.unity.pixelsPerUnit || 32) * opts.scale;
  const hit = hitInfo(prep, idx, 1 / fpsOut);
  const id = ctx.asciiBase;
  const dir = `unity/${id}`;
  const layers = layerSets(prep, opts, "unity");
  const info = [];
  for (const L of layers) {
    const name = `${id}${L.key}`;
    const sh = simpleSheet(idx.map(i => L.frames[i]), prep.size, opts.scale, opts.padding);
    const texGuid = hash128(`pixelpipeline:unity:tex:${name}`);
    const sprites = sh.rects.map((r, i) => ({
      name: `${name}_${i}`,
      x: r.x, y: sh.texH - r.y - r.h, w: r.w, h: r.h,   // Unity rects start at the bottom-left
      internalId: 21300000 + i * 2,
      spriteId: hash128(`pixelpipeline:unity:sprite:${name}:${i}`)
    }));
    files.push({ path: `${dir}/${name}.png`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
    files.push({ path: `${dir}/${name}.png.meta`, kind: "text", text: unityTextureMeta({ guid: texGuid, sprites, ppu, texW: sh.texW, texH: sh.texH }) });
    files.push({ path: `${dir}/${name}.anim`, kind: "text", text: unityAnimClip({ name, texGuid, sprites, fps: fpsOut, loop: prep.mode === "loop" }) });
    files.push({ path: `${dir}/${name}.anim.meta`, kind: "text", text: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:unity:anim:${name}`)}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n` });
    info.push({ layer: L.label, texture: `${name}.png`, size: [sh.texW, sh.texH], cols: sh.cols, rows: sh.rows });
  }
  if (opts.audio && ctx.hasAudio) files.push({ path: `${dir}/${id}.wav`, kind: "audio" });
  // timing for game code (TextAsset): hit time for hit-stop / screen shake, trimmed frames
  files.push({
    path: `${dir}/${id}_info.json`, kind: "text", text: JSON.stringify({
      name: ctx.displayName, mode: prep.mode, fps: num(fpsOut), frames: idx.length, durationSec: num(prep.durationSec),
      travelSec: num(prep.travelSec), ...timingMeta(prep, hit)
    }, null, 2)
  });
  const readme = [
    `${ctx.displayName} → Unity`,
    ``,
    `把 ${id} 整个文件夹拖进 Unity 的 Assets（.meta 一起），贴图会自动切成 ${idx.length} 个 Sprite（Point 过滤、不压缩、Pixels Per Unit = ${ppu}）。`,
    `${id}*.anim 是逐帧动画（${num(fpsOut)} 帧/秒，${prep.mode === "loop" ? "循环" : "播一次"}），拖到带 SpriteRenderer 的物体上就能播。`,
    ``,
    `用粒子系统播：Texture Sheet Animation → Mode = Grid，Tiles = ${info[0]?.cols} x ${info[0]?.rows}，Frame over Time 从 0 到 ${num(idx.length / (info[0]?.cols * info[0]?.rows))}（只有 ${idx.length} 格有画面）。`,
    ``,
    hitText(prep, hit) + `（${id}_info.json 里的 hitTime，单位秒）`,
    ...(trimText(prep) ? [trimText(prep)] : []),
    ...(layers.length > 1 ? [``, `前层（_front）放在角色前面，后层（_back）放在角色后面：调 SpriteRenderer 的 Order in Layer。`] : [])
  ].join("\n");
  files.push({ path: `${dir}/README.txt`, kind: "text", text: readme });
  return { files, info: { target: "unity", fps: num(fpsOut), frames: idx.length, ppu, hitTime: hit.hitTime, sheets: info } };
}

// @section target:godot | 图集 + SpriteFrames(.tres) + AnimatedSprite2D(.tscn)
function exportGodot(prep, opts, base, ctx) {
  const files = [];
  const idx = pickFrameIndices(prep.N, opts.maxFrames);
  const fpsOut = idx.length / prep.durationSec;
  const hit = hitInfo(prep, idx, 1 / fpsOut);
  const id = ctx.asciiBase.toLowerCase();
  const resDir = String(opts.godot.resDir || "res://pixel_vfx").replace(/\/+$/, "") + `/${id}`;
  const dir = `godot/${id}`;
  const layers = layerSets(prep, opts, "godot");
  const nodes = [];
  let extId = 1;
  const sceneExt = [];
  for (const L of layers) {
    const name = `${id}${L.key}`;
    const sh = simpleSheet(idx.map(i => L.frames[i]), prep.size, opts.scale, opts.padding);
    files.push({ path: `${dir}/${name}.png`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
    const subs = sh.rects.map((r, i) => `[sub_resource type="AtlasTexture" id="AtlasTexture_${i}"]
atlas = ExtResource("1_tex")
region = Rect2(${r.x}, ${r.y}, ${r.w}, ${r.h})
`).join("\n");
    const framesList = sh.rects.map((_, i) => `{
"duration": 1.0,
"texture": SubResource("AtlasTexture_${i}")
}`).join(", ");
    const tres = `[gd_resource type="SpriteFrames" load_steps=${sh.rects.length + 2} format=3]

[ext_resource type="Texture2D" path="${resDir}/${name}.png" id="1_tex"]

${subs}
[resource]
animations = [{
"frames": [${framesList}],
"loop": ${prep.mode === "loop" ? "true" : "false"},
"name": &"default",
"speed": ${num(fpsOut)}
}]
`;
    files.push({ path: `${dir}/${name}_frames.tres`, kind: "text", text: tres });
    const eid = `${extId++}_frames`;
    sceneExt.push(`[ext_resource type="SpriteFrames" path="${resDir}/${name}_frames.tres" id="${eid}"]`);
    nodes.push({ label: L.label, eid, scale: 1 / opts.scale });
  }
  const root = ctx.asciiBase;
  const single = nodes.length === 1;
  // root-node metadata for game code: get_meta("hit_time") etc. (seconds; -1 = no hit)
  const meta = `metadata/hit_time = ${hit.hitTime}
metadata/hit_times = [${hit.hitTimes.join(", ")}]
metadata/duration = ${num(prep.durationSec)}
`;
  const nodeText = single
    ? `[node name="${root}" type="AnimatedSprite2D"]
texture_filter = 1
scale = Vector2(${num(nodes[0].scale)}, ${num(nodes[0].scale)})
sprite_frames = ExtResource("${nodes[0].eid}")
autoplay = "default"
${meta}`
    : `[node name="${root}" type="Node2D"]
${meta}
` + nodes.map(n => `[node name="${n.label === "back" ? "Back" : "Front"}" type="AnimatedSprite2D" parent="."]
z_index = ${n.label === "back" ? -1 : 1}
texture_filter = 1
scale = Vector2(${num(n.scale)}, ${num(n.scale)})
sprite_frames = ExtResource("${n.eid}")
autoplay = "default"
`).join("\n");
  const tscn = `[gd_scene load_steps=${sceneExt.length + 1} format=3]

${sceneExt.join("\n")}

${nodeText}`;
  files.push({ path: `${dir}/${id}.tscn`, kind: "text", text: tscn });
  if (opts.audio && ctx.hasAudio) files.push({ path: `${dir}/${id}.wav`, kind: "audio" });
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.displayName} → Godot 4`,
      ``,
      `把 ${id} 文件夹放到 Godot 工程的 ${resDir.replace(/^res:\/\//, "")}（也就是 ${resDir}），路径要对上，不然要在 Godot 里重新指定贴图。`,
      `${id}.tscn 是现成的场景（AnimatedSprite2D，最近邻过滤，自动播放），直接实例化或拖进场景。`,
      `动画名 default，${num(fpsOut)} 帧/秒，${prep.mode === "loop" ? "循环" : "播一次"}。`,
      opts.scale > 1 ? `图集按 ${opts.scale} 倍放大过，场景里已经缩回 1/${opts.scale}。` : null,
      hitText(prep, hit) + `（根节点 get_meta("hit_time")，多段命中 get_meta("hit_times")）`,
      trimText(prep) || null
    ].filter(l => l !== null).join("\n")
  });
  return { files, info: { target: "godot", fps: num(fpsOut), frames: idx.length, resDir, hitTime: hit.hitTime } };
}

/**
 * @section entry | 主入口：一次导出多个目标
 * @param {object} args { render, project, file, hasAudio, options }
 */
export function buildEngineExport({ render, project, file, hasAudio = false, options = {} }) {
  const opts = resolveEngineOptions(options);
  const displayName = file?.name || project?.name || "vfx";
  const base = safeBaseName(opts.exportName || displayName);
  // Unity / Godot / Roblox instance names stay ASCII: export name → effect name → file id
  const asciiBase = asciiId(opts.exportName, "") || asciiId(displayName, "") || asciiId(file?.id, "") || "PixelVfx";
  const prep = prepareFrames(render, project, file, opts);
  const ctx = { displayName, hasAudio, asciiBase };
  const out = {
    files: [],
    summary: {
      name: displayName, base, sourceFrames: prep.sourceN, frames: prep.N, trimmedStart: prep.trimStart, trimmedEnd: prep.trimEnd,
      trimStartSec: num(prep.trimStartSec), hitSource: prep.hitSource,
      fps: prep.fps, mode: prep.mode, anchor: prep.anchorMode, contentSize: prep.size, targets: []
    }
  };
  const runners = { generic: exportGeneric, roblox: exportRoblox, unity: exportUnity, godot: exportGodot };
  for (const t of opts.targets) {
    const r = runners[t](prep, opts, base, ctx);
    out.files.push(...r.files);
    out.summary.targets.push(r.info);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Roblox player module (written next to every Roblox export)
// ─────────────────────────────────────────────────────────────────────────────

export const ROBLOX_PLAYER_LUA = `--!strict
-- PixelVfxPlayer: plays effects exported by PixelPipeline (anormal-vfx-pix → Roblox).
-- A template is the exported Attachment: ParticleEmitters (Main / Front / Back) + a "PixelVfx" Configuration.
--
--   local PixelVfx = require(path.to.PixelVfxPlayer)
--   PixelVfx.play(template, character.HumanoidRootPart)              -- one-shot / loop at a part
--   PixelVfx.play(template, someAttachment)                          -- at an attachment (e.g. RightGripAttachment)
--   local h = PixelVfx.play(template, fromPart, { to = targetPart }) -- travel: flies from -> to
--   PixelVfx.play(template, part, { onHit = function() shake() end }) -- called at the effect's hit time
--   h:Stop()                                                         -- stop a loop early
--   PixelVfx.info(template).hitTime                                  -- seconds from start, -1 = no hit

local TweenService = game:GetService("TweenService")

local PixelVfx = {}

local function readConfig(template: Instance)
	local cfg = template:FindFirstChild("PixelVfx")
	local function get(name: string, default: any): any
		local v = cfg and cfg:FindFirstChild(name)
		if v and (v:IsA("StringValue") or v:IsA("NumberValue")) then
			return (v :: any).Value
		end
		return default
	end
	local hitTimes = {}
	for t in string.gmatch(get("HitTimes", "") :: string, "[^,]+") do
		local n = tonumber(t)
		if n then
			table.insert(hitTimes, n)
		end
	end
	return {
		mode = get("Mode", "oneshot") :: string,
		duration = get("Duration", 1) :: number,
		travelTime = get("TravelTime", 0) :: number,
		hitTime = get("HitTime", -1) :: number,
		hitTimes = hitTimes,
	}
end

-- timing of an exported template: { mode, duration, travelTime, hitTime (-1 = none), hitTimes }
function PixelVfx.info(template: Instance)
	return readConfig(template)
end

local function emitters(root: Instance): { ParticleEmitter }
	local list = {}
	for _, d in root:GetDescendants() do
		if d:IsA("ParticleEmitter") then
			table.insert(list, d)
		end
	end
	return list
end

local function toPosition(v: any): Vector3
	if typeof(v) == "Vector3" then
		return v
	elseif typeof(v) == "Instance" and v:IsA("Attachment") then
		return v.WorldPosition
	elseif typeof(v) == "Instance" and v:IsA("BasePart") then
		return v.Position
	end
	error("PixelVfx: 'to' must be a Vector3, BasePart or Attachment")
end

export type Handle = { Stop: (self: Handle) -> (), Instance: Attachment, HitTime: number, Duration: number }

function PixelVfx.play(template: Attachment, at: Instance, opts: { to: any?, loop: boolean?, onHit: ((number) -> ())? }?): Handle
	local o = opts or {}
	local cfg = readConfig(template)
	local att = template:Clone()
	local carrier: BasePart? = nil

	if o.to ~= nil then
		-- travel: an invisible anchored part carries the effect from 'at' to 'to'
		local p = Instance.new("Part")
		p.Name = "PixelVfxCarrier"
		p.Size = Vector3.new(0.2, 0.2, 0.2)
		p.Transparency = 1
		p.Anchored = true
		p.CanCollide = false
		p.CanQuery = false
		p.CanTouch = false
		p.Position = toPosition(at)
		p.Parent = workspace
		carrier = p
		att.Parent = p
		local travel = cfg.travelTime > 0 and cfg.travelTime or cfg.duration * 0.6
		TweenService:Create(p, TweenInfo.new(travel, Enum.EasingStyle.Linear), { Position = toPosition(o.to) }):Play()
	elseif at:IsA("Attachment") then
		att.Parent = at.Parent
		att.CFrame = at.CFrame
	elseif at:IsA("BasePart") then
		att.Parent = at
	else
		error("PixelVfx.play: 'at' must be a BasePart or Attachment")
	end

	local list = emitters(att)
	local alive = true
	local loop = (o.loop == true) or (o.loop == nil and cfg.mode == "loop")

	local function emitAll()
		for _, e in list do
			e:Emit(1)
		end
	end

	local function cleanup()
		alive = false
		att:Destroy()
		if carrier then
			carrier:Destroy()
		end
	end

	emitAll()
	if o.onHit then
		-- every hit (multi-hit effects have several); the callback gets the hit's index
		local hits = #cfg.hitTimes > 0 and cfg.hitTimes or (cfg.hitTime >= 0 and { cfg.hitTime } or {})
		for i, t in hits do
			task.delay(t, function()
				if alive then
					(o.onHit :: (number) -> ())(i)
				end
			end)
		end
	end
	if loop then
		local life = list[1] and list[1].Lifetime.Max or cfg.duration
		task.spawn(function()
			while alive do
				task.wait(math.max(0.05, life - 0.03))
				if alive then
					emitAll()
				end
			end
		end)
	else
		task.delay(cfg.duration + 0.1, function()
			if alive then
				cleanup()
			end
		end)
	end

	local handle = {} :: any
	handle.Instance = att
	handle.HitTime = cfg.hitTime
	handle.Duration = cfg.duration
	function handle:Stop()
		if alive then
			cleanup()
		end
	end
	return handle :: Handle
end

return PixelVfx
`;
