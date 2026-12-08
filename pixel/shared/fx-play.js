/**
 * How an effect on a keyframe is played: faster or slower, only some of its pictures, several times, and how long one goes on that goes round.
 * Contract: docs/动画特效-接口约定.md. No imports: the pixel workbench (through fx.js), its server, the exports and the VFX workbench's page use it.
 *
 * Fields of a keyframe and of a baked entry, every one optional, none of them = the effect as it was made:
 *   speed   0.1 … 8, 1 = as made
 *   first   the first picture that is shown, last = the last one, counted from 0
 *   times   2 … 10: so often, one after the other (not for effects that go round)
 *   lasts   only for effects that go round: so many frames of the action. Not there = until the action ends
 *
 *   cleanPlay(f)                        only those fields, in their range, the ones that change something
 *   fxPlay(clip, f, { fps })            the clip that is really played: its own fps, count, loop, hitFrame, travel, and order = which picture of the clip is shown when. Nothing set: the clip itself
 *   fxSound(channels, rate, clip, f, …) its sound, in step with that; fxWav(bytes, clip, f, …) the same for a wav file
 */
export const MIN_SPEED = 0.1, MAX_SPEED = 8, MAX_TIMES = 10, MAX_LASTS = 2000;

const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const number = v => (v === null || v === undefined || v === "" || typeof v === "boolean" ? NaN : Number(v));
export const speedIn = v => within(Math.round(v * 10000) / 10000, MIN_SPEED, MAX_SPEED);

export function cleanPlay(f) {
  const speed = number(f.speed), first = Math.round(number(f.first)), last = Math.round(number(f.last)), times = Math.round(number(f.times)), lasts = number(f.lasts), out = {};
  if (Number.isFinite(speed) && speedIn(speed) !== 1) out.speed = speedIn(speed);
  if (first > 0) out.first = Math.min(999, first);
  if (last >= 0) out.last = within(last, out.first || 0, 999);
  if (times > 1) out.times = Math.min(MAX_TIMES, times);
  if (lasts > 0) out.lasts = within(Math.round(lasts * 100) / 100, 0.01, MAX_LASTS);
  return out;
}

const made = new WeakMap();

/** fps: of the action. The result says played: true, given again it stays what it is (pictures are drawn from the clip itself: a cell's i is its number there) */
export function fxPlay(clip, f, { fps }) {
  if (!clip || clip.played) return clip;
  const { speed = 1, first = 0, last = Infinity, times = 1, lasts = 0 } = cleanPlay(f), n = clip.count, a = Math.min(first, n - 1), b = within(last, a, n - 1), long = b - a + 1, ends = clip.loop && lasts > 0, again = clip.loop ? 1 : times;
  if (speed === 1 && long === n && again === 1 && !ends) return clip;
  const rate = clip.fps * speed, count = ends ? within(Math.round(lasts / fps * rate), 1, 5000) : long * again, key = `${a}|${b}|${rate}|${count}|${ends}`;
  let m = made.get(clip);
  if (!m) made.set(clip, m = new Map());
  if (m.has(key)) return m.get(key);
  const order = Array.from({ length: count }, (_, i) => a + i % long), t = clip.travel, hit = clip.hitFrame >= a && clip.hitFrame <= b && clip.hitFrame - a < count ? clip.hitFrame - a : -1;
  let travel = t || null;
  if (t) {
    // skipped at the start: it still flies off from where it is fired
    const [ox, oy] = a ? [t.path[a][0] - t.path[0][0], t.path[a][1] - t.path[0][1]] : [0, 0], path = order.map(i => [t.path[i][0] - ox, t.path[i][1] - oy]);
    const frames = long === n ? t.frames : within(t.frames - a, 1, long), end = path[Math.min(long, frames) - 1], dist = long === n ? t.dist : +Math.hypot(...end).toFixed(2);
    travel = { ...t, path, frames, dist, sec: long === n ? +(t.sec / speed).toFixed(4) : +(frames / rate).toFixed(4), speed: long === n ? +(t.speed * speed).toFixed(2) : +(dist * rate / frames).toFixed(2) };
  }
  const out = { ...clip, played: true, fps: rate, count, loop: clip.loop && !ends, hitFrame: hit, travel, order, from: a, long, pace: speed, clipCount: n, clipFps: clip.fps, ends };
  if (m.size > 200) m.clear();
  m.set(key, out);
  return out;
}

/** channels: [Float32Array] of the effect as it was made → of what is played (nothing set: the same ones). Faster = higher, like a record */
export function fxSound(channels, rate, clip, f, action) {
  const p = fxPlay(clip, f, action);
  if (!channels.length || p === clip) return channels;
  const s = p.pace, at = p.from / p.clipFps * rate, pass = p.long / p.clipFps * rate, cut = p.from + p.long < p.clipCount, most = Math.floor(rate * 60), src = channels[0].length;
  const one = Math.max(0, Math.floor(((cut ? Math.min(src, at + pass) : src) - at) / s)), rounds = p.loop ? 1 : Math.ceil(p.count / p.long), all = Math.floor(p.count / p.fps * rate);
  const length = Math.max(1, Math.min(most, p.ends ? all : Infinity, Math.floor((rounds - 1) * pass / s) + one)), soft = Math.min(one >> 1, Math.round(rate * 0.004)), out = channels.map(() => new Float32Array(length));
  channels.forEach((ch, c) => {
    const piece = new Float32Array(one);
    let sum = null;
    if (s > 1) { sum = new Float64Array(src + 1); for (let i = 0; i < src; i++) sum[i + 1] = sum[i] + ch[i]; }
    for (let j = 0; j < one; j++) {
      const x = at + j * s, i = Math.floor(x), r = x - i;
      // faster: the middle of what falls together; slower: between two
      if (sum) { const lo = within(Math.round(x), 0, src - 1), hi = within(Math.round(x + s), lo + 1, src); piece[j] = (sum[hi] - sum[lo]) / (hi - lo); } else piece[j] = (ch[i] || 0) * (1 - r) + (r ? (ch[i + 1] || 0) * r : 0);
    }
    if (soft) { if (p.from) for (let j = 0; j < soft; j++) piece[j] *= j / soft; if (cut) for (let j = 0; j < soft; j++) piece[one - 1 - j] *= j / soft; }
    for (let k = 0; k < rounds; k++) { const o = Math.round(k * pass / s); for (let j = 0; j < one && o + j < length; j++) out[c][o + j] += piece[j]; }
    if (p.ends && soft) for (let j = 0; j < Math.min(soft, length); j++) out[c][length - 1 - j] *= j / soft;
    for (let j = 0; j < length; j++) out[c][j] = within(out[c][j], -1, 1);
  });
  return out;
}

/** the same for a wav file (16 bit, as the VFX workbench makes them; another kind comes back as it is) */
export function fxWav(bytes, clip, f, action) {
  if (!bytes || fxPlay(clip, f, action) === clip || bytes.length < 44) return bytes;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = o => String.fromCharCode(...bytes.subarray(o, o + 4));
  let fmt = 0, data = 0, size = 0;
  if (tag(0) === "RIFF" && tag(8) === "WAVE") for (let o = 12; o + 8 <= bytes.length;) { const n = v.getUint32(o + 4, true); if (tag(o) === "fmt ") fmt = o + 8; else if (tag(o) === "data") { data = o + 8; size = Math.min(n, bytes.length - data); break; } o += 8 + n + (n & 1); }
  if (!fmt || !data || v.getUint16(fmt, true) !== 1 || v.getUint16(fmt + 14, true) !== 16) return bytes;
  const C = v.getUint16(fmt + 2, true), rate = v.getUint32(fmt + 4, true), n = Math.floor(size / 2 / C), ch = Array.from({ length: C }, (_, c) => Float32Array.from({ length: n }, (_, i) => v.getInt16(data + (i * C + c) * 2, true) / 32768)), out = fxSound(ch, rate, clip, f, action), N = out[0].length, r = new Uint8Array(44 + N * C * 2), w = new DataView(r.buffer), put = (o, s) => [...s].forEach((x, i) => { r[o + i] = x.charCodeAt(0); });
  put(0, "RIFF"); w.setUint32(4, 36 + N * C * 2, true); put(8, "WAVEfmt "); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, C, true); w.setUint32(24, rate, true); w.setUint32(28, rate * C * 2, true); w.setUint16(32, C * 2, true); w.setUint16(34, 16, true); put(36, "data"); w.setUint32(40, N * C * 2, true);
  for (let i = 0; i < N; i++) for (let c = 0; c < C; c++) w.setInt16(44 + (i * C + c) * 2, within(Math.round(out[c][i] * 32768), -32768, 32767), true);
  return r;
}
