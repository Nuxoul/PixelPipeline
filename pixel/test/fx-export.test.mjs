// node pixel/test/fx-export.test.mjs — effects on keyframes in the exports (shared/fx-export.js in sprite-export.js and atlas.js). No server, made-up pictures.
// (What Godot and Unity really draw was checked with the engines on a PC; here the generic export is drawn the way its own text says, and the files
// of the engines must say the same as that.)
import * as F from "../shared/fx.js";
import { buildSpriteExport, SPRITE_TARGETS } from "../shared/sprite-export.js";
import { buildAtlasExport } from "../shared/atlas.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── made-up figure and effects ───
const noise = (w, h, s) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set([x * 5 % 251 + 2, y * 7 % 251 + 2, s * 40 % 251 + 2, (x * 3 + y * 5 + s) % 7 ? 255 : 0], (y * w + x) * 4); return rgba; };
const clip = (w, h, count, extra = {}) => ({ v: "v", name: "假的", fps: 24, count, loop: false, w, h, hitFrame: 2, travel: null, marks: Object.fromEntries(["body", "ground", "hand", "part"].map((k, i) => [k, { x: (w >> 1) - i, y: h - 3 + i }])), ...extra });
const strip = (c, s) => noise(c.w * c.count, c.h, s);
const effects = new Map(), put = (key, c, { back = false, wav = null } = {}) => effects.set(key, { clip: { ...c, key }, front: strip(c, effects.size + 1), back: back ? strip(c, effects.size + 9) : null, wav });
const WAV = Buffer.from("RIFF....WAVE");
put("tpl:slash", clip(21, 18, 6, { name: "月牙" }), { back: true, wav: WAV });
put("file:技能/火球.vfx.json", clip(14, 15, 8, { name: '火"球\n\\', travel: { path: Array.from({ length: 8 }, (_, i) => [i * 6, i % 3 - 1]), speed: 144, angle: 0, sec: 0.33, dist: 42, frames: 8 } }), { wav: WAV });
put("file:别的/Slash.vfx.json", clip(9, 9, 5, { name: "光环", loop: true, hitFrame: -1 }), { back: true });
const FW = 20, FH = 24, CX = 9, BASE = 22, COUNT = 5;
const entry = (key, o) => { const e = { id: o.id, effect: key, name: "", v: null, frame: 1, align: "start", at: "body", mark: "body", turn: false, follow: false, loop: false, scale: 1, sound: true, points: [{ dx: 3, dy: -8.5, angle: 0, flip: false }], ...o }; return F.timeFx(e, effects.get(key).clip, { fps: 10 }); };
const fxR = [
  entry("tpl:slash", { id: "fx1", frame: 2, align: "hit", scale: 2 }),
  entry("file:技能/火球.vfx.json", { id: "fx2", frame: 1, mark: "hand", points: [{ dx: 5, dy: -10.5, angle: 90, flip: false }] }),
  entry("file:别的/Slash.vfx.json", { id: "fx3", frame: 0, follow: true, points: Array.from({ length: COUNT }, (_, i) => ({ dx: i, dy: -4.5 - i, angle: i * 90 % 360, flip: false })) })
];
// his own sizes and mirroring (upside down = flip and 180° more), still and flying
const fxS = [
  entry("tpl:slash", { id: "s1", frame: 1, scale: 0.4, points: [{ dx: 3, dy: -8.5, angle: 180, flip: true }] }),
  entry("file:技能/火球.vfx.json", { id: "s2", frame: 1, scale: 1.5, mark: "hand", points: [{ dx: 5, dy: -10.5, angle: 0, flip: true }] }),
  entry("file:技能/火球.vfx.json", { id: "s3", frame: 0, scale: 0.75, mark: "hand", points: [{ dx: 5, dy: -10.5, angle: -90, flip: false }] }),
  entry("file:别的/Slash.vfx.json", { id: "s4", frame: 0, scale: 2.35, follow: true, points: Array.from({ length: COUNT }, (_, i) => ({ dx: i, dy: -4.5 - i, angle: 23 * i, flip: i % 2 === 1 })) })
];
const frames = s => Array.from({ length: COUNT }, (_, i) => ({ rgba: noise(FW, FH, s + i), w: FW, h: FH }));
const toFrame = (list, cx = CX) => list.map(e => ({ ...e, points: e.points.map(({ dx, dy, ...p }) => ({ x: cx + 0.5 + dx, y: BASE + 1 + dy, ...p })) }));
const fxL = fxR.map(F.mirrorFx);
const anims = fx => [{ name: "attack_right", fps: 10, loop: false, frames: frames(0), ...(fx ? { fx: toFrame(fxR) } : {}) }, { name: "attack_left", fps: 10, loop: false, frames: frames(5), ...(fx ? { fx: toFrame(fxL, FW - 1 - CX) } : {}) }, { name: "walk_right", fps: 8, loop: true, frames: frames(10), ...(fx ? { fx: toFrame([fxR[0]]) } : {}) }];
const byPath = r => new Map(r.files.map(f => [f.path, f]));
const sized = [{ name: "cast_right", fps: 10, loop: false, frames: frames(15), fx: toFrame(fxS) }, { name: "cast_left", fps: 10, loop: false, frames: frames(20), fx: toFrame(fxS.map(F.mirrorFx), FW - 1 - CX) }];
const build = (fx, options = {}, eff = effects) => buildSpriteExport({ name: "骑士", exportName: "Hero", animations: anims(fx), pivot: "bottom", effects: eff, options });

// ─── without effects nothing is different ───
{
  const flat = r => JSON.stringify(r.files.map(f => [f.path, f.kind, f.text ?? [f.width, f.height, Buffer.from(f.rgba).toString("base64")]])) + JSON.stringify(r.summary);
  const a = flat(build(false)), b = flat(buildSpriteExport({ name: "骑士", exportName: "Hero", animations: anims(false), pivot: "bottom" }));
  check(a === b && !/fx/i.test(byPath(build(false)).get("generic/README.txt")?.text || ""), "没有特效的动画：给不给特效，导出的东西都一样");
  const r = build(true), plainOnes = build(false), P = byPath(r), img = [...byPath(plainOnes)].filter(([, f]) => f.kind === "image");
  check(img.length > 3 && img.every(([p, f]) => P.has(p) && P.get(p).width === f.width && P.get(p).height === f.height && Buffer.compare(Buffer.from(P.get(p).rgba), Buffer.from(f.rgba)) === 0), "有特效：人物自己的图一个像素都没变，也没变大");
}

// ─── generic: drawn the way the file says = the same as the editor ───
function drawGeneric(json, files, dir, anim, t, W, H, X0, Y0) {
  const out = { back: new Uint8ClampedArray(W * H * 4), front: new Uint8ClampedArray(W * H * 4) }, A = json.meta.pixelSprite, a = A.animations.find(q => q.name === anim), fps = a.fps, count = COUNT;
  for (const f of a.fx) {
    const e = JSON.parse(files.get(`${dir}/${A.effects[f.effect].file}`).text), m = e.meta.pixelEffect;
    const rounds = a.loop && !m.loop ? [0, 1, 2, 3] : [0];
    for (const k of rounds) {
      const age = t - f.startTime - k * count / fps, i0 = Math.floor(age * m.fps + 1e-3);
      if (i0 < 0 || (!m.loop && i0 >= m.frames) || (m.loop && !a.loop && t >= count / fps)) continue;
      const i = i0 % m.frames, fr = Math.floor(t * fps + 1e-3), p = f.points[f.follow ? (a.loop ? fr % count : Math.min(count - 1, fr)) : 0], rad = p.angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad), fl = p.flip ? -1 : 1, q = m.path?.[i] || { x: 0, y: 0 };
      const half = v => Math.sign(v) * Math.round(Math.abs(+v.toFixed(5))), fx = half(c * q.x * fl * f.scale - s * q.y * f.scale), fy = half(s * q.x * fl * f.scale + c * q.y * f.scale), cell = e.frames[i].frame;
      for (const L of ["back", "front"]) {
        if (!m.layers[L]) continue;
        const pic = files.get(`${dir}/fx/${m.layers[L]}`);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const dx = x + 0.5 - X0 - p.x - fx, dy = y + 0.5 - Y0 - p.y - fy, u = (c * dx + s * dy) / (fl * f.scale) + f.origin.x, v = (-s * dx + c * dy) / f.scale + f.origin.y, U = Math.floor(u + 1e-6 * fl), V = Math.floor(v + 1e-6);
          if (U < 0 || V < 0 || U >= cell.w || V >= cell.h) continue;
          const o = ((cell.y + V) * pic.width + cell.x + U) * 4;
          if (pic.rgba[o + 3]) out[L].set(pic.rgba.subarray(o, o + 4), (y * W + x) * 4);
        }
      }
    }
  }
  return out;
}
{
  const W = 150, H = 130, X0 = 60, Y0 = 70;
  let pictures = 0, shown = 0, wrong = 0;
  for (const scale of [1, 2]) {
    const r = build(true, { targets: ["generic"], scale }), files = byPath(r), main = r.files.find(f => /^generic\/[^/]+\.json$/.test(f.path) && JSON.parse(f.text).meta?.image), json = JSON.parse(main.text);
    if (scale === 2) { check(r.files.some(f => /_x2\.png$/.test(f.path) && f.path.includes("/fx/")), "放大的图也有特效的"); continue; }
    for (const [anim, list, cx, loop, fps] of [["attack_right", fxR, CX, false, 10], ["attack_left", fxL, FW - 1 - CX, false, 10], ["walk_right", [fxR[0]], CX, true, 8]]) for (let t = 0.011; t < 1.1; t += 0.043) {
      const got = drawGeneric(json, files, "generic", anim, t, W, H, X0, Y0), A = { fps, count: COUNT, loop };
      for (const L of ["back", "front"]) {
        const want = new Uint8ClampedArray(W * H * 4);
        for (const e0 of list) { const x = effects.get(e0.effect), e = F.timeFx(e0, x.clip, { fps }); for (const cell of F.fxCells(e, x.clip, t, A)) if (x[L]) F.drawFx(want, W, H, x[L], x.clip, cell, { cx: X0 + cx, base: Y0 + BASE }); }
        pictures++;
        if (want.some((v, i) => i % 4 === 3 && v)) shown++;
        if (Buffer.compare(Buffer.from(got[L]), Buffer.from(want))) wrong++;
      }
    }
  }
  check(!wrong && shown > 60, `通用格式：照说明画出来的和编辑器里的一个像素不差（${pictures} 张，${shown} 张上有特效，${wrong} 张不对）`);
}

{
  // sizes like 0.4 and 1.5, mirrored by him: the same picture again, and the numbers of every engine, put into what its script does, put a cell in the same place
  const W = 150, H = 130, X0 = 60, Y0 = 70, r = buildSpriteExport({ name: "骑士", exportName: "Hero", animations: sized, pivot: "bottom", effects, options: {} }), files = byPath(r), json = JSON.parse(r.files.find(f => /^generic\/[^/]+\.json$/.test(f.path) && JSON.parse(f.text).meta?.image).text);
  let wrong = 0, shown = 0, n = 0;
  for (const [anim, list, cx] of [["cast_right", fxS, CX], ["cast_left", fxS.map(F.mirrorFx), FW - 1 - CX]]) for (let t = 0.011; t < 0.8; t += 0.043) {
    const got = drawGeneric(json, files, "generic", anim, t, W, H, X0, Y0);
    for (const L of ["back", "front"]) {
      const want = new Uint8ClampedArray(W * H * 4);
      for (const e of list) { const x = effects.get(e.effect); for (const cell of F.fxCells(e, x.clip, t, { fps: 10, count: COUNT, loop: false })) if (x[L]) F.drawFx(want, W, H, x[L], x.clip, cell, { cx: X0 + cx, base: Y0 + BASE }); }
      n++; if (want.some((v, i) => i % 4 === 3 && v)) shown++; if (Buffer.compare(Buffer.from(got[L]), Buffer.from(want))) wrong++;
    }
  }
  check(!wrong && shown > 30, `通用格式：小数倍、翻转过的也一个像素不差（${n} 张，${shown} 张上有特效，${wrong} 张不对）`);

  const texts = r.files.filter(f => f.kind === "text"), tail = v => v.replace(/_(right|left)$/, ""), away = v => Math.sign(v) * Math.floor(Math.abs(v) + 0.5 + 1e-9), rot = (x, y, deg) => { const a = deg * Math.PI / 180; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };
  // → what every engine has: [anim, id] → { scale, origin, points: [[x, y, angle, flip]] } in frame pixels, y down
  const G = new Map(), gdText = texts.find(f => f.path.endsWith("_fx.gd")).text, lua = texts.find(f => f.path.endsWith("_frames.lua")).text, prefab = texts.find(f => f.path.endsWith("_body.prefab")).text, ppu = +/pixelsPerUnit: (\S+)/.exec(prefab)[1];
  for (const a of json.meta.pixelSprite.animations) for (const f of a.fx) G.set(`${a.name}|${f.id}`, { generic: { scale: f.scale, origin: [f.origin.x, f.origin.y], points: f.points.map(p => [p.x, p.y, p.angle, p.flip]) } });
  for (const part of gdText.split(/\n\t"(?=cast_)/).slice(1)) { const anim = /^\w+/.exec(part)[0]; for (const m of part.matchAll(/"id": "(\w+)".*?"scale": ([\d.]+).*?"origin": Vector2\(([-\d.]+), ([-\d.]+)\),\s*"points": (\[\[.*?\]\])/gs)) G.get(`${anim}|${m[1]}`).godot = { scale: +m[2], origin: [+m[3], +m[4]], points: JSON.parse(m[5]) }; }
  for (const m of lua.matchAll(/(cast_\w+)"?\]? = \{(.*?)\n/gs)) for (const q of (lua.slice(m.index).split(/\n\t\t\},?\n/)[0]).matchAll(/id = "(\w+)", effect.*?scale = ([\d.]+).*?origin = \{ ([-\d.]+), ([-\d.]+) \}, points = \{ (.*?) \} \}/g)) if (G.has(`${m[1]}|${q[1]}`)) G.get(`${m[1]}|${q[1]}`).roblox = { scale: +q[2], origin: [+q[3], +q[4]], points: [...`${q[5]} }`.matchAll(/\{ ([-\d.]+), ([-\d.]+), ([-\d.]+), (true|false) \}/g)].map(p => [+p[1], +p[2], +p[3], p[4] === "true"]) };
  // (the frame's own size in Unity: the pivot of the first point of a known one gives the shift)
  for (const m of prefab.matchAll(/  - id: (s\d)\n    effect: \S+\n    animation: (\S+)\n(?:.*\n){4}    scale: (\S+)\n    origin: \{x: (\S+), y: (\S+)\}\n    points:\n((?:    - .*\n?)+)/g)) G.get(`${m[2]}|${m[1]}`).unity = { scale: +m[3], origin: [-m[4] * ppu, m[5] * ppu], points: [...m[6].matchAll(/x: (\S+), y: (\S+), z: (\S+), w: (\S+)\}/g)].map(p => [+p[1] * ppu, -p[2] * ppu, -p[3], +p[4] < 0]) };
  const near = (a, b) => Math.abs(a - b) < 2e-3, miss = [], off = [];
  for (const [k, v] of G) for (const eng of ["godot", "roblox", "unity"]) {
    const a = v.generic, b = v[eng];
    if (!b || b.points.length !== a.points.length) { miss.push(`${eng} ${k}`); continue; }
    const sx = eng === "unity" ? b.points[0][0] - a.points[0][0] : 0, sy = eng === "unity" ? b.points[0][1] - a.points[0][1] : 0;
    if (!near(a.scale, b.scale) || !a.origin.every((q, i) => near(q, b.origin[i])) || !a.points.every((p, i) => near(p[0] + sx, b.points[i][0]) && near(p[1] + sy, b.points[i][1]) && near(((p[2] - b.points[i][2]) % 360 + 540) % 360, 180) && p[3] === b.points[i][3])) off.push(`${eng} ${k}`);
  }
  check(G.size === 8 && !miss.length && !off.length, `Godot、Unity、Roblox 的倍数、翻转、位置和通用格式一样${[...miss, ...off].slice(0, 4).join("，")}`);
  // Roblox can't mirror and turns around the middle: the mirrored picture in the place its script works out = the same corner points
  let bad = 0;
  for (const [k, v] of G) { const list = k.startsWith("cast_right") ? fxS : fxS.map(F.mirrorFx), cx = k.startsWith("cast_right") ? CX : FW - 1 - CX, e = list.find(q => k.endsWith(q.id)), { clip } = effects.get(e.effect), b = v.roblox; if (!b) continue;
    b.points.forEach(([px, py, ang, fl], i) => {
      const c = { i: 2, scale: e.scale, mark: e.mark, angle: e.points[i].angle, flip: e.points[i].flip, dx: e.points[i].dx, dy: e.points[i].dy }, d = clip.travel?.path[2]; let x = px, y = py;
      if (d) { const own = F.fxCells(e, clip, e.start / 10 + 2.01 / clip.fps, { fps: 10, count: COUNT, loop: false })[0]; c.dx = own.dx; c.dy = own.dy; const [u, w] = rot(d[0] * b.scale * (fl ? -1 : 1), d[1] * b.scale, ang).map(q => away(+q.toFixed(6))); x += u; y += w; }
      const w = clip.w * b.scale, h = clip.h * b.scale, ox = fl ? w - b.origin[0] * b.scale : b.origin[0] * b.scale, oy = b.origin[1] * b.scale, at = (u, q) => { const [X, Y] = rot(u - ox, q - oy, ang); return [x + X, y + Y]; };
      const [tl, tr, br, bl] = F.fxFrame(c, clip).map(([X, Y]) => [X + cx, Y + BASE]), got = [at(0, 0), at(w, 0), at(w, h), at(0, h)], want = fl ? [tr, tl, bl, br] : [tl, tr, br, bl];
      if (!got.every((q, j) => near(q[0], want[j][0]) && near(q[1], want[j][1]))) bad++;
    }); }
  check(!bad && /frontFlip = \{/.test(lua), `Roblox：翻转的用镜像图，四个角都在对的地方（${bad} 个不对）`);
}

{
  // played faster, cut, several times, for so long: every way is an effect of its own, and drawn as the file says it is what the editor shows
  const P = (key, o) => entry(key, { points: [{ dx: 3, dy: -8.5, angle: 0, flip: false }], ...o }), list = [
    P("tpl:slash", { id: "p1", frame: 3, align: "hit", speed: 1.5 }), P("tpl:slash", { id: "p2", frame: 0 }), P("tpl:slash", { id: "p3", frame: 1, first: 1, last: 4, times: 3, speed: 0.75 }), P("file:技能/火球.vfx.json", { id: "p4", frame: 1, mark: "hand", speed: 2, first: 2 }), P("file:别的/Slash.vfx.json", { id: "p5", frame: 1, lasts: 2.5, follow: true, points: fxR[2].points }), P("file:别的/Slash.vfx.json", { id: "p6", frame: 0, speed: 2 }), P("tpl:slash", { id: "p7", frame: 2, speed: 1.5 })
  ], left = list.map(F.mirrorFx), an = [{ name: "go_right", fps: 10, loop: false, frames: frames(15), fx: toFrame(list) }, { name: "go_left", fps: 10, loop: false, frames: frames(20), fx: toFrame(left, FW - 1 - CX) }, { name: "turn_right", fps: 10, loop: true, frames: frames(25), fx: toFrame(list.slice(0, 4)) }], r = buildSpriteExport({ name: "骑士", exportName: "Hero", animations: an, pivot: "bottom", effects, options: {} }), files = byPath(r), json = JSON.parse(r.files.find(f => /^generic\/[^/]+\.json$/.test(f.path) && JSON.parse(f.text).meta?.image).text), W = 150, H = 130, X0 = 60, Y0 = 70;
  let wrong = 0, shown = 0, n = 0;
  for (const [anim, l, cx, loop] of [["go_right", list, CX, false], ["go_left", left, FW - 1 - CX, false], ["turn_right", list.slice(0, 4), CX, true]]) for (let t = 0.011; t < 1.6; t += 0.043) {
    const got = drawGeneric(json, files, "generic", anim, t, W, H, X0, Y0);
    for (const L of ["back", "front"]) { const want = new Uint8ClampedArray(W * H * 4); for (const e of l) { const x = effects.get(e.effect); for (const cell of F.fxCells(e, x.clip, t, { fps: 10, count: COUNT, loop })) if (x[L]) F.drawFx(want, W, H, x[L], x.clip, cell, { cx: X0 + cx, base: Y0 + BASE }); } n++; if (want.some((v, i) => i % 4 === 3 && v)) shown++; if (Buffer.compare(Buffer.from(got[L]), Buffer.from(want))) wrong++; }
  }
  check(!wrong && shown > 60, `通用格式：变快、截过、放几遍的也一个像素不差（${n} 张，${shown} 张上有特效，${wrong} 张不对）`);
  const used = json.meta.pixelSprite.animations[0].fx.map(f => f.effect), E = id => JSON.parse(files.get(`generic/${json.meta.pixelSprite.effects[id].file}`).text), M = id => E(id).meta.pixelEffect;
  check(new Set(used).size === 6 && used[0] === used[6] && M(used[0]).fps === 36 && M(used[1]).fps === 24 && M(used[2]).frames === 12 && M(used[2]).fps === 18 && M(used[3]).frames === 6 && M(used[3]).fps === 48 && !M(used[4]).loop && M(used[4]).frames === 6 && M(used[5]).loop && M(used[5]).fps === 48, `设得不一样的是不同的特效，一样的只有一份（${used.join("、")}）`);
  const rect = id => new Set(E(id).frames.map(f => JSON.stringify(f.frame))).size; check(rect(used[2]) === 4 && rect(used[4]) === 5 && files.get(`generic/fx/${M(used[2]).layers.front}`).width <= 4 * 23, "放几遍：图只有一份，不变大");
  // the engines
  const texts = r.files.filter(f => f.kind === "text"), gdText = texts.find(f => f.path.endsWith("_fx.gd")).text, lua = texts.find(f => f.path.endsWith("_frames.lua")).text, prefab = texts.find(f => f.path.endsWith("_body.prefab")).text, bad = [];
  for (const id of new Set(used)) {
    const m = M(id), order = E(id).frames.map(f => JSON.stringify(f.frame)), first = order.map(o => order.indexOf(o)), pat = l => l.map(o => l.indexOf(o));
    const g = new RegExp(`"${id}": \\{.*?\\n\\t\\t.*?"columns": (\\d+), "count": (\\d+), "fps": ([\\d.]+), "loop": (\\w+), "hit": (-?\\d+), "order": \\[([\\d, ]*)\\]`).exec(gdText); if (!g || +g[2] !== m.frames || +g[3] !== m.fps || (g[4] === "true") !== m.loop || +g[5] !== m.hitFrame || !same(g[6] ? pat(g[6].split(", ")) : [...first.keys()], first)) bad.push(`godot ${id}`);
    const u = new RegExp(`  - id: ${id}\\n    title: .*\\n    front:\\n((?:    - .*\\n)+)(?:    back:.*\\n(?:    - .*\\n)*)    sound: .*\\n    fps: (\\S+)\\n    loop: (\\d)\\n    hit: (\\S+)`).exec(prefab); if (!u || +u[2] !== m.fps || (u[3] === "1") !== m.loop || +u[4] !== m.hitFrame || !same(pat(u[1].trim().split("\n").map(x => x.trim())), first)) bad.push(`unity ${id}`);
    const l = new RegExp(`\\["${id}"\\] = \\{\\n.*count = (\\d+), fps = ([\\d.]+), loop = (\\w+), hit = (-?\\d+),[\\s\\S]*?front = \\{ (.*) \\},\\n`).exec(lua); if (!l || +l[1] !== m.frames || +l[2] !== m.fps || (l[3] === "true") !== m.loop || +l[4] !== m.hitFrame || !same(pat(l[5].match(/\{ \d+, \d+, \d+ \}/g)), first)) bad.push(`roblox ${id}`);
  }
  check(!bad.length && texts.every(f => !/NaN|undefined|\[object/.test(f.text)), `Godot、Unity、Roblox：每个特效的速度、张数、哪一张在什么时候，和通用格式一样（${bad.slice(0, 4)}）`);
  check(/c % int\(e\.columns\)/.test(gdText) && !/e\.order|"order": \[/.test(byPath(build(true)).get([...byPath(build(true)).keys()].find(p => p.endsWith("_fx.gd"))).text), "Godot：只有放几遍的才多一份顺序，别的脚本和以前一样");
}

// ─── the engines' files ───
const ids = r => r.files.map(f => f.path);
{
  const r = build(true), P = byPath(r), all = ids(r), audio = r.files.filter(f => f.kind === "audio");
  check(new Set(all.map(p => p.toLowerCase())).size === all.length, "没有两个文件重名（大小写不算）");
  check(audio.length === 8 && audio.every(f => Buffer.compare(Buffer.from(f.data), WAV) === 0 && f.path.endsWith(".wav")), `声音每个引擎各一份，没有声音的特效没有（${audio.length} 个）`);
  check(r.summary.fxAnimations === 3 && r.summary.effects.length === 3 && !r.summary.warnings, "导出结果里写了有几个动画带特效");
  const texts = r.files.filter(f => f.kind === "text");
  check(texts.every(f => !/NaN|undefined|\[object/.test(f.text)), "文字文件里没有 NaN、undefined");
  check(!texts.some(f => f.text.includes('火"球')) && texts.some(f => f.text.includes("火 球")), "特效名字里的引号、换行去掉了，不会弄坏脚本");
  // Unity: the event points at the fire, the fire at the effect
  const prefab = texts.find(f => f.path.endsWith("_body.prefab")).text, clips = texts.filter(f => f.path.endsWith(".anim")), guids = texts.filter(f => f.path.endsWith(".meta")).map(f => /^guid: (\w+)/m.exec(f.text)[1]);
  const fires = [...prefab.matchAll(/^  - id: (\S+)\n    effect: (\S+)\n    animation: (\S+)/gm)].map(m => m.slice(1)), ev = clips.flatMap(c => [...c.text.matchAll(/time: (\S+)\n    functionName: PixelFx\n    data: (\S+)\n(?:.*\n){2}    intParameter: (\d+)/g)].map(m => ({ clip: c.path, t: +m[1], effect: m[2], i: +m[3] })));
  check(fires.length === 7 && ev.length === 7 && same(ev.map(e => e.i).sort(), [0, 1, 2, 3, 4, 5, 6]) && ev.every(e => fires[e.i][1] === e.effect && e.clip.endsWith(`_${fires[e.i][2]}.anim`)), "Unity：动画里的事件和预制体里的一一对上");
  check(clips.every(c => { const t = [...c.text.matchAll(/time: (\S+)\n    functionName/g)].map(m => +m[1]), end = +/m_StopTime: (\S+)/.exec(c.text)[1]; return t.every((v, i) => v >= 0 && v < end && (!i || v >= t[i - 1])); }), "Unity：事件按时间排，都在动画里面");
  check(new Set(guids).size === guids.length && prefab.includes(/^guid: (\w+)/m.exec(P.get(all.find(p => p.endsWith("Fx.cs.meta"))).text)[1]) && all.some(p => p.endsWith("/HeroFx.cs")), "Unity：编号不重复，预制体挂的是自己的脚本");
  // (0…f0…: Unity's own material)
  const refs = [...prefab.matchAll(/guid: (\w{32})/g)].map(m => m[1]);
  check(refs.every(g => guids.includes(g) || /^0+f0+$/.test(g)), "Unity：预制体用到的东西都在导出的文件里");
  const other = byPath(buildSpriteExport({ name: "骑士", exportName: "Hero2", animations: anims(true), pivot: "bottom", effects, options: { targets: ["unity"] } }));
  check([...other].filter(([p]) => p.endsWith(".meta")).every(([, f]) => !guids.includes(/^guid: (\w+)/m.exec(f.text)[1])) && [...other.keys()].some(p => p.endsWith("/Hero2Fx.cs")), "Unity：两个人物放进一个项目也不打架");
  // Godot
  const tscn = texts.find(f => f.path.endsWith(".tscn")).text, gd = texts.find(f => f.path.endsWith("_fx.gd")), dir = gd.path.replace(/[^/]+$/, "");
  const order = [...tscn.matchAll(/\[node name="([^"]+)"/g)].map(m => m[1]);
  check(order[1] === "FxBack" && order.at(-1) === "Fx" && +/load_steps=(\d+)/.exec(tscn)[1] === (tscn.match(/\[ext_resource/g).length + 1), `Godot：节点的顺序 ${order.join(" → ")}`);
  check([...gd.text.matchAll(/preload\("([^"]+)"\)/g)].every(m => P.has(dir + m[1])), "Godot：脚本要的图和声音都在");
  // Roblox
  const lua = texts.find(f => f.path.endsWith("_frames.lua")).text, sheets = r.files.filter(f => f.kind === "image" && /roblox.*_fx/.test(f.path));
  check(sheets.length && sheets.every(f => f.width <= 1024 && f.height <= 1024) && /frontFlip = \{/.test(lua) && /fx = \{ \{ id = "fx1"/.test(lua), `Roblox：特效图 ${sheets.length} 张，都不超过 1024，朝左的有镜像图`);
  check(SPRITE_TARGETS.filter(t => t !== "generic").every(t => texts.some(f => f.path.startsWith(t) && /README/.test(f.path) && f.text.includes("月牙"))), "每个引擎的说明里写了特效怎么用");
}

// ─── one that can't be had, and nothing at all ───
{
  const some = new Map([...effects].filter(([k]) => k !== "tpl:slash")), r = build(true, {}, some), none = build(true, {}, null), without = build(false);
  check(r.summary.warnings?.length === 1 && /拿不到/.test(r.summary.warnings[0]) && r.summary.fxAnimations === 2 && r.summary.effects.join() === "火 球,光环", `少一个特效：其它的照样导出，提示说清楚（${r.summary.warnings?.[0]}）`);
  check(same(ids(none), ids(without)) && none.summary.warnings?.length === 3, "一个都拿不到：人物照样导出，有提示");
  const still = buildSpriteExport({ name: "x", exportName: "X", animations: [{ name: "a", fps: 10, loop: true, frames: frames(0).slice(0, 1), fx: toFrame([fxR[0]]) }], pivot: "bottom", effects });
  check(!ids(still).some(p => /fx/i.test(p)), "只有一张图的素材：没有动画，也就没有特效");
}

// ─── atlas ───
{
  const item = (id, name, fx) => ({ asset: { id, name, pivot: "bottom", kind: "character" }, animations: anims(fx) }), items = [item("a1", "Knight", true), item("a2", "Bare", false), item("a3", "Mage", true)];
  const r = buildAtlasExport({ name: "Mix", items, effects, options: {} }), P = byPath(r), all = ids(r), texts = r.files.filter(f => f.kind === "text");
  check(r.summary.fxAnimations === 6 && new Set(all.map(p => p.toLowerCase())).size === all.length && texts.every(f => !/NaN|undefined|\[object/.test(f.text)), "合批：两个人物用同样的特效，图只有一份");
  const bodies = all.filter(p => /unity\/.*bodies\/.*\.prefab$/.test(p));
  check(bodies.length === 2 && !bodies.some(p => p.includes("Bare")), `合批 Unity：带特效的人物有搭好的预制体（${bodies.map(p => p.split("/").pop()).join("、")}）`);
  const ok = bodies.every(b => { const fires = [...P.get(b).text.matchAll(/^  - id: (\S+)\n    effect: (\S+)\n    animation: (\S+)/gm)].map(m => m.slice(1)), own = new Set(fires.map(f => f[2])), ev = texts.filter(f => f.path.endsWith(".anim") && own.has(f.path.split("/").pop().replace(".anim", ""))).flatMap(c => [...c.text.matchAll(/data: (\S+)\n(?:.*\n){2}    intParameter: (\d+)/g)].map(m => [c.path.split("/").pop().replace(".anim", ""), m[1], +m[2]])); return fires.length === 7 && ev.length === 7 && ev.every(([a, e, i]) => fires[i][1] === e && fires[i][2] === a); });
  check(ok, "合批 Unity：每个人物的事件对上自己的预制体");
  const plainAtlas = buildAtlasExport({ name: "Mix", items: items.map(i => ({ ...i, animations: anims(false) })), options: {} }), Q = byPath(plainAtlas), flat = f => f.text ?? Buffer.from(f.rgba).toString("base64");
  const again = byPath(buildAtlasExport({ name: "Mix", items: items.map(i => ({ ...i, animations: anims(false) })), effects, options: {} }));
  check([...Q].every(([p, f]) => again.has(p) && flat(again.get(p)) === flat(f)) && again.size === Q.size && [...Q].filter(([, f]) => f.kind === "image").every(([p, f]) => flat(P.get(p)) === flat(f)), "合批：没有特效的一样；有特效的，拼图也不变");
}

console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
