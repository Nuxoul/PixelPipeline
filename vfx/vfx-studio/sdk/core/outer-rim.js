/**
 * PixelPipeline: outer-only dark silhouette rim for an IndexSurface.
 *
 * `IndexSurface.addDarkRim()` paints lv 1 into EVERY empty pixel next to a lit one, including
 * the little gaps inside a shape, which turns stamped trails into dark-striped "caterpillars".
 * This version only outlines empty pixels that are connected to the surface border
 * (i.e. the real outside), and closes 1-px pinholes inside the shape instead of rimming them.
 * Pure typed-array code: works in the browser and in Node.
 */

/**
 * @param {import("./index-surface.js").IndexSurface} surf
 * @param {number} minNeighborLv  only pixels at or above this level get a rim next to them
 * @param {{ fillPinholes?: boolean }} [opts]
 */
export function addOuterRim(surf, minNeighborLv = 2, opts = {}) {
  const { w, h, level, tint, zone } = surf;
  const n = w * h;
  const outside = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const seed = i => { if (!outside[i] && level[i] === 0) { outside[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { seed(y * w); seed(y * w + w - 1); }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < n - w) seed(i + w);
  }

  const src = level.slice();
  const fillPinholes = opts.fillPinholes !== false;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (src[i] > 0) continue;
      const nb0 = i - 1, nb1 = i + 1, nb2 = i - w, nb3 = i + w;
      if (outside[i]) {
        let maxN = 0, nIdx = -1;
        if (src[nb0] > maxN) { maxN = src[nb0]; nIdx = nb0; }
        if (src[nb1] > maxN) { maxN = src[nb1]; nIdx = nb1; }
        if (src[nb2] > maxN) { maxN = src[nb2]; nIdx = nb2; }
        if (src[nb3] > maxN) { maxN = src[nb3]; nIdx = nb3; }
        if (maxN >= minNeighborLv) {
          level[i] = 1;
          tint[i] = tint[nIdx];
          zone[i] = zone[nIdx];
        }
      } else if (fillPinholes && src[nb0] && src[nb1] && src[nb2] && src[nb3]) {
        // enclosed 1-px hole: take the darkest neighbour so it blends into the shape
        let minN = 255, nIdx = -1;
        if (src[nb0] < minN) { minN = src[nb0]; nIdx = nb0; }
        if (src[nb1] < minN) { minN = src[nb1]; nIdx = nb1; }
        if (src[nb2] < minN) { minN = src[nb2]; nIdx = nb2; }
        if (src[nb3] < minN) { minN = src[nb3]; nIdx = nb3; }
        level[i] = minN;
        tint[i] = tint[nIdx];
        zone[i] = zone[nIdx];
        surf.flowX[i] = surf.flowX[nIdx];
        surf.flowY[i] = surf.flowY[nIdx];
      }
    }
  }
}
