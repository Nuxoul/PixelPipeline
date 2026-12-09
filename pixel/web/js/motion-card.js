/**
 * One motion on one figure as a small strip of frames: what a card in 换一个动作… plays. Runs in rig-motions-worker.js, so that thirty cards of a
 * tall figure don't hold up the page (working out a motion takes up to 0.2 s there); without a worker rig-motions.js calls it itself.
 * No DOM except canvases. Drawn like rig.js draws a pose: back, weapon, front.
 */
import * as R from "/shared/rig.js";
import * as HD from "/shared/hands.js";
import { kindOf } from "/shared/bodies.js";
import { motionFrames } from "/shared/motion.js";

/** template: a name of kind.templates ("walk" …) | null = standing; motion: a script (then template doesn't matter) */
export function framesFor(rig, { template, motion }, opts) {
  if (motion) return motionFrames(rig, motion, opts);
  if (template) return kindOf(rig).animationFor(rig, template, opts);
  return { fps: 1, loop: true, frames: [{ x: 0, y: 0, rot: {} }], hit: [] };
}

const newCanvas = (w, h) => (typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h));

/**
 * job: { template | motion, w, h (a frame of the strip, device pixels) }, fig: { rig, weapon (null = none is shown), aim }
 * → { strip (canvas), w, h, count, fps, loop, hit, frames (the poses) }
 */
export function makeCard(fig, job) {
  const { rig, weapon } = fig, snap = { snap: true, aim: weapon?.aim ?? -45 }, rest = R.restInfo(rig);
  const a = framesFor(rig, job, { weapon: fig.held || undefined }), n = a.frames.length;
  const at = hand => ({ x: rest.ax + 0.5 + hand.dx, y: rest.by + 1 + hand.dy, angle: hand.angle, flip: Boolean(hand.flip), ...HD.scaleField(hand.scale) });
  // room for everything first; the weapon may reach far out
  const cv = R.canvasForAnimation(rig, a.frames, 1), hands = a.frames.map(p => (weapon ? R.handFor(rig, p, snap) : null)), reach = weapon ? Math.ceil(Math.hypot(weapon.w, weapon.h) * HD.cleanScale(rig.weaponScale ?? 1) + a.frames.reduce((m, p) => Math.max(m, Math.abs(+p.weaponAt?.x || 0), Math.abs(+p.weaponAt?.y || 0)), 0)) : 0;
  const X0 = cv.x0 - reach, Y0 = cv.y0 - reach, W = cv.w + reach * 2, H = Math.max(cv.h, rest.by + 2 - cv.y0) + reach * 2, frame = { x0: X0, y0: Y0, w: W, h: H, ax: rest.ax - X0, by: rest.by - Y0 }, ground = rest.by + 1 - Y0;
  /** left, top, right, bottom of what is drawn */
  const bounds = (px, w = W, hh = H) => { const b = [w, hh, 0, 0]; for (let y = 0, k = 3; y < hh; y++) for (let x = 0; x < w; x++, k += 4) if (px[k] >= 128) { if (x < b[0]) b[0] = x; if (x >= b[2]) b[2] = x + 1; if (y < b[1]) b[1] = y; if (y >= b[3]) b[3] = y + 1; } return b[2] ? b : [0, 0, w, hh]; };
  const pics = a.frames.map((pose, i) => {
    const r = R.renderPose(rig, pose, { canvas: frame, ...snap });
    let px = r.all.rgba;
    const body = bounds(px);
    if (hands[i]) {
      const blade = new Uint8ClampedArray(W * H * 4), p = at(hands[i]);
      R.drawSprite(blade, W, H, weapon.rgba, weapon.w, weapon.h, HD.weaponMatrix({ ...p, x: p.x - X0, y: p.y - Y0 }, weapon.grip, weapon.aim));
      px = r.back.rgba.slice();
      for (const top of [blade, r.front.rgba]) for (let k = 0; k < px.length; k += 4) if (top[k + 3] >= 128) { px[k] = top[k]; px[k + 1] = top[k + 1]; px[k + 2] = top[k + 2]; px[k + 3] = top[k + 3]; }
    }
    return { px: px instanceof Uint8ClampedArray ? px : new Uint8ClampedArray(px), body, all: hands[i] ? bounds(px) : body };
  });
  // The figure is as big on every card: how big, only its standing picture says. What is too wide or too high for the card: the picture goes along with the
  // body, and the tip of a long weapon may be cut off at the edge.
  const s0 = R.renderPose(rig, {}, { margin: 1, ...snap }).all, still = bounds(s0.rgba, s0.w, s0.h), z = Math.min(job.h * 0.62 / Math.max(1, still[3] - still[1]), job.w * 0.8 / Math.max(1, still[2] - still[0])), m = Math.max(1, Math.ceil(z));
  const span = (what, lo, hi) => [Math.min(...pics.map(p => p[what][lo])), Math.max(...pics.map(p => p[what][hi]))], vw = job.w * 0.97 / z, vh = job.h * 0.92 / z;
  const inside = (c, lo, hi, room) => (hi - lo > room ? (lo + hi) / 2 : Math.max(hi - room / 2, Math.min(lo + room / 2, c)));   // the middle of the view, moved just so far that lo … hi is seen
  const [ex0, ex1] = span("all", 0, 2), [bx0, bx1] = span("body", 0, 2), mid = inside((ex0 + ex1) / 2, bx0, bx1, vw), top = span("body", 1, 3)[0], lift = job.h * 0.08 / z;
  const strip = newCanvas(job.w * n, job.h), g = strip.getContext("2d"), one = newCanvas(W, H), q = one.getContext("2d"), big = m > 1 ? newCanvas(W * m, H * m) : null, b = big?.getContext("2d");
  if (b) b.imageSmoothingEnabled = false;
  g.imageSmoothingEnabled = z !== m;   // (first enlarged in whole steps, then made a little smaller: every pixel of the figure stays about as big as the next)
  g.imageSmoothingQuality = "high";
  pics.forEach(({ px, body }, i) => {
    // a jump or a flyer higher than the card: up with it, else the ground stays where it is
    const cx = inside(mid, body[0], body[2], vw), low = ground - top > vh ? Math.min(ground, body[1] + vh) : ground, x = Math.round(job.w / 2 - cx * z), y = Math.round(job.h - (low + lift) * z);
    q.putImageData(new ImageData(px, W, H), 0, 0);
    if (b) { b.clearRect(0, 0, big.width, big.height); b.drawImage(one, 0, 0, big.width, big.height); }
    g.save();
    g.beginPath(); g.rect(i * job.w, 0, job.w, job.h); g.clip();
    g.fillStyle = "rgba(74, 208, 160, 0.45)";
    g.fillRect(i * job.w, Math.round(y + ground * z), job.w, 1);
    g.drawImage(big || one, i * job.w + x, y, W * z, H * z);
    g.restore();
  });
  return { strip, w: job.w, h: job.h, count: n, fps: a.fps, loop: a.loop, hit: a.hit || [], frames: a.frames };
}
