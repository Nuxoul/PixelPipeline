/**
 * Made-up people of many kinds (three-quarter view to full side view, facing right) whose parts are known: big or small head, thin
 * or stout limbs, every kind of hair, hat, helmet and clothes, cape, shield, things in the hand, any colours, 36 to 140 pixels high.
 * They are drawn back to front out of simple outlined shapes with a lot of chance in them. Used in two ways: shared/seer.js was trained
 * on them (tools/seer), and the automatic cut is tried on many of them it has never seen.
 *
 *   castFigure(seed, want) → { f: frame, main: labels, ok: accepted labels as bits, dark, J: joints, what }
 *                            `want` fixes any of the choices: { H: 120, hair: "long", shield: true, … }
 *                            (long hair is head; castScore also takes it as the part that swings on the back)
 *   castScore(figure, labels) → { all: share of pixels with an accepted part, worst, at: the biggest mistake of one part for another }
 */
import { SLICE_PARTS } from "../shared/slice.js";

const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** inside a limb with a thick and a thin end */
const limb = (a, b, ra, rb = ra) => (x, y) => { const vx = b.x - a.x, vy = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(x - a.x - k * vx, y - a.y - k * vy) <= ra + (rb - ra) * k; };
const oval = (c, rx, ry = rx, t = 0) => { const s = Math.sin(t), q = Math.cos(t); return (x, y) => { const u = x - c.x, v = y - c.y; return ((u * q + v * s) / rx) ** 2 + ((v * q - u * s) / ry) ** 2 <= 1; }; };
const poly = (...p) => (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const any = (...s) => (x, y) => s.some(f => f(x, y)), both = (...s) => (x, y) => s.every(f => f(x, y)), not = f => (x, y) => !f(x, y), rows = (a, b) => (x, y) => y >= a && y < b, cols = (a, b) => x => x >= a && x < b;

/**
 * { hero: true }: what image models draw when they are asked for a hero: a big head on a small body, big fists, black lines, a cape that lies over the near shoulder and arm
 * (`mantle`) with its other side behind the body, open coats, wide trousers, hair on the shoulders, drawn swords. Chooses with numbers of its own, so nobody else changes.
 */
function heroWants(seed, want) {
  const r = rng(seed ^ 0x5bd1e995), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], k = r();
  const wrap = yes(0.55) ? { long: pick("long", "long", "long", "middle", "middle", "short"), over: yes(0.6), far: yes(0.75), collar: yes(0.35), flame: yes(0.3), torn: yes(0.35), trim: yes(0.5), hand: yes(0.75) } : null, near = yes(0.4), both = near && yes(0.25), scarf = yes(0.16), trousers = yes(0.5);
  return {
    H: Math.round(k < 0.4 ? U(45, 62) : k < 0.85 ? U(90, 130) : U(130, 190)), kind: "person", turn: yes(0.12) ? U(0.3, 0.6) : U(0.75, 1.1), head: U(0.31, 0.49), hair: pick("short", "spiky", "spiky", "spiky", "long", "long", "tail", "tail", "bun"),
    hat: yes(0.72) ? null : pick("pointed", "pointed", "wide", "hood", "crown", "cap"), build: pick("normal", "normal", "stout", "thin"), lower: trousers ? "none" : pick("none", "tunic", "skirt", "skirt", "tabard"), baggy: trousers ? pick("slack", "straight", "wide", "harem", "breeches", "breeches", "hakama", "hakama", "shorts") : null,
    cape: !wrap && yes(0.12), shield: !near && yes(0.05), holds: !near && yes(0.08) ? pick("staff", "bow", "spear") : null, farArm: true, sleeve: pick("long", "long", "wide", "short", "short", "none"), back: scarf ? "scarf" : null, gloom: 0, armour: yes(0.14),
    wrap, blades: { front: near, back: both || (!near && yes(0.08)) }, sheaths: yes(0.2) ? pick(1, 2, 3) : 0, coat: !trousers && yes(0.5), sash: yes(0.18), strands: yes(0.55) ? { near: yes(0.75), far: yes(0.65) } : null, mane: yes(0.25), scarf, fist: U(1, 1.6), eyes: yes(0.85), ...want
  };
}

export function castFigure(seed, want = {}) {
  if (want.hero) want = heroWants(seed, want);
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {};
  const choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what kind of person ──
  const H = choose("H", Math.round(yes(0.8) ? U(37, 72) : U(72, 140)));
  choose("kind", yes(0.06) ? "bones" : "person"); choose("turn", yes(0.22) ? U(0, 0.45) : U(0.7, 1.1));      // 0 = straight from the side, 1 = three quarters
  choose("head", yes(0.8) ? U(0.25, 0.42) : U(0.18, 0.27)); choose("hair", pick("short", "short", "spiky", "long", "long", "tail", "bun", "bald"));
  choose("hat", yes(0.5) ? null : pick("hood", "helmet", "open helmet", "pointed", "cap", "crown", "wide")); choose("plume", yes(0.35)); choose("beard", yes(0.1));
  choose("build", pick("thin", "normal", "normal", "stout")); choose("legs", pick("trousers", "trousers", "trousers", "bare", "same")); choose("lower", pick("none", "none", "tunic", "tunic", "skirt", "skirt", "tabard", "gown"));
  choose("cape", yes(0.28)); choose("shield", yes(0.1)); choose("holds", !o.shield && yes(0.2) ? pick("staff", "staff", "sword", "spear", "bow") : null); choose("holder", yes(0.6) ? "back" : "front");
  choose("sleeve", pick("long", "long", "long", "wide", "short", "none")); choose("pauldron", yes(0.3)); choose("shawl", yes(0.14)); choose("glove", pick("bare", "bare", "bare", "leather", "metal")); choose("bracer", yes(0.3)); choose("belt", yes(0.65));
  choose("boots", pick("shoe", "boot", "high", "foot")); choose("farArm", yes(0.8)); choose("apart", yes(0.2) ? U(-0.06, 0.02) : U(0.02, 0.24)); choose("inner", pick(1, 1, 0.9, 0.7)); choose("armour", yes(0.22)); choose("stoop", yes(0.18) ? U(0.02, 0.09) : 0);
  choose("busy", pick(0, 0.4, 0.8, 1)); choose("soft", yes(0.25)); choose("gloom", yes(0.3) ? U(0.1, 0.55) : 0); choose("one", yes(0.2)); choose("boxy", yes(0.08));
  choose("back", yes(0.12) ? pick("quiver", "pack", "tail", "wings", "scarf") : null); choose("ears", yes(0.12) ? pick("cat", "elf", "horns", "wing") : null); choose("blade", yes(0.06));
  // straight from the side one leg and one arm hide the other, and the front of the clothes hangs at the front edge
  if (o.turn < 0.5) { if (!("apart" in want) && yes(0.65)) o.apart = U(-0.06, 0.03); if (!("farArm" in want)) o.farArm = yes(0.4); if (!("lower" in want) && yes(0.35)) o.lower = "tabard"; }
  if (o.armour || /helmet/.test(o.hat)) { if (!("ears" in want) && yes(0.2)) o.ears = pick("wing", "wing", "horns"); if (!("pauldron" in want) && yes(0.4)) o.pauldron = true; if (!("cape" in want) && yes(0.2)) o.cape = true; }
  if (o.holds && !("holds" in want) && yes(0.25)) o.holds = pick("axe", "lamp");
  choose("rings", yes(0.3)); choose("shorts", o.lower !== "gown" && yes(0.12)); choose("tassets", yes(o.armour ? 0.5 : 0.07)); choose("knees", yes(o.armour ? 0.6 : 0.08)); choose("ink2", yes(0.12)); choose("wobble", yes(0.6) ? U(0.002, 0.011) : 0);
  if (o.kind === "bones") { o.build = "bony"; o.sleeve = "none"; o.glove = "bare"; o.bracer = o.pauldron = false; if (!("hat" in want)) o.hat = yes(0.25) ? pick("hood", "open helmet") : null; o.hair = "bald"; o.legs = "bare"; o.boots = "foot"; o.beard = false; }
  if (o.lower === "gown" && !("shield" in want)) o.shield = false;
  if (want.hero) for (const k of ["hero", "wrap", "blades", "sheaths", "coat", "sash", "strands", "mane", "scarf", "fist", "eyes"]) o[k] = want[k];
  // loose trousers are only drawn when asked for (the other people stay as they are): true or "slack" (gathered at the ankle) | "straight" | "wide" | "harem" | "shorts"
  o.baggy = want.baggy ? (want.baggy === true ? pick("slack", "slack", "slack", "straight", "wide", "harem", "shorts") : want.baggy) : null;
  if (o.baggy) { if (o.kind === "bones") o.kind = "person"; if (!("legs" in want)) o.legs = yes(0.75) ? "trousers" : "same"; if (!("lower" in want)) o.lower = yes(0.75) ? "none" : pick("tabard", "tunic"); o.shorts = o.tassets = false; o.strap = "strap" in want ? want.strap : yes(0.3); }
  // ── colours ──
  const tone = [U(0, 360), U(0.15, 0.8), U(0.3, 0.75)], cloth = () => { if (o.hero && yes(0.28)) return yes(0.7) ? hsv(U(0, 360), U(0, 0.35), U(0.08, 0.24)) : hsv(U(20, 60), U(0, 0.1), U(0.88, 0.99)); const k = r(); if (o.one && k < 0.75) return hsv((tone[0] + U(-8, 8) + 360) % 360, clamp(tone[1] + U(-0.08, 0.08), 0, 1), clamp(tone[2] + U(-0.12, 0.12), 0.1, 1)); if (o.one) return hsv(U(0, 360), U(0, 0.8), U(0.25, 0.9)); return k < 0.55 ? hsv(U(0, 360), U(0.3, 0.85), U(0.25, 0.8)) : k < 0.75 ? hsv(U(12, 42), U(0.2, 0.6), U(0.25, 0.75)) : hsv(U(0, 360), U(0, 0.16), U(0.25, 0.95)); };
  const metal = yes(0.75) ? hsv(U(210, 280), U(0.02, 0.14), U(0.5, 0.82)) : hsv(U(30, 45), U(0.4, 0.65), U(0.65, 0.88)), leather = hsv(U(12, 34), U(0.4, 0.68), U(0.28, 0.62)), gold = hsv(U(36, 44), U(0.5, 0.7), U(0.8, 0.95)), white = hsv(40, 0.06, 0.93);
  const s0 = r(), skin = o.kind === "bones" ? hsv(U(34, 46), U(0.08, 0.2), U(0.78, 0.94)) : s0 < 0.72 ? hsv(U(16, 29), U(0.22, 0.42), U(0.87, 0.99)) : s0 < 0.92 ? hsv(U(14, 27), U(0.4, 0.58), U(0.38, 0.7)) : hsv(pick(U(80, 140), U(180, 260), U(0, 20)), U(0.2, 0.5), U(0.45, 0.8));
  const ink = [U(8, 36), U(3, 28), U(8, 42)].map(v => Math.round(o.hero && (seed & 3) ? v * 0.3 : v)), top = o.armour ? metal : yes(0.06) ? skin : cloth(), hairC = o.one && yes(0.6) ? cloth() : yes(0.6) ? hsv(U(10, 48), U(0.25, 0.75), U(0.16, 0.95)) : hsv(U(0, 360), U(0, 0.65), U(0.22, 0.95));
  const sleeveC = o.armour ? metal : yes(0.7) ? top : cloth(), trousers = o.legs === "bare" ? skin : o.legs === "same" ? top : o.armour ? metal : cloth(), bootC = o.boots === "foot" ? (yes(0.8) || o.kind === "bones" ? skin : trousers) : o.armour ? metal : yes(0.65) ? leather : cloth();
  const lowerC = o.lower === "tunic" || (o.lower === "gown" && yes(0.6)) ? top : cloth(), capeC = cloth(), gloveC = o.glove === "bare" ? skin : o.glove === "leather" ? leather : metal, foreC = o.bracer ? pick(leather, metal, cloth()) : o.sleeve === "long" || o.sleeve === "wide" ? sleeveC : skin, upC = o.sleeve === "none" ? skin : sleeveC;
  const hatC = o.hat && /helmet|crown/.test(o.hat) ? (yes(0.3) ? gold : metal) : cloth(), trimC = pick(gold, gold, white, cloth());
  // ── measures ──
  const hatH = { pointed: U(0.08, 0.18), crown: U(0.02, 0.05), cap: 0.01 }[o.hat] * H || (/helmet/.test(o.hat) && o.plume ? U(0.02, 0.09) * H : 0), ground = H, headH = o.head * (H - hatH), neckY = hatH + headH, B = ground - neckY;
  const thick = { bony: U(0.22, 0.4), thin: U(0.5, 0.78), normal: U(0.9, 1.1), stout: U(1.15, 1.5) }[o.build] * Math.min(1.1, 0.72 + B / H * 0.45), lean = o.stoop * H, cx = H * 0.72, neck = { x: cx + lean, y: neckY };
  const wide = 0.45 + 0.55 * o.turn, sw = B * U(0.15, 0.21) * (o.build === "stout" ? 1.2 : o.build === "bony" ? 0.95 : Math.sqrt(thick)), swf = sw * wide, waistY = neckY + B * U(0.33, 0.42), hipY = waistY + B * U(0.05, 0.1), kneeY = hipY + (ground - hipY) * U(0.45, 0.56);
  const armR = Math.max(0.8, 0.062 * B * thick), legR = Math.max(0.85, 0.077 * B * thick), armL = B * U(0.42, 0.54);
  const go = (p, l, a) => ({ x: p.x + l * Math.sin(a * Math.PI / 180), y: p.y + l * Math.cos(a * Math.PI / 180) });   // angle: 0 = down, + = forward
  const sf = { x: neck.x - sw * (o.turn - 0.02) - armR * 0.3 * o.turn, y: neckY + B * U(0.05, 0.1) + armR * 0.4 }, au = U(-30, 6), bend = yes(0.83) ? U(0, 34) : yes(0.8) ? U(34, 95) : U(95, 150), ef = go(sf, armL * 0.49, au), hf = go(ef, armL * 0.42, au + bend);
  const reach = o.shield || (o.holds && o.holder === "back"), sb = { x: neck.x + sw * U(0.7, 1) * (0.2 + 0.8 * o.turn), y: neckY + B * 0.08 + armR * 0.4 }, bu = reach ? U(2, 22) : U(0, 28), eb = go(sb, armL * 0.47, bu), hb = go(eb, armL * 0.4, bu + (reach ? U(20, 70) : yes(0.85) ? U(0, 30) : U(30, 80)));
  const hx = B * 0.06 * Math.sqrt(thick) * wide + 0.3, hipF = { x: cx - hx, y: hipY }, hipB = { x: cx + hx, y: hipY }, sole = Math.max(1, 0.035 * B), footY = ground - 1 - sole * 0.8, step = o.apart * B + legR * 2.1 * (o.apart < 0.02 ? 0.1 : 1), shiftX = U(-0.05, 0.05) * B, bow = U(-0.03, 0.04) * B;
  const anF = { x: cx - step / 2 + shiftX, y: footY }, anB = { x: cx + step / 2 + shiftX, y: footY - (yes(0.3) ? U(0, 0.025) * H : 0) }, knF = { x: (hipF.x + anF.x) / 2 + bow, y: kneeY }, knB = { x: (hipB.x + anB.x) / 2 + bow + U(0, 0.03) * B, y: kneeY - U(0, 0.02) * B };
  const bar = o.boxy ? (a, b, ra, rb = ra) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = (b.x - a.x) / l, v = (b.y - a.y) / l; return (x, y) => { const t = (x - a.x) * u + (y - a.y) * v, d = Math.abs((y - a.y) * u - (x - a.x) * v); return t >= -ra * 0.5 && t <= l + rb * 0.6 && d <= ra + (rb - ra) * clamp(t / l, 0, 1); }; } : limb;
  const W = Math.ceil(H * 1.7), n = W * H, rgba = new Uint8ClampedArray(n * 4), main = new Uint8Array(n), ok = new Uint32Array(n), dark = new Uint8Array(n), loose = new Uint8Array(n), noise = Array.from({ length: n }, () => r());
  const ps = U(0.05, 0.24) + (o.hero ? 0.05 : 0), thickLine = (H > 85 && yes(0.6)) || o.ink2, wave1 = [U(0, 9), U(0, 9), U(5, 14) / H, U(5, 14) / H], warp = [...Array(H)].map((_, y) => o.wobble * H * Math.sin(y * wave1[2] + wave1[0])), warpY = [...Array(W)].map((_, x) => o.wobble * H * Math.sin(x * wave1[3] + wave1[1])), lineOf = c => (o.soft ? c.map((v, k) => v * 0.42 * 0.6 + ink[k] * 0.4) : ink);
  /** paint a shape: filled, lighter towards the upper left, with folds / plates / a trim, outlined (the line between two things is sometimes left out) */
  const put = (id, color, f, { also = [], line = true, dim = 1, soft = false, deco = null, hair = 0 } = {}) => {
    const on = new Uint8Array(n);
    let x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x + 0.5 + warp[y], Math.min(y + 0.5 + warpY[x], ground - 0.5 - (y < H - 1 ? 0.5 : 0)))) { on[y * W + x] = 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0) return;
    const bits = [id, ...also].reduce((s, q) => s | (1 << L[q]), 0), draw = line && (!soft || r() < o.inner), w0 = x1 - x0 + 1, h0 = y1 - y0 + 1, shiny = (color === metal || color === gold) ? 2 : 1, ph = U(0, 9);
    const every = Math.max(2.4, (deco === "folds" ? w0 : h0) / Math.round(U(1.6, 4.5))), wave = U(-0.4, 0.4), strength = U(0.35, 0.8), style = deco && r() < o.busy ? deco : null, gloom = o.gloom && deco && w0 * h0 > 30 && yes(0.5), spot = { x: x0 + U(0.2, 0.7) * w0, y: y0 + U(0.1, 0.6) * h0, r: U(0.12, 0.3) * Math.min(w0, h0) };
    const set = (i, c, d) => { rgba.set([c[0], c[1], c[2], 255], i * 4); main[i] = L[id]; ok[i] = bits; dark[i] = d; loose[i] = hair; };
    for (let y = Math.max(0, y0 - 2); y <= Math.min(H - 1, y1 + 2); y++) for (let x = Math.max(0, x0 - 2); x <= Math.min(W - 1, x1 + 2); x++) {
      const i = y * W + x;
      if (on[i]) {
        const u = (x - x0) / Math.max(1, w0 - 1), v = (y - y0) / Math.max(1, h0 - 1), k = u + 0.4 * v;
        let s = 1 + shiny * ps * (k < 0.35 ? 1 : k < 0.6 ? 0.4 : k > 1.05 ? -1.5 : k > 0.85 ? -0.7 : 0) + (noise[i] < 0.06 ? -ps : 0);
        if (Math.hypot(x - spot.x, y - spot.y) < spot.r) s += shiny * ps;
        if (style === "folds" && (x - x0 + wave * (y - y0) + ph) % every < 1) s *= strength;
        if (style === "plates" && (y - y0 + wave * (x - x0) + ph) % every < 1) s *= strength * 0.6;
        if (gloom && k > 1.5 - o.gloom && noise[(i * 7 + 13) % n] < 0.93) { set(i, ink, 1); continue; }
        const trim = style === "trim" && y1 - y < Math.max(1, 0.022 * H);
        set(i, (trim ? trimC : color).map(c => c * dim * s), 0);
      } else {
        const t1 = (x > 0 && on[i - 1]) || (x < W - 1 && on[i + 1]) || on[i - W] || on[i + W], t2 = thickLine && !t1 && ((x > 1 && on[i - 2]) || (x < W - 2 && on[i + 2]) || on[i - 2 * W] || on[i + 2 * W]);
        if ((t1 || (t2 && !main[i])) && (draw || !main[i])) set(i, main[i] ? lineOf(color) : ink, 1);
      }
    }
  };
  // ── back to front ──
  const headR = { x: headH * U(0.42, 0.56), y: headH * U(0.48, 0.52) }, headC = { x: neck.x + lean * 0.8 + headR.x * U(-0.05, 0.3), y: hatH + headH / 2 }, covered = o.hat === "helmet" || o.hat === "hood" || o.kind === "bones";
  const hemC = ground - B * U(0.04, 0.35), back = sf.x - armR - B * U(0.02, 0.28);
  if (o.cape) put("cape", capeC, poly([sf.x - armR * 0.4, neckY + 0.03 * B], [neck.x, neckY + 0.03 * B], [cx + B * U(-0.14, 0.2), hemC], [back + B * 0.04, hemC + U(-0.03, 0.03) * B], [back, hemC - U(0, 0.1) * B], [(back + sf.x) / 2 - U(0, 0.05) * B, (neckY + hemC) / 2]), { deco: pick("folds", "trim") });
  // the cape of a hero: its inside and its far side are behind everything, its near side comes last
  const wrap = o.wrap && { hem: neckY + B * { long: U(0.55, 0.96), middle: U(0.38, 0.6), short: U(0.16, 0.32) }[o.wrap.long], rag: o.wrap.torn ? U(0.02, 0.1) * B : 0, a: U(0, 9), b: U(0.7, 2.2) * 60 / H, c1: cloth(), c2: cloth(), in: yes(0.5) ? capeC.map(v => v * U(0.45, 0.8)) : cloth(), edge: U(0.012, 0.03) * H };
  const hemmed = (f, hem) => (x, y) => f(x, y) && (!wrap.rag || y < hem - wrap.rag * (0.5 + 0.5 * Math.sin(x * wrap.b + wrap.a) * Math.sin(x * wrap.b * 0.37 + 1)));
  const flames = (id, f, hem, size) => { if (o.wrap.flame) for (const [c, k] of [[wrap.c1, 0.6], [wrap.c2, 0.3]]) put(id, c, both(f, (x, y) => y > hem - size * (k + 0.16 * Math.sin(x * wrap.b * 1.3 + wrap.a) + 0.1 * Math.sin(x * wrap.b * 2.9))), { line: false }); };
  if (wrap && o.wrap.long !== "short") {
    const q = wrap.hem + U(-0.1, 0.06) * B, far = Math.max(sb.x, eb.x, hb.x) + armR * U(-1.5, 3.5), f = hemmed(poly([sf.x - armR * 0.3, neckY + 0.04 * B], [sb.x + armR * 0.6, neckY + 0.04 * B], [(sb.x + far) / 2 + armR * U(0.2, 1), (neckY + q) / 2], [far, q], [cx, q + U(-0.04, 0.02) * B], [sf.x - B * U(0, 0.22), q]), q);
    put("cape", yes(0.6) ? wrap.in : capeC, f, { deco: "folds" }); flames("cape", f, q, (q - neckY) * 0.7);
  }
  if (o.hair === "long" && !covered) {
    const end = neckY + B * U(0.08, 0.62), full = yes(0.5) ? U(0.5, 1.1) : U(0.2, 0.5), tip = { x: neck.x - sw * U(0.3, 2) - headR.x * U(0, 0.9), y: end }, from = { x: headC.x - headR.x * U(0.25, 0.5), y: headC.y }, locks = Array.from({ length: Math.floor(U(0, 6)) }, () => { const a = mix(from, tip, U(0.15, 0.6)); return limb(a, { x: tip.x + U(-1.3, 0.8) * headR.x, y: clamp(end + U(-0.25, 0.12) * B, a.y, ground - 0.2 * B) }, headR.x * U(0.12, 0.3), headR.x * U(0.04, 0.2)); }), mid = { x: (from.x + tip.x) / 2 - headR.x * U(0, 0.5), y: (from.y + tip.y) / 2 };
    put("head", hairC, any(limb(from, mid, headR.x * 0.5, headR.x * full * 0.9), limb(mid, tip, headR.x * full * 0.9, headR.x * full * U(0.4, 1)), ...locks), { deco: "folds", hair: 1 });
    if (yes(0.4)) put("head", hairC, limb(mix(from, tip, 0.1), mix(from, tip, U(0.6, 0.95)), headR.x * 0.3, headR.x * 0.12), { soft: true, deco: "folds", hair: 1 });
  }
  if (o.hair === "tail" && !covered) { const a = { x: headC.x - headR.x * 0.85, y: headC.y - headR.y * U(0, 0.6) }, e = { x: a.x - headR.x * U(0.2, 0.8), y: a.y + headR.y * U(0.9, 2.4) }; put("head", hairC, limb(a, e, headR.x * U(0.15, 0.3), headR.x * U(0.1, 0.25)), { deco: "folds" }); if (o.hero) { const z = { x: e.x - headR.x * U(-0.1, 0.5), y: Math.min(ground - 0.25 * B, e.y + B * U(0, 0.4)) }, m = mix(a, z, 0.45); m.x -= headR.x * U(0.1, 0.5); put("head", hairC, any(limb({ x: a.x, y: Math.max(headR.x * 0.3, a.y - headR.y * 0.3) }, m, headR.x * U(0.2, 0.35), headR.x * U(0.25, 0.45)), limb(m, z, headR.x * 0.3, headR.x * 0.06), limb(m, { x: z.x - headR.x * U(0.1, 0.5), y: z.y - B * U(0, 0.15) }, headR.x * 0.2, 0.5)), { deco: "folds", hair: 1 }); } }
  if (o.back === "tail") put("cape", yes(0.5) ? hairC : skin, any(limb({ x: cx - sw * 0.5, y: hipY }, { x: cx - sw * 2.2, y: hipY + B * U(-0.1, 0.2) }, armR * 0.8), limb({ x: cx - sw * 2.2, y: hipY + B * 0.05 }, { x: cx - sw * U(2, 3), y: hipY - B * U(-0.2, 0.25) }, armR * 0.8, armR * U(0.4, 1.2))));
  if (o.back === "wings") { const a = { x: neck.x - sw * 0.5, y: neckY + 0.12 * B }; put("cape", cloth(), any(poly([a.x, a.y], [a.x - B * U(0.25, 0.5), a.y - B * U(0.05, 0.35)], [a.x - B * U(0.2, 0.45), a.y + B * U(0.1, 0.35)], [a.x, a.y + 0.18 * B])), { deco: "folds" }); }
  if (o.back === "scarf") put("cape", trimC, limb({ x: neck.x - sw * 0.4, y: neckY + 0.04 * B }, { x: neck.x - sw * U(1.8, 3.2), y: neckY + B * U(-0.05, 0.35) }, armR * 0.9, armR * U(0.6, 1.3)), { deco: "folds" });
  if (o.back === "quiver") { const a = { x: neck.x - sw * U(0.9, 1.5), y: neckY + B * U(-0.04, 0.06) }, e = { x: cx - sw * U(0, 0.7), y: waistY }; put("torso", trimC, any(...[0, 1, 2].map(k => limb({ x: a.x + k * 1.6, y: a.y }, { x: a.x - 0.12 * B + k * 1.8, y: a.y - 0.1 * B }, 0.6)))); put("torso", leather, limb(a, e, 0.055 * B), { also: ["cape"], deco: "trim" }); }
  if (o.back === "pack") put("torso", leather, oval({ x: neck.x - sw * U(1.2, 1.8), y: neckY + 0.22 * B }, B * U(0.1, 0.18), B * U(0.12, 0.2)), { also: ["cape"], deco: "plates" });
  if (o.blade) put("torso", leather, limb({ x: cx + sw * U(-0.6, 0.6), y: waistY }, { x: cx - sw * U(1.4, 2.6), y: waistY + B * U(0.1, 0.35) }, Math.max(0.7, 0.018 * H)), { also: ["cape", "skirt"] });
  const dimFar = U(0.65, 1), wideR = o.sleeve === "wide" ? U(1.3, 2) : 1;
  const thing = side => {
    const h = side === "back" ? hb : hf, rr = Math.max(0.7, 0.014 * H);
    if (o.holds === "bow") { const R = B * U(0.28, 0.42), c = { x: h.x - R * 0.75, y: h.y }; return put("held", leather, both(oval(c, R, R * 1.15), not(oval({ x: c.x - 2 * rr - 0.6, y: c.y }, R, R * 1.12)), (x) => x > h.x - R * 0.45)); }
    if (o.holds === "sword") { const a = side === "front" ? pick(U(15, 60), U(-60, -10)) : pick(U(30, 80), U(100, 165)), e = go(h, B * U(0.35, 0.6), a); if (e.y > ground - 2) e.y = ground - 2; put("held", metal, limb(mix(h, e, 0.12), e, rr * 1.6, rr * 0.8)); const g0 = mix(h, e, 0.12), q = go(g0, rr * 3, a + 90), p = go(g0, rr * 3, a - 90); return put("held", gold, any(limb(q, p, rr * 0.9), limb(go(h, -armR * 1.6, a), g0, rr * 0.8))); }
    if (o.holds === "lamp") { const c = { x: h.x, y: h.y + armR * 1.2 + 0.07 * B }; put("held", leather, limb(h, c, 0.6)); return put("held", pick(gold, leather, cloth()), yes(0.5) ? oval(c, 0.055 * B, 0.07 * B) : poly([c.x - 0.05 * B, c.y - 0.06 * B], [c.x + 0.05 * B, c.y - 0.06 * B], [c.x + 0.05 * B, c.y + 0.07 * B], [c.x - 0.05 * B, c.y + 0.07 * B]), { deco: "plates" }); }
    if (o.holds === "axe") { const a = U(-30, 40) + (yes(0.7) ? 180 : 0), e = go(h, B * U(0.25, 0.5), a), b0 = go(h, -B * U(0.05, 0.25), a); e.y = Math.min(e.y, ground - 0.1 * B - 1); b0.y = Math.min(b0.y, ground - 2); put("held", leather, limb(e, b0, rr)); return put("held", metal, yes(0.5) ? oval({ x: e.x + 0.05 * B, y: e.y }, 0.07 * B, 0.09 * B) : poly([e.x - 0.09 * B, e.y - 0.06 * B], [e.x + 0.09 * B, e.y - 0.06 * B], [e.x + 0.09 * B, e.y + 0.05 * B], [e.x - 0.09 * B, e.y + 0.05 * B]), { deco: "plates" }); }
    const t = U(-6, 8), a = go(h, -U(o.holds === "spear" ? 0.6 : 0.3, 0.85) * B, t), b = go(h, Math.min(0.5 * B, Math.max(2, (ground - 2 - h.y) * U(0.6, 1))), t);
    put("held", leather, limb(a, b, rr)); put("held", o.holds === "spear" ? metal : pick(gold, cloth(), metal), o.holds === "spear" ? limb(go(a, -0.1 * B, t), a, 0.4, rr * 2) : oval(a, rr * U(1.5, 5)), { deco: "plates" });
  };
  /** a drawn sword: the grip behind the fist, the guard, the blade, straight or bent, bright or coloured */
  const blade = (side, dim) => {
    const id = side === "front" ? "held_front" : "held", h = side === "front" ? hf : hb, a = side === "front" ? pick(U(48, 84), U(48, 84), U(55, 80), U(30, 60), U(-82, -35), U(98, 155)) : pick(U(50, 86), U(50, 86), U(98, 160)), t = Math.max(0.8, H * U(0.008, 0.026)), e = go(h, B * U(0.42, 0.95), a), g0 = go(h, armR * (o.fist || 1) * 1.15, a), c = yes(0.6) ? hsv(U(200, 260), U(0, 0.08), U(0.88, 1)) : yes(0.5) ? metal : hsv(U(0, 360), U(0.5, 0.95), U(0.7, 1)), gc = pick(gold, gold, leather, ink, cloth());
    e.x = clamp(e.x, 3, W - 4); e.y = clamp(e.y, 3, ground - 2);
    const bow = U(-0.04, 0.07) * B, m = mix(g0, e, 0.55); m.x += bow * Math.cos(a * Math.PI / 180); m.y += bow * Math.sin(a * Math.PI / 180); m.y = Math.min(m.y, ground - 2);
    put(id, gc, limb(go(h, -armR * U(1.3, 4) - 1, a), g0, Math.max(0.7, 0.011 * H)), { dim });
    put(id, c, any(limb(g0, m, t, t), limb(m, e, t, t * U(0.3, 1))), { dim });
    if (yes(0.6)) put(id, c.map(v => v * U(0.45, 0.85)), any(limb({ x: g0.x, y: g0.y - t * 0.7 }, { x: m.x, y: m.y - t * 0.7 }, t * 0.45), limb({ x: m.x, y: m.y - t * 0.7 }, { x: e.x, y: e.y - t * 0.6 }, t * 0.45, 0.3)), { dim, line: false });
    const z = Math.max(1.4, H * U(0.018, 0.038)); put(id, gc, limb(go(g0, z, a + 90), go(g0, z, a - 90), Math.max(0.7, 0.01 * H)), { dim });
  };
  const arm = (s, e, h, side, dim) => {
    const up = `arm_${side}_upper`, lo = `arm_${side}_lower`, soft = { dim, soft: true }, deco = o.armour ? "plates" : "folds", hand = () => put(lo, gloveC, oval(mix(e, h, 1.05), Math.max(1.05, armR * U(0.95, 1.25)) * (o.fist || 1), Math.max(1.05, armR * U(1, 1.3)) * (o.fist || 1)), soft), mine = o.holds && o.holder === side;
    if (o.kind === "bones") { put(lo, skin, any(bar(e, h, armR), oval(e, armR * 1.5)), { dim }); put(up, skin, any(bar(s, mix(s, e, 0.9), armR), oval(s, armR * 1.6)), { dim, soft: true }); if (mine) thing(side); return put(lo, skin, any(oval(h, armR * 1.7), bar(h, go(h, armR * 4, U(-30, 60)), 0.7)), { dim }); }
    const wrist = mix(e, h, o.sleeve === "wide" ? 0.75 : 0.8), drop = { x: wrist.x - armR * U(0, 0.8), y: wrist.y + armR * (wideR - 1) * U(1, 3.5) };
    if (o.sleeve === "wide") hand();
    put(lo, foreC, o.sleeve === "wide" ? any(bar(e, drop, armR * 1.1, armR * wideR), bar(e, wrist, armR)) : bar(e, wrist, armR, armR * 0.85), { dim, deco: o.sleeve === "wide" ? "trim" : deco });
    put(up, upC, bar(s, mix(s, e, 0.82), armR * 1.14, armR * 1.02), { ...soft, deco });
    if (o.rings) put(lo, trimC, bar(mix(e, h, 0.5), mix(e, h, 0.5 + 0.9 * armR / Math.hypot(h.x - e.x, h.y - e.y)), armR * 1.05), soft);
    if (o.rings && yes(0.5)) put(up, trimC, bar(mix(s, e, 0.45), mix(s, e, 0.6), armR * 1.12), soft);
    if (mine && side === "back") thing(side);
    if (mine && side === "front") { thing(side); if (o.sleeve !== "wide") put(lo, foreC, bar(mix(e, h, 0.4), wrist, armR * 0.9, armR * 0.85), { dim, soft: true }); }
    if (o.blades?.[side]) { blade(side, dim); if (o.sleeve !== "wide") put(lo, foreC, bar(mix(e, h, 0.4), wrist, armR * 0.95, armR * 0.85), { dim, soft: true }); }
    if (o.sleeve !== "wide" || mine || o.blades?.[side]) hand();
    if (o.pauldron) { const k = side === "front" ? 1 : 0.85; put(up, yes(0.6) ? metal : yes(0.5) ? gold : cloth(), oval({ x: s.x - armR * 0.1, y: s.y }, armR * U(1.4, 2.1) * k, armR * U(1.2, 1.8) * k), { dim, deco: pick("plates", "trim") }); if (yes(0.35)) put(up, trimC, oval(s, armR * 0.7), { line: false, dim }); }
    else if (o.sleeve === "short") put(up, sleeveC, bar(s, mix(s, e, 0.5), armR * U(1.2, 1.6)), { ...soft, deco: "trim" });
  };
  if (o.farArm || reach) arm(sb, eb, hb, "back", dimFar);
  const shortC = cloth();
  // loose trousers: how wide they are at the hip, the knee and the end, where they end, how far down the legs are one piece
  const loose1 = o.baggy && { hip: legR * U(1.25, 1.75), knee: legR * { slack: U(1.35, 2), straight: U(1.15, 1.5), wide: U(1.4, 1.9), harem: U(1.5, 2.1), shorts: U(1.4, 1.9), ...(o.hero ? { breeches: U(1.6, 2.3), hakama: U(1.6, 2.4) } : {}) }[o.baggy], end: legR * { slack: U(0.9, 1.5), straight: U(1, 1.4), wide: U(1.7, 2.6), harem: U(0.8, 1.1), shorts: U(1.4, 2), ...(o.hero ? { breeches: U(1.2, 1.9), hakama: U(1.8, 3) } : {}) }[o.baggy], to: { slack: U(0.45, 0.85), straight: U(0.7, 0.95), wide: U(0.6, 0.92), harem: U(0.55, 0.85), shorts: U(-0.25, 0.1), ...(o.hero ? { breeches: U(-0.05, 0.3), hakama: U(0.6, 0.92) } : {}) }[o.baggy], crotch: hipY + (kneeY - hipY) * (o.baggy === "harem" ? U(0.4, 0.8) : U(0.05, 0.4)), cuff: yes(0.4), strap: pick(0, 1) };
  const trouserLeg = (h, k, a, side, dim) => {
    const up = `leg_${side}_upper`, lo = `leg_${side}_lower`, t = loose1, toe = bar({ x: a.x - legR * 0.4, y: a.y }, { x: a.x + Math.max(1.5, legR * U(1.1, 1.9)), y: a.y + sole * 0.15 }, sole, sole * 0.9), low = rows(0, a.y + sole * 0.8 + 0.01), end = t.to > 0 ? mix(k, a, t.to) : mix(k, h, -t.to), boot = o.boots === "foot" ? skin : bootC;
    const shin = o.baggy === "shorts" ? (o.boots === "high" ? boot : skin) : o.boots === "foot" ? skin : boot;
    put(lo, shin, bar(k, a, legR * 0.85, legR * 0.72), { dim }); put(lo, boot, both(any(toe, bar(mix(k, a, 0.75), a, legR * 0.8)), low), { dim, soft: true });
    // the leg of the trousers is one piece of cloth with folds, cut at the knee only for the truth
    const whole = t.to > 0 ? any(limb(h, k, t.hip, t.knee), both(limb(k, end, t.knee, t.end), (x, y) => y < end.y + 0.5 * t.end)) : both(limb(h, k, t.hip, t.knee), (x, y) => y < end.y + 0.3 * t.end);
    put(up, trousers, whole, { dim, deco: pick("folds", "plates", null) });
    for (let i = 0; i < n; i++) if (main[i] === L[up] && ((i / W) | 0) + 0.5 > k.y) { main[i] = L[lo]; ok[i] = 1 << L[lo]; }
    if (t.cuff) put(t.to > 0.1 ? lo : up, pick(bootC, trimC, trousers), bar(mix(h, end, 0.97), end, (t.to > 0 ? t.end : t.knee) * 1.05), { dim, soft: true });
    if (o.strap && (side === "front") === !t.strap) { const q = U(0.35, 0.7), z = t.hip * 1.06; put(up, pick(white, leather, cloth()), limb(mix(h, k, q), mix(h, k, q + 0.2), z), { dim }); if (yes(0.5)) put(up, pick(leather, bootC), oval({ x: h.x + (k.x - h.x) * q - z * U(0.5, 1), y: h.y + (k.y - h.y) * (q + 0.1) }, z * 0.6, z * 0.8), { dim }); }
  };
  const leg = (h, k, a, side, dim) => {
    if (o.baggy) return trouserLeg(h, k, a, side, dim);
    const up = `leg_${side}_upper`, lo = `leg_${side}_lower`, deco = o.armour ? "plates" : "folds", toe = bar({ x: a.x - legR * 0.4, y: a.y }, { x: a.x + Math.max(1.5, legR * U(1.1, 1.9)), y: a.y + sole * 0.15 }, sole, sole * 0.9), low = rows(0, a.y + sole * 0.8 + 0.01), baggy = o.kind !== "bones" && o.legs === "trousers" ? U(0.95, 1.25) : 1;
    put(lo, o.boots === "high" ? bootC : trousers, o.kind === "bones" ? any(bar(k, a, legR), oval(k, legR * 1.4)) : bar(k, a, legR * 0.95, legR * 0.72), { dim, deco });
    put(up, trousers, bar(h, mix(h, k, 0.92), legR * 1.12 * baggy, legR * 0.95 * baggy), { dim, soft: true, deco });
    if (o.shorts) put(up, shortC, bar(h, mix(h, k, 0.5), legR * 1.25, legR * 1.2), { dim, deco });
    if (o.knees) put(lo, pick(metal, trimC), oval({ x: k.x + legR * 0.2, y: k.y }, legR * U(0.8, 1.2), legR * U(0.8, 1.2)), { dim, also: [up] });
    if (o.boots === "boot") put(lo, bootC, bar(mix(k, a, U(0.35, 0.75)), a, legR * 0.98, legR * 0.8), { dim, deco: "trim" });
    if (o.boots === "high" && yes(0.4)) put(lo, pick(bootC, metal, trimC), oval(k, legR * 1.15, legR * 1.1), { dim, also: [up] });
    put(lo, bootC, both(any(toe, bar(mix(k, a, 0.8), a, legR * 0.75)), low), { dim, soft: true });
  };
  leg(hipB, knB, anB, "back", dimFar); leg(hipF, knF, anF, "front", 1);
  if (o.baggy) {   // the hips: the same cloth, no line towards the legs; the line between the legs ends at the crotch
    const t = loose1, c = t.crotch, f = limb(hipF, hipB, t.hip * 1.02), tw = cx - sw * 0.85 * wide, te = cx + sw * 0.85 * wide, mid = (hipF.x + hipB.x) / 2 + U(0, 0.6) * hx;
    put("torso", trousers, both(any(f, poly([tw, waistY - 1], [te, waistY - 1], [Math.max(te, hipB.x + t.hip), hipY], [hipB.x + t.hip, c], [hipF.x - t.hip, c], [Math.min(tw, hipF.x - t.hip), hipY])), (x, y) => y < c - Math.abs(x - mid) * 0.15), { line: false });
    if (yes(0.5)) put("torso", trousers, both(cols(mid - 0.5, mid + 0.7), rows(waistY, c)), { line: false, dim: 0.7 });
  }
  // ── body ──
  const hemY = { none: 0, tunic: hipY + (kneeY - hipY) * U(0.15, 0.8), skirt: hipY + (kneeY - hipY) * U(0.4, 1.15), tabard: neckY + (kneeY - neckY) * U(0.92, 1.08), gown: ground - Math.max(1.5, B * U(0.03, 0.08)) }[o.lower], belly = o.build === "stout" ? U(0, 0.07) * B : 0;
  const wl = cx - sw * U(0.75, 1) * wide, wr = cx + sw * U(0.75, 1) * wide + belly, flare = { tunic: U(0, 0.06), skirt: U(0.02, 0.14), gown: U(0.06, 0.24) }[o.lower] * B, tail = o.lower === "tunic" || o.kind === "bones" ? ["torso"] : [], point = yes(0.4), ragged = yes(0.25) ? U(0.02, 0.07) * B : 0, jag = U(0, 9);
  const torn = f => (ragged ? (x, y) => f(x, y) && y < hemY - ragged * (0.5 + 0.5 * Math.sin(x * 1.9 + jag)) : f);
  if (o.lower === "tabard") put("skirt", lowerC, torn((() => { const a = cx + swf * U(-0.5, 0.35), b = Math.max(a + 0.09 * B, wr + swf * U(-0.5, 0.05)), k = U(-0.03, 0.04) * B; return poly([a, waistY - 1], [b, waistY - 1], [b + k, hemY], [(a + b) / 2 + k, hemY + (point ? 0.05 * B : 0)], [a + k * U(0.5, 1.5), hemY]); })()), { deco: pick("trim", "folds") });
  else if (o.lower !== "none") put("skirt", lowerC, torn(poly([wl, waistY - 1], [wr, waistY - 1], [Math.max(wr, hipB.x + legR) + flare, hemY], [Math.min(wl, hipF.x - legR) - flare * U(0.6, 1.4), hemY])), { also: tail, deco: pick("trim", "folds", "folds") });
  if (o.coat) {   // an open coat or a skirt with side pieces: it all hangs from the waist
    const c = cloth(), e = trimC, hem = hipY + (ground - hipY) * U(0.3, 0.85), open = U(-0.1, 0.6) * swf, t = Math.max(1, 0.02 * H), side = (k, d) => { const a = k < 0 ? wl : wr, b = cx + k * Math.max(0.1 * swf, open), q = a + k * B * U(0.04, 0.3), z = b + k * B * U(0, 0.22), y = hem + U(-0.12, 0.08) * B, f = poly([a, waistY - 1], [b, waistY - 1], [z, y], [q, y - U(-0.02, 0.08) * B], [(a + q) / 2 + k * B * U(0, 0.05), (waistY + y) / 2]); put("skirt", c, f, { dim: d, deco: "folds" }); if (yes(0.7)) put("skirt", e, both(f, limb({ x: b, y: waistY }, { x: z, y }, t)), { dim: d, line: false }); if (yes(0.4)) put("skirt", e, both(f, rows(y - 2.2 * t, ground)), { dim: d, line: false }); };
    side(1, dimFar); side(-1, 1);
    if (yes(0.3)) put("skirt", white, any(...[0, 1, 2].map(k => oval({ x: wl - B * (0.04 + 0.05 * k), y: hem - B * (0.16 - 0.07 * k) }, 0.07 * B, 0.06 * B))), { deco: "folds" });
    if (yes(0.35)) for (const [x, d] of [[wr, dimFar], [wl, 1]]) put("skirt", metal, oval({ x, y: hipY + 0.04 * B }, B * U(0.06, 0.11), B * U(0.07, 0.13)), { dim: d, deco: "plates" });
  }
  if (o.tassets) for (const [q, up, d] of [[hipB, "leg_back_upper", dimFar], [hipF, "leg_front_upper", 1]]) put("skirt", yes(0.7) ? metal : leather, any(oval({ x: q.x, y: hipY + 0.02 * B }, legR * 1.25, 0.09 * B)), { dim: d, also: ["torso", up], deco: "plates" });
  const low = o.baggy ? waistY + U(0, 0.03) * B : o.lower === "none" ? hipY + 0.035 * B : waistY, chest = sw * U(1, 1.12) * wide, trunk = poly([neck.x - swf * 0.7, neckY - 1], [neck.x + swf * 0.7, neckY - 1], [neck.x + chest, neckY + 0.1 * B], [(neck.x + cx) / 2 + chest, neckY + 0.2 * B], [wr, low - 0.05 * B], [wr, low], [wl, low], [neck.x - chest, neckY + 0.1 * B]);
  if (o.kind === "bones") {
    put("torso", skin, limb({ x: neck.x - 0.2 * sw, y: neckY }, { x: cx, y: hipY }, Math.max(0.8, armR)), {}); for (let k = 0; k < 3; k++) put("torso", skin, limb({ x: neck.x - sw * 0.8, y: neckY + B * (0.1 + k * 0.07) }, { x: neck.x + sw * 0.8, y: neckY + B * (0.12 + k * 0.07) }, Math.max(0.6, armR * 0.6)), {});
    if (yes(0.7)) put("torso", top, both(trunk, (x, y) => y < neckY + B * (0.12 + 0.08 * Math.sin(x * 1.7 + jag)) + (x - neck.x) * 0.4), {});
  } else put("torso", top, trunk, { soft: o.lower === "tunic" && !o.belt, deco: o.armour ? "plates" : pick("folds", "plates", null) });
  if (yes(0.3) && o.kind !== "bones") put("torso", pick(cloth(), trimC, white), both(trunk, cols(neck.x - swf * U(-0.2, 0.3), neck.x + swf * U(0.5, 0.9)), rows(neckY, yes(0.5) ? low : neckY + 0.18 * B)), { soft: true, deco: "plates" });
  if (o.belt) { const bt = Math.max(0.8, 0.028 * B); put("torso", pick(leather, leather, gold, cloth()), both(rows(waistY - bt, waistY + bt), cols(wl, wr)), { also: ["skirt"], soft: true }); if (yes(0.5)) put("torso", gold, oval({ x: cx + swf * 0.4, y: waistY }, bt * 1.2), { also: ["skirt"], soft: true }); if (yes(0.25)) put(o.lower === "none" ? "torso" : "skirt", leather, oval({ x: cx + U(-0.5, 0.7) * swf, y: waistY + 0.05 * B }, 0.035 * B, 0.045 * B), { also: ["torso", "skirt", "leg_front_upper", "leg_back_upper"] }); }
  if (o.shawl) put("torso", pick(cloth(), leather, top), both(poly([neck.x - swf * 0.5, neckY - 1], [neck.x + swf * 0.6, neckY - 1], [neck.x + swf * 1.15, neckY + 0.13 * B], [neck.x, neckY + U(0.1, 0.2) * B], [sf.x - armR * 1.5, neckY + U(0.12, 0.22) * B])), { also: ["arm_front_upper", "arm_back_upper"], deco: "trim" });
  if (o.hero) {
    if (o.sash) { const a = { x: cx + swf * U(-0.6, 0.9), y: waistY }; put("torso", trimC, both(rows(waistY - 0.04 * B, waistY + 0.04 * B), cols(wl, wr)), { also: ["skirt"], deco: "folds" }); put("skirt", trimC, limb(a, { x: a.x + B * U(-0.05, 0.1), y: waistY + B * U(0.16, 0.4) }, B * U(0.025, 0.045), B * U(0.03, 0.06)), { also: ["torso", "leg_front_upper", "leg_back_upper"], deco: "folds" }); }
    for (let k = 0; k < o.sheaths; k++) { const p = { x: cx + swf * U(-0.3, 0.6), y: waistY + B * (U(-0.05, 0.03) + 0.045 * k) }, a = -U(48, 82), t = Math.max(0.8, H * U(0.009, 0.018)), c = pick(ink.map(v => v + 25), cloth(), leather); put("torso", c, limb(p, go(p, B * U(0.3, 0.6), a), t, t * 0.8), { also: ["skirt", "cape"] }); put("torso", pick(cloth(), white, leather), limb(p, go(p, -B * U(0.08, 0.18), a), t * 0.9), { also: ["skirt"], deco: "plates" }); put("torso", gold, limb(go(p, t * 1.8, a + 90), go(p, t * 1.8, a - 90), Math.max(0.6, t * 0.5)), { also: ["skirt"], line: yes(0.5) }); }
    if (o.scarf) put("torso", trimC, limb({ x: neck.x - sw * 0.55, y: neckY + 0.02 * B }, { x: neck.x + swf * 0.6, y: neckY + 0.04 * B }, B * U(0.04, 0.075)), { also: ["head", "cape"], deco: "folds" });
    // the far side of the cape over the far shoulder
    if (wrap && o.wrap.far) { const x = eb.x + armR * U(0.5, 1.8), y = o.wrap.long === "short" ? sb.y + armR * U(1, 2) : Math.min(wrap.hem, eb.y + armR * U(-1, 2)), f = poly([neck.x + swf * U(0.35, 0.8), neckY - 1], [sb.x + armR * 0.4, neckY + 0.03 * B], [sb.x + armR * 1.3, sb.y + armR * 0.3], [x, y], [x - armR * U(0.5, 1.5), y], [sb.x - armR * U(-0.2, 0.9), sb.y + armR]); put("cape", capeC, f, { dim: dimFar }); if (o.wrap.trim) put("cape", trimC, both(f, limb({ x: neck.x + swf * 0.6, y: neckY }, { x: x - armR, y }, wrap.edge * 1.2)), { line: false }); if (o.wrap.collar) put("cape", yes(0.5) ? trimC : capeC, poly([neck.x + swf * 0.3, neckY + 0.07 * B], [neck.x + swf * 0.45, neckY - 0.05 * B], [neck.x + swf * 1, neckY - 0.06 * B], [neck.x + swf * 0.95, neckY + 0.05 * B])); }
  }
  // ── head ──
  const fc = { x: headC.x + headR.x * U(0.28, 0.42), y: headC.y + headR.y * U(0.2, 0.35) }, fr = { x: headR.x * U(0.48, 0.62), y: headR.y * U(0.5, 0.68) }, spikes = k => Array.from({ length: k }, () => { const t = U(Math.PI * 0.75, Math.PI * 1.85), q = { x: headC.x + headR.x * 0.7 * Math.cos(t), y: headC.y + headR.y * 0.7 * Math.sin(t) }; return limb(q, { x: q.x + headR.x * 0.5 * Math.cos(t + U(-0.6, 0.3)), y: Math.max(1, q.y + headR.y * 0.5 * Math.sin(t)) }, headR.x * 0.25, 0.4); });
  const eye = (c = ink, big = 1) => { for (let k = 0; k < Math.max(1, Math.round(H / 38 * big)); k++) { const x = Math.floor(fc.x + fr.x * 0.3), y = Math.floor(fc.y - fr.y * 0.1 + k), i = y * W + x; if (main[i] === L.head) { rgba.set([...c, 255], i * 4); if (yes(0.5) && main[i - 1] === L.head) rgba.set([245, 245, 248, 255], (i - 1) * 4); } } };
  if (o.kind === "bones" && o.hat !== "hood") {
    put("head", skin, oval({ x: headC.x - headR.x * 0.05, y: headC.y - headR.y * 0.15 }, headR.x, headR.y * 0.85)); put("head", skin, both(poly([fc.x - fr.x * 0.6, fc.y], [headC.x + headR.x, fc.y], [headC.x + headR.x * 0.9, neckY - 1], [fc.x - fr.x * 0.2, neckY - 1])), { soft: true }); put("head", ink, oval({ x: fc.x + fr.x * 0.2, y: fc.y - fr.y * 0.2 }, Math.max(0.8, fr.x * 0.35)), { line: false }); put("head", ink, both(rows(neckY - 0.12 * headH, neckY - 0.12 * headH + 1), cols(fc.x - fr.x * 0.2, headC.x + headR.x)), { line: false });
  } else {
    const base = oval(headC, headR.x, headR.y);
    if (covered) put("head", hatC, o.hat === "hood" ? any(base, poly([headC.x - headR.x * 0.95, headC.y], [headC.x + headR.x * 0.5, headC.y], [neck.x + swf * 0.5, neckY + 0.03 * B], [neck.x - swf * U(0.4, 1), neckY + 0.03 * B])) : base, { deco: o.hat === "hood" ? "folds" : "plates" });
    else if (o.hair === "bald") put("head", skin, oval(headC, headR.x * 0.92, headR.y));
    else put("head", hairC, o.hair === "spiky" ? any(base, ...spikes(Math.floor(U(3, 8)))) : base, { deco: "folds" });
    if (o.hair === "bun" && !o.hat) put("head", hairC, oval({ x: headC.x - headR.x * U(0.4, 0.9), y: Math.max(headR.x * 0.35 + 1, headC.y - headR.y * U(0.6, 0.95)) }, headR.x * 0.35), { soft: true });
    if (o.hat !== "helmet") {
      put("head", o.hat === "hood" && yes(0.3) ? ink : skin, both(oval(fc, fr.x, fr.y), (x, y) => y < neckY), { soft: true });
      if (o.hair !== "bald" && !covered) { put("head", hairC, both(oval({ x: headC.x, y: headC.y - headR.y * 0.45 }, headR.x * 1.02, headR.y * U(0.5, 0.65)), any(...Array.from({ length: 4 }, (_, k) => limb({ x: headC.x - headR.x + k * headR.x * 0.6, y: headC.y - headR.y }, { x: headC.x - headR.x * 0.8 + k * headR.x * 0.55, y: headC.y - headR.y * U(-0.1, 0.35) }, headR.x * 0.35, 0.5)))), { soft: true, deco: "folds" }); if (yes(0.3)) put("head", hairC, limb({ x: fc.x - fr.x, y: headC.y - headR.y * 0.3 }, { x: fc.x - fr.x * 0.9, y: neckY - 1 + U(-0.1, 0.1) * B }, headR.x * 0.2, headR.x * 0.1), { soft: true }); }
      eye();
      if (o.eyes) for (const [k, z] of [[-0.12, 1], [0.72, 0.5]]) { const c = { x: fc.x + fr.x * k, y: fc.y - fr.y * 0.05 }, q = { x: fr.x * 0.24 * z, y: fr.y * U(0.2, 0.34) }, on = oval(fc, fr.x * 0.98, fr.y * 0.98); put("head", white, both(on, oval(c, q.x, q.y)), { line: false }); put("head", yes(0.4) ? ink : hsv(U(0, 360), 0.7, U(0.3, 0.7)), both(on, oval({ x: c.x + q.x * 0.35, y: c.y }, Math.max(0.6, q.x * 0.6), q.y * 0.9)), { line: false }); put("head", ink, both(on, limb({ x: c.x - q.x * 1.1, y: c.y - q.y * 1.3 }, { x: c.x + q.x * 1.1, y: c.y - q.y * 1.1 }, Math.max(0.5, 0.007 * H))), { line: false }); }
    } else { put("head", ink, both(rows(fc.y - 1, fc.y + Math.max(0.5, H / 70)), cols(headC.x + headR.x * U(-0.1, 0.3), headC.x + headR.x * 0.97)), { line: false }); if (yes(0.5)) for (let k = 0; k < 3; k++) put("head", ink, both(rows(fc.y + 1, neckY - 2), cols(headC.x + headR.x * (0.2 + k * 0.28), headC.x + headR.x * (0.2 + k * 0.28) + 1)), { line: false }); }
    if (o.beard && o.hat !== "helmet") put("head", pick(hsv(30, 0.08, 0.88), hairC), limb({ x: fc.x, y: fc.y + fr.y * 0.6 }, { x: fc.x + U(-0.2, 0.2) * fr.x, y: neckY + B * U(0.02, 0.22) }, headR.x * U(0.3, 0.45), headR.x * 0.15), { soft: true, deco: "folds" });
  }
  if (o.hat === "open helmet") put("head", hatC, both(oval(headC, headR.x * 1.05, headR.y * 1.02), (x, y) => y < headC.y - headR.y * 0.05 || x < headC.x - headR.x * U(-0.15, 0.2)), { deco: "plates" });
  if (/helmet/.test(o.hat) && o.plume) put("head", cloth(), yes(0.5) ? both(oval({ x: headC.x - headR.x * 0.2, y: headC.y + headR.y * 0.1 }, headR.x * 1.4, headR.y * 1.2), not(oval(headC, headR.x * 1.02, headR.y * 0.98)), (x, y) => y < headC.y + headR.y * 0.4 && x < headC.x + headR.x * 0.5 && y > 1) : limb({ x: headC.x - headR.x * U(0, 0.5), y: headC.y - headR.y * 0.8 }, { x: headC.x - headR.x * U(0.3, 1.5), y: Math.max(2.5, hatH * 0.3) + headR.y * U(0, 0.5) }, headR.x * U(0.12, 0.35), headR.x * U(0.2, 0.45)), { deco: "folds" });
  const brim = k => limb({ x: headC.x - headR.x * k, y: headC.y - headR.y * U(0.05, 0.3) }, { x: headC.x + headR.x * k, y: headC.y - headR.y * U(0.2, 0.45) }, Math.max(1, 0.016 * H));
  if (o.hat === "pointed") { const tip = headC.x - headR.x * U(-0.1, 1.2); put("head", hatC, poly([headC.x - headR.x * 0.95, headC.y - headR.y * 0.3], [(headC.x + tip) / 2 - headR.x * 0.4, hatH * 0.6 + 1], [tip, 1], [(headC.x + tip) / 2 + headR.x * 0.5, hatH * 0.6], [headC.x + headR.x * 0.95, headC.y - headR.y * 0.3]), { deco: "folds" }); if (yes(0.6)) put("head", trimC, both(rows(headC.y - headR.y * 0.62, headC.y - headR.y * 0.42), cols(headC.x - headR.x * 0.8, headC.x + headR.x * 0.8)), { soft: true }); put("head", hatC, brim(U(1.2, 1.7))); if (o.hero) { const a = U(-0.4, 0.05), f = both(oval({ x: headC.x, y: headC.y - headR.y * U(0.4, 0.6) }, headR.x * U(1.4, 2.1), headR.y * U(0.2, 0.42), a), (x, y) => y > 1); put("head", hatC, f, { deco: "folds" }); if (yes(0.5)) put("head", trimC, both(f, brim(2)), { line: false }); } }
  if (o.hat === "wide") { put("head", hatC, both(oval(headC, headR.x * 0.95, headR.y * 1.02), (x, y) => y < headC.y - headR.y * 0.25), { deco: "folds" }); put("head", hatC, brim(U(1.15, 1.6))); }
  if (o.hat === "cap") put("head", hatC, both(oval(headC, headR.x * 1.05, headR.y * 1.04), (x, y) => y < headC.y - headR.y * 0.2 + (x < headC.x ? headR.y * 0.2 : 0)), { deco: "trim" });
  if (o.hat === "crown") put("head", gold, both(rows(1, headC.y - headR.y * 0.6), cols(headC.x - headR.x * 0.75, headC.x + headR.x * 0.75), (x, y) => y > headC.y - headR.y * 0.8 - Math.max(1, hatH) * Math.abs(Math.sin(x * 1.1))));
  if (o.ears) { const c = o.ears === "horns" ? white : o.ears === "wing" ? pick(gold, white) : yes(0.5) ? hairC : skin, at = k => ({ x: headC.x + headR.x * k, y: Math.max(2, headC.y - headR.y * 0.75) }), up = H * U(0.04, 0.09);
    if (o.ears === "elf") put("head", skin, limb({ x: headC.x - headR.x * 0.1, y: headC.y + headR.y * 0.1 }, { x: headC.x - headR.x * U(0.6, 1.1), y: headC.y - headR.y * U(0, 0.35) }, headR.x * 0.16, 0.4));
    else if (o.ears === "wing") put("head", c, limb({ x: headC.x - headR.x * 0.1, y: headC.y - headR.y * 0.1 }, { x: headC.x - headR.x * U(0.8, 1.5), y: Math.max(2, headC.y - headR.y * U(0.5, 1.3)) }, headR.x * 0.22, headR.x * U(0.08, 0.4)), { deco: "folds" });
    else for (const k of [-0.45, 0.4]) { const q = at(k); put("head", c, limb({ x: q.x, y: q.y + 1 }, { x: q.x + (o.ears === "horns" ? U(-0.5, 0.5) * up : 0), y: Math.max(1.2, q.y - up) }, headR.x * 0.18, 0.5)); } }
  // ── the shield, then the near arm in front of all ──
  if (o.shield) {
    const rx = B * U(0.12, 0.24), ry = rx * U(1, 1.8), c = { x: hb.x + rx * U(-0.25, 0.45), y: Math.min(hb.y, ground - ry * 1.25) }, t = U(-0.15, 0.15), shape = pick("kite", "round", "box"), m = Math.max(1, 0.025 * B), sh = (k, q = 0) => (shape === "round" ? oval(c, rx - q, ry - q, t) : shape === "box" ? poly([c.x - rx + q, c.y - ry + q], [c.x + rx - q, c.y - ry + q + t * 4], [c.x + rx - q, c.y + ry - q + t * 4], [c.x - rx + q, c.y + ry - q]) : poly([c.x - rx + q, c.y - ry * 0.85 + q], [c.x, c.y - ry + q], [c.x + rx - q, c.y - ry * 0.85 + q], [c.x + rx - q, c.y + ry * 0.2], [c.x, c.y + ry * 1.1 - 1.5 * q], [c.x - rx + q, c.y + ry * 0.2]));
    put("held", pick(metal, metal, leather, gold), sh(1)); put("held", yes(0.2) ? metal : cloth(), sh(1, m), { line: yes(0.4) }); if (yes(0.5)) put("held", trimC, oval(c, rx * 0.25), { line: yes(0.3) }); if (yes(0.4)) put("held", trimC, both(sh(1, m), any(cols(c.x - 0.7, c.x + 0.7), rows(c.y - ry * 0.2, c.y - ry * 0.2 + 1.4))), { line: false });
  }
  arm(sf, ef, hf, "front", 1);
  if (wrap) {
    const c = o.wrap, long = c.long !== "short", hem = long ? Math.max(wrap.hem, ef.y + armR) : Math.max(wrap.hem, sf.y + armR * 1.2), k = c.over ? 1 : -1, e = { x: ef.x + armR * (k > 0 ? U(0.7, 1.6) : U(-1.6, -0.2)), y: Math.min(ef.y + armR * U(-1.5, 1), hem - 1) }, i = { x: (long ? (k > 0 ? hf.x - armR * U(0, 2.5) : ef.x - armR * U(0.8, 3)) : ef.x + armR * U(-1.5, 0.8)), y: hem + U(-0.06, 0.03) * B }, tip = { x: Math.min(sf.x, i.x) - armR * 1.3 - B * (long ? U(0.04, 0.42) : U(0.02, 0.15)), y: hem + U(-0.1, 0.02) * B }, a = { x: neck.x - swf * U(-0.35, 0.5), y: neckY - U(0, 0.02) * B }, u = { x: sf.x + armR * (k > 0 ? U(0.9, 1.9) : U(0.2, 1.2)), y: sf.y + armR * U(0.5, 1.8) };
    const f0 = poly([a.x, a.y], [u.x, u.y], ...(e.y > u.y + 1 ? [[e.x, e.y]] : []), [i.x, i.y], [tip.x, tip.y], [(tip.x + sf.x) / 2 - armR * U(0.6, 1.6), (tip.y + sf.y) / 2 - U(0, 0.05) * B], [sf.x - armR * U(1.1, 1.8), sf.y - armR * 0.2], [sf.x - armR * 0.3, neckY + 0.01 * B]), f = hemmed(f0, hem), low = f1 => (x, y) => f1(x, y) && y < ground - 1;
    put("mantle", capeC, low(f), { deco: pick("folds", "folds", null) }); flames("mantle", low(f), hem, (hem - neckY) * U(0.6, 1));
    if (c.trim) put("mantle", trimC, both(low(f), any(limb(a, u, wrap.edge), limb(u, e, wrap.edge), limb(e, i, wrap.edge), ...(yes(0.4) ? [limb(i, tip, wrap.edge * 1.3)] : []))), { line: false });
    if (c.collar) put("mantle", yes(0.5) ? trimC : capeC, poly([a.x + swf * 0.1, neckY + 0.08 * B], [a.x + swf * 0.1, neckY - 0.04 * B], [neck.x - swf * 1.15, neckY - 0.06 * B], [neck.x - swf * 1.1, neckY + 0.05 * B]), { deco: "trim" });
    // the forearm comes out from under it
    if (long && c.over && c.hand) { const z = mix(ef, hf, U(0.45, 0.8)); if (o.blades.front) blade("front", 1); put("arm_front_lower", foreC, limb(z, mix(ef, hf, 0.9), armR, armR * 0.95), { soft: true }); put("arm_front_lower", gloveC, oval(mix(ef, hf, 1.05), Math.max(1.05, armR * 1.1) * o.fist, Math.max(1.05, armR * 1.15) * o.fist), {}); }
  }
  if (o.hero && !covered && o.hair !== "bald") {
    if (o.mane) { const l = Array.from({ length: 4 + Math.floor(U(0, 6)) }, () => { const t = U(-0.35, 0.75), p = { x: headC.x - headR.x * U(0.45, 0.85), y: headC.y + headR.y * t }; return limb(p, { x: p.x - headR.x * U(0.05, 0.7), y: Math.min(neckY + B * U(-0.02, 0.24), p.y + headR.y * U(0.4, 1.3)) }, headR.x * U(0.18, 0.32), headR.x * U(0.02, 0.12)); }); put("head", hairC, any(...l), { deco: "folds", hair: 1 }); if (yes(0.4)) put("head", cloth(), both(any(...l), (x, y) => y > neckY - headR.y * 0.3 + 2 * Math.sin(x)), { line: false, hair: 1 }); }
    const lock = (x, d) => { const p = { x, y: headC.y + headR.y * U(-0.25, 0.2) }, z = { x: x + d * headR.x, y: neckY + B * U(-0.05, 0.24) }; return put("head", hairC, any(limb(p, z, headR.x * U(0.1, 0.24), headR.x * U(0.03, 0.14)), ...(yes(0.4) ? [limb(mix(p, z, 0.4), { x: z.x + headR.x * U(-0.25, 0.25), y: z.y - B * U(0, 0.08) }, headR.x * 0.1, 0.4)] : [])), { deco: "folds", soft: yes(0.5), hair: 1 }); };
    if (o.strands?.near) lock(fc.x - fr.x * U(0.85, 1.15), U(-0.15, 0.1));
    if (o.strands?.far) lock(Math.min(headC.x + headR.x * U(0.8, 1), fc.x + fr.x * U(0.9, 1.15)), U(-0.12, 0.25));
  }
  // ── near the joints either half of a limb is right ──
  const D = 0.035 * H, seam = (p, a, b) => { for (let i = 0; i < n; i++) if (ok[i] & ((1 << L[a]) | (1 << L[b])) && Math.abs(((i / W) | 0) + 0.5 - p.y) <= D + 1) ok[i] |= (1 << L[a]) | (1 << L[b]); };
  for (const [p, s, q] of [[ef, "front", "arm"], [eb, "back", "arm"], [knF, "front", "leg"], [knB, "back", "leg"]]) seam(p, `${q}_${s}_upper`, `${q}_${s}_lower`);
  seam({ y: waistY }, "torso", "skirt");
  if (o.lower === "none") for (const s of ["front", "back"]) seam({ y: hipY + 0.02 * B }, "torso", `leg_${s}_upper`);
  // (hips and thighs of one cloth: anywhere between the hip and the crotch)
  if (o.baggy) for (let i = 0; i < n; i++) if (main[i] === L.torso || main[i] === L.leg_front_upper || main[i] === L.leg_back_upper) { const y = ((i / W) | 0) + 0.5, t = 1 << L.torso; if (y > waistY && y < loose1.crotch + D) ok[i] |= t | (main[i] === L.torso ? (1 << L.leg_front_upper) | (1 << L.leg_back_upper) : 0); }
  if (o.lower === "gown") for (const s of ["front", "back"]) for (let i = 0; i < n; i++) if (main[i] === L[`leg_${s}_upper`]) ok[i] |= 1 << L.skirt;
  // ── crop ──
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let i = 0; i < n; i++) if (main[i]) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, g = { f: { rgba: new Uint8ClampedArray(w * h * 4), w, h }, main: new Uint8Array(w * h), ok: new Uint32Array(w * h), dark: new Uint8Array(w * h), loose: new Uint8Array(w * h) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y + y0) * W + x + x0, i = y * w + x; if (!main[s]) continue; g.f.rgba.set(rgba.subarray(s * 4, s * 4 + 4), i * 4); g.main[i] = main[s]; g.ok[i] = ok[s]; g.dark[i] = dark[s]; g.loose[i] = loose[s]; }
  const own = g.ok.slice();   // an outline may go to whatever it touches
  for (let i = 0; i < w * h; i++) if (g.dark[i]) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i % w + a, y = ((i / w) | 0) + b; if (x >= 0 && y >= 0 && x < w && y < h) g.ok[i] |= own[y * w + x]; }
  const J = { neck, waist: { x: cx, y: waistY }, shoulder_front: sf, elbow_front: ef, hand_front: hf, ...(o.farArm || reach ? { shoulder_back: sb, elbow_back: eb, hand_back: hb } : {}), ...(o.lower === "gown" ? {} : { hip_front: hipF, knee_front: knF, hip_back: hipB, knee_back: knB }) };
  const bones = { neck, waist: { x: cx, y: waistY }, shoulder_front: sf, elbow_front: ef, hand_front: hf, shoulder_back: sb, elbow_back: eb, hand_back: hb, hip_front: hipF, knee_front: knF, hip_back: hipB, knee_back: knB };   // hidden ones too
  const crop = q => Object.fromEntries(Object.entries(q).map(([k, p]) => [k, { x: p.x - x0, y: p.y - y0 }]));
  return { ...g, J: crop(J), bones: crop(bones), what: o, seed };
}

export function castScore(g, lab) {
  // (these people are drawn without an ankle: a foot counts as the lower leg)
  lab = lab.map(v => (v && v === L.foot_front ? L.leg_front_lower : v && v === L.foot_back ? L.leg_back_lower : v));
  // (one thing in a hand is `held`, whichever hand it is in)
  if (!g.main.includes(L.held)) lab = lab.map(v => (v && v === L.held && g.main.includes(L.held_front) ? L.held_front : v));
  const bad = new Map();
  let all = 0, good = 0;
  for (let i = 0; i < lab.length; i++) { if (!g.main[i]) continue; all++; if ((g.ok[i] >>> lab[i]) & 1 || (lab[i] === L.cape && g.main[i] === L.head && (g.loose[i] || (g.what.hair === "long" && ((i / g.f.w) | 0) > g.bones.neck.y - 0.1 * g.f.h)))) good++; else { const k = `${SLICE_PARTS[g.main[i] - 1].id} → ${SLICE_PARTS[lab[i] - 1]?.id}`; bad.set(k, (bad.get(k) || 0) + 1); } }
  const top = [...bad].sort((a, b) => b[1] - a[1])[0];
  return { all: good / all, worst: top ? top[1] / all : 0, at: top ? top[0] : "", bad };
}
