/**
 * 骨骼: the feet of a frame (as drawn, or pointing forward) and the pictures of the forward feet. docs/脚的朝向.md, what is worked out: shared/feet.js
 * S.doc.sides: { <foot>: key } = pictures he drew, imported or had drawn (S.sidePics: key → { rgba, w, h, pivot, own: true }); without an entry the one from the cut counts.
 * Everything is one step of undo, like the rest of the page. rig.js calls createFeet() once, H: what it lends us.
 */
import { h, toast, modal, generateImages } from "./util.js";
import { loadRgba, rgbaToCanvas, rgbaToDataUrl, enlargeToDataUrl, fileToDataUrl } from "./imageio.js";
import { servicePicker } from "./widgets.js";
import { icon } from "./icons.js";
import * as F from "/shared/feet.js";
import * as C from "/shared/character.js";
import * as D from "/shared/char-draw.js";
import { sideFoot } from "/shared/slice.js";
import { autoLook } from "/shared/rig.js";

export function createFeet(H) {
  let S = null;
  const FEET = ["foot_front", "foot_back"], name = id => (id === "foot_front" ? "近侧的脚" : "远侧的脚");
  const keyOf = p => { let n = 5381; for (const v of p.rgba) n = ((n * 33) ^ v) >>> 0; return `${p.w}x${p.h}@${p.pivot.x},${p.pivot.y}:${n.toString(36)}`; };
  const keep = p => { const k = keyOf(p); S.sidePics.set(k, { ...p, own: true }); return k; };
  const has = () => !S.doc.body || S.doc.body === "human" ? F.feetOf(H.rigNow()) : [];
  const how = () => ({ act: H.kindOfAct(S.act), loop: Boolean(S.doc.anims[S.act]?.loop) });
  const autoNow = () => autoLook(H.rigNow(), H.framesOf(), how())[S.frame] || {};
  const setSides = (sides, text) => { H.edit(d => { d.sides = { ...(d.sides || {}) }; for (const [id, p] of Object.entries(sides)) if (p) d.sides[id] = keep(p); else delete d.sides[id]; if (!Object.keys(d.sides).length) delete d.sides; refreshLooks(d); }); if (text) toast(text, "ok"); };
  /** a foot has got its forward picture: frames that are on automatic use it, also in actions he changed (they had nothing to choose from before) */
  function refreshLooks(d) {
    const rig = H.rigNow();
    for (const [act, a] of Object.entries(d.anims)) if (a.frames) a.frames = F.autoFeet(rig, a.frames, { act: H.kindOfAct(act), loop: Boolean(a.loop), all: false });
  }

  // ── the pictures ──

  async function load(s, parts) {
    S = s;
    s.sidePics = new Map(); s.savedSides = {};
    const sides = {}, disk = {};
    for (const p of parts) if (p.side?.url) {
      const im = await loadRgba(p.side.url), q = { rgba: im.rgba, w: im.w, h: im.h, pivot: p.side.pivot };
      if (p.side.own) sides[p.id] = s.savedSides[p.id] = keep(q); else disk[p.id] = q;
    }
    s.sideSaved = new Set(parts.filter(p => p.side).map(p => p.id));
    s.sideDisk = disk;   // (parts of an AI sheet: there is no cut to make them from)
    return Object.keys(sides).length ? sides : null;
  }
  /** the part with the forward picture that counts */
  const dress = (p, cut) => { if (!FEET.includes(p.id)) return p; const k = S.doc.sides?.[p.id], side = (k && S.sidePics.get(k)) || (cut ? p.side : S.sideDisk?.[p.id]) || null, { side: _, ...rest } = p; return side ? { ...rest, side } : rest; };
  /** what a save has to tell the server about this part: nothing when its picture is the one it has */
  function toSave(p, sides) {
    // (an automatic one that isn't saved yet goes along)
    if (!FEET.includes(p.id) || ((sides?.[p.id] || "") === (S.savedSides[p.id] || "") && (!p.side || S.sideSaved.has(p.id)))) return {};
    return { side: p.side ? { w: p.side.w, h: p.side.h, pivot: p.side.pivot, own: Boolean(p.side.own), png: rgbaToDataUrl(p.side.rgba, p.side.w, p.side.h) } : null };
  }
  const saved = (s, sides, parts) => { s.savedSides = { ...(sides || {}) }; s.sideSaved = new Set(parts.filter(p => p.side).map(p => p.id)); };
  /** parts of an AI sheet: from the other foot (a cut skeleton has them from its cut) */
  const fill = (rig, cut) => (cut ? rig : F.withSides(rig));
  /** a skeleton from before: it has forward feet now, said once */
  function news() { const k = `feet:${S.id}`; if (H.rigNow().parts.some(p => p.side && !p.side.own && !S.sideSaved.has(p.id)) && !H.seen().includes(k)) { H.setSeen(k); toast("脚：动起来时会自动朝前", "ok"); } }

  async function paint(id) {
    const s = S, rig = H.rigNow(), p = rig.parts.find(q => q.id === id), side = p.side || { rgba: p.rgba, w: p.w, h: p.h, pivot: p.pivot }, M = 4, W = side.w + 2 * M, Hh = side.h + 2 * M, big = new Uint8ClampedArray(W * Hh * 4);
    for (let y = 0; y < side.h; y++) big.set(side.rgba.subarray(y * side.w * 4, (y + 1) * side.w * 4), ((y + M) * W + M) * 4);
    const { openEditor } = await import("./editor.js"), r = await openEditor({ rgba: big, w: W, h: Hh, palette: C.paletteOf(s.stand.rgba), title: `画${name(id)}：脚尖朝右` });
    if (!r || S !== s) return;
    if (r.w !== W || r.h !== Hh) { const f = C.frameFromRegion(r.rgba, r.w, r.h), q = f && sideFoot(rig, id, { rgba: f.rgba, w: f.w, h: f.h }, { own: true }); if (!q) return toast("图是空的，没有换", "err"); return setSides({ [id]: q }, "换好了"); }
    let x0 = W, y0 = Hh, x1 = -1, y1 = -1;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (r.rgba[(y * W + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) return toast("图是空的，没有换", "err");
    const w = x1 - x0 + 1, hh = y1 - y0 + 1, out = new Uint8ClampedArray(w * hh * 4);
    for (let y = 0; y < hh; y++) out.set(r.rgba.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + w) * 4), y * w * 4);
    setSides({ [id]: { rgba: out, w, h: hh, pivot: { x: side.pivot.x + M - x0, y: side.pivot.y + M - y0 } } }, "换好了");   // (the ankle stays on its pixel)
  }
  function pickFile(id) {
    const s = S, inp = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", "data-field": "foot-file", style: { display: "none" }, onchange: async () => {
      const f = inp.files[0]; inp.remove();
      if (!f) return;
      try { const raw = await loadRgba(await fileToDataUrl(f)); if (S === s) setSides({ [id]: one(raw, id) }, "换好了"); } catch (err) { toast(`这张图用不了：${err.message}`, "err"); }
    } });
    document.body.append(inp); inp.click();
  }
  const one = (raw, id) => { const rig = H.rigNow(), only = { ...rig, parts: rig.parts.filter(p => !FEET.includes(p.id) || p.id === id).map(p => (p.id === id ? { ...p, side: null } : p)) }; return F.footSides(only, raw, C.paletteOf(S.stand.rgba))[id]; };

  // ── drawn by the image service ──

  async function draw() {
    const s = S, picker = await servicePicker();
    if (S !== s || s.busy) return;
    const p = picker.get() || await new Promise(ok => { const m = modal("让 AI 画朝前的脚", { onClose: () => ok(null) }); m.body.append(picker.el, h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn primary", onclick: () => { const v = picker.get(); if (!v) return toast("先选 AI 服务和模型", "err"); ok(v); m.close(); } }, "开始画"))); });
    if (!p || S !== s) return;
    const done = H.busy("AI 正在画朝前的脚，一般一分钟左右");
    try {
      const rig = H.rigNow(), o = F.footOrder(rig, s.stand), refs = o.refs.map(im => { const q = D.solidRef(im, "transparent"); return enlargeToDataUrl(q.rgba, q.w, q.h, 512); });
      const r = await generateImages({ serviceId: p.serviceId, model: p.model, prompt: o.prompt, n: 1, size: o.size, refImages: refs, extra: p.format !== "openai-chat" ? { background: "transparent", output_format: "png" } : {} }), raw = await loadRgba(r.images[0].url);
      if (S !== s) return;
      setSides(F.footSides(rig, raw, C.paletteOf(s.stand.rgba)), "朝前的脚画好了，动起来就会用它，还没保存。不满意可以再画一次，或者点「画」自己改");
    } catch (err) { toast(`没画成：${err.message}`, "err"); } finally { done(); }
  }

  // ── the panel ──

  function box() {
    if (!has().length) return null;
    const mode = H.segmented([["auto", "自动", "站着用原来的脚，动起来脚尖朝前"], ["still", "原样", "这一帧用站立图上的脚"], ["side", "朝前", "这一帧两只脚的脚尖都朝前"]],
      () => F.modeOf(H.poseNow(), autoNow()), v => H.edit(() => { const a = autoNow(), list = H.ownFrames(); list[S.frame] = F.setMode(H.rigNow(), list[S.frame], v, a); }), "feet");
    const pics = h("div", { class: "rig-feet" }), seg = h("div", { class: "row center nowrap rig-btns" }, mode.el, H.actBtn("feet-all", "整段自动", "这段动画的每一帧都按站着、动起来自动选", () => H.edit(d => { const a = d.anims[S.act]; if (a.frames) a.frames = F.autoFeet(H.rigNow(), a.frames, how()); }), "ghost"));
    let shown = "";
    H.syncs().push(() => {
      const feet = has(), able = feet.some(f => f.side), need = feet.filter(f => f.state === "out" && !f.side);
      mode.sync(); seg.classList.toggle("hidden", !able);
      const key = feet.map(f => `${f.id}${f.state}${f.side ? keyOf(f.side) : ""}${S.doc.sides?.[f.id] || ""}`).join("|");
      if (key === shown) return;
      shown = key;
      pics.replaceChildren(...feet.filter(f => f.state === "out" || f.side).map(f => {
        const c = f.side && rgbaToCanvas(f.side.rgba, f.side.w, f.side.h);
        if (c) { c.className = "px"; const k = Math.max(1, Math.min(5, Math.floor(76 / Math.max(f.side.w, f.side.h)))); c.style.width = `${f.side.w * k}px`; c.style.height = `${f.side.h * k}px`; c.dataset.foot = f.id; }
        return h("div", { class: "rig-foot" }, h("span", { class: "muted xs" }, name(f.id)), c || h("span", { class: "rig-foot-none" }, "还没有"),
          h("div", { class: "row nowrap rig-btns" },
            H.actBtn(`paint-${f.id}`, "画", "用画笔改这只朝前的脚", () => paint(f.id), "ghost"), H.actBtn(`file-${f.id}`, "换图", "导入一张脚尖朝右的脚", () => pickFile(f.id), "ghost"),
            S.doc.sides?.[f.id] ? H.actBtn(`auto-${f.id}`, "还原", "不用这张了，回到程序自动做的", () => setSides({ [f.id]: null }), "ghost") : null));
      }), ...(need.length || Object.keys(S.doc.sides || {}).length ? [h("button", { class: `btn sm${need.length ? " primary" : ""}`, type: "button", "data-act": "draw-feet", title: "用你配好的出图服务，照着站立图画一只侧面的脚", onclick: draw }, icon("sparkle", 12), need.length ? "让 AI 画朝前的脚" : "让 AI 重新画")] : []),
      ...(need.length === feet.length && need.length ? [h("div", { class: "muted xs" }, "站立图上两只脚都对着外面，走起来会像横着挪。画一只朝前的，动起来就自动用它。")] : []));
      pics.classList.toggle("hidden", !pics.childElementCount);
    });
    return H.group("脚", seg, pics);
  }
  return { load, dress, fill, news, toSave, saved, box, open: s => { S = s; } };
}
