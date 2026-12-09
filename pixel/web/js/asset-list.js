/**
 * A list of things of the library (the page 素材; anything else that shows some can use it). Search, sort, tags, cards with their buttons and menu, picking several, pictures dropped in.
 * What is done often is on the card and in the bar at the bottom; the menu has it once more, and the rest.
 *   assetList(el, o) → { T, load, destroy }      o: {
 *     at          where (what he searched for stays there while the program is open)        title, about (elements under it)        presets
 *     only(a)     which ones belong here           filters: of "kind", "tag", "rig", "anim"
 *     tabs        an element at the left of the toolbar        buttons(a) → the buttons of a card        badge(a) → [class, text] in the corner of its picture
 *     loaded(all) everything there is, after each reading (before only() takes out what belongs here)
 *     open(a)     tags(a) → elements under the name (left out: kind, skeleton, actions)        more(list) → further lines of the menu        bar(list) → further buttons for several
 *     add         the kind of pictures that are dropped in (left out: none can)        head → further buttons        bin: the way to the recycle bin
 *     empty(pick) → [icon, title, text, …buttons] when there is nothing at all
 *   }
 */
import { h, api, toast, session, aiSaid } from "./util.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";
import { createThings } from "./things.js";
import { renameAsset, copyAssets, removeAssets, tagAssets, kindAssets, addPictures, menuLines, kindName } from "./asset-acts.js";

export const versionOf = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
export const pictureUrl = a => a.picture || `/data/library/${a.id}/${versionOf(a).file}?t=${encodeURIComponent(a.updatedAt)}`;
const SORTS = { changed: ["最近改的", (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))], made: ["最新加的", (a, b) => String(b.createdAt).localeCompare(String(a.createdAt))], name: ["名字", (a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true })], size: ["大小", (a, b) => versionOf(b).w * versionOf(b).h - versionOf(a).w * versionOf(a).h] };
const NONE = { q: "", kind: "", tag: "", rig: false, anim: false };

export async function assetList(el, o) {
  const { presets } = o, has = f => (o.filters || []).includes(f), closing = [], F = (session.lists ||= {})[o.at] ||= { ...NONE, sort: localStorage.getItem("pp.librarySort") || "changed" };
  if (!SORTS[F.sort]) F.sort = "changed";
  let all = [];
  const q = h("input", { class: "inp", placeholder: "搜名字、标签、描述…", value: F.q, "data-field": "lib-search" });
  const none = h("button", { class: "search-clear hidden", type: "button", title: "清空搜索", onclick: () => { q.value = F.q = ""; draw(); q.focus(); } }, icon("close", 12));
  const count = h("span", { class: "muted small" }, "0 个"), grid = h("div", { class: "thumbs" }), bar = h("div", { class: "pick-bar hidden" }), filters = h("div", { class: "lib-filters" });
  const file = h("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" }, onchange: () => { const l = [...file.files]; file.value = ""; take(l); } }), drop = h("div", { class: "lib-drop" }, "松开就加进来"), pick = () => file.click();

  const sorts = h("select", { class: "inp", "data-field": "lib-sort", "aria-label": "排序", onchange: e => { F.sort = e.target.value; localStorage.setItem("pp.librarySort", F.sort); draw(); } }, Object.entries(SORTS).map(([k, [t]]) => h("option", { value: k }, t)));
  const everything = () => { Object.assign(F, NONE); q.value = ""; draw(); };
  const after = async made => { await load(); if (made?.length) { if (made.some(a => !T.items().some(x => x.id === a.id))) everything(); T.focus(made[0].id); } };
  const allTags = () => [...new Set(all.flatMap(a => a.tags || []))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const take = async files => { if (!files.length || !o.add) return; const made = await addPictures(files, F.kind || o.add, after, presets); if (made.length === 1 && o.added) o.added(made[0]); else if (made.length) T.pick(made.map(a => a.id)); };

  const T = createThings({
    grid, key: a => a.id, name: a => a.name, open: o.open, word: JSON.stringify,
    box: document.querySelector("main"),
    card: a => { const v = versionOf(a), b = o.badge?.(a), btns = o.buttons?.(a); return [h("div", { class: "pic checker" }, h("img", { src: pictureUrl(a), class: "px", draggable: "false", loading: "lazy" }), b ? h("span", { class: `thumb-badge ${b[0]}` }, b[1]) : null),
      [h("div", { class: "thumb-meta" }, o.tags ? o.tags(a) : h("span", { class: "tag mono" }, `${v.w}×${v.h}`), (a.tags || []).slice(0, 3).map(t => h("button", { type: "button", class: "tag", title: `只看「${t}」`, "data-tag-of": t, onclick: () => { F.tag = F.tag === t ? "" : t; draw(); } }, t))), btns ? h("div", { class: "thing-btns" }, btns) : null]]; },
    rename: (a, name) => renameAsset(a, name, load), copy: l => copyAssets(l, after), remove: l => removeAssets(l, load),
    more: l => [...(o.more?.(l) || []), ...menuLines(l, load, { presets, tags: allTags() })],
    empty: () => { const [ico, title, text, ...btns] = all.length ? [icon("search", 20), F.q.trim() ? `没找到「${F.q.trim()}」` : "没有这样的", "换个词，或者把筛选去掉。", h("button", { class: "btn sm", "data-act": "no-filter", onclick: everything }, "看全部")] : o.empty(pick); return h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, ico), h("div", { class: "empty-state-title" }, title), h("div", { class: "empty-state-desc" }, text), h("div", { class: "row center" }, btns)); },
    picked: l => {
      bar.classList.toggle("hidden", !l.length); el.classList.toggle("has-picked", l.length > 0); el.classList.toggle("is-picking", l.length > 0);
      bar.replaceChildren(h("span", { class: "pick-count" }, `已选 ${l.length} 个`), h("button", { class: "btn sm", "data-act": "bar-all", onclick: () => T.all() }, "全选当前"), h("button", { class: "btn sm ghost", "data-act": "bar-none", onclick: () => T.none() }, "取消"), h("span", { class: "grow" }), ...(o.bar?.(l) || []),
        h("button", { class: "btn sm", "data-act": "bar-tags", onclick: () => tagAssets(l, load, allTags()) }, icon("bookmark", 13), "标签"), h("button", { class: "btn sm", "data-act": "bar-kind", onclick: () => kindAssets(l, load, presets) }, "类型"), h("button", { class: "btn sm", "data-act": "bar-copy", onclick: () => copyAssets(l, after) }, icon("copy", 13), "复制"),
        h("button", { class: "btn sm", "data-act": "bar-atlas", onclick: async () => (await import("./atlas-dialog.js")).openAtlasDialog(l) }, icon("layers", 13), "合批"), h("button", { class: "btn sm danger", "data-act": "bar-remove", onclick: () => removeAssets(l, load) }, icon("trash", 13), "删除"));
    }
  });

  function drawFilters() {
    const kinds = new Map(); for (const a of all) kinds.set(a.kind, (kinds.get(a.kind) || 0) + 1);
    if (F.kind && !kinds.has(F.kind)) F.kind = "";
    const tags = allTags(), nOf = t => all.filter(a => (a.tags || []).includes(t)).length; if (F.tag && !tags.includes(F.tag)) F.tag = "";
    const sel = (field, first, list) => h("select", { class: "inp", "data-field": `lib-${field}`, "aria-label": first, onchange: e => { F[field] = e.target.value; draw(); }, value: F[field] }, h("option", { value: "" }, first), list.map(([v, t]) => h("option", { value: v }, t)));
    const chip = (field, text) => h("button", { type: "button", class: `chip ${F[field] ? "on" : ""}`, "aria-pressed": String(F[field]), "data-act": `lib-${field}`, onclick: () => { F[field] = !F[field]; draw(); } }, text);
    filters.classList.toggle("hidden", !all.length);
    filters.replaceChildren(...[has("kind") && (kinds.size > 1 || F.kind) ? sel("kind", "全部类型", [...kinds].map(([k, n]) => [k, `${kindName(presets, k)}（${n}）`])) : null, has("rig") ? chip("rig", "有骨骼") : null, has("anim") ? chip("anim", "有动画") : null,
      has("tag") && tags.length ? [h("span", { class: "top-sep" }), h("span", { class: "muted small" }, "标签")] : null,
      has("tag") ? h("div", { class: "lib-tags" }, tags.map(t => h("button", { type: "button", class: `chip ${F.tag === t ? "on" : ""}`, "aria-pressed": String(F.tag === t), "data-tag-filter": t, onclick: () => { F.tag = F.tag === t ? "" : t; draw(); } }, t, h("i", {}, String(nOf(t)))))) : h("span", { class: "grow" }), count].flat().filter(Boolean));
    sorts.value = F.sort;
  }
  /** stay: where they are now, also the ones that were changed (an AI does one after the other: nothing jumps away under his hand) */
  function draw(stay = false) {
    drawFilters();
    const words = F.q.toLowerCase().split(/\s+/).filter(Boolean), hay = a => `${a.name} ${(a.tags || []).join(" ")} ${a.kind} ${kindName(presets, a.kind)} ${a.prompt || ""}`.toLowerCase();
    const shown = all.filter(a => words.every(w => hay(a).includes(w)) && (!F.kind || a.kind === F.kind) && (!F.tag || (a.tags || []).includes(F.tag)) && (!F.rig || a.skeleton) && (!F.anim || a.moves)).sort(SORTS[F.sort][1]);
    if (stay === true) { const at = new Map(T.items().map((a, i) => [a.id, i])); shown.sort((p, q) => (at.get(p.id) ?? -1) - (at.get(q.id) ?? -1)); }
    count.textContent = shown.length === all.length ? `共 ${all.length} 个` : `${shown.length} 个，一共 ${all.length} 个`;
    none.classList.toggle("hidden", !q.value);
    T.show(shown);
  }
  let every = [];
  const mine = () => { all = every.filter(a => !o.only || o.only(a)); };
  async function load() { every = (await api("/api/things/list")).assets; o.loaded?.(every, false); mine(); draw(); }
  /** only these were changed */
  async function again(ids) {
    const r = await api(`/api/things/list?ids=${ids.join()}`), now = new Map(r.assets.map(a => [a.id, a])), n = every.length;
    every = every.filter(a => !r.gone.includes(a.id)).map(a => { const x = now.get(a.id); now.delete(a.id); return x || a; });
    every.unshift(...now.values());
    o.loaded?.(every, every.length === n); mine(); draw(true);
  }

  q.addEventListener("input", () => { F.q = q.value; draw(); });
  q.addEventListener("keydown", e => { if (e.key === "Escape" && !e.isComposing && q.value) { e.preventDefault(); q.value = F.q = ""; draw(); } else if (e.key === "ArrowDown" && T.items().length) { e.preventDefault(); T.focus(T.items()[0].id); } });

  // an AI or another window changed something: shown at once, but not under his hands
  closing.push(follow(c => {
    if (!c.reset && !["asset", "undo", "bake", "clear", "restore", "actions", "rig"].includes(c.what)) return;
    if (c.by === "mcp" && c.text) { if (c.what === "undo") toast(c.text, "ok"); else aiSaid(c.text); }
    if (c.reset || !c.id) whole = true; else changed.add(c.id);
    soon ||= setTimeout(readAgain, 1000);
  }));
  // (collected: AIs change something all the time)
  const changed = new Set();
  let soon = 0, whole = false, over = false;
  async function readAgain() {
    if (over) return;
    if (document.querySelector(".name-edit, .menu") || document.visibilityState !== "visible") { soon = setTimeout(readAgain, 700); return; }
    const ids = [...changed], everything = whole || ids.length > 150;
    changed.clear(); whole = false;
    try { if (everything) await load(); else if (ids.length) await again(ids); } catch { /* the next change reads it again */ for (const id of ids) changed.add(id); }
    soon = changed.size || whole ? setTimeout(readAgain, 1000) : 0;
  }
  closing.push(() => { over = true; clearTimeout(soon); });
  // pictures dropped on the page, or pasted
  if (o.add) {
    const on = (t, f) => { window.addEventListener(t, f); closing.push(() => window.removeEventListener(t, f)); }, isFiles = e => [...(e.dataTransfer?.types || [])].includes("Files") && !document.querySelector(".modal-mask");
    on("dragover", e => { if (!isFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; drop.classList.add("on"); });
    on("dragleave", e => { if (!e.relatedTarget) drop.classList.remove("on"); });
    on("drop", e => { drop.classList.remove("on"); if (!isFiles(e)) return; e.preventDefault(); take([...e.dataTransfer.files]); });
    on("paste", e => { if (e.target.closest?.("input, textarea") || document.querySelector(".modal-mask")) return; const l = [...(e.clipboardData?.files || [])]; if (l.length) { e.preventDefault(); take(l); } });
  }

  el.append(
    h("div", { class: "lib-toolbar" },
      o.tabs || h("h3", {}, o.title),
      h("span", { class: "grow" }),
      h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), q, none),
      sorts,
      o.add ? h("button", { class: "btn", "data-act": "add-pictures", title: "也可以直接把图片拖到页面上，或者按 Ctrl+V 粘贴", onclick: pick }, icon("upload", 14), o.addLabel || "导入图片") : null,
      o.head || null, file),
    o.about || "", filters, grid, bar, o.add ? drop : "");
  await load();
  return { T, load, all: () => all, destroy: () => { T.destroy(); for (const f of closing) f(); } };
}
