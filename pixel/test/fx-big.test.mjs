// node pixel/test/fx-big.test.mjs — what the effects page shows is what comes out: every picture of an effect, pixel by pixel, in every engine's files, on a character, and in that
// character's own export. With everything the new page can do: pictures that aren't square or bigger than 128, soft half transparent pixels, turned layers, several parts in one node.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodePng } from "../lib/png.mjs";
import * as F from "../shared/fx.js";
import { buildSpriteExport } from "../shared/sprite-export.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const S = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "vfx", "vfx-studio"), DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-big-")), imp = f => import(pathToFileURL(path.join(S, f)).href);
process.env.VFX_AI_CONFIG = path.join(DIR, "ai.json");
const { compileVfxFile, createVfxFile } = await imp("sdk/core/vfx-file.js"), { createRegistry } = await imp("sdk/assets/registry.js"), { renderClip } = await imp("sdk/core/pipeline.js"), { runEngineExport } = await imp("sdk/export/node-export.mjs"), { flattenFrameRgba } = await imp("sdk/core/sprite-export.js"), { buildClip } = await imp("sdk/export/pp-clip.js"), { overBlack } = await imp("sdk/export/pp-film.js"), { stopHelper } = await imp("ai/pp-sandbox/client.mjs");

const tf = (o = {}) => ({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, ...o }), body = (id, assetId, o) => ({ id, type: "body", x: 0, y: 0, data: { assetId, transform: tf(o) } });
// (a body that draws soft pixels, over the whole picture and off its middle)
const soft = { id: "softy", type: "body", name: "soft", durationSec: 0.6, draw(s, t) { const r = 14 + t * 20; s.softDisc(s.w * 0.3, s.h * 0.25, r, 4, 0.5); s.disk(s.w * 0.7, s.h * 0.8, r * 0.6, 5, 1, 0); return { impact: 1, energy: 1 }; } };
const R = createRegistry([], [soft]), make = (name, w, h, nodes) => { const f = createVfxFile("blank", { name }); f.stage = { ...f.stage, width: w, height: h }; f.graph = { nodes, wires: [] }; return f; };
const list = [
  make("square", 128, 128, [body("a", "hit_burst", { x: 12, y: -8, rotationDeg: 35, scaleX: 1.3, flipX: true })]),
  make("tall", 128, 384, [body("a", "softy"), body("b", "hit_burst", { y: 40, rotationDeg: 20 })]),
  make("wide", 384, 128, [body("a", "softy"), { id: "c", type: "composite", x: 0, y: 0, data: { name: "two", transform: tf({ x: 30, rotationDeg: 15 }), children: [body("k1", "black_hole_v29", { x: -20 }), body("k2", "hit_burst", { x: 24, scaleX: 0.8, scaleY: 0.8 })] } }]),
  make("huge", 512, 512, [body("a", "softy"), body("b", "nuclear_plume_v29", { scaleX: 2, scaleY: 2 })])
];
const read = (dir, f) => { const p = decodePng(fs.readFileSync(path.join(dir, f))); return { w: p.w ?? p.width, h: p.h ?? p.height, rgba: p.rgba ?? p.data }; }, same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
/** the page's picture (W × H) in the middle of a square S × S */
const square = (rgba, W, H, n) => { const o = new Uint8ClampedArray(n * n * 4), X = Math.round(n / 2 - W / 2), Y = Math.round(n / 2 - H / 2); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = x + X, b = y + Y, s = (y * W + x) * 4; if (a >= 0 && b >= 0 && a < n && b < n) o.set(rgba.subarray(s, s + 4), (b * n + a) * 4); else if (rgba[s + 3]) return null; } return o; };
const part = (p, x, y, w, h) => { const o = new Uint8ClampedArray(w * h * 4); for (let r = 0; r < h; r++) o.set(p.rgba.subarray(((y + r) * p.w + x) * 4, ((y + r) * p.w + x + w) * 4), r * w * 4); return o; };

try {
  for (const f of list) {
    const project = compileVfxFile(f, R), r = renderClip(project, R), W = r.width, H = r.height, page = r.frames.map(x => flattenFrameRgba(x.front, x.back, W, H)), some = page.some(p => p.some((v, i) => i % 4 === 3 && v > 0 && v < 255)), first = page.findIndex(p => p.some((v, i) => i % 4 === 3 && v)), say = `${f.name} ${W}×${H}${some ? "，有半透明" : ""}`;
    check(W === f.stage.width && H === f.stage.height && first >= 0 && (f.name === "square" || some), `${say}：画得出来（${r.frameCount} 帧）`);
    for (const trim of ["none", "center"]) {
      const out = path.join(DIR, `${f.name}-${trim}`), e = await runEngineExport({ file: f, registry: R, options: { targets: ["generic", "roblox", "unity", "godot"], trim, trimFrames: false, layers: "merged", audio: false, exportName: "x" }, outDir: out }), n = e.summary.contentSize, want = page.map(p => square(p, W, H, n)), files = e.files.filter(x => x.endsWith(".png"));
      const bad = [], frames = files.filter(x => /^generic\/frames/.test(x)).sort(); if (want.includes(null)) bad.push("cut off");
      frames.forEach((x, i) => { const p = read(out, x); if (p.w !== n || !same(p.rgba, want[i])) bad.push(x); }); if (frames.length !== page.length) bad.push("count");
      const json = JSON.parse(fs.readFileSync(path.join(out, "generic/x.json"))), sheet = read(out, "generic/x.png"); json.frames.forEach((q, i) => { if (!same(part(sheet, q.frame.x, q.frame.y, n, n), want[i])) bad.push(`generic sheet ${i}`); });
      const uni = files.find(x => x.startsWith("unity/")), meta = fs.readFileSync(path.join(out, `${uni}.meta`), "utf8"), up = read(out, uni), rects = [...meta.matchAll(/rect:\s*\n\s*serializedVersion: 2\s*\n\s*x: (\d+)\s*\n\s*y: (\d+)\s*\n\s*width: (\d+)\s*\n\s*height: (\d+)/g)].map(m => m.slice(1).map(Number)); if (rects.length !== page.length) bad.push(`unity rects ${rects.length}`); rects.forEach(([x, y, w, h], i) => { if (w !== n || !same(part(up, x, up.h - y - h, w, h), want[i])) bad.push(`unity ${i}`); });
      const god = files.find(x => x.startsWith("godot/")), tres = e.files.filter(x => x.endsWith(".tres")).map(x => fs.readFileSync(path.join(out, x), "utf8")).join("\n"), gp = read(out, god), regions = [...tres.matchAll(/region = Rect2\((\d+), (\d+), (\d+), (\d+)\)/g)].map(m => m.slice(1).map(Number)); if (regions.length !== page.length) bad.push(`godot regions ${regions.length}`); regions.forEach(([x, y, w, h], i) => { if (!same(part(gp, x, y, w, h), want[i])) bad.push(`godot ${i}`); });
      // Roblox: every cell is a whole picture, enlarged or (a big one) made smaller as a whole
      const t = e.summary.targets.find(q => q.target === "roblox"), rp = read(out, files.find(x => x.startsWith("roblox/"))), cols = rp.w / t.cell, seen = new Set(), k = t.less ? 1 / t.less : t.scale, inner = t.contentPx * k, pad = Math.floor((t.cell - inner) / 2);
      for (let c = 0; c < t.cells; c++) {
        const cell = part(rp, (c % cols) * t.cell, Math.floor(c / cols) * t.cell, t.cell, t.cell), i = want.findIndex((q, j) => { if (!q || j < Math.max(-1, ...seen)) return false; for (let y = 0; y < inner; y += 1) for (let x = 0; x < inner; x += 1) { const sx = Math.floor(x / k) + (t.less ? t.less >> 1 : 0) + Math.round(n / 2 - t.contentPx / 2), sy = Math.floor(y / k) + (t.less ? t.less >> 1 : 0) + Math.round(n / 2 - t.contentPx / 2), a = ((y + pad) * t.cell + x + pad) * 4, b = (sy * n + sx) * 4, has = sx >= 0 && sy >= 0 && sx < n && sy < n; for (let z = 0; z < 4; z++) if (cell[a + z] !== (has ? q[b + z] : 0)) return false; } return true; });
        if (i < 0) { bad.push(`roblox cell ${c}`); break; } seen.add(i);
      }
      const lost = (t.warnings || []).some(x => /裁掉/.test(x)); if (lost) bad.push("roblox cut");
      check(!bad.length, `${say}，${trim === "none" ? "不裁" : "裁空白"}：通用、Unity、Godot、Roblox 每一帧都和页面上一个像素不差（${n}px${t.less ? `，Roblox 整个缩到 1/${t.less}` : ""}）${bad.slice(0, 4)}`);
    }

    // on a character: the cut strips are the page's two layers, in the same place
    {
      const c = buildClip({ file: f, render: r, project }), fr = { w: c.w * c.count, rgba: c.front }, bk = c.back && { w: c.w * c.count, rgba: c.back }, X = W / 2 - c.marks.hand.x, Y = H / 2 - c.marks.hand.y; let wrong = 0;
      for (let i = 0; i < c.count; i++) for (const [p, q] of [[fr, r.frames[i + c.trimStart].front], [bk, r.frames[i + c.trimStart].back]]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = x - X, v = y - Y, s = (y * W + x) * 4, inside = p && u >= 0 && v >= 0 && u < c.w && v < c.h, d = inside ? (v * p.w + i * c.w + u) * 4 : -1; for (let z = 0; z < 4; z++) if ((q[s + 3] ? q[s + z] : 0) !== (inside && p.rgba[d + 3] ? p.rgba[d + z] : 0)) wrong++; }
      check(!wrong, `${say}：挂在人物上的横条图和页面上一样`);
    }
  }

  // ─── soft pixels on a character: over him, not instead of him; all in front: the two layers mixed ───
  const clip = { key: "tpl:s", v: "1", name: "s", fps: 10, count: 1, loop: false, w: 2, h: 1, hitFrame: -1, travel: null, marks: Object.fromEntries(["body", "ground", "hand", "part"].map(k => [k, { x: 0, y: 0 }])) }, front = Uint8ClampedArray.from([200, 0, 0, 128, 0, 0, 0, 0]), back = Uint8ClampedArray.from([0, 0, 200, 255, 0, 200, 0, 128]), both = F.layerStrips(back, front, "front").front;
  check(both[0] === 100 && both[2] === 100 && both[3] === 255 && both[5] === 200 && both[7] === 128, `整个在身前：半透明的和后面那层混在一起（${[...both]}）`);
  const man = Uint8ClampedArray.from([100, 100, 100, 255, 100, 100, 100, 255]), cell = { i: 0, dx: 0, dy: -0.5, angle: 0, flip: false, scale: 1, mark: "body" }; F.drawFx(man, 2, 1, front, clip, cell, { cx: 0, base: 0 });
  check(man[0] === 150 && man[1] === 50 && man[3] === 255 && man[4] === 100, `半透明的盖在人身上，人还看得见（${[...man]}）`);
  const frames = Array.from({ length: 2 }, () => ({ rgba: new Uint8ClampedArray(64).fill(255), w: 4, h: 4 })), e = F.timeFx({ id: "fx1", effect: "tpl:s", frame: 0, align: "start", at: "body", mark: "body", scale: 1, sound: false, follow: false, turn: false, points: [{ x: 1.5, y: 1.5, angle: 0, flip: false }] }, clip, { fps: 10 });
  const x = buildSpriteExport({ name: "h", exportName: "H", animations: [{ name: "a", fps: 10, loop: false, frames, fx: [e] }], pivot: "bottom", effects: new Map([["tpl:s", { clip, front, back, wav: null }]]), options: {} }), pics = x.files.filter(q => q.kind === "image" && /front/.test(q.path) && /fx/i.test(q.path));
  check(pics.length >= 3 && pics.every(q => [...q.rgba].some((v, i) => i % 4 === 3 && v === 128)), `人物自己的导出：半透明的还是半透明（${pics.length} 张）`);
  const film = overBlack(Uint8ClampedArray.from([200, 100, 0, 128, 10, 20, 30, 255, 0, 0, 0, 0])); check([...film].join() === "100,50,0,255,10,20,30,255,0,0,0,0", "没有透明的视频：半透明的是它在黑底上的样子");
} finally { stopHelper(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 }); }
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
