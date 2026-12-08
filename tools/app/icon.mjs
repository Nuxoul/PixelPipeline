/** Draws the icons from the mark in the top bar: tools/app/app.ico, pixel/web/icon.png, pixel/shared/icon-vfx.png. node tools/app/icon.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng } from "../../pixel/lib/png.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "../..");
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const PIXEL = [["#5c8aff", "#89adff", "#3ecf8e"], ["#4774eb", "#f0b24a", "#5c8aff"], ["#2c4ca3", "#5c8aff", null]], VFX = [["#c79bff", "#e3cfff", "#ff9d5c"], ["#9a66ea", "#f0b24a", "#c79bff"], ["#5d3aa3", "#c79bff", null]];

/** n × n: a dark tile with round corners, on it the nine squares on whole pixels */
function draw(n, colours) {
  const a = new Uint8ClampedArray(n * n * 4), cell = Math.max(1, Math.floor(n * 0.74 / 3)), at = Math.floor((n - cell * 3) / 2), r = n * 0.2, bg = hex("#171b27");
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let cover = 0;
    for (const u of [0.25, 0.75]) for (const v of [0.25, 0.75]) { const px = x + u, py = y + v, dx = Math.max(r - px, px - (n - r), 0), dy = Math.max(r - py, py - (n - r), 0); if (Math.hypot(dx, dy) <= r) cover += 0.25; }
    const c = colours[Math.floor((y - at) / cell)]?.[Math.floor((x - at) / cell)], on = x >= at && y >= at && c;
    a.set([...(on ? hex(c) : bg), Math.round(255 * cover)], (y * n + x) * 4);
  }
  return a;
}
/** an icon file: small sizes as plain bitmaps (everything can read those), the big one as PNG */
function ico(colours) {
  const parts = [16, 20, 24, 32, 48, 256].map(n => {
    const px = draw(n, colours);
    if (n === 256) return { n, data: encodePng(n, n, px) };
    const head = Buffer.alloc(40), body = Buffer.alloc(n * n * 4), mask = Buffer.alloc(Math.ceil(n / 32) * 4 * n);
    head.writeUInt32LE(40, 0); head.writeInt32LE(n, 4); head.writeInt32LE(n * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(body.length + mask.length, 20);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4, o = ((n - 1 - y) * n + x) * 4; body[o] = px[i + 2]; body[o + 1] = px[i + 1]; body[o + 2] = px[i]; body[o + 3] = px[i + 3]; }
    return { n, data: Buffer.concat([head, body, mask]) };
  });
  const dir = Buffer.alloc(6 + parts.length * 16);
  dir.writeUInt16LE(1, 2); dir.writeUInt16LE(parts.length, 4);
  let at = dir.length;
  parts.forEach(({ n, data }, i) => { const o = 6 + i * 16; dir[o] = dir[o + 1] = n & 255; dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(at, o + 12); at += data.length; });
  return Buffer.concat([dir, ...parts.map(p => p.data)]);
}
fs.writeFileSync(path.join(HERE, "app.ico"), ico(PIXEL));
fs.writeFileSync(path.join(ROOT, "pixel/web/icon.png"), encodePng(192, 192, draw(192, PIXEL)));
fs.writeFileSync(path.join(ROOT, "pixel/shared/icon-vfx.png"), encodePng(192, 192, draw(192, VFX)));
console.log("icons written");
