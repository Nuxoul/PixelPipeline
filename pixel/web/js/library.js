/** 素材：全部 / 人物 / 武器 / 道具（#/library?kind=character | weapon | prop）+ 回收站（#/library/bin）+ 单个素材（#/library/<id>）。列表是 asset-list.js；单个素材（版本、手改、重新整理、动画预览、导出） */
import { h, api, toast, navigate, session, getPresets } from "./util.js";
import { loadRgba, drawScaled, fitScale, rgbaToDataUrl } from "./imageio.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";
import { createThings, done } from "./things.js";
import { copyAssets, removeAssets, nameField, isFigure, isWeapon, kindName } from "./asset-acts.js";
import { assetList } from "./asset-list.js";
import { createClear } from "./rig-clear.js";

const fileUrl = (a, f) => `/data/library/${a.id}/${f}?t=${encodeURIComponent(a.updatedAt)}`;
const currentVersion = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
let timers = [], unfollow = null, closing = [];

export function leave() { timers.forEach(clearInterval); timers = []; unfollow?.(); unfollow = null; for (const f of closing) f(); closing = []; }

const openAsset = (presets, a) => navigate(isFigure(presets, a) ? `#/character/${a.id}` : `#/library/${a.id}`);
const TABS = [["", "全部", () => true], ["character", "人物", (a, p) => isFigure(p, a)], ["weapon", "武器", (a, p) => !isFigure(p, a) && isWeapon(a)], ["prop", "道具", (a, p) => !isFigure(p, a) && !isWeapon(a)]];
/** the tabs; count(every asset) and bin(n) fill in the numbers */
function tabsFor(on, presets) {
  const n = new Map(), link = (key, href, title, ico) => { const i = h("i"); n.set(key, i); return h("a", { href, class: on === key ? "on" : "", "data-tab": key || "all", "aria-current": on === key ? "page" : null }, ico || null, title, i); };
  const el = h("nav", { class: "lib-tabs", "aria-label": "素材分类" }, TABS.map(([k, t]) => link(k, k ? `#/library?kind=${k}` : "#/library", t)), h("span", { class: "top-sep" }), link("bin", "#/library/bin", "回收站", icon("trash", 13)));
  const bin = x => { n.get("bin").textContent = x ? String(x) : ""; };
  return { el, count: all => { for (const [k, , is] of TABS) n.get(k).textContent = String(all.filter(a => is(a, presets)).length); }, bin, askBin: () => api("/api/things/bin").then(r => bin(r.items.length)).catch(() => null) };
}

export async function render(el, { arg, query = {} }) {
  leave();
  // an AI (MCP) or another window renamed, deleted, restored something: shown at once, but not under his hands
  let typed = false;
  el.addEventListener("input", () => { typed = true; });
  const presets = await getPresets();
  if (arg && arg !== "bin") {
    unfollow = follow(c => {
      if (!["asset", "undo", "bake", "clear", "restore"].includes(c.what) || !c.text) return;
      if (c.by === "mcp") toast(c.what === "undo" ? c.text : `AI 刚${c.text}`, "ok");
      if (!typed && !document.querySelector(".modal-mask") && !el.querySelector(".cleanup") && c.id === arg) navigate(location.hash);
    });
    return detail(el, arg, presets);
  }
  if (arg === "bin") { const t = tabsFor("bin", presets), { renderBin } = await import("./bin.js"), b = await renderBin(el, presets, { tabs: t.el, count: t.bin }); api("/api/things/list").then(r => t.count(r.assets)).catch(() => null); closing.push(b.destroy); unfollow = follow(() => { b.reload().catch(() => {}); }); return; }
  const tab = TABS.find(([k]) => k === query.kind) || TABS[0], [kind, , is] = tab, t = tabsFor(kind, presets);
  let L = null;
  const CLR = createClear({ reopen: () => { L?.load(); return true; } }), bones = l => l.filter(a => a.skeleton), clear = async l => { if ((await CLR.clear(bones(l).map(a => ({ id: a.id, name: a.name }))))?.length) await L.load(); };
  const go = (href, act, cls, ico, text, title) => h("a", { href, class: `btn sm ${cls}`, "data-act": act, title, draggable: "false" }, icon(ico, 12), text);
  /** how far each character is: what the list knows at once, then what its skeleton says (one after another: every answer reads pictures) */
  const known = session.rigStates ||= new Map(), stamp = a => `${a.updatedAt}|${a.skeleton}`, moves = a => (a.moves ? ` · ${a.moves} 个动作` : "");
  const state = a => { const k = known.get(a.id); return k?.at === stamp(a) && k.say ? [k.say[0], k.say[1] + moves(a)] : a.skeleton ? ["ok", `有骨骼${moves(a)}`] : ["", a.moves ? `${a.moves} 个动作` : "还没有骨骼"]; };
  let round = 0; closing.push(() => { round++; });
  async function look(shown) {
    const me = ++round;
    for (const a of shown) {
      if (!isFigure(presets, a) || known.get(a.id)?.at === stamp(a)) continue;
      const r = await api(`/api/rig/${a.id}`).catch(() => null), match = r?.rig && !r.slice ? r.rig.sheet?.report?.match : null;   // (under 0.5: cut from a picture that isn't like him; the same limit in rig.js)
      if (me !== round) return;
      known.set(a.id, { at: stamp(a), say: !r ? ["err", "骨骼读不出来"] : r.rig ? (Number.isFinite(match) && match < 0.5 ? ["warn", "部件不像，要重切"] : ["ok", "有骨骼"]) : r.stand ? ["", "可以做骨骼"] : ["", "还没有朝右的图"] });
      const b = el.querySelector(`.thing[data-id="${CSS.escape(a.id)}"] .thumb-badge`), [c, text] = state(a); if (b) { b.className = `thumb-badge ${c}`; b.textContent = text; }
    }
  }
  L = await assetList(el, {
    at: `library-${kind}`, title: "素材", tabs: t.el, presets, only: a => is(a, presets), loaded: all => { t.count(all); t.askBin(); }, filters: ["tag", ...(kind === "weapon" ? [] : ["rig", "anim"]), ...(kind === "character" || kind === "weapon" ? [] : ["kind"])].filter(f => kind !== "prop" || !["rig", "anim"].includes(f)),
    open: a => openAsset(presets, a), add: kind || "prop", added: kind === "character" ? a => navigate(`#/character/${a.id}`) : null, addLabel: kind === "character" ? "导入人物图" : "导入图片",
    badge: a => (isFigure(presets, a) ? state(a) : isWeapon(a) && a.grip ? ["", "有握点"] : null), shown: look,
    tags: a => { const v = currentVersion(a); return [h("span", { class: "tag mono" }, `${v.w}×${v.h}`), isFigure(presets, a) || kind === "weapon" || (a.tags || []).includes(kindName(presets, a.kind)) ? null : h("span", { class: "tag" }, kindName(presets, a.kind))]; },
    buttons: a => (isFigure(presets, a)
      ? [go(`#/character/${a.id}`, "open", "", "character", "打开", "总览与动作（点图也行）"), go(`#/rig/${a.id}`, "open-rig", "primary", "bone", a.skeleton ? "骨骼特效" : "做骨骼", a.skeleton ? "直接去改动作、骨骼、特效" : "还没有骨骼，点这里切部件")]
      : [go(`#/library/${a.id}`, "open", "", "edit", "打开", "改像素、版本、导出（点图也行）")]),
    more: l => (bones(l).length ? [{ label: bones(l).length > 1 ? `清除 ${bones(l).length} 个骨骼…` : "清除骨骼…", icon: "bone", act: "clear-one", run: () => clear(l) }, null] : []),
    bar: l => (bones(l).length ? [h("button", { class: "btn sm", "data-act": "clear-picked", onclick: () => clear(l) }, "清除骨骼")] : []),
    head: h("a", { class: "btn primary", href: "#/generate", "data-act": "to-generate" }, icon("sparkle", 14), "去出图"),
    empty: pick => [icon(kind === "character" ? "character" : "library", 24), { "": "这里还是空的", character: "还没有人物", weapon: "还没有武器", prop: "还没有道具" }[kind], kind === "character" ? "把一张全身单人图拖进来，或者去「出图」画一张，类型选「人物」。" : "把图片拖进来，或者去「出图」画一张。", h("button", { class: "btn", onclick: pick }, icon("upload", 14), "选图片")]
  });
  closing.push(L.destroy);
}

async function detail(el, id, presets) {
  let a;
  try { a = (await api(`/api/assets/${id}`)).asset; }
  catch (e) { el.append(h("div", { class: "card" }, h("div", { class: "callout err" }, icon("warn", 15), e.message))); return; }
  const v = currentVersion(a), figure = isFigure(presets, a), home = figure ? "#/library?kind=character" : isWeapon(a) ? "#/library?kind=weapon" : "#/library";
  const big = h("canvas", { class: "px" });
  let size = "fit";
  const zoom = h("div", { class: "seg", role: "group", "aria-label": "预览缩放" }, ["fit", 1, 2, 4, 8, 16].map(z => h("button", { type: "button", class: z === size ? "on" : "", "data-seg": `zoom:${z}`, onclick: e => { size = z; for (const b of zoom.children) b.classList.toggle("on", b === e.currentTarget); drawBig(); } }, z === "fit" ? "适合" : `${z}×`)));
  const img = await loadRgba(fileUrl(a, v.file));
  const drawBig = () => drawScaled(big, img.rgba, img.w, img.h, size === "fit" ? fitScale(img.w, img.h, 640, Math.max(240, Math.min(460, innerHeight - 430))) : size, { checker: false });

  const titleName = nameField({ id: a.id, name: a.name }, n => { a.name = n; name.value = n; }), title = h("span", { class: "breadcrumb-title" }, titleName);
  // saved as soon as he leaves the field
  const name = h("input", { class: "inp", value: a.name, "data-field": "asset-name", onchange: () => saveMeta({ name: name.value }) });
  const tags = h("input", { class: "inp", value: (a.tags || []).join(" "), placeholder: "空格分隔，如 武器 蓝色", "data-field": "asset-tags", onchange: () => saveMeta({ tags: tags.value.split(/[\s,，、]+/).filter(Boolean) }) });
  const pivot = h("select", { class: "inp", onchange: () => saveMeta({ pivot: pivot.value }) }, h("option", { value: "center" }, "中心"), h("option", { value: "bottom" }, "脚底"));
  pivot.value = a.pivot || "center";
  const kind = h("select", { class: "inp", "data-field": "asset-kind", onchange: () => saveMeta({ kind: kind.value }) }, presets.kinds.some(k => k.id === a.kind) ? null : h("option", { value: a.kind }, a.kind || "没有类型"), presets.kinds.map(k => h("option", { value: k.id }, k.name)));
  kind.value = a.kind;
  for (const i of [name, tags]) i.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) i.blur(); });
  const work = h("div", { class: "stack" });

  const saveMeta = async patch => {
    if (patch.name !== undefined && !patch.name.trim()) { name.value = a.name; return; }
    try { const r = await api("/api/things/edit", { method: "POST", body: { list: [{ id: a.id, ...patch }] } }); if (r.failed.length) throw new Error(r.failed[0].error); a = r.assets[0]; titleName.firstChild.textContent = a.name; name.value = a.name; toast("存好了", "ok"); } catch (err) { toast(`没存上：${err.message}`, "err"); }
  };
  const newVersion = async (res, note) => {
    a = (await api(`/api/assets/${a.id}/versions`, { method: "POST", body: { png: rgbaToDataUrl(res.rgba, res.w, res.h), rawFile: res.rawFile || null, params: res.params || null, palette: res.palette || [], note } })).asset;
    toast(`存成了第 ${a.current} 版`, "ok");
    navigate(`#/library/${a.id}`);
  };

  /* 横排版本时间线：和别的列表一样能改名（备注）、删、存成新素材 */
  const versions = h("div", { class: "versions-strip" }), ver = (what, body = {}) => api("/api/things/version", { method: "POST", body: { id: a.id, do: what, ...body } }), again = () => { if (location.hash === `#/library/${a.id}`) navigate(location.hash); };
  const oops = async f => { try { return await f(); } catch (err) { toast(err.message, "err"); return null; } };
  const V = createThings({
    grid: versions, local: true, single: true, still: true, line: "x", key: x => String(x.v), name: x => x.note || `第 ${x.v} 版`, edit: x => x.note || "", mayEmpty: true,
    make: x => h("div", { class: `thumb ver-card ${x.v === a.current ? "on" : ""}`, title: `第 ${x.v} 版${x.note ? `：${x.note}` : ""}\n点一下换成这一版，双击写备注` },
      h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, x.file), class: "px", draggable: "false" })),
      h("div", { class: "ver-top" }, h("span", {}, `第 ${x.v} 版`), x.v === a.current ? h("span", { class: "tag blue" }, "当前") : "", h("span", { class: "grow" }), h("span", { class: "dots" })),
      h("div", { class: "name ver-note" }, x.note || "写备注…"), h("div", { class: "ver-sub mono" }, `${x.w}×${x.h}`)),
    open: async x => { if (x.v === a.current) return; const was = a.current; if (await oops(() => api(`/api/assets/${a.id}`, { method: "PATCH", body: { current: x.v } }))) { again(); done(`换成第 ${x.v} 版了`, async () => { await api(`/api/assets/${a.id}`, { method: "PATCH", body: { current: was } }); again(); }); } },
    rename: async (x, note) => { const r = await ver("note", { v: x.v, note }); x.note = note; done("备注写好了", async () => { await ver("note", { v: x.v, note: r.before }); again(); }); return true; },
    more: ([x]) => [{ label: "存成新素材", icon: "copy", act: "ver-asset", run: async () => { const r = await oops(() => ver("asset", { v: x.v })); if (r) done(`存好了：「${r.asset.name}」`, async () => { await api("/api/things/remove", { method: "POST", body: { ids: [r.asset.id] } }); return "放进回收站了"; }); } }],
    remove: async ([x]) => { const r = await oops(() => ver("remove", { v: x.v })); if (!r) return; again(); done(`删掉了第 ${x.v} 版`, async () => { const b = await api("/api/things/restore", { method: "POST", body: { keys: [r.key] } }); if (b.failed.length) throw new Error(b.failed[0].error); again(); return b.back[0].text; }); }
  });
  V.show(a.versions.slice().reverse());
  closing.push(V.destroy);

  /* 右侧操作区 */
  const primaryExportBtn = h("button", { class: "btn primary lg block", onclick: async () => (await import("./export-dialog.js")).openExportDialog(a) }, icon("download", 15), "导出到引擎");
  const editPixelsBtn = h("button", { class: "btn", onclick: async () => {
    const { openEditor } = await import("./editor.js");
    const r = await openEditor({ rgba: img.rgba, w: img.w, h: img.h, palette: v.palette || [], title: `手改：${a.name}` });
    if (r) await newVersion({ ...r, params: v.params, palette: v.palette }, "手改");
  } }, icon("brush", 14), "手改像素");
  const recleanBtn = v.raw ? h("button", { class: "btn", onclick: async () => {
    work.innerHTML = "";
    const { createCleanup } = await import("./cleanup.js");
    const c = await createCleanup({ src: fileUrl(a, v.raw), rawFile: null, preset: { colors: v.params?.colors, pivot: a.pivot, size: [v.w, v.h] }, params: v.params, saveLabel: "存成新版本", onSave: res => newVersion(res, "重新整理") });
    const card = h("div", { class: "card" },
      h("div", { class: "card-head" }, h("h3", {}, "重新整理（用这一版的 AI 原图）")),
      c.el);
    work.append(card);
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  } }, icon("sliders", 14), "重新整理") : "";
  const remixBtn = h("button", { class: "btn", onclick: () => { session.generateFrom = { subject: a.prompt || a.name, kind: a.kind }; navigate("#/generate"); } }, icon("sparkle", 14), "再出一张类似");
  const charBtn = h("button", { class: "btn", onclick: () => navigate(`#/character/${a.id}`) }, icon("character", 14), figure ? "总览与动作" : "当人物做动画"), rigBtn = figure ? h("button", { class: "btn", "data-act": "to-rig", onclick: () => navigate(`#/rig/${a.id}`) }, icon("bone", 14), "骨骼与特效") : "";
  const toList = () => { if (location.hash.startsWith("#/library")) navigate(home); };
  const delBtn = h("button", { class: "btn sm ghost danger", "data-act": "asset-remove", onclick: () => removeAssets([a], toList) }, icon("trash", 13), "删除");
  const copyBtn = h("button", { class: "btn sm ghost", "data-act": "asset-copy", onclick: () => copyAssets([a], made => { if (location.hash.startsWith("#/library")) navigate(made?.length ? `#/library/${made[0].id}` : `#/library/${a.id}`); }) }, icon("copy", 13), "复制一份");

  const anims = h("div", { class: "anim-grid" });
  if (a.animations?.length) {
    for (const an of a.animations) {
      const cv = h("canvas", { class: "px" });
      anims.append(h("div", { class: "anim-cell" },
        h("div", { class: "checker pic-box" }, cv),
        h("div", { class: "small" }, h("b", {}, an.name)),
        h("div", { class: "muted xs mono" }, `${an.count} 帧 · ${an.fps} 帧/秒${an.loop ? " · 循环" : ""}`)));
      loadRgba(fileUrl(a, an.file)).then(strip => {
        const fw = an.frameW, fh = an.frameH, z = fitScale(fw, fh, 120, 120);
        let i = 0;
        const step = () => {
          const fr = new Uint8ClampedArray(fw * fh * 4);
          for (let y = 0; y < fh; y++) fr.set(strip.rgba.subarray((y * strip.w + i * fw) * 4, (y * strip.w + i * fw + fw) * 4), y * fw * 4);
          drawScaled(cv, fr, fw, fh, z, { checker: false });
          i = i + 1 >= an.count ? (an.loop ? 0 : an.count - 1) : i + 1;
        };
        step();
        timers.push(setInterval(step, 1000 / Math.max(1, an.fps)));
      }).catch(() => {});
    }
  }

  el.append(
    h("div", { class: "breadcrumb" },
      h("a", { href: home, class: "btn sm ghost" }, icon("arrowLeft", 13), "素材"),
      title,
      h("span", { class: "tag mono" }, `${img.w}×${img.h}`),
      h("span", { class: "tag" }, `${(v.palette || []).length} 色`),
      a.animations?.length ? h("span", { class: "tag accent" }, `${a.animations.length} 段动画`) : ""),

    /* 左主大图预览 + 版本时间线，右操作与信息 */
    h("div", { class: "lib-detail" },
      h("div", { class: "stack-lg" },
        h("div", { class: "card" },
          h("div", { class: "detail-stage-head" },
            h("b", {}, `第 ${a.current} 版`),
            h("span", { class: "muted small mono" }, `${img.w}×${img.h} · ${(v.palette || []).length} 色`),
            h("span", { class: "grow" }),
            zoom),
          h("div", { class: "checker pic-box big" }, big)),
        h("div", { class: "card" },
          h("div", { class: "card-head" },
            h("h3", {}, "版本历史"),
            h("span", { class: "tag" }, `${a.versions.length} 版`),
            h("span", { class: "grow" }),
            h("span", { class: "muted small" }, "点击缩略图切换当前版本")),
          versions),
        a.animations?.length ? h("div", { class: "card" },
          h("div", { class: "card-head" }, h("h3", {}, "人物动画预览"), h("span", { class: "tag accent" }, `${a.animations.length} 段`)),
          anims) : "",
        work),

      h("div", { class: "stack-lg" },
        h("div", { class: "card stack" },
          primaryExportBtn,
          h("div", { class: "detail-actions-grid" }, figure ? [charBtn, rigBtn] : "", editPixelsBtn, recleanBtn, remixBtn, figure ? "" : charBtn),
          h("div", { class: "detail-danger-zone" }, copyBtn, delBtn)),
        h("div", { class: "card stack" },
          h("h3", {}, "基本信息"),
          h("label", { class: "field" }, h("span", {}, "名字"), name),
          h("label", { class: "field" }, h("span", {}, "标签"), tags),
          h("label", { class: "field" }, h("span", {}, "类型"), kind),
          h("label", { class: "field" }, h("span", {}, "轴心（导出时用）"), pivot),
          h("div", { class: "muted xs" }, "改完自动保存")),
        h("div", { class: "card stack" },
          h("h3", {}, "详细记录"),
          h("dl", { class: "meta-list" },
            h("dt", {}, "描述"), h("dd", {}, a.prompt || "—"),
            a.source ? [h("dt", {}, "出图"), h("dd", {}, `${a.source.serviceName || ""} / ${a.source.model || ""}`)] : "",
            h("dt", {}, "建于"), h("dd", { class: "mono" }, new Date(a.createdAt).toLocaleString())),
          a.finalPrompt ? h("details", { class: "sub-fold" },
            h("summary", {}, h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)), "发给模型的提示词"),
            h("div", { class: "sub-fold-body mono small", style: { whiteSpace: "pre-wrap", wordBreak: "break-word" } }, a.finalPrompt)) : ""))));
  drawBig();
}
