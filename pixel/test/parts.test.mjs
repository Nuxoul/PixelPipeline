// node pixel/test/parts.test.mjs — parts sheet → rig on synthetic "AI" parts sheets (no requests)
import {
  partsPrompt, refPicture, cutParts, buildRig, rigFromSheet, restFrame,
  PART_SPEC, PARTS_GRID, WEAPON_Z
} from "../shared/parts.js";
import { frameFromRegion, paletteOf, resizeNearest, DIRECTIONS, BACKGROUNDS } from "../shared/character.js";
// rig.js (bones, poses, baking) is written separately; when it is there, the rig made here is drawn by it too
const rigJs = await import("../shared/rig.js").catch(e => { console.log(`（没用 rig.js 对：${String(e.message).slice(0, 80)}）`); return null; });

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const attempt = (name, fn) => { try { return fn(); } catch (e) { check(false, `${name}：出错了 ${e.stack || e}`); return null; } };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const t0 = Date.now();

// ─── a small side-view figure, facing right, built from parts ───────────────────
const COL = {
  H: [120, 70, 40], S: [236, 196, 160], E: [30, 30, 40],
  B: [40, 110, 200], L: [90, 160, 235], Y: [230, 200, 60],
  C: [190, 40, 50], D: [130, 25, 35],
  A: [200, 200, 215], a: [150, 150, 170],
  P: [70, 60, 90], p: [100, 90, 130], O: [110, 70, 40]
};
const MAPS = {
  head: ["..HHHHH...", ".HHHHHHHH.", "HHHHHHHHH.", "HHHSSSSSS.", "HHSSSSSESS", "HHSSSSSSSS", "HHSSSSSSS.", ".HSSSSSS..", "..SSSSS...", "..SSSS...."],
  torso: [".BBBBBB.", "BBBBBBBB", "BBBBBBLB", "BBBBBBLB", "BBBBBBLB", "BBBBBBLB", "BBBBBBLB", "BBBBBBLB", "BBBBBBBB", "YYYYYYYY", "YYYYYYYY", "BBBBBBBB", ".BBBBBB."],
  cape: [".CCCC.", ...Array(18).fill("DCCCCC"), ".DCCC."],
  arm_upper: [".AA.", "AAAa", "AAAa", "AAAa", "AAAa", "AAAa", "AAAa", ".AA."],
  arm_lower: [".AA.", "AAAa", "AAAa", "AAAa", "AAAa", "AAAa", "SSSS", "SSSS", ".SS."],
  leg_upper: [".PPP.", "PPPPp", "PPPPp", "PPPPp", "PPPPp", "PPPPp", "PPPPp", "PPPPp", ".PPP."],
  leg_lower: [".PPP...", "PPPPp..", "PPPPp..", "PPPPp..", "PPPPp..", "OOOOO..", "OOOOO..", "OOOOOO.", "OOOOOOO", "OOOOOOO"]
};
function drawMap(map, dark = false) {
  const h = map.length, w = map[0].length, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = COL[map[y][x]];
    if (!c) continue;
    const i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) rgba[i + k] = dark ? Math.round(c[k] * 0.7) : c[k];
    rgba[i + 3] = 255;
  }
  return { rgba, w, h };
}
const SRC = {
  head: drawMap(MAPS.head), torso: drawMap(MAPS.torso), cape: drawMap(MAPS.cape),
  arm_front_upper: drawMap(MAPS.arm_upper), arm_front_lower: drawMap(MAPS.arm_lower),
  arm_back_upper: drawMap(MAPS.arm_upper, true), arm_back_lower: drawMap(MAPS.arm_lower, true),
  leg_front_upper: drawMap(MAPS.leg_upper), leg_front_lower: drawMap(MAPS.leg_lower),
  leg_back_upper: drawMap(MAPS.leg_upper, true), leg_back_lower: drawMap(MAPS.leg_lower, true)
};
// standing layout (top-left of each part); limbs overlap at the joints like a cutout rig
const STAND = {
  cape: [3, 10], arm_back_upper: [8, 10], arm_back_lower: [8, 13], leg_back_upper: [8, 18], leg_back_lower: [8, 22],
  torso: [6, 9], leg_front_upper: [7, 18], leg_front_lower: [7, 22], head: [6, 0], arm_front_upper: [10, 10], arm_front_lower: [10, 13]
};
function standingFrame() {
  const W = 24, H = 36, img = new Uint8ClampedArray(W * H * 4);
  for (const id of Object.keys(PART_SPEC).sort((a, b) => PART_SPEC[a].z - PART_SPEC[b].z)) {
    const p = SRC[id], [ox, oy] = STAND[id];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const s = (y * p.w + x) * 4;
      if (p.rgba[s + 3]) img.set(p.rgba.subarray(s, s + 4), ((oy + y) * W + ox + x) * 4);
    }
  }
  return frameFromRegion(img, W, H);
}
const REF = standingFrame();
const PAL = paletteOf(REF.rgba);

/**
 * Fake AI parts sheet: every part in its grid cell (a little off-centre), upscaled by a non-integer pixel size with
 * colour noise. opts: pitch, scale (all parts drawn this much bigger in art pixels), partScale ({ id: f }),
 * omit (ids), bg ("transparent" | [r,g,b]), lines (grid lines), extra (something in the empty cell),
 * touch (torso and cape drawn touching), margin (empty border around the grid, art px), seed.
 */
function fakeSheet({ pitch = 9.3, scale = 1, partScale = {}, omit = [], bg = "transparent", lines = false, extra = false, touch = false, margin = 0, seed = 1 } = {}) {
  const r = rng(seed);
  const { cols, rows, cells } = PARTS_GRID;
  const cw = Math.round(16 * scale * 1.1), ch = Math.round(26 * scale * 1.1);
  const sw = cols * cw + margin * 2, sh = rows * ch + margin * 2;
  const small = new Uint8ClampedArray(sw * sh * 4);
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= sw || y >= sh) return; const i = (y * sw + x) * 4; small[i] = c[0]; small[i + 1] = c[1]; small[i + 2] = c[2]; small[i + 3] = 255; };
  cells.forEach((id, k) => {
    const cx = margin + (k % cols) * cw, cy = margin + Math.floor(k / cols) * ch;
    if (!id) {
      if (extra) for (let y = 6; y < 12; y++) for (let x = 5; x < 11; x++) put(cx + x, cy + y, [20, 200, 20]);
      return;
    }
    if (omit.includes(id)) return;
    let p = SRC[id];
    const f = scale * (partScale[id] || 1);
    if (f !== 1) p = resizeNearest(p.rgba, p.w, p.h, f);
    let ox = cx + Math.floor((cw - p.w) / 2) + Math.floor(r() * 3) - 1, oy = cy + Math.floor((ch - p.h) / 2) + Math.floor(r() * 3) - 1;
    if (touch && id === "cape") ox = cx;                // torso pushed to the right edge of its cell, cape to the left edge
    if (touch && id === "torso") ox = cx + cw - p.w;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const s = (y * p.w + x) * 4;
      if (p.rgba[s + 3]) put(ox + x, oy + y, [p.rgba[s], p.rgba[s + 1], p.rgba[s + 2]]);
    }
  });
  if (lines) {
    for (let k = 1; k < cols; k++) for (let y = 0; y < sh; y++) put(margin + k * cw, y, [20, 20, 20]);
    for (let k = 1; k < rows; k++) for (let x = 0; x < sw; x++) put(x, margin + k * ch, [20, 20, 20]);
  }
  const W = Math.round(sw * pitch), H = Math.round(sh * pitch), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = (Math.min(sh - 1, Math.floor(y / pitch)) * sw + Math.min(sw - 1, Math.floor(x / pitch))) * 4, d = (y * W + x) * 4;
    const on = small[s + 3] > 0;
    if (!on && bg === "transparent") continue;
    const c = on ? [small[s], small[s + 1], small[s + 2]] : bg;
    for (let k = 0; k < 3; k++) out[d + k] = c[k] + (r() - 0.5) * 12;
    out[d + 3] = 255;
  }
  return { rgba: out, W, H };
}

const sizeOk = (id, part, f = 1, tol = 1) => part && Math.abs(part.w - Math.round(SRC[id].w * f)) <= tol && Math.abs(part.h - Math.round(SRC[id].h * f)) <= tol;
const allIds = PARTS_GRID.cells.filter(Boolean);

// ─── 1. prompt ──────────────────────────────────────────────────────────────────
{
  const p = partsPrompt({ view: DIRECTIONS.right.prompt, height: 54, bg: BACKGROUNDS.transparent, note: "NOTE-XYZ" });
  const order = ["1. HEAD", "2. TORSO", "3. CAPE", "4. EMPTY", "5. NEAR UPPER ARM", "6. NEAR FOREARM", "7. FAR UPPER ARM", "8. FAR FOREARM", "9. NEAR THIGH", "10. NEAR LOWER LEG", "11. FAR THIGH", "12. FAR LOWER LEG"];
  const at = order.map(s => p.indexOf(s));
  check(at.every((v, i) => v >= 0 && (i === 0 || v > at[i - 1])), `提示词：12 格按顺序写全（${at.filter(v => v >= 0).length}/12）`);
  check(/4 columns and 3 rows/.test(p) && /same shape as cell 5/.test(p) && /same shape as cell 10/.test(p), "提示词：4 列 3 行，远侧部件指向近侧那格");
  check(p.includes("about 54 art pixels tall") && p.includes(BACKGROUNDS.transparent) && p.includes("NOTE-XYZ") && p.includes("facing RIGHT") && /No weapon/.test(p), "提示词：高度、背景、备注、朝右、不要武器都在");
  check(!/\s{2,}/.test(p) && p.length < 3200, `提示词：一段话，${p.length} 个字符`);
  const rp = refPicture(REF);
  check(rp.w * rp.h > 0 && Math.max(rp.w, rp.h) >= 400 && Math.max(rp.w, rp.h) <= 640 && rp.rgba[3] === 255, `参考图：白底放大到 ${rp.w}×${rp.h}（×${rp.scale}）`);
}

// ─── 2. cutting: same scale as the standing picture, transparent background ───────
let base = null;
{
  const s = fakeSheet({ pitch: 9.3, seed: 3 });
  const cut = attempt("切图", () => cutParts(s.rgba, s.W, s.H, { refFrame: REF }));
  if (cut) {
    const found = allIds.filter(id => cut.parts[id]);
    check(found.length === 11 && !cut.missing.length && !cut.broken.length && !cut.extra.length, `切图：11 块都找到了（${found.length}，缺 ${cut.missing.join(",") || "无"}，坏 ${cut.broken.map(b => b.id).join(",") || "无"}，多余 ${cut.extra.length}）`);
    check(Math.abs(cut.pixelSize - 9.3) < 0.3 && cut.scale === 1, `切图：像素大小 ${cut.pixelSize.toFixed(2)}（画的是 9.3），大小倍数 ${cut.scale.toFixed(2)}，头的吻合 ${cut.head ? (cut.head.match * 100).toFixed(0) + "%" : "无"}`);
    const wrong = allIds.filter(id => !sizeOk(id, cut.parts[id], 1, 0));
    check(!wrong.length, `切图：每块的大小和原来一样（不一样的：${wrong.map(id => `${id} ${cut.parts[id]?.w}×${cut.parts[id]?.h}/${SRC[id].w}×${SRC[id].h}`).join("，") || "无"}）`);
    const palSet = new Set(PAL);
    const off = allIds.filter(id => cut.parts[id] && paletteOf(cut.parts[id].rgba).some(c => !palSet.has(c)));
    check(!off.length, `切图：颜色都在站立图的调色板里（不在的：${off.join(",") || "无"}）`);
    check(cut.parts.head.cell === 1 && cut.parts.leg_back_lower.cell === 12 && cut.parts.arm_front_lower.cell === 6, "切图：格子号对");
    base = cut;
  }
}

// ─── 3. rig from it ────────────────────────────────────────────────────────────
if (base) {
  const t = Date.now();
  const r = attempt("搭骨骼", () => buildRig(base, REF));
  if (r && r.rig) {
    const rig = r.rig;
    check(r.match >= 0.97 && r.same >= 0.95, `骨骼：站立姿势和站立图像 ${(r.match * 100).toFixed(1)}%，同色像素 ${(r.same * 100).toFixed(1)}%（${Date.now() - t} ms）`);
    check(rig.version === 1 && rig.view === "right" && rig.weaponZ === WEAPON_Z && rig.height === REF.by + 1 && rig.parts.length === 11, `骨骼：格式（高 ${rig.height}，${rig.parts.length} 块）`);
    const specOk = rig.parts.every(p => p.z === PART_SPEC[p.id].z && p.parent === PART_SPEC[p.id].parent);
    const sorted = rig.parts.every((p, i) => i === 0 || p.z >= rig.parts[i - 1].z);
    check(specOk && sorted, "骨骼：父部件和 z 按表来，按 z 排好");
    const by = Object.fromEntries(rig.parts.map(p => [p.id, p]));
    const limbTop = rig.parts.filter(p => /^(arm|leg)_/.test(p.id)).filter(p => p.pivot.y > Math.max(2, p.h * 0.35));
    check(!limbTop.length, `关节：手脚的转点都在上端（不对的：${limbTop.map(p => `${p.id} y=${p.pivot.y}/${p.h}`).join("，") || "无"}）`);
    check(by.head.pivot.y >= by.head.h * 0.7 && by.torso.pivot.y >= by.torso.h * 0.7 && by.cape.pivot.y <= 2, `关节：头的转点在下面（${by.head.pivot.y}/${by.head.h}），躯干的在腰胯（${by.torso.pivot.y}/${by.torso.h}），披风的在上面（${by.cape.pivot.y}）`);
    // children hang on their parent's joint end
    const bad = [];
    for (const p of rig.parts) {
      const par = by[p.parent];
      if (!par) continue;
      if (p.parent !== "torso" && !(p.at.y >= par.h * 0.5 && p.at.y <= par.h + 1)) bad.push(`${p.id} at.y=${p.at.y}/${par.h}`);
      if (p.id === "head" && p.at.y > par.h * 0.3) bad.push(`head at.y=${p.at.y}`);
      if (/^leg_.*_upper$/.test(p.id) && p.at.y < par.h * 0.6) bad.push(`${p.id} at.y=${p.at.y}`);
      if (/^arm_.*_upper$/.test(p.id) && p.at.y > par.h * 0.4) bad.push(`${p.id} at.y=${p.at.y}`);
      if (p.at.x < -2 || p.at.x > par.w + 1) bad.push(`${p.id} at.x=${p.at.x}/${par.w}`);
    }
    check(!bad.length, `关节：子部件挂在父部件的关节那头（不对的：${bad.join("，") || "无"}）`);
    // the hidden far arm is placed by its joints only: still on the shoulder / elbow
    check(by.arm_back_lower.at.y >= by.arm_back_upper.h * 0.5 && r.perPart.arm_back_upper.visible < 0.05, `关节：完全被挡住的远侧手臂也挂在肩和肘上（上臂露出 ${(r.perPart.arm_back_upper.visible * 100).toFixed(0)}%）`);
    check(rig.grip && rig.grip.part === "arm_front_lower" && rig.grip.y >= by.arm_front_lower.h * 0.6, `握点：在近侧前臂的拳头上（${rig.grip && `${rig.grip.x},${rig.grip.y}`} / ${by.arm_front_lower.w}×${by.arm_front_lower.h}）`);
    const rf = restFrame(rig);
    let diff = 0;
    if (rf && r.rest && rf.w === r.rest.w && rf.h === r.rest.h) for (let i = 0; i < rf.rgba.length; i++) diff += rf.rgba[i] !== r.rest.rgba[i];
    else diff = -1;
    check(diff === 0, `restFrame：按 at / pivot 拼出来的和对位置时的一样（${rf ? `${rf.w}×${rf.h}` : "无"}，不同 ${diff}）`);
    const half = rig.parts.every(p => [p.pivot.x, p.pivot.y, p.at.x, p.at.y].every(v => Math.abs(v % 1) === 0.5)) && [rig.grip.x, rig.grip.y].every(v => v % 1 === 0.5);
    check(half, "坐标：pivot / at / grip 都写成像素中心（.5），一个 rig 里统一");
    check(!Object.keys(r.suggest).length, `大小：没有要重定大小的部件（${JSON.stringify(r.suggest)}）`);
    // the same rig drawn by rig.js (the other half of the pipeline) at rest: must be the same picture
    if (rigJs) {
      const out = attempt("rig.js 画站立姿势", () => rigJs.renderPose(rig, {}));
      const a = out && frameFromRegion(out.all.rgba, out.all.w, out.all.h);
      let d = 0;
      if (a && rf && a.w === rf.w && a.h === rf.h) for (let i = 0; i < a.rgba.length; i++) d += a.rgba[i] !== rf.rgba[i];
      else d = -1;
      check(d === 0, `rig.js：renderPose 不转时画出来的和这里拼的一样（${a ? `${a.w}×${a.h}` : "无"}，不同 ${d}）`);
    }
  } else check(false, `骨骼：没搭出来（${r?.warnings?.join("；")}）`);
}

// ─── 4. AI drew everything bigger, on a magenta background, grid not filling the picture ──
{
  const s = fakeSheet({ pitch: 7.4, scale: 1.25, bg: [255, 0, 255], margin: 5, seed: 5 });
  const t = Date.now();
  const r = attempt("放大的部件", () => rigFromSheet(s.rgba, s.W, s.H, { refFrame: REF }));
  if (r) {
    const found = allIds.filter(id => r.cut.parts[id]);
    const wrong = allIds.filter(id => !sizeOk(id, r.cut.parts[id], 1, 1));
    check(found.length === 11 && Math.abs(r.cut.scale - 0.8) < 0.06, `放大：11 块都在（${found.length}），按头缩回 ${r.cut.scale.toFixed(2)}（应该 0.80），像素大小 ${r.cut.aiPixel.toFixed(2)} → ${r.cut.pixelSize.toFixed(2)}`);
    check(!wrong.length, `放大：缩回来的大小差不超过 1 像素（不对的：${wrong.map(id => `${id} ${r.cut.parts[id]?.w}×${r.cut.parts[id]?.h}/${SRC[id].w}×${SRC[id].h}`).join("，") || "无"}）`);
    check(r.rig && r.match >= 0.85, `放大：站立姿势像 ${(r.match * 100).toFixed(1)}%（第 ${r.pass} 遍，${Date.now() - t} ms）`);
  }
}

// ─── 5. one part drawn at another size: the second pass fixes it ─────────────────
{
  const s = fakeSheet({ pitch: 9.3, partScale: { torso: 1.35 }, seed: 9 });
  const r = attempt("躯干画大了", () => rigFromSheet(s.rgba, s.W, s.H, { refFrame: REF }));
  if (r) {
    const first = buildRig(cutParts(s.rgba, s.W, s.H, { refFrame: REF }), REF);
    const tp = r.cut.parts.torso;
    check(r.pass === 2 && r.partScale.torso && r.partScale.torso < 0.85, `单块大小：第一遍发现躯干画大了（建议 ${JSON.stringify(first.suggest)}），第二遍重切（第 ${r.pass} 遍）`);
    check(sizeOk("torso", tp, 1, 1) && r.match > first.match + 0.03, `单块大小：躯干回到 ${tp?.w}×${tp?.h}（原来 ${SRC.torso.w}×${SRC.torso.h}），像 ${(first.match * 100).toFixed(1)}% → ${(r.match * 100).toFixed(1)}%`);
  }
}

// ─── 6. missing cells, something in the empty cell, grid lines ───────────────────
{
  const s = fakeSheet({ pitch: 8.6, omit: ["cape", "arm_front_lower"], extra: true, lines: true, seed: 11 });
  const cut = attempt("缺格子", () => cutParts(s.rgba, s.W, s.H, { refFrame: REF }));
  if (cut) {
    check(cut.missing.includes("cape") && cut.missing.includes("arm_front_lower") && cut.missing.length === 2, `缺格子：报出来了（${cut.missing.join(",")}）`);
    check(cut.extra.some(e => e.cell === 4) && Object.keys(cut.parts).length === 9, `空格里画了东西：报出来了，没当部件（多余 ${cut.extra.map(e => e.cell).join(",")}，部件 ${Object.keys(cut.parts).length}）`);
    check(cut.warnings.some(w => /格子线/.test(w)) && !cut.broken.length, `格子线：去掉了（${cut.warnings.join("；")}）`);
    const r = attempt("缺格子搭骨骼", () => buildRig(cut, REF));
    if (r) {
      const ids = r.rig ? r.rig.parts.map(p => p.id) : [];
      check(r.rig && ids.length === 9 && !ids.includes("cape") && !ids.includes("arm_front_lower") && r.rig.grip === null && r.warnings.some(w => /握点/.test(w)), `缺格子：骨骼照样搭（${ids.length} 块，没有前臂就没有握点，像 ${(r.match * 100).toFixed(1)}%）`);
    }
  }
  // upper arm missing: the forearm has nowhere to hang and is left out (rig-spec.md)
  if (base) {
    const parts = { ...base.parts };
    delete parts.arm_front_upper;
    const r2 = attempt("缺上臂", () => buildRig(parts, REF));
    if (r2) {
      const ids = r2.rig ? r2.rig.parts.map(p => p.id) : [];
      check(r2.rig && !ids.includes("arm_front_lower") && ids.length === 9 && r2.warnings.some(w => /没地方挂/.test(w)), `缺上臂：前臂没地方挂，不放进骨骼（${ids.length} 块；${r2.warnings[0]}）`);
    }
  }
}

// ─── 7. two parts touching ──────────────────────────────────────────────────────
{
  const s = fakeSheet({ pitch: 9.3, touch: true, seed: 13 });
  const cut = attempt("部件连在一起", () => cutParts(s.rgba, s.W, s.H, { refFrame: REF }));
  if (cut) {
    const ok = sizeOk("torso", cut.parts.torso, 1, 1) && sizeOk("cape", cut.parts.cape, 1, 1);
    check(ok && cut.warnings.some(w => /连在一起/.test(w)), `连在一起：按格子线切开（躯干 ${cut.parts.torso?.w}×${cut.parts.torso?.h}，披风 ${cut.parts.cape?.w}×${cut.parts.cape?.h}；${cut.warnings.join("；")}）`);
  }
}

// ─── 8. nothing throws on bad input ─────────────────────────────────────────────
{
  const r = rng(17);
  const noise = new Uint8ClampedArray(200 * 200 * 4).map(() => r() * 255);
  const blob = new Uint8ClampedArray(300 * 300 * 4);
  for (let y = 40; y < 260; y++) for (let x = 60; x < 240; x++) blob.set([200, 50, 50, 255], (y * 300 + x) * 4);
  const cases = [
    ["空图", new Uint8ClampedArray(64 * 64 * 4), 64, 64],
    ["噪点", noise, 200, 200],
    ["8×8", new Uint8ClampedArray(8 * 8 * 4).fill(255), 8, 8],
    ["一整块", blob, 300, 300],
    ["大小不对", new Uint8ClampedArray(10), 100, 100]
  ];
  for (const [name, img, w, h] of cases) {
    const res = attempt(name, () => rigFromSheet(img, w, h, { refFrame: REF }));
    if (res) check(Array.isArray(res.cut.missing) && Array.isArray(res.warnings), `不出错：${name}（找到 ${Object.keys(res.cut.parts).length} 块，${res.rig ? "搭了骨骼" : "没搭骨骼"}；${[...res.cut.warnings, ...res.warnings].slice(0, 2).join("；")}）`);
  }
  const a = attempt("空部件", () => buildRig({}, REF));
  if (a) check(a.rig === null && a.warnings.length, `不出错：没部件（${a.warnings[0]}）`);
  const b = attempt("只有躯干", () => buildRig({ torso: { id: "torso", ...SRC.torso } }, REF));
  if (b) check(b.rig && b.rig.parts.length === 1 && b.rig.grip === null, `不出错：只有躯干（${b.rig?.parts.length} 块，${b.warnings.join("；")}）`);
  const c = attempt("没有站立图", () => buildRig(base, null));
  if (c) check(c.rig && c.rig.parts.length === 11 && c.rest, `不出错：没有站立图，按关节拼（高 ${c.rig?.height}）`);
  check(restFrame(null) === null, "不出错：restFrame(null)");
}

console.log(`\n${fails ? `${fails} 项没通过` : "全部通过"}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
