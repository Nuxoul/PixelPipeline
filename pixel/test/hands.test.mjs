// node pixel/test/hands.test.mjs — hand anchor points (挂点) helpers
import { guessHand, mirrorHand, handToFrame, frameToHand, cleanHand, defaultGrip, weaponMatrix, normAngle, weaponAim, weaponTurn } from "../shared/hands.js";
import { mirrorFrame, frameFromRegion, canvasFor } from "../shared/character.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// a 20×30 figure: body 8..11, hands at waist height like a big-headed character: an arm sticking out to the right
// at rows 17..19 (x up to 16) and to the left (x from 3) at rows 20..21
const W = 20, H = 30, rgba = new Uint8ClampedArray(W * H * 4);
const put = (x, y) => rgba.set([200, 80, 60, 255], (y * W + x) * 4);
for (let y = 2; y < 30; y++) for (let x = 8; x < 12; x++) put(x, y);
for (let y = 17; y < 20; y++) for (let x = 12; x <= 16; x++) put(x, y);
for (let y = 20; y < 22; y++) for (let x = 3; x < 8; x++) put(x, y);
const f = frameFromRegion(rgba, W, H);   // cropped to the figure: x − 3, y − 2

{
  const r = guessHand(f, "right");
  const abs = { x: f.ax + 0.5 + r.dx, y: f.by + 1 + r.dy };
  check(near(abs.x, 12.5) && abs.y >= 15 && abs.y <= 18 && r.angle === -45 && !r.behind, `朝右：手在右边伸出的胳膊尖上（${abs.x}, ${abs.y}）`);
  const d = guessHand(f, "down");
  const absD = { x: f.ax + 0.5 + d.dx, y: f.by + 1 + d.dy };
  check(near(absD.x, 1.5) && absD.y >= 18 && absD.y <= 20 && d.angle === -135, `正面：手在画面左边（人物的右手）（${absD.x}, ${absD.y}）`);
  check(guessHand(f, "up").behind === true, "背面：武器默认画在身体后面");
  // left = mirror of right
  const l = guessHand(mirrorFrame(f), "left"), rr = guessHand(f, "right");
  check(near(l.dx, -rr.dx) && near(l.dy, rr.dy) && l.flip === true && near(l.angle, normAngle(-rr.angle)), `朝左的猜测 = 朝右的镜像（${JSON.stringify(l)}）`);
}

{
  const h = { dx: 3.5, dy: -12, angle: 30, flip: false, behind: false };
  const m2 = mirrorHand(mirrorHand(h));
  check(near(m2.dx, h.dx) && near(m2.angle, h.angle) && m2.flip === h.flip, "镜像两次回到原样");
  const cv = canvasFor([f], 2);
  const p = handToFrame(h, cv), back = frameToHand(p, cv, h);
  check(near(back.dx, h.dx) && near(back.dy, h.dy), `换成帧坐标再换回来不变（${p.x}, ${p.y}）`);
  check(cleanHand({ dx: "x", angle: 400 }).angle === 40 && cleanHand(null) === null, "乱数据能整理成合法的挂点");
}

{
  // weapon 10×4 pointing right, grip at (2, 2)
  const grip = defaultGrip(10, 4);
  check(near(grip.x, 2) && near(grip.y, 2), `默认握点在左边五分之一、中间（${grip.x}, ${grip.y}）`);
  const hand = { x: 30, y: 40, angle: 90, flip: false, behind: false };
  const m = weaponMatrix(hand, grip);
  const [gx, gy] = apply(m, grip.x, grip.y), [tx, ty] = apply(m, 10, 2);
  check(near(gx, 30) && near(gy, 40), "握点正好落在手上");
  check(near(tx, 30) && near(ty, 48), `转 90 度时武器尖朝下（${tx.toFixed(2)}, ${ty.toFixed(2)}）`);
  // mirrored frame: the weapon drawn on the mirrored hand is the mirror image of the original drawing
  const FW = 40, src = { dx: 5, dy: -10, angle: 30, flip: false, behind: false };
  const cv = { cx: 19, base: 38 };
  const cvM = { cx: FW - 1 - 19, base: 38 };
  const A = weaponMatrix(handToFrame(src, cv), grip), B = weaponMatrix(handToFrame(mirrorHand(src), cvM), grip);
  let ok = true;
  for (const [x, y] of [[0, 0], [10, 0], [10, 4], [3, 1]]) {
    const [ax, ay] = apply(A, x, y), [bx, by] = apply(B, x, y);
    if (!near(bx, FW - ax, 0.01) || !near(by, ay, 0.01)) ok = false;
  }
  check(ok, "镜像帧上画出的武器正好是原来那张的镜像");
}

{
  // a diagonal sword icon 16×16: handle bottom-left, tip top-right
  const W = 16, img = new Uint8ClampedArray(W * W * 4);
  for (let k = 1; k < 15; k++) img.set([200, 200, 210, 255], ((15 - k) * W + k) * 4);
  const grip = { x: 2.5, y: 13.5 };
  check(weaponAim(img, W, W, grip) === -45, `斜着画的剑认出是朝右上（${weaponAim(img, W, W, grip)}°）`);
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const hand = { x: 20, y: 30, angle: 0, flip: false, behind: false };
  const m = weaponMatrix(hand, grip, -45), [gx, gy] = apply(m, grip.x, grip.y), [tx, ty] = apply(m, 14.5, 1.5);
  check(Math.abs(gx - 20) < 0.01 && Math.abs(gy - 30) < 0.01 && Math.abs(ty - 30) < 0.6 && tx > 30, `挂点角度 0：斜剑转平，剑尖朝右（${tx.toFixed(1)}, ${ty.toFixed(1)}）`);
  check(weaponTurn({ angle: -45 }, -45) === 0 && weaponTurn({ angle: -135 }, -45) === -90 && weaponTurn({ angle: 45, flip: true }, -45) === 0, "默认角度配斜剑只转 0° 或 90°（像素不碎）");
  // mirrored frame with an aim: still the mirror image of the original drawing
  const FW = 40, src = { dx: 5, dy: -10, angle: -45, flip: false, behind: false };
  const A = weaponMatrix(handToFrame(src, { cx: 19, base: 38 }), grip, -45), B = weaponMatrix(handToFrame(mirrorHand(src), { cx: FW - 1 - 19, base: 38 }), grip, -45);
  let ok = true;
  for (const [x, y] of [[0, 0], [16, 0], [16, 16], [3, 7]]) { const [ax, ay] = apply(A, x, y), [bx, by] = apply(B, x, y); if (Math.abs(bx - (FW - ax)) > 0.01 || Math.abs(by - ay) > 0.01) ok = false; }
  check(ok, "有武器方向时，镜像帧上的武器还是原来的镜像");
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
