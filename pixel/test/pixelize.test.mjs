// node pixel/test/pixelize.test.mjs — synthetic check: fake "AI pixel art" → pixelize → compare with the original sprite
import { pixelize, detectGrid } from "../shared/pixelize.js";

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

function makeSprite(n, seed) {
  const r = rng(seed);
  const pal = [[40, 30, 50], [200, 60, 60], [240, 160, 80], [90, 170, 90], [60, 110, 200], [250, 240, 220]];
  const img = new Uint8ClampedArray(n * n * 4);
  const cx = n / 2, cy = n / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot((x - cx) / (n * 0.36), (y - cy) / (n * 0.42)) + 0.15 * Math.sin(x * 0.9 + seed) * Math.cos(y * 0.7);
    if (d > 1) continue;
    const c = d > 0.88 ? pal[0] : pal[1 + Math.floor(((x >> 2) + (y >> 2) + Math.floor(r() * 1.3)) % 5)];
    const i = (y * n + x) * 4;
    img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255;
  }
  return img;
}

function fakeAi(sprite, n, pitch, off, bg, seed) {
  const r = rng(seed + 7);
  const W = Math.round(n * pitch + off + 40), H = W;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.floor((x - off) / pitch), sy = Math.floor((y - off) / pitch);
    let c = bg;
    if (sx >= 0 && sy >= 0 && sx < n && sy < n) {
      const i = (sy * n + sx) * 4;
      if (sprite[i + 3]) c = [sprite[i], sprite[i + 1], sprite[i + 2]];
    }
    const o = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = c[k] + (r() - 0.5) * 14;
    out[o + 3] = 255;
  }
  // soften edges like a resampled picture
  const soft = out.slice();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) for (let k = 0; k < 3; k++) {
    const i = (y * W + x) * 4 + k;
    soft[i] = (out[i] * 4 + out[i - 4] + out[i + 4] + out[i - W * 4] + out[i + W * 4]) / 8;
  }
  return { img: soft, W, H };
}

function compare(sprite, n, res) {
  // trim original
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (sprite[(y * n + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const ow = x1 - x0 + 1, oh = y1 - y0 + 1;
  if (ow !== res.w || oh !== res.h) return { sizeOk: false, ow, oh, rw: res.w, rh: res.h, match: 0 };
  let ok = 0;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const a = ((y + y0) * n + x + x0) * 4, b = (y * ow + x) * 4;
    const ao = sprite[a + 3] > 0, bo = res.rgba[b + 3] > 0;
    if (ao !== bo) continue;
    if (!ao) { ok++; continue; }
    const d = Math.abs(sprite[a] - res.rgba[b]) + Math.abs(sprite[a + 1] - res.rgba[b + 1]) + Math.abs(sprite[a + 2] - res.rgba[b + 2]);
    if (d < 40) ok++;
  }
  return { sizeOk: true, ow, oh, match: +(ok / (ow * oh) * 100).toFixed(1) };
}

let fails = 0;
for (const [n, pitch, off, seed] of [[32, 29.3, 7, 1], [48, 21.0, 3, 2], [24, 40.6, 15, 3], [64, 15.5, 0, 4], [32, 32, 0, 5]]) {
  const sprite = makeSprite(n, seed);
  const bg = [215, 220, 225];
  const { img, W, H } = fakeAi(sprite, n, pitch, off, bg, seed);
  const t0 = Date.now();
  const g = detectGrid(img, W, H);
  const res = pixelize(img, W, H, { colors: 8, bg: "auto", orphans: false });
  const cmp = compare(sprite, n, res);
  const good = cmp.sizeOk && cmp.match >= 97 && Math.abs(g.pitchX - pitch) / pitch < 0.02;
  if (!good) fails++;
  console.log(`${good ? "OK  " : "FAIL"} n=${n} pitch=${pitch} → found=${g.found} pitch=${g.pitchX.toFixed(2)} conf=${g.confidence.toFixed(1)} | out ${res.w}x${res.h} vs ${cmp.ow}x${cmp.oh} match=${cmp.match}% colors=${res.palette.length} bgRemoved=${res.info.backgroundRemoved} (${Date.now() - t0}ms, ${W}x${H})`);
}
// uneven AI pixels (each column / row 0.8–1.2 × the pitch, so no regular grid), transparent background,
// and a small patch of skin next to light gold: the run-length estimate + snapped borders must still find
// every pixel, and the colour steps must not paint the skin gold
{
  const n = 30, r = rng(11);
  const sprite = makeSprite(n, 6);
  const SKIN = [249, 205, 170], GOLD = [240, 200, 136];
  for (let y = 8; y < 12; y++) for (let x = 12; x < 16; x++) { const i = (y * n + x) * 4; sprite.set([...SKIN, 255], i); }
  for (let y = 4; y < 8; y++) for (let x = 10; x < 20; x++) { const i = (y * n + x) * 4; sprite.set([...GOLD, 255], i); }
  const edges = len => { const a = [0]; for (let k = 0; k < len; k++) a.push(a[k] + Math.round(23 * (0.8 + r() * 0.4))); return a; };
  const ex = edges(n), ey = edges(n), pad = 30;
  const W = ex[n] + pad * 2, H = ey[n] + pad * 2;
  const img = new Uint8ClampedArray(W * H * 4);
  for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
    const i = (sy * n + sx) * 4;
    if (!sprite[i + 3]) continue;
    for (let y = ey[sy]; y < ey[sy + 1]; y++) for (let x = ex[sx]; x < ex[sx + 1]; x++) {
      const o = ((y + pad) * W + x + pad) * 4;
      for (let k = 0; k < 3; k++) img[o + k] = Math.max(0, Math.min(255, sprite[i + k] + (r() - 0.5) * 10));
      img[o + 3] = 255;
    }
  }
  const t0 = Date.now();
  const res = pixelize(img, W, H, { colors: 8, orphans: false });
  const cmp = compare(sprite, n, res);
  let skin = 0;
  for (let i = 0; i < res.rgba.length; i += 4) if (res.rgba[i + 3] && Math.abs(res.rgba[i + 2] - SKIN[2]) < 15 && Math.abs(res.rgba[i] - SKIN[0]) < 15) skin++;
  const good = cmp.sizeOk && cmp.match >= 97 && skin >= 12;
  if (!good) fails++;
  console.log(`${good ? "OK  " : "FAIL"} uneven pixels ~23 (±20%), transparent → pitch=${res.grid.pitchX.toFixed(2)}${res.grid.estimated ? " (from runs)" : ""} | out ${res.w}x${res.h} vs ${cmp.ow}x${cmp.oh} match=${cmp.match}% skin cells=${skin}/16 colors=${res.palette.length} (${Date.now() - t0}ms)`);
}

// the outline stays on every side with a given pixel size and a wide margin. (A guard only: the fault of 2026-12-09, cells
// starting at the picture's corner and reaching the figure out of step, shows on real AI pictures, not on made-up ones)
{
  for (const frac of [0.3, 0.45, 0.6, 0.75]) {
  const n = 20, P = 29.6, M = Math.round((10 + frac) * P), W = Math.round(M * 2 + n * P), H = W, img = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < img.length; i += 4) img.set([255, 255, 255, 255], i);
  // pixels of uneven size, as an image service draws them (the same every run)
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), edges = [0];
  for (let i = 0; i < n; i++) edges.push(edges[i] + P * (0.8 + 0.4 * rnd()));
  const at = v => Math.round(M + edges[v] * (n * P) / edges[n]);
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const edge = cx === 0 || cy === 0 || cx === n - 1 || cy === n - 1, col = edge ? [20, 12, 16] : [200, 160, 60];
    for (let y = at(cy); y < at(cy + 1); y++) for (let x = at(cx); x < at(cx + 1); x++) img.set([...col, 255], (y * W + x) * 4);
  }
  const res = pixelize(img, W, H, { pixelSize: P, colors: 4, orphans: false, outline: "none" });
  const dark = (x, y) => res.rgba[(y * res.w + x) * 4 + 3] && res.rgba[(y * res.w + x) * 4] < 80;
  let side = { top: 0, bottom: 0, left: 0, right: 0 };
  for (let i = 1; i < res.w - 1; i++) { if (dark(i, 0)) side.top++; if (dark(i, res.h - 1)) side.bottom++; }
  for (let i = 1; i < res.h - 1; i++) { if (dark(0, i)) side.left++; if (dark(res.w - 1, i)) side.right++; }
  const good = res.w === n && res.h === n && Object.values(side).every(v => v >= n - 3);
  if (!good) fails++;
  console.log(`${good ? "OK  " : "FAIL"} outline kept on every side with a given pixel size and a margin of ${10 + frac} pixels → out ${res.w}x${res.h}, dark edge cells ${JSON.stringify(side)}`);
  }
}

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
