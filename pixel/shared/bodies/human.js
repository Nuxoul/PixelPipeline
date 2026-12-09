/**
 * 人: the side-view human. Everything about it was there before there were other kinds and still is where it was: the cut in slice.js
 * (a net, seer.js), the actions in rig.js, the first version of them in rig-old.js. This only gives it the shape every kind has
 * (docs/体型-接口约定.md).
 */
import * as S from "../slice.js";
import { HUMAN } from "../seer.js";
import { animationFor, isRobe, TEMPLATE_VERSION } from "../rig.js";
import { oldAnimationFor } from "../rig-old.js";
import { kind } from "./kind.js";

/** what a joint is called next to the name of its part (a figure in a long robe has no thighs: its lower legs are the shoes, they turn at the ankle) */
const knee = side => has => (has(`leg_${side}_upper`) ? "膝盖" : "脚踝");
const AT = {
  neck: "脖子", waist: "腰（全身的根）", shoulder_front: "肩", shoulder_back: "肩", elbow_front: "肘", elbow_back: "肘",
  hip_front: "胯", hip_back: "胯", knee_front: knee("front"), knee_back: knee("back"), ankle_front: "脚踝", ankle_back: "脚踝", cape: "披风 / 长发挂的地方", mantle: "披风前片搭着的地方", held: "手握着的地方", held_front: "手握着的地方"
};
const near = (a, b) => Boolean(a && b) && Math.hypot(a.x - b.x, a.y - b.y) < 0.01;

/** the end of a forearm changed (its hand was painted to it, or taken away): the hand joint goes there too, unless he put that joint somewhere himself */
function follow(frame, had, now, J, theirs) {
  const out = {};
  for (const side of ["front", "back"]) {
    const id = `hand_${side}`, v = human.label[`arm_${side}_lower`];
    if (!J[id] || near(J[id], J.held) || near(J[id], J.held_front) || !now.some((l, i) => l !== had[i] && (l === v || had[i] === v))) continue;
    const before = S.handOf(frame, had, J, side), after = S.handOf(frame, now, J, side);
    if (after && !near(before, after) && (near(J[id], before) || theirs(id))) out[id] = after;
  }
  return out;
}

/** stands upright, higher than wide, and has a neck, or legs apart, or sleeves: anything but a plain lump */
function looksLike(P) {
  const { w, op, y0, y1, H } = P, W = P.x1 - P.x0 + 1, rows = [], part = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
  for (let y = y0; y <= y1; y++) { let n = 0, runs = 0; for (let x = 0; x < w; x++) if (op[y * w + x]) { n++; if (!x || !op[y * w + x - 1]) runs++; } rows.push({ n, runs }); }
  const seg = (a, b) => rows.slice(Math.floor(a * H), Math.max(Math.floor(a * H) + 1, Math.floor(b * H))), head = Math.max(...seg(0.05, 0.35).map(r => r.n)), neck = Math.min(...seg(0.2, 0.5).map(r => r.n)), body = Math.max(...seg(0.35, 0.8).map(r => r.n));
  const waist = part(1 - neck / Math.max(1, Math.min(head, body)), 0.02, 0.2), legs = seg(0.75, 0.97).filter(r => r.runs === 2).length / Math.max(1, seg(0.75, 0.97).length);
  return { score: Math.min(part(H / W, 0.8, 1.15), Math.max(waist, legs, 0.35)), why: "站着的，比较高" };
}

export const human = kind({
  id: "human", name: "人", about: "有头、身体、胳膊、腿的，穿长袍的也算", pieces: "头、身体、披风、胳膊、腿",
  root: "torso", parts: S.SLICE_PARTS, joints: S.SLICE_JOINTS.map(j => ({ ...j, at: AT[j.id] || "关节" })), hands: true, gripJoint: "hand_front", first: "arm_front_upper",
  // bending the upper body: the legs keep their direction
  stays: { text: "只转上半身，腿不跟着转", title: "勾着：只有上半身弯腰、后仰；不勾：连腿一起整个人转（比如倒地）", parts: rig => rig.parts.filter(q => q.parent === "torso" && (/^leg_/.test(q.id) || (q.id === "skirt" && isRobe(rig)))).map(q => q.id) },
  templates: [["walk", "走路"], ["idle", "待机（喘气）"], ["swing", "挥砍"], ["death", "倒地"]],
  fields: { skirt: ["bend"], cape: ["bend"] },
  version: S.CUT_VERSION, pics: S.PICS, templateVersion: TEMPLATE_VERSION, net: HUMAN,
  ready: S.ready, note: S.cutNote, cutVersion: S.cutVersion,
  guessJoints: S.guessJoints, guessLabels: S.guessLabels, rigFromLabels: S.rigFromLabels, checkCut: S.checkCut, cleanLabels: S.cleanLabels, pieceAt: S.pieceAt,
  animationFor, oldAnimationFor, follow, looksLike
});
