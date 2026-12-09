/**
 * PixelPipeline: the reference figure of the game view: a plain pixel hero of a chosen height (54 px, the team's game character), drawn at the effect's own pixel size, so that
 * one sees at a glance how big an effect is next to him. Only in the preview; exports never use that canvas. (sdk/export/pp-clip.js knows where he stands.)
 */
import { clampHeight } from "./stage-state";

type Rgb = [number, number, number];
const COL: Record<string, Rgb> = {
  outline: [20, 22, 30], dark: [70, 80, 102], mid: [112, 125, 152], light: [160, 173, 199],
  skin: [214, 186, 160], visor: [236, 242, 255], belt: [150, 118, 70]
};
const WHITE: Rgb = [255, 255, 255];

interface Sprite { canvas: HTMLCanvasElement; w: number; h: number }
const cache = new Map<string, Sprite>();

/** facing right, 1 pixel = 1 pixel of the effect, with an outline of 1 px */
function buildSprite(h: number, flash: boolean): Sprite {
  const key = `${h}|${flash ? 1 : 0}`, have = cache.get(key);
  if (have) return have;
  const headH = Math.max(4, Math.round(h * 0.24)), headW = Math.max(4, Math.round(h * 0.22));
  const torsoH = Math.max(4, Math.round(h * 0.30)), torsoW = Math.max(4, Math.round(h * 0.26));
  const legW = Math.max(2, Math.round(h * 0.09)), gap = Math.max(1, Math.round(h * 0.03));
  const armW = Math.max(1, Math.round(h * 0.075)), armH = Math.round(torsoH * 0.9);
  const W = torsoW + 2 * armW + 4, H = h, cx = Math.floor(W / 2), cell: Array<Rgb | null> = new Array(W * H).fill(null);
  const rect = (x: number, y: number, w: number, hh: number, c: Rgb) => {
    for (let yy = Math.max(0, y); yy < Math.min(H, y + hh); yy++) for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) cell[yy * W + xx] = c;
  };
  const top = 1, neckY = top + headH, hipY = neckY + torsoH, feetY = H - 1;   // (the outline is part of the height)
  // legs (the back one darker), feet stick out to the front
  const lx = cx - gap - legW + 1, rx = cx + Math.ceil(gap / 2);
  rect(lx, hipY, legW, feetY - hipY, COL.dark);
  rect(rx, hipY, legW, feetY - hipY, COL.mid);
  rect(lx, feetY - 1, legW + 1, 1, COL.dark);
  rect(rx, feetY - 1, legW + 1, 1, COL.mid);
  // back arm, torso, belt, front arm
  const tx = cx - Math.floor(torsoW / 2);
  rect(tx - armW, neckY + 1, armW, armH, COL.dark);
  rect(tx, neckY, torsoW, torsoH, COL.mid);
  rect(tx + torsoW - Math.max(1, Math.round(torsoW * 0.3)), neckY + 1, Math.max(1, Math.round(torsoW * 0.3)), torsoH - 2, COL.light);
  rect(tx, hipY - Math.max(1, Math.round(h * 0.04)), torsoW, Math.max(1, Math.round(h * 0.04)), COL.belt);
  rect(tx + torsoW, neckY + 1, armW, armH, COL.light);
  rect(tx + torsoW, neckY + armH, armW, Math.max(1, armW), COL.skin);
  // head: a helmet with a slit on the side he looks to
  const hx = cx - Math.floor(headW / 2);
  rect(hx, top, headW, headH, COL.mid);
  rect(hx + 1, top, headW - 2, Math.max(1, Math.round(headH * 0.3)), COL.light);
  rect(hx + Math.round(headW * 0.45), top + Math.round(headH * 0.45), headW - Math.round(headW * 0.45), Math.max(1, Math.round(headH * 0.18)), COL.visor);

  const img = new ImageData(W, H), put = (i: number, c: Rgb) => { img.data.set([c[0], c[1], c[2], 255], i * 4); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = cell[i];
    if (c) { put(i, flash ? WHITE : c); continue; }
    if ((x > 0 && cell[i - 1]) || (x < W - 1 && cell[i + 1]) || (y > 0 && cell[i - W]) || (y < H - 1 && cell[i + W])) put(i, flash ? WHITE : COL.outline);
  }
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  canvas.getContext("2d")!.putImageData(img, 0, 0);
  const out = { canvas, w: W, h: H };
  if (cache.size > 24) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

/** cx = his middle, feetY = the ground (canvas pixels), px = canvas pixels of one pixel of the effect, h = his height in those. label: a ruler behind him */
export function drawRefFigure(ctx: CanvasRenderingContext2D, cx: number, feetY: number, px: number, h: number, o: { facing?: 1 | -1; flash?: boolean; recoil?: number; label?: boolean } = {}) {
  const sp = buildSprite(clampHeight(h), Boolean(o.flash)), facing = o.facing === -1 ? -1 : 1, dw = sp.w * px, dh = sp.h * px;
  const x = Math.round(cx - dw / 2 + (o.recoil || 0) * px * -facing), y = Math.round(feetY - dh);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(Math.round(cx - dw * 0.45), Math.round(feetY - px), Math.round(dw * 0.9), Math.max(1, Math.round(px * 2)));
  if (facing === -1) { ctx.translate(x + dw, y); ctx.scale(-1, 1); ctx.drawImage(sp.canvas, 0, 0, dw, dh); } else ctx.drawImage(sp.canvas, x, y, dw, dh);
  ctx.restore();
  if (!o.label) return;
  const rx = Math.round(facing === 1 ? x - 4 : x + dw + 3);
  ctx.save();
  ctx.fillStyle = "rgba(255, 216, 102, 0.75)";
  ctx.fillRect(rx, y, 1, dh);
  ctx.fillRect(rx - 2, y, 5, 1);
  ctx.fillRect(rx - 2, y + dh - 1, 5, 1);
  ctx.font = "9px ui-monospace, monospace";
  ctx.textBaseline = "bottom";
  ctx.textAlign = facing === 1 ? "right" : "left";
  ctx.fillText(`${clampHeight(h)}px`, facing === 1 ? rx - 3 : rx + 4, y + 9);
  ctx.restore();
}
