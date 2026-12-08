/**
 * A list of things of the library, the same on every page that has one: 素材库, 人物动画, 骨骼. Search, sort, filters, cards with menu, picking several, pictures dropped in.
 *   assetList(el, o) → { T, load, destroy }      o: {
 *     at          where (what he searched for stays there while the program is open)        title, about (elements under it)        presets
 *     only(a)     which ones belong here           filters: of "kind", "tag", "rig", "anim"
 *     open(a)     tags(a) → elements under the name (left out: kind, skeleton, actions)        more(list) → further lines of the menu        bar(list) → further buttons for several
 *     add         the kind of pictures that are dropped in (left out: none can)        head → further buttons        bin: the way to the recycle bin
 *     empty(pick) → [icon, title, text, …buttons] when there is nothing at all
 *   }
 */
import { h, api, toast, session } from "./util.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";
import { createThings } from "./things.js";
import { renameAsset, copyAssets, removeAssets, tagAssets, kindAssets, addPictures, menuLines, kindName } from "./asset-acts.js";

export const versionOf = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
export const pictureUrl = a => `/data/library/${a.id}/${versionOf(a).file}?t=${encodeURIComponent(a.updatedAt)}`;
const SORTS = { changed: ["最近改的", (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))], made: ["最新加的", (a, b) => String(b.createdAt).localeCompare(String(a.createdAt))], name: ["名字", (a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true })], size: ["大小", (a, b) => versionOf(b).w * versionOf(b).h - versionOf(a).w * versionOf(a).h] };
const NONE = { q: "", kind: "", tag: "", rig: false, anim: false };

export async function assetList(el, o) {
  const { presets } = o, has = f => (o.filters || []).includes(f), closing = [], F = (session.lists ||= {})[o.at] ||= { ...NONE, sort: localStorage.getItem("pp.librarySort") || "changed" };
  if (!SORTS[F.sort]) F.sort = "changed";
  let all = [];
  const q = h("input", { class: "inp", placeholder: "搜名字、标签、描述…", value: F.q, "data-field": "lib-search" });
  const none = h("button", { class: "search-clear hidden", type: "button", title: "清空搜索", onclick: () => { q.value = F.q = ""; draw(); q.focus(); } }, icon("close", 12));
  const count = h("span", { class: "tag" }, "0 个"), grid = h("div", { class: "thumbs" }), bar = h("div", { class: "pick-bar hidden" }), filters = h("div", { class: "lib-filters" }), pickBtn = h("button", { class: "btn", "data-act": "pick" });
  const file = h("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" }, onchange: () => { const l = [...file.files]; file.value = ""; take(l); } }), drop = h("div", { class: "lib-drop" }, "松开就加进来"), pick = () => file.click();

  const everything = () => { Object.assign(F, NONE); q.value = ""; draw(); };
  const after = async made => { await load(); if (made?.length) { if (made.some(a => !T.items().some(x => x.id === a.id))) everything(); T.focus(made[0].id); } };
  const allTags = () => [...new Set(all.flatMap(a => a.tags || []))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const take = async files => { if (!files.length || !o.add) return; const made = await addPictures(files, F.kind || o.add, after, presets); if (made.length === 1 && o.added) o.added(made[0]); else if (made.length) T.pick(made.map(a => a.id)); };

  const T = createThings({
    grid, key: a => a.id, name: a => a.name, open: o.open,
    card: a => { const v = versionOf(a); return [h("div", { class: "pic checker" }, h("img", { src: pictureUrl(a), class: "px", draggable: "false", loading: "lazy" })),
      h("div", { class: "thumb-meta" }, o.tags ? o.tags(a) : [h("span", { class: "tag" }, kindName(presets, a.kind)), a.skeleton ? h("span", { class: "tag ok" }, "骨骼") : null, a.moves ? h("span", { class: "tag accent" }, `${a.moves} 个动作`) : h("span", { class: "tag mono" }, `${v.w}×${v.h}`)], (a.tags || []).slice(0, 2).map(t => h("span", { class: "tag" }, t)))]; },
    rename: (a, name) => renameAsset(a, name, load), copy: l => copyAssets(l, after), remove: l => removeAssets(l, load),
    more: l => [...(o.more?.(l) || []), ...menuLines(l, load, { presets, tags: allTags() })],
    empty: () => { const [ico, title, text, ...btns] = all.length ? [icon("search", 20), F.q.trim() ? `没找到「${F.q.trim()}」` : "没有这样的", "换个词，或者把筛选去掉。", h("button", { class: "btn sm", "data-act": "no-filter", onclick: everything }, "看全部")] : o.empty(pick); return h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, ico), h("div", { class: "empty-state-title" }, title), h("div", { class: "empty-state-desc" }, text), h("div", { class: "row center" }, btns)); },
    mode: on => { pickBtn.classList.toggle("primary", on); pickBtn.replaceChildren(icon(on ? "close" : "checkSquare", 14), on ? "退出多选" : "多选"); },
    picked: l => {
      bar.classList.toggle("hidden", !l.length); el.classList.toggle("has-picked", l.length > 0); el.classList.toggle("is-picking", l.length > 0);
      bar.replaceChildren(h("span", { class: "pick-count" }, `已选 ${l.length} 个`), h("button", { class: "btn sm", "data-act": "bar-all", onclick: () => T.all() }, "全选当前"), h("button", { class: "btn sm ghost", "data-act": "bar-none", onclick: () => { T.none(); T.mode(false); } }, "取消"), h("span", { class: "grow" }), ...(o.bar?.(l) || []),
        h("button", { class: "btn sm", "data-act": "bar-tags", onclick: () => tagAssets(l, load, allTags()) }, icon("bookmark", 13), "标签"), has("kind") ? h("button", { class: "btn sm", "data-act": "bar-kind", onclick: () => kindAssets(l, load, presets) }, "类型") : "", h("button", { class: "btn sm", "data-act": "bar-copy", onclick: () => copyAssets(l, after) }, icon("copy", 13), "复制"),
        h("button", { class: "btn sm", "data-act": "bar-atlas", onclick: async () => (await import("./atlas-dialog.js")).openAtlasDialog(l) }, icon("layers", 13), "合批"), h("button", { class: "btn sm danger", "data-act": "bar-remove", onclick: () => removeAssets(l, load) }, icon("trash", 13), "删除"));
    }
  });
  T.mode(false);

  function drawFilters() {
    const kinds = new Map(); for (const a of all) kinds.set(a.kind, (kinds.get(a.kind) || 0) + 1);
    if (F.kind && !kinds.has(F.kind)) F.kind = "";
    const tags = allTags(); if (F.tag && !tags.includes(F.tag)) F.tag = "";
    const sel = (field, first, list) => h("select", { class: "inp", "data-field": `lib-${field}`, "aria-label": first, onchange: e => { F[field] = e.target.value; draw(); }, value: F[field] }, h("option", { value: "" }, first), list.map(([v, t]) => h("option", { value: v }, t)));
    const chip = (field, text) => h("button", { type: "button", class: `chip ${F[field] ? "on" : ""}`, "aria-pressed": String(F[field]), "data-act": `lib-${field}`, onclick: () => { F[field] = !F[field]; draw(); } }, text);
    filters.classList.toggle("hidden", !all.length);
    filters.replaceChildren(...[has("kind") && (kinds.size > 1 || F.kind) ? sel("kind", "全部类型", [...kinds].map(([k, n]) => [k, `${kindName(presets, k)}（${n}）`])) : null, has("tag") && tags.length ? sel("tag", "全部标签", tags.map(t => [t, t])) : null, has("rig") ? chip("rig", "有骨骼") : null, has("anim") ? chip("anim", "有动画") : null, h("span", { class: "grow" }), h("span", { class: "muted small" }, "排序"), h("select", { class: "inp", "data-field": "lib-sort", "aria-label": "排序", value: F.sort, onchange: e => { F.sort = e.target.value; localStorage.setItem("pp.librarySort", F.sort); draw(); } }, Object.entries(SORTS).map(([k, [t]]) => h("option", { value: k }, t)))].filter(Boolean));
  }
  function draw() {
    drawFilters();
    const words = F.q.toLowerCase().split(/\s+/).filter(Boolean), hay = a => `${a.name} ${(a.tags || []).join(" ")} ${a.kind} ${kindName(presets, a.kind)} ${a.prompt || ""}`.toLowerCase();
    const shown = all.filter(a => words.every(w => hay(a).includes(w)) && (!F.kind || a.kind === F.kind) && (!F.tag || (a.tags || []).includes(F.tag)) && (!F.rig || a.skeleton) && (!F.anim || a.moves)).sort(SORTS[F.sort][1]);
    count.textContent = shown.length === all.length ? `共 ${all.length} 个` : `${shown.length} 个，一共 ${all.length} 个`;
    none.classList.toggle("hidden", !q.value);
    T.show(shown);
    o.shown?.(shown);
  }
  async function load() { all = (await api("/api/things/list")).assets.filter(a => !o.only || o.only(a)); draw(); }

  pickBtn.addEventListener("click", () => { const on = !T.choosing(); if (!on) T.none(); T.mode(on); });
  q.addEventListener("input", () => { F.q = q.value; draw(); });
  q.addEventListener("keydown", e => { if (e.key === "Escape" && !e.isComposing && q.value) { e.preventDefault(); q.value = F.q = ""; draw(); } else if (e.key === "ArrowDown" && T.items().length) { e.preventDefault(); T.focus(T.items()[0].id); } });

  // an AI or another window changed something: shown at once, but not under his hands
  closing.push(follow(c => {
    if (!c.reset && !["asset", "undo", "bake", "clear", "restore", "actions", "rig"].includes(c.what)) return;
    if (c.by === "mcp" && c.text) toast(c.what === "undo" ? c.text : `AI 刚${c.text}`, "ok");
    if (!document.querySelector(".name-edit, .menu")) load().catch(() => {});
  }));
  // pictures dropped on the page, or pasted
  if (o.add) {
    const on = (t, f) => { window.addEventListener(t, f); closing.push(() => window.removeEventListener(t, f)); }, isFiles = e => [...(e.dataTransfer?.types || [])].includes("Files") && !document.querySelector(".modal-mask");
    on("dragover", e => { if (!isFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; drop.classList.add("on"); });
    on("dragleave", e => { if (!e.relatedTarget) drop.classList.remove("on"); });
    on("drop", e => { drop.classList.remove("on"); if (!isFiles(e)) return; e.preventDefault(); take([...e.dataTransfer.files]); });
    on("paste", e => { if (e.target.closest?.("input, textarea") || document.querySelector(".modal-mask")) return; const l = [...(e.clipboardData?.files || [])]; if (l.length) { e.preventDefault(); take(l); } });
  }

  el.append(
    h("div", { class: "card" },
      h("div", { class: "lib-toolbar" },
        h("div", { class: "lib-toolbar-title" }, h("h3", {}, o.title), count),
        h("span", { class: "grow" }),
        h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), q, none),
        o.head || null,
        o.add ? h("button", { class: `btn ${o.addMain ? "primary" : ""}`, "data-act": "add-pictures", title: "也可以直接把图片拖到页面上，或者按 Ctrl+V 粘贴", onclick: pick }, icon("upload", 14), o.addLabel || "加图片") : null, pickBtn,
        h("a", { class: "btn", href: "#/library/bin", "data-act": "bin" }, icon("trash", 14), "回收站"), file),
      o.about || null, filters, grid),
    bar, o.add ? drop : "");
  await load();
  return { T, load, all: () => all, destroy: () => { T.destroy(); for (const f of closing) f(); } };
}
