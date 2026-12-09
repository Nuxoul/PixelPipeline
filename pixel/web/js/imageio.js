/** Picture helpers: URL / file → RGBA, RGBA → PNG data URL / canvas. */
import { pageSignal } from "./util.js";

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image(), left = pageSignal(), stop = () => { im.onload = im.onerror = null; im.src = ""; };
    im.onload = () => { left.removeEventListener("abort", stop); resolve(im); };
    im.onerror = () => { left.removeEventListener("abort", stop); reject(new Error("图片打不开")); };
    // (the page is left: nobody waits for it any more)
    if (/^\/data\//.test(src)) left.addEventListener("abort", stop);
    im.src = src;
  });
}

/** → { rgba: Uint8ClampedArray, w, h } */
export async function loadRgba(src) {
  const im = await loadImage(src);
  const c = document.createElement("canvas");
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  return { rgba: d.data, w: c.width, h: c.height };
}

export function rgbaToCanvas(rgba, w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  return c;
}

export function rgbaToDataUrl(rgba, w, h) {
  return rgbaToCanvas(rgba, w, h).toDataURL("image/png");
}

/** Draw RGBA into a <canvas> scaled up by an integer, crisp pixels (optional checkerboard behind). */
export function drawScaled(canvas, rgba, w, h, scale, { checker = true } = {}) {
  canvas.width = w * scale; canvas.height = h * scale;
  const g = canvas.getContext("2d");
  g.imageSmoothingEnabled = false;
  if (checker) {
    const s = Math.max(4, scale * 2);
    for (let y = 0; y < canvas.height; y += s) for (let x = 0; x < canvas.width; x += s) {
      g.fillStyle = ((x / s + y / s) & 1) ? "#2b2e35" : "#23262c";
      g.fillRect(x, y, s, s);
    }
  } else g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(rgbaToCanvas(rgba, w, h), 0, 0, w * scale, h * scale);
}

/** Largest integer scale so w×h fits in maxW×maxH (at least 1). */
export const fitScale = (w, h, maxW, maxH) => Math.max(1, Math.floor(Math.min(maxW / w, maxH / h)));

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Shrink a picture (data URL / URL) so its long side ≤ max, as PNG data URL (for reference images). */
export async function shrinkToDataUrl(src, max = 1024) {
  const im = await loadImage(src);
  const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

/** Pixel art → enlarged PNG data URL with hard pixels (for reference images sent to an AI model). */
export function enlargeToDataUrl(rgba, w, h, target = 512) {
  const s = Math.max(1, Math.floor(target / Math.max(w, h)));
  const c = document.createElement("canvas");
  c.width = w * s; c.height = h * s;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(rgbaToCanvas(rgba, w, h), 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}
