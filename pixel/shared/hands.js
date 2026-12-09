/**
 * Hand anchor points (挂点) — where a weapon / held item is attached on each animation frame.
 *
 * The body animations are generated once; a weapon is one separate picture that the game draws on the
 * hand point of every frame. Adding a weapon costs one picture, not a new set of animations.
 *
 * In the character work file (per frame, relative to the frame anchor so it survives re-cropping):
 *   { dx, dy, angle, flip, behind }
 *     dx, dy  art pixels from the anchor point: centre of the anchor column (frame.ax + 0.5), the feet line
 *             (frame.by + 1). x to the right, y DOWN, may be fractional.
 *     angle   degrees, clockwise on screen (y down). 0 = the weapon points right (weapon pictures are drawn
 *             pointing right).
 *     flip    draw the weapon mirrored left–right (frames made by mirroring, i.e. facing left)
 *     behind  draw the weapon behind the body (e.g. walking away from the camera)
 *     scale   only when not 1: the weapon picture drawn that many times bigger (the character's 武器大小).
 *             0.5 / 1 / 2 / 3 keep it pixel art, other values make its pixels uneven
 *
 * In exported animations (asset.animations[i].hands[k], one per frame), frame pixel coordinates:
 *   { x, y, angle, flip, behind, scale? }   x, y from the top-left corner of the frame, y down.
 *
 * Weapon assets: grip { x, y } — the point the hand holds, in the weapon picture's pixel coordinates;
 * aim — the direction the weapon points in its own picture (degrees, clockwise, y down: 0 = right, −45 = up-right,
 * the usual diagonal icon). `angle` of a hand is where the weapon should point on screen, so the picture turns by
 * angle − aim (angle + aim when flipped). A turn of a whole multiple of 90° keeps the pixels sharp.
 *
 * Drawing a weapon on a frame (2D, y down):
 *   translate(x, y) · rotate(angle − (flip ? −aim : aim)) · scale((flip ? -1 : 1) · s, s) · translate(-grip.x, -grip.y)   (s = scale, 1 when missing)
 * In an engine: a node `Hand` (position, rotation = angle, scale = ((flip ? −1 : 1) · s, s)) with the weapon as its child,
 * the child turned by −aim (constant) and its origin at the grip.
 */

// where the weapon points when nothing is set: held up and forward / outward. With the usual diagonal weapon
// picture (aim −45) these turn it by 0° or 90° only, so its pixels stay sharp
export const HAND_DEFAULTS = {
  right: { angle: -45, behind: false },
  down: { angle: -135, behind: false },
  up: { angle: -45, behind: true },
  down_right: { angle: -45, behind: false },
  up_right: { angle: -45, behind: true }
};
/** directions drawn by mirroring their right-hand counterpart */
const MIRRORED = { left: "right", down_left: "down_right", up_left: "up_right" };

const round2 = v => Math.round(v * 100) / 100;

/** the weapon's size (×): 0.1 … 10, two decimals; anything else = 1 */
export const cleanScale = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(10, Math.max(0.1, round2(n))) : 1; };
/** { scale } only when it isn't 1: hands without it stay exactly as they were */
export const scaleField = v => { const k = cleanScale(v ?? 1); return k === 1 ? {} : { scale: k }; };
/** sizes that keep the pixels whole */
export const CLEAN_SCALES = [0.5, 1, 2, 3];

/**
 * A first guess for the hand: the body's outermost point on the weapon side, in the hand band (30–50 % of the
 * height from the feet). The weapon side is the character's right hand: viewer's left when it faces us,
 * viewer's right from the back and in side views facing right.
 */
export function guessHand(frame, direction) {
  if (MIRRORED[direction]) return mirrorHand(guessHand(mirrorFrameLite(frame), MIRRORED[direction]));
  const { rgba, w, ax, by } = frame;
  const H = by + 1;
  const def = HAND_DEFAULTS[direction] || HAND_DEFAULTS.right;
  const toLeft = direction === "down";
  // hands hang at 30–50 % of the height from the feet (chibi characters have big heads: higher up is the face)
  const y0 = Math.max(0, Math.round(by - H * 0.5)), y1 = Math.max(y0, Math.round(by - H * 0.3));
  let best = null;
  for (let y = y0; y <= y1; y++) {
    let ext = -1;
    if (toLeft) { for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] >= 128) { ext = x; break; } }
    else { for (let x = w - 1; x >= 0; x--) if (rgba[(y * w + x) * 4 + 3] >= 128) { ext = x; break; } }
    if (ext < 0) continue;
    const reach = toLeft ? -ext : ext;
    if (!best || reach > best.reach) best = { reach, x: ext, y };
  }
  // one pixel inside the outline, centre of the pixel
  const x = best ? best.x + (toLeft ? 1.5 : -0.5) : ax + 0.5 + (toLeft ? -1 : 1) * H * 0.2;
  const y = best ? best.y + 0.5 : by + 1 - H * 0.5;
  return { dx: round2(x - (ax + 0.5)), dy: round2(y - (by + 1)), angle: def.angle, flip: false, behind: def.behind };
}

function mirrorFrameLite(f) {
  const out = new Uint8ClampedArray(f.rgba.length);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const s = (y * f.w + x) * 4, d = (y * f.w + (f.w - 1 - x)) * 4;
    out[d + 3] = f.rgba[s + 3];
  }
  return { rgba: out, w: f.w, h: f.h, ax: f.w - 1 - f.ax, by: f.by };
}

/**
 * Swinging a weapon (side views): it continues the arm, from the shoulder to the hand, in 45° steps.
 * standH = the standing height (the shoulder sits at 63 % of it); null for views where this doesn't apply.
 */
export function armAngle(hand, d, standH) {
  if (d !== "right" && d !== "left") return null;
  const sx = (d === "left" ? -1 : 1) * standH * 0.04, sy = -standH * 0.63;
  const a = Math.atan2(hand.dy - sy, hand.dx - sx) * 180 / Math.PI;
  return normAngle(Math.round(a / 45) * 45);
}

/** The hand of a mirrored frame (matches mirrorFrame in character.js). */
export function mirrorHand(h) {
  return { dx: round2(-h.dx), dy: h.dy, angle: normAngle(-h.angle), flip: !h.flip, behind: Boolean(h.behind), ...scaleField(h.scale) };
}

export function normAngle(a) {
  let v = ((Number(a) || 0) % 360 + 360) % 360;
  if (v > 180) v -= 360;
  return round2(v);
}

/** Work → export: frame pixel coordinates on a shared canvas from canvasFor() ({ cx, base }). */
export function handToFrame(h, cv) {
  return { x: round2(cv.cx + 0.5 + h.dx), y: round2(cv.base + 1 + h.dy), angle: normAngle(h.angle), flip: Boolean(h.flip), behind: Boolean(h.behind), ...scaleField(h.scale) };
}

/** Export / click on the canvas → work. */
export function frameToHand(p, cv, keep = {}) {
  return { ...cleanHand(keep), dx: round2(p.x - (cv.cx + 0.5)), dy: round2(p.y - (cv.base + 1)) };
}

/** Anything from the network / old files → a valid hand (or null). */
export function cleanHand(h) {
  if (!h || typeof h !== "object") return null;
  const n = v => (Number.isFinite(+v) ? +v : 0);
  return { dx: round2(n(h.dx)), dy: round2(n(h.dy)), angle: normAngle(h.angle), flip: Boolean(h.flip), behind: Boolean(h.behind), ...scaleField(h.scale) };
}

/** Where the hand holds a weapon picture when nothing is set: a fifth from the left, middle height. */
export function defaultGrip(w, h) {
  return { x: round2(Math.max(0.5, w * 0.2)), y: round2(h / 2) };
}

/**
 * Where the weapon points in its own picture (aim, degrees clockwise, y down): from the grip toward the far end
 * (the tip). Within 6° of a multiple of 45° it is rounded to it (weapon icons are drawn straight or diagonal).
 */
export function weaponAim(rgba, w, h, grip) {
  const g = grip || defaultGrip(w, h), pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] >= 128) pts.push([x + 0.5 - g.x, y + 0.5 - g.y]);
  if (!pts.length) return 0;
  pts.sort((p, q) => Math.hypot(q[0], q[1]) - Math.hypot(p[0], p[1]));
  const far = pts.slice(0, Math.max(1, Math.round(pts.length * 0.04)));
  const sx = far.reduce((t, p) => t + p[0], 0), sy = far.reduce((t, p) => t + p[1], 0);
  let a = Math.atan2(sy, sx) * 180 / Math.PI;
  const snap = Math.round(a / 45) * 45;
  if (Math.abs(a - snap) <= 6) a = snap;
  return normAngle(a);
}

/** how far the weapon picture turns for this hand (degrees) */
export const weaponTurn = (hand, aim = 0) => normAngle((hand.angle || 0) - (hand.flip ? -aim : aim));

/**
 * 2D matrix [a, b, c, d, e, f] (canvas setTransform order) that draws a weapon picture so its grip lands on
 * the hand and it points along hand.angle. x' = a·x + c·y + e, y' = b·x + d·y + f.
 */
export function weaponMatrix(hand, grip, aim = 0) {
  const r = weaponTurn(hand, aim) * Math.PI / 180, k = cleanScale(hand.scale ?? 1), cos = Math.cos(r), sin = Math.sin(r), s = hand.flip ? -1 : 1;
  // T(x,y) · R · S(s·k, k) · T(-gx,-gy)
  let a = cos * s, b = sin * s, c = -sin, d = cos;
  if (k !== 1) { a *= k; b *= k; c *= k; d *= k; }
  const e = hand.x - (a * grip.x + c * grip.y), f = hand.y - (b * grip.x + d * grip.y);
  return [a, b, c, d, e, f];
}
