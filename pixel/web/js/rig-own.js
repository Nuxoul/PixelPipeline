/**
 * 存成我的动作: the frames of an action become a script of the motion library (shared/motion.js, "motion/1"), so that every character with this kind of body can have it, in lengths of its
 * own arms and legs. An action that still is a script of the library is saved as that script, exactly. Poses he made are read back into one: hips, leaning, head, where arms, feet and weapon
 * are, in every frame. A script has no room for everything (parts that were shifted, a part made bigger), and the engine keeps feet on the ground and knees the right way round, so the
 * result is drawn on this figure and compared; what is different is said before he saves. The action itself stays as it is.
 *   scriptFrom(rig, frames, o) → motion     difference(rig, a, b) → { most, mean } in pixels        (pure, also for the test)
 * rig.js calls createOwn(R): keep() = the button
 */
import { h, api, modal, toast } from "./util.js";
import * as RG from "/shared/rig.js";
import { motionFrames, motionUnits, cleanMotion } from "/shared/motion.js";
import { kindOf } from "/shared/bodies.js";

const DEG = Math.PI / 180, wrap = a => ((a % 360) + 540) % 360 - 180, r3 = v => Math.round(v * 1000) / 1000 + 0, num = v => Number(v) || 0;
const { restDirection, wideOf, walkerOf, ankleFor, heldOf } = RG.motionTools, { ankleOf } = RG.templateTools, SIDES = { near: "front", far: "back" };
export const MOST = 24;

/** the next angle without going the long way round: 170 → -175 is 185 */
const on = (last, v) => (last === null ? v : last + wrap(v - last));

/** where the ankle of a leg is: its foot's joint, or the end of a shin with the foot on it */
function ankle(rig, fk, s) {
  if (fk[`foot_${s}`]) return { x: fk[`foot_${s}`].x, y: fk[`foot_${s}`].y, turn: fk[`foot_${s}`].angle };
  const lo = rig.parts.find(p => p.id === `leg_${s}_lower`), q = fk[`leg_${s}_lower`];
  if (!lo || !q) return null;
  const a = ankleOf(lo), c = Math.cos(q.angle * DEG), n = Math.sin(q.angle * DEG);
  return { x: q.x + c * a.x - n * a.y, y: q.y + n * a.x + c * a.y, turn: null };
}

function humanKeys(rig, frames, weapon) {
  const W = walkerOf(rig), wide = Math.max(1, wideOf(rig)), thing = weapon ? null : heldOf(rig), swaps = Boolean(thing?.blade && thing.side === "back");   // (a sword drawn in the far hand: the script's near arm is his far one)
  const { L } = motionUnits(rig), rest = RG.forwardKinematics(rig, {}), info = RG.restInfo(rig), hips = ["front", "back"].map(s => rest[`leg_${s}_upper`] || ankle(rig, rest, s)).filter(Boolean), mid = hips.length ? hips.reduce((a, v) => a + v.x, 0) / hips.length : rest.torso.x;
  const last = { near: null, far: null, weapon: null }, home = Object.fromEntries(Object.entries(SIDES).map(([k, s]) => [k, ankle(rig, rest, s)])), still = p => !num(p.x) && !num(p.y) && Object.values(p.rot || {}).every(v => Math.abs(num(v)) < 0.5);
  return frames.map((pose, i) => {
    const fk = RG.forwardKinematics(rig, pose), k = { f: i + 1, ease: "linear" };
    if (still(pose)) return { ...k, hips: [0, 0], lean: 0, head: 0, turn: 0, lie: false, weapon: "auto", near: { arm: "rest", foot: "rest" }, far: { arm: "rest", foot: "rest" } };
    const tilt = wrap(fk.torso.angle), over = Math.abs(tilt) > 62, box = RG.posePlacements(rig, pose).list.filter(m => m.spr.w), low = Math.max(...box.map(m => m.y + m.spr.h)) - 1, up = info.by - low;
    const lean = over ? 0 : tilt;
    k.hips = [r3(num(pose.x) / L), r3(-num(pose.y) / L)];
    k.lean = Math.round(lean); k.turn = over ? Math.round(tilt) : 0; k.lie = over && up < 0.05 * L && Math.abs(num(pose.y)) > 0.25 * L;
    if (up > 0.03 * L) k.air = true;
    if (fk.head) k.head = Math.round(wrap(fk.head.angle - (over ? tilt : 0)) - (lean > 15 ? (lean - 15) * 0.4 : lean < -20 ? (lean + 20) * 0.5 : 0));
    // (shoulders turned towards us or away: both go along, the near one further)
    const sh = num(pose.shift?.arm_front_upper?.x ?? (fk.arm_front_upper ? 0 : pose.shift?.arm_front_lower?.x));
    k.twist = Math.round(Math.asin(Math.max(-0.98, Math.min(0.98, sh / wide))) / DEG);
    for (const [side, s] of Object.entries(SIDES)) {
      const o = {}, u = `arm_${s}_upper`, l = `arm_${s}_lower`, first = fk[u] ? u : fk[l] ? l : null;
      if (first) {
        const base = over ? tilt : 0, du = restDirection(rig, first) + fk[first].angle - base, a = on(last[side], 90 - du), two = first === u && fk[l], b = two ? wrap(du - (restDirection(rig, l) + fk[l].angle - base)) : 0;
        last[side] = a; o.arm = [r3(a), r3(Math.max(0, b))];
      }
      const q = ankle(rig, fk, s), at = home[side];
      if (q && at) {
        if (over) {   // (counted from the hips, in the body's own directions)
          const hx = mid + num(pose.x), hy = rest.torso.y + num(pose.y), c = Math.cos(-tilt * DEG), n = Math.sin(-tilt * DEG), x = q.x - hx, y = q.y - hy; o.foot = [r3((c * x - n * y) / L), r3(Math.max(0, (at.y - (rest.torso.y + n * x + c * y)) / L))];
        } else {
          const y = (at.y - q.y) / L, pic = box.find(m => m.id === `foot_${s}`), down = pic ? pic.y + pic.spr.h - 1 >= info.by - 1 : y < 0.03, pitch = q.turn === null ? null : Math.abs(wrap(q.turn)) > 2 ? Math.round(-wrap(q.turn)) : 0, leg = W?.[s];
          // (on its toes or its heel it stands too: the engine counts from where it would be flat)
          const flat = down && pitch && leg ? ankleFor(leg, { dx: 0, pitch }).x - leg.ankle.x : 0;
          o.foot = [r3((q.x - flat - mid) / L), down ? 0 : r3(Math.max(0.02, y))];
          if (pitch !== null) o.pitch = pitch;
        }
      }
      k[side] = o;
    }
    if (swaps && k.near.arm && k.far.arm) [k.near.arm, k.far.arm] = [k.far.arm, k.near.arm];
    const hand = weapon && RG.handFor(rig, pose, {});
    if (hand) { last.weapon = on(last.weapon, hand.angle); k.weapon = Math.round(last.weapon); }
    else if (!weapon) {
      const m = thing;
      if (m && fk[m.id]) { last.weapon = on(last.weapon, m.dir + fk[m.id].angle); k.weapon = Math.round(last.weapon); }
    }
    return k;
  });
}

function bodyKeys(rig, frames) {
  const info = RG.restInfo(rig), H = num(rig.height) || info.height || 54, root = rig.parts.find(p => !p.parent)?.id, last = {};
  return frames.map((pose, i) => {
    const low = Math.max(...RG.posePlacements(rig, pose).list.filter(m => m.spr.w).map(m => m.y + m.spr.h)) - 1, parts = {}, size = {};
    for (const p of rig.parts) { const v = num(pose.rot?.[p.id]); last[p.id] = on(last[p.id] ?? null, v); if (p.id !== root || Math.abs(v) < 360) parts[p.id] = r3(last[p.id]); const z = pose.size?.[p.id]; size[p.id] = [r3(num(z?.w) / p.w), r3(num(z?.h) / p.h)]; }
    return { f: i + 1, ease: "linear", hips: [r3(num(pose.x) / (0.4 * H)), r3(-num(pose.y) / (0.4 * H))], parts, ...(Object.values(size).some(v => v[0] || v[1]) || i === 0 ? { size } : { size }), ...(low < info.by - 1 ? { air: true } : {}) };
  });
}

/** a key says only what is different from the one before */
function shorter(keys) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), was = {};
  return keys.map(k => { const o = { f: k.f, ease: k.ease }; for (const [n, v] of Object.entries(k)) if (n !== "f" && n !== "ease" && (n === "air" || !same(v, was[n]))) { o[n] = v; was[n] = v; } return o; });
}

/** o: { name, about, kind, fps, loop, weapon (what he holds), hit: [frames from 1] } */
export function scriptFrom(rig, frames, { name = "我的动作", about = "", kind = "other", fps = 12, loop = false, weapon = null, hit = [] } = {}) {
  const body = rig.body || "human", keys = body === "human" ? humanKeys(rig, frames, weapon) : bodyKeys(rig, frames), n = frames.length;
  return { format: "motion/1", body, id: "", name, about, kind, frames: Math.max(2, n), fps, loop, hit: hit.length ? hit : kind === "attack" ? [Math.max(1, Math.round(n * 0.55))] : [], ...(body === "human" && kind === "attack" && keys.some(k => typeof k.weapon === "number") ? { needs: "weapon" } : {}), keys: shorter(keys) };
}

/** how far apart the joints are, in pixels of the figure: the farthest one and the mean, over all frames */
export function difference(rig, a, b) {
  let most = 0, sum = 0, n = 0;
  a.forEach((p, i) => { const x = RG.forwardKinematics(rig, p), y = RG.forwardKinematics(rig, b[i] || b.at(-1)); for (const id of Object.keys(x)) { if (/^(cape|skirt|mantle)/.test(id)) continue; const d = Math.hypot(x[id].x - y[id].x, x[id].y - y[id].y); most = Math.max(most, d); sum += d; n++; } });
  return { most, mean: n ? sum / n : 0 };
}

export function createOwn(R) {
  async function keep() {
    const s = R.state(), act = s.act, an = s.doc.anims[act], info = R.actionInfo(act), frames = R.framesOf(act), rig = R.rigNow(), weapon = R.weaponNow() || null, kind = { walk: "move", swing: "attack", idle: "idle", death: "death" }[R.kindOfAct(act)] || R.kindOfAct(act);
    if (frames.length < 2) { toast("只有一帧，不是动作。先加几帧再存", "err"); return; }
    if (frames.length > MOST) { toast(`「我的动作」最多 ${MOST} 帧，这个有 ${frames.length} 帧。先删掉几帧`, "err"); return; }
    let motion = null, exact = false, far = null;
    try {
      // (nobody changed it: it is in the library already, word for word)
      if (!an.frames && /^(preset|mine):/.test(an.template || "")) { motion = (await api(`/api/motions/${encodeURIComponent(an.template)}?body=${s.doc.body}`)).motion; exact = true; }
      else {
        const K = kindOf({ body: s.doc.body }), old = an.template && /^(preset|mine):/.test(an.template) ? (await api(`/api/motions/${encodeURIComponent(an.template)}?body=${s.doc.body}`).catch(() => null))?.motion : null;
        motion = scriptFrom(rig, frames, { name: info.name, kind: ["move", "attack", "idle", "death", "other"].includes(kind) ? kind : "other", fps: an.fps, loop: an.loop, weapon, hit: (old?.hit || []).filter(n => n <= frames.length) });
        const c = cleanMotion(motion, K);
        if (!c.motion) throw new Error(c.problems[0] || "这些姿势变不成动作");
        far = difference(rig, frames, motionFrames(rig, c.motion, { weapon: weapon || undefined }).frames);
      }
    } catch (err) { toast(`存不了：${err.message}`, "err"); return; }
    if (R.state() !== s) return;
    const m = modal("存成我的动作"), H = rig.height || 54, off = far ? far.most / H : 0, inp = h("input", { class: "inp", value: exact ? `${motion.name} 副本` : info.name, maxlength: "40", "data-field": "own-name" }), say = h("div", { class: "muted small", "data-off": far ? far.most.toFixed(1) : "0" });
    say.textContent = exact ? "这个动作没改过，原样存一份。" : off < 0.06 ? "存的是每一帧的姿势，按身高比例记，高矮不一样的人物也能用。" : `存的是每一帧的姿势，按身高比例记。放回这个人物身上，最多会差 ${Math.round(far.most)} 像素（${off > 0.15 ? "差得比较多：" : ""}挪过位置、改过大小的部件存不进去，脚会自动踩到地上）。`;
    const go = async () => {
      const name = inp.value.trim() || info.name;
      m.close();
      try { const r = await api("/api/motions", { method: "POST", body: { motion: { ...motion, id: "", name } } }); await R.saved(r.key); toast(`存好了：「${r.motion.name}」，在「换动作 / AI…」的「我的」里`, "ok"); } catch (err) { toast(`没存上：${err.message}`, "err"); }
    };
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } });
    m.body.append(h("div", { class: "stack-sm", "data-screen": "own-motion" }, h("label", { class: "field" }, h("span", {}, "名字"), inp), say, h("div", { class: "muted small" }, "这里的动作不变。")),
      h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "取消"), h("button", { class: "btn primary", "data-act": "own-go", onclick: go }, "存下来")));
    inp.focus(); inp.select();
  }
  return { keep };
}
