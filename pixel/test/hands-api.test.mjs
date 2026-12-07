// node pixel/test/hands-api.test.mjs — 挂点 on the server: work cells keep `hands`, saved animations keep `hands`,
// weapon assets keep `grip` (PATCH /api/assets/:id). No real server, no network: the route is called directly.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createStore } from "../lib/store.mjs";
import { handleCharacterApi } from "../lib/character-routes.mjs";
import { encodePng, decodePng, dataUrlToBuffer } from "../lib/png.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "pp-hands-"));
const store = createStore(DATA);
const pngUrl = (w, h) => {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([200, 80, 60, 255], i * 4);
  return "data:image/png;base64," + encodePng(w, h, rgba).toString("base64");
};
const ctx = {
  store,
  sendJson: (res, status, obj) => { res.status = status; res.body = obj; },
  readJsonBody: async req => req.body,
  pngFromDataUrl: s => { const buf = dataUrlToBuffer(s); const { w, h } = decodePng(buf); return { buf, w, h }; }
};
async function call(method, p, body) {
  const res = {};
  await handleCharacterApi({ method, body }, res, new URL("http://x" + p), ctx);
  return res;
}

try {
  const char = store.createAsset({ name: "人", kind: "character" }, dataUrlToBuffer(pngUrl(4, 6)), null, { w: 4, h: 6 });

  // ── work file: hands per cell, cut to the frame count, cleaned
  let r = await call("PUT", `/api/character/${char.id}/work`, {
    settings: {}, actions: [], prompts: {}, directions: {},
    cells: {
      "walk|right": { png: pngUrl(8, 6), frameW: 4, frameH: 6, count: 2, cx: 2, base: 5, hands: [
        { dx: 1.234, dy: -3, angle: 30, flip: false, behind: true },
        { dx: "x", dy: 1e9, angle: 400, flip: 1 },
        { dx: 9, dy: 9, angle: 0 }
      ] },
      "walk|left": { png: pngUrl(8, 6), frameW: 4, frameH: 6, count: 2, cx: 2, base: 5, hands: "nope" }
    }
  });
  check(r.status === 200, `存工作文件成功（${r.status}）`);
  const work = JSON.parse(fs.readFileSync(path.join(store.assetDir(char.id), "char", "work.json"), "utf8"));
  const hr = work.cells["walk|right"].hands;
  check(Array.isArray(hr) && hr.length === 2, `多出来的挂点去掉了，只留 2 个（${hr?.length}）`);
  check(hr?.[0].dx === 1.23 && hr[0].dy === -3 && hr[0].angle === 30 && hr[0].behind === true && hr[0].flip === false, `第 1 个原样留下（${JSON.stringify(hr?.[0])}）`);
  check(hr?.[1].dx === 0 && hr[1].dy === 4096 && hr[1].angle === 40 && hr[1].flip === true, `乱数据整理好了（${JSON.stringify(hr?.[1])}）`);
  check(!("hands" in work.cells["walk|left"]), "不是数组的挂点不存");
  r = await call("GET", `/api/character/${char.id}/work`);
  check(r.body?.work?.cells?.["walk|right"]?.hands?.length === 2, "读回来挂点还在");

  // ── saved animations: one hand per frame, frame pixels
  const anim = (extra) => ({ actionId: "walk", actionName: "移动", direction: "right", directionName: "右", fps: 10, loop: true, png: pngUrl(8, 6), frameW: 4, frameH: 6, count: 2, cx: 2, base: 5, ...extra });
  r = await call("PUT", `/api/character/${char.id}/animations`, { animations: [
    anim({ hands: [{ x: 3.5, y: 2.5, angle: -90, flip: false, behind: false }, { x: 1e9, y: NaN, angle: 190, flip: "yes", behind: 0 }] }),
    { ...anim({ hands: [{ x: 1, y: 1 }] }), direction: "left" }
  ] });
  check(r.status === 200, `存动画成功（${r.status} ${r.body?.error || ""}）`);
  const a0 = r.body.asset.animations.find(x => x.direction === "right"), a1 = r.body.asset.animations.find(x => x.direction === "left");
  check(a0?.hands?.length === 2 && a0.hands[0].x === 3.5 && a0.hands[0].y === 2.5 && a0.hands[0].angle === -90, `动画的挂点存下来了（${JSON.stringify(a0?.hands?.[0])}）`);
  check(a0?.hands?.[1].x === 8 && a0.hands[1].y === 3 && a0.hands[1].angle === -170 && a0.hands[1].flip === true && a0.hands[1].behind === false, `超范围的数夹回来了（${JSON.stringify(a0?.hands?.[1])}）`);
  check(a1 && !("hands" in a1), "挂点个数和帧数对不上就不存（动画照样存）");
  check(store.readAsset(char.id).animations.find(x => x.direction === "right")?.hands?.length === 2, "素材文件里也有");

  // ── weapon grip
  const sword = store.createAsset({ name: "剑", kind: "weapon" }, dataUrlToBuffer(pngUrl(12, 4)), null, { w: 12, h: 4 });
  let s = store.updateAsset(sword.id, { grip: { x: 2.555, y: -3 } });
  check(s.grip?.x === 2.56 && s.grip?.y === 0, `握点存下来了，负数夹到 0（${JSON.stringify(s.grip)}）`);
  s = store.updateAsset(sword.id, { grip: { x: "a", y: 1 } });
  check(s.grip?.x === 2.56, "不是数的握点不改");
  s = store.updateAsset(sword.id, { name: "长剑" });
  check(s.grip?.x === 2.56 && s.name === "长剑", "只改名字时握点不动");
  s = store.updateAsset(sword.id, { grip: { x: 99999, y: 1 } });
  check(s.grip?.x === 4096, "太大的数夹到 4096");
  s = store.updateAsset(sword.id, { grip: null });
  check(!("grip" in s) && !("grip" in store.readAsset(sword.id)), "grip: null 清掉握点");
} catch (e) { fails++; console.log("ERR", e.stack); }
finally { fs.rmSync(DATA, { recursive: true, force: true }); }

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
