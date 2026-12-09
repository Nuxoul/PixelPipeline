/**
 * 风格模板：每次出图前自动加在提示词最前面的一段话 + 可选的固定色板 + 风格参考图。
 *   stylePicker({ onChange })  → { el, get(): style | null, refresh() }   出图页 / 人物页用
 *   styleRefsAsDataUrls(style) → [dataURL]                                 发给模型的风格参考图
 *   renderStyleManager(el)                                                设置页里的管理面板
 */
import { h, api, toast, modal, getStyles } from "./util.js";
import { createThings, done } from "./things.js";
import { loadRgba, rgbaToDataUrl, enlargeToDataUrl, shrinkToDataUrl, fileToDataUrl } from "./imageio.js";
import { icon } from "./icons.js";
import { parseHexList } from "/shared/palettes.js";
import { mergeSimilarColors } from "/shared/pixelize.js";

const LS = "pp.style";

export async function stylePicker({ onChange } = {}) {
  const sel = h("select", { class: "inp" });
  const info = h("div", { class: "small muted style-info" });
  const el = h("div", { class: "field style-picker" },
    h("span", {}, h("span", {}, "风格模板"), h("a", { href: "#/settings?tab=styles", class: "small" }, "管理模板")),
    sel, info);
  let styles = [];
  const renderInfo = st => {
    info.innerHTML = "";
    if (!st) {
      info.textContent = "不加风格提示词。";
      return;
    }
    const bits = [];
    if (st.palette?.length) bits.push(`固定色板 ${st.palette.length} 色`);
    if (st.refs?.length) bits.push(`带 ${st.refs.length} 张风格参考图`);
    const summary = `${st.scope === "team" ? "团队风格" : "我的风格"}${bits.length ? "，" + bits.join("，") : ""}：${st.prefix.slice(0, 90)}${st.prefix.length > 90 ? "…" : ""}`;
    info.append(h("div", {}, summary));
    if (st.palette?.length) {
      info.append(h("div", { class: "pal-strip" }, ...st.palette.slice(0, 20).map(c => h("i", { style: { background: "#" + c }, title: "#" + c }))));
    }
  };
  const get = () => styles.find(s => `${s.scope}:${s.id}` === sel.value) || null;
  async function refresh() {
    styles = await getStyles();
    const keep = sel.value || localStorage.getItem(LS) || "";
    sel.innerHTML = "";
    sel.append(h("option", { value: "" }, "不用风格模板"));
    for (const s of styles) sel.append(h("option", { value: `${s.scope}:${s.id}` }, `${s.scope === "team" ? "团队 · " : "我的 · "}${s.name}`));
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    renderInfo(get());
  }
  sel.addEventListener("change", () => { localStorage.setItem(LS, sel.value); renderInfo(get()); onChange?.(get()); });
  await refresh();
  return { el, get, refresh };
}

export async function styleRefsAsDataUrls(style) {
  const out = [];
  for (const u of style?.refUrls || []) {
    try { out.push(await shrinkToDataUrl(u, 1024)); } catch { /* skip missing */ }
  }
  return out;
}

/** Palette (hex list, most used first) of a picture URL. */
async function paletteFromUrl(url, max = 32) {
  const img = await loadRgba(url);
  const copy = new Uint8ClampedArray(img.rgba);
  const pal = mergeSimilarColors(copy, 10);
  return pal.slice(0, max).map(c => c.map(v => v.toString(16).padStart(2, "0")).join(""));
}

/** Pick one asset from the library → resolves { asset, url } or null. */
export function pickAsset(title = "从素材库选一个") {
  return new Promise(async resolve => {
    let done = false;
    const m = modal(title, { wide: true, onClose: () => { if (!done) resolve(null); } });
    const search = h("input", { class: "inp", placeholder: "搜素材名字或标签…" });
    const countTag = h("span", { class: "tag" }, "加载中…");
    const grid = h("div", { class: "thumbs compact" });
    m.body.append(
      h("div", { class: "row center", style: { marginBottom: "12px" } },
        h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), search),
        countTag),
      grid,
      h("div", { class: "modal-foot" },
        h("span", { class: "grow muted small" }, "点击素材卡片即可选中"),
        h("button", { class: "btn", onclick: () => m.close() }, "取消")));

    const { assets } = await api("/api/assets");
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const shown = assets.filter(a => !q || a.name.toLowerCase().includes(q) || (a.tags || []).some(t => t.toLowerCase().includes(q)));
      countTag.textContent = `${shown.length} 个素材`;
      grid.innerHTML = "";
      if (!shown.length) {
        grid.append(h("div", { class: "empty-state compact", style: { gridColumn: "1 / -1" } },
          h("div", { class: "empty-state-ico" }, icon("library", 20)),
          h("div", { class: "empty-state-title" }, assets.length ? "没有匹配的素材" : "素材库还是空的")));
        return;
      }
      for (const a of shown) {
        const v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
        const url = `/data/library/${a.id}/${v.file}`;
        grid.append(h("div", { class: "thumb", onclick: () => { done = true; m.close(); resolve({ asset: a, url }); } },
          h("div", { class: "pic checker" }, h("img", { src: url, class: "px" })),
          h("div", { class: "name" }, a.name),
          h("div", { class: "thumb-meta" }, h("span", { class: "tag" }, `${v.w}×${v.h}`))));
      }
    };
    search.addEventListener("input", draw);
    draw();
  });
}

export async function renderStyleManager(el, count = null) {
  let styles = await getStyles();
  const list = h("div", { class: "style-list" });
  const editor = h("div", { class: "style-editor" });
  const countBadge = h("span", { class: "tag" }, `${styles.length} 个`);
  el.append(h("div", { class: "card style-manager" },
    h("div", { class: "card-head" },
      h("h3", {}, "风格模板"),
      countBadge,
      h("span", { class: "grow" }),
      h("button", { class: "btn sm primary", "data-act": "new-style", onclick: () => edit(null) }, icon("plus", 13), "新建风格")),
    h("div", { class: "callout", style: { marginBottom: "14px" } },
      icon("palette", 15),
      h("span", {}, "出图时选一个风格，它的提示词会加在最前面；有色板的话整理时默认压到这个色板；有参考图的话会一起发给模型。同一批素材用同一个风格，画风就能统一。团队风格存在 pixel/presets/styles.json，提交 git 大家都有。")),
    h("div", { class: "style-two" }, list, editor)));

  const idOf = s => `${s.scope}:${s.id}`;
  let shown = null;   // the one in the editor
  /** the list as it is now: an AI (MCP) or another window may have added something since, and the whole list is written */
  const fresh = async () => { styles = (await api("/api/styles")).styles; };
  const put = async (scope, f) => { await fresh(); styles = (await api(`/api/styles/${scope}`, { method: "PUT", body: { styles: f(styles.filter(s => s.scope === scope)) } })).styles; };
  const tryTo = async f => { try { await f(); return true; } catch (e) { toast(`没做成：${e.message}`, "err"); return false; } };
  const again = who => { const s = styles.find(x => idOf(x) === who); if (s) edit(s); else { shown = null; editor.innerHTML = ""; drawList(); } };
  const T = createThings({
    grid: list, local: true, line: "y", key: idOf, name: s => s.name,
    make: s => h("div", { class: `svc-item ${shown === idOf(s) ? "on" : ""}`, title: "双击改名 · 拖动换顺序 · 右键更多" },
      h("div", { class: "svc-item-top" }, h("b", { class: "grow name" }, s.name), h("span", { class: `tag ${s.scope === "team" ? "blue" : ""}` }, s.scope === "team" ? "团队" : "我的"), h("span", { class: "dots" })),
      h("div", { class: "muted small" }, s.prefix.slice(0, 68) || "（没写提示词）"),
      s.palette?.length ? h("div", { class: "pal-strip" }, ...s.palette.slice(0, 24).map(c => h("i", { style: { background: "#" + c } }))) : ""),
    open: s => edit(s),
    rename: async (s, name) => { const was = s.name, to = n => tryTo(() => put(s.scope, l => l.map(x => (x.id === s.id ? { ...x, name: n } : x)))); if (!(await to(name))) return false; again(shown); done(`改名叫「${name}」了`, async () => { await to(was); again(shown); }); return true; },
    copy: async l => { let made = []; if (!(await tryTo(async () => { const had = new Set(styles.map(idOf)); await put("mine", m => [...m, ...l.map(s => ({ ...structuredClone(s), id: "", scope: "mine", name: `${s.name.replace(/ 副本$/, "")} 副本` }))]); made = styles.filter(s => !had.has(idOf(s))).map(idOf); }))) return; again(made[0]); done("复制好了，放在「我的」里", async () => { await put("mine", m => m.filter(s => !made.includes(idOf(s)))); again(null); }); },
    remove: async l => {
      const at = new Map(styles.map((s, i) => [idOf(s), i])), gone = l.map(s => structuredClone(s)), scopes = [...new Set(l.map(s => s.scope))], keys = new Set(l.map(idOf));
      if (!(await tryTo(async () => { for (const sc of scopes) await put(sc, m => m.filter(s => !keys.has(idOf(s)))); }))) return;
      again(keys.has(shown) ? null : shown);
      done(gone.length > 1 ? `删掉了 ${gone.length} 个风格` : `删掉了风格「${gone[0].name}」`, async () => { for (const sc of scopes) await put(sc, m => [...m, ...gone.filter(s => s.scope === sc && !m.some(x => x.id === s.id))].sort((a, b) => (at.get(idOf(a)) ?? 1e6) - (at.get(idOf(b)) ?? 1e6))); again(idOf(gone[0])); });
    },
    sort: async order => { const was = styles.map(idOf), to = o => tryTo(async () => { for (const sc of ["team", "mine"]) if (styles.some(s => s.scope === sc)) await put(sc, m => [...m].sort((a, b) => o.indexOf(idOf(a)) - o.indexOf(idOf(b)))); }); if (await to(order)) { again(shown); done("换了顺序", async () => { await to(was); again(shown); }); } },
    empty: () => h("div", { class: "empty-state compact" }, h("div", { class: "empty-state-ico" }, icon("palette", 20)), h("div", { class: "empty-state-title" }, "还没有风格模板"), h("div", { class: "empty-state-desc" }, "点右上角「新建风格」，配一套固定画风给团队共用。"))
  });
  function drawList() { countBadge.textContent = `${styles.length} 个`; count?.(styles.length); T.show(styles); }

  function edit(src, asNew = false) {
    const st = src ? structuredClone(src) : { id: "", name: "", prefix: "", palette: [], refs: [], refUrls: [], colors: 16, outline: true, scope: "mine" };
    const isNew = !src || asNew;
    const wasScope = st.scope;
    const now = isNew ? null : idOf(src);
    if (now !== shown || !list.children.length || T.items() !== styles) { shown = now; if (T.items() !== styles) drawList(); else for (const el of list.children) el.classList.toggle("on", el.dataset.id === shown); }
    editor.innerHTML = "";
    const name = h("input", { class: "inp", value: st.name, placeholder: "比如：我们游戏的森林关卡风格" });
    const prefix = h("textarea", { class: "inp", rows: 5, placeholder: "用英文写效果更稳。比如：16-bit SNES-era pixel art, muted earthy palette, 1px dark outlines, light from top-left…" }, st.prefix);
    const palTa = h("textarea", { class: "inp mono", rows: 2, placeholder: "固定色板（可空）：#1a1c2c #5d275d …" }, st.palette.map(c => "#" + c).join(" "));
    const palView = h("div", { class: "pal-strip big" });
    const palCount = h("span", { class: "muted xs" });
    const drawPal = () => {
      palView.innerHTML = "";
      const listHex = parseHexList(palTa.value);
      palCount.textContent = listHex.length ? `${listHex.length} 色` : "未设置";
      for (const c of listHex) palView.append(h("i", { style: { background: "#" + c }, title: "#" + c }));
    };
    palTa.addEventListener("input", drawPal);
    const colors = h("input", { class: "inp", type: "number", min: 0, max: 256, value: st.colors });
    const outline = h("input", { type: "checkbox", checked: st.outline });
    const scope = h("select", { class: "inp" }, h("option", { value: "mine" }, "我的（只在这台电脑）"), h("option", { value: "team" }, "团队（写进 presets，提交 git 大家都有）"));
    scope.value = st.scope;
    const refs = h("div", { class: "ref-thumbs" });
    const refCount = h("span", { class: "muted xs" });
    const drawRefs = () => {
      refs.innerHTML = "";
      refCount.textContent = `${st.refUrls.length} / 4`;
      st.refUrls.forEach((u, i) => refs.append(h("div", { class: "ref-thumb" },
        h("img", { src: u, class: "px" }),
        h("button", { type: "button", title: "移除参考图", onclick: () => { st.refs.splice(i, 1); st.refUrls.splice(i, 1); drawRefs(); } }, "×"))));
    };
    // new pictures go to this computer first; saving as a team style copies them into presets/style-refs
    async function addRef(dataUrl) {
      if (st.refs.length >= 4) return toast("最多 4 张参考图", "err");
      const r = await api("/api/styles/ref", { method: "POST", body: { png: dataUrl, scope: "mine" } });
      st.refs.push(r.file); st.refUrls.push(r.url); drawRefs();
    }
    const fileInp = h("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" } });
    fileInp.addEventListener("change", async () => {
      try {
        for (const f of fileInp.files) {
          const d = await fileToDataUrl(f);
          const img = await loadRgba(d);
          // small pixel art: enlarge with hard pixels so the model can see the style
          await addRef(Math.max(img.w, img.h) < 256 ? enlargeToDataUrl(img.rgba, img.w, img.h, 512) : await shrinkToDataUrl(d, 1024));
        }
      } catch (e) { toast(`参考图没加上：${e.message}`, "err"); }
      fileInp.value = "";
    });

    async function save() {
      try { await fresh(); } catch (e) { return toast(`没存上：${e.message}`, "err"); }
      const me = { ...st, name: name.value.trim() || "未命名风格", prefix: prefix.value.trim(), palette: parseHexList(palTa.value), colors: +colors.value || 0, outline: outline.checked };
      const target = scope.value;
      const inPlace = !isNew && wasScope === target;        // edited where it was: keep its place in the list
      const list = styles.filter(s => s.scope === target);
      if (!inPlace && list.some(s => s.id === me.id)) me.id = "";
      const next = inPlace ? list.map(s => (s.id === st.id ? me : s)) : [...list, me];
      try {
        styles = await api(`/api/styles/${target}`, { method: "PUT", body: { styles: next } }).then(r => r.styles);
        if (!isNew && wasScope !== target) {
          const left = styles.filter(s => s.scope === wasScope && s.id !== st.id);
          styles = await api(`/api/styles/${wasScope}`, { method: "PUT", body: { styles: left } }).then(r => r.styles);
        }
      } catch (e) { return toast(`没存上：${e.message}`, "err"); }
      toast(target === "team" ? "已存成团队风格（记得提交 git）" : "已保存", "ok");
      const saved = styles.filter(s => s.scope === target);
      edit((inPlace ? saved.find(s => s.id === st.id) : saved.at(-1)) || null);
    }
    editor.append(h("div", { class: "card stack", style: { background: "var(--bg-subtle)" } },
      h("div", { class: "card-head", style: { marginBottom: "4px" } },
        h("h3", {}, isNew ? "新建风格模板" : `编辑风格：${st.name}`),
        h("span", { class: "grow" }),
        !isNew ? h("span", { class: `tag ${st.scope === "team" ? "blue" : ""}` }, st.scope === "team" ? "团队风格" : "个人风格") : ""),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "名字"), name),
        h("label", { class: "field" }, h("span", {}, "保存到"), scope)),
      h("label", { class: "field" }, h("span", {}, "前置提示词（加在每次出图提示词的最前面）"), prefix),
      h("div", { class: "field" },
        h("span", {}, h("span", {}, "固定色板（可空）"), palCount),
        palTa,
        palView,
        h("div", { class: "row center", style: { marginTop: "4px" } },
          h("button", { class: "btn sm", onclick: async () => { const p = await pickAsset("从哪个素材取色"); if (p) { palTa.value = (await paletteFromUrl(p.url)).map(c => "#" + c).join(" "); drawPal(); } } }, icon("pipette", 13), "从素材取色"),
          h("button", { class: "btn sm ghost", onclick: () => { palTa.value = ""; drawPal(); } }, "清空"))),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "默认颜色数"), colors),
        h("label", { class: "check", style: { alignSelf: "end", height: "34px" } }, outline, "默认要描边")),
      h("div", { class: "field" },
        h("span", {}, h("span", {}, "风格参考图（出图时一起发给模型）"), refCount),
        refs,
        h("div", { class: "row center", style: { marginTop: "4px" } },
          h("button", { class: "btn sm", onclick: () => fileInp.click() }, icon("upload", 13), "上传图片"),
          h("button", { class: "btn sm", onclick: async () => {
            const p = await pickAsset("选一个素材当风格参考");
            if (!p) return;
            try { const img = await loadRgba(p.url); await addRef(enlargeToDataUrl(img.rgba, img.w, img.h, 512)); } catch (e) { toast(`参考图没加上：${e.message}`, "err"); }
          } }, icon("library", 13), "从素材库选"),
          fileInp)),
      h("div", { class: "modal-foot", style: { marginTop: "6px" } },
        !isNew ? h("button", { class: "btn danger", onclick: () => T.remove([src]) }, icon("trash", 14), "删除") : "",
        h("span", { class: "grow" }),
        !isNew ? h("button", { class: "btn", onclick: () => T.copy([src]) }, icon("copy", 14), "复制一份") : "",
        h("button", { class: "btn primary", onclick: save }, icon("check", 14), "保存风格"))));
    drawRefs(); drawPal();
  }
  drawList();
  if (styles.length) edit(styles[0]);
}

export { rgbaToDataUrl };
