/**
 * PixelPipeline: pictures for a film without transparency (H.264, everywhere but on a Mac). ffmpeg simply forgets how transparent a pixel was, so a soft half-transparent one
 * came out as bright as a solid one. Here it is what it looks like on black. Solid and empty pixels stay as they are.
 */
export function overBlack(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 255) continue;
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(rgba[i + c] * a / 255);
    if (a) rgba[i + 3] = 255;
  }
  return rgba;
}
