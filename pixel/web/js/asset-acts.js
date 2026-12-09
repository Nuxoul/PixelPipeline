/**
 * What can be done with things of the library, from any page that shows them (the library now; the lists of 人物动画 and 骨骼 can use the same). Server: lib/things.mjs.
 * Everything says what it did and can be taken back. `after` runs when the list has to be read again, also after an undo.
 *   renameAsset(a, name, after)  copyAssets(list, after) → made  removeAssets(list, after)  tagAssets(list, after, all)  kindAssets(list, after, presets)  addPictures(files, kind, after) → made
 *   menuLines(list, after, o)    the lines for createThings({ more })
 *   kindName(presets, id)
 *   nameField(a, after)          its name in the head of a page: a click and it can be changed
 */
import { h, api, toast, modal, navigate, session } from "./util.js";
import { loadRgba, rgbaToDataUrl, fileToDataUrl } from "./imageio.js";
import { pixelize } from "/shared/pixelize.js";
import { paletteOf } from "/shared/character.js";
import { isCharacterKind } from "/shared/gen-prompt.js";
import { icon } from "./icons.js";
import { done } from "./things.js";

const post = (name, body) => api(`/api/things/${name}`, { method: "POST", body });
const names = l => (l.length === 1 ? `「${l[0].name}」` : ` ${l.length} 个素材`), ids = l => l.map(a => a.id);
const tell = (failed, what) => { if (failed?.length) toast(`${what}：${failed.map(f => `${f.name ? `「${f.name}」` : ""}${f.error}`).slice(0, 3).join("；")}${failed.length > 3 ? ` 等 ${failed.length} 个` : ""}`, "err"); };
export const kindName = (presets, id) => (presets.kinds.find(k => k.id === id)?.name || id || "没有类型").replace(/（.*）$/, "");

/** somebody with a body: a page of its own with actions and skeleton */
export const isFigure = (presets, a) => Boolean(a.skeleton) || isCharacterKind(presets, a.kind) || presets.kinds.some(k => k.id === a.kind && (k.directions || k.actions));
export const isWeapon = a => /weapon|handheld/i.test(String(a.kind || "")) || Boolean(a.grip);

const tryTo = async (f, what) => { try { return await f(); } catch (err) { toast(`${what}：${err.message}`, "err"); return null; } };

/** a list of changes, and the way back */
async function edit(list, text, after) {
  const r = await post("edit", { list });
  tell(r.failed, "有的没改成");
  await after?.();
  if (r.assets.length) done(text, async () => { const b = await post("edit", { list: r.before }); await after?.(); if (b.failed.length) throw new Error(b.failed[0].error); });
  return r.assets;
}

export async function renameAsset(a, name, after) {
  const r = await edit([{ id: a.id, name }], `改名叫「${name}」了`, after);
  return r.length > 0;
}

export async function copyAssets(list, after) {
  const r = await tryTo(() => post("copy", { ids: ids(list) }), "没复制成");
  if (!r) return [];
  tell(r.failed, "有的没复制成");
  await after?.(r.made);
  if (r.made.length) done(r.made.length === 1 ? `复制好了：「${r.made[0].name}」` : `复制了 ${r.made.length} 个`, async () => { await post("remove", { ids: ids(r.made) }); await after?.(); return "复制的那份放进回收站了"; });
  return r.made;
}

export async function removeAssets(list, after) {
  const r = await tryTo(() => post("remove", { ids: ids(list) }), "没删掉");
  if (!r) return false;
  tell(r.failed, "有的没删掉");
  await after?.();
  if (!r.gone.length) return false;
  done(`删掉了${names(r.gone)}${r.held.length ? `，${r.gone.length > 1 ? "其中有" : "这是"}${r.held.slice(0, 3).join("、")}${r.held.length > 3 ? ` 等 ${r.held.length} 个人物` : ""}手里的武器` : ""}`, async () => { const b = await post("restore", { keys: r.gone.map(g => g.key) }); await after?.(); if (b.failed.length) throw new Error(b.failed[0].error); return `${names(r.gone)}回来了`.trim(); });
  return true;
}

/** all: every tag there is. A tag that only some of them have is shown dashed */
export function tagAssets(list, after, all = []) {
  const has = t => list.filter(a => (a.tags || []).includes(t)).length, want = new Map(), m = modal(list.length === 1 ? `「${list[0].name}」的标签` : `${list.length} 个素材的标签`);
  const box = h("div", { class: "tag-picks" }), tags = new Set([...list.flatMap(a => a.tags || []), ...all]);
  const inp = h("input", { class: "inp", placeholder: "新标签，按回车加上；几个用空格分开", "data-field": "new-tag" });
  const draw = () => box.replaceChildren(...(tags.size ? [...tags].map(t => { const n = want.has(t) ? (want.get(t) ? list.length : 0) : has(t), on = n === list.length; return h("button", { type: "button", class: `chip ${on ? "on" : n ? "some" : ""}`, "data-tag": t, title: n && !on ? `${n} 个有` : null, onclick: () => { want.set(t, !on); draw(); } }, on ? icon("check", 11) : null, t); }) : [h("span", { class: "muted small" }, "还没有标签，在下面写一个。")]));
  const add = () => { for (const t of inp.value.split(/[\s,，、]+/).filter(Boolean)) { tags.add(t); want.set(t, true); } inp.value = ""; draw(); };
  inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); inp.value.trim() ? add() : save(); } });
  const save = async () => {
    if (inp.value.trim()) add();
    const change = list.map(a => ({ id: a.id, was: a.tags || [], tags: [...(a.tags || []).filter(t => want.get(t) !== false), ...[...want].filter(([t, on]) => on && !(a.tags || []).includes(t)).map(([t]) => t)] })).filter(c => c.tags.join("\n") !== c.was.join("\n"));
    m.close();
    if (change.length) await tryTo(() => edit(change.map(({ id, tags }) => ({ id, tags })), `${names(list)}的标签改好了`.trim(), after), "标签没改成");
  };
  draw();
  m.body.append(h("div", { class: "stack-sm", "data-screen": "tags" }, box, inp, h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "取消"), h("button", { class: "btn primary", "data-act": "tags-save", onclick: save }, "好"))));
  inp.focus();
}

export function kindAssets(list, after, presets) {
  const m = modal(list.length === 1 ? `「${list[0].name}」是什么` : `这 ${list.length} 个是什么`), now = new Set(list.map(a => a.kind)), one = now.size === 1 ? [...now][0] : null;
  m.body.append(h("div", { class: "tag-picks", "data-screen": "kinds" }, presets.kinds.map(k => h("button", { type: "button", class: `chip ${k.id === one ? "on" : ""}`, "data-kind": k.id, onclick: async () => { m.close(); const l = list.filter(a => a.kind !== k.id); if (l.length) await tryTo(() => edit(l.map(a => ({ id: a.id, kind: k.id })), `${names(l)}的类型改成「${kindName(presets, k.id)}」了`.trim(), after), "类型没改成"); } }, k.name))));
}

/** pictures from a folder, another page or the clipboard. Pixel pictures as they are; a big one is turned into real pixels, and its original stays for 重新整理 */
export async function addPictures(files, kind, after, presets) {
  const list = [...files].filter(f => /^image\//.test(f.type)), made = [], bad = [...files].filter(f => !/^image\//.test(f.type)).map(f => ({ name: f.name, error: "不是图片" }));
  for (const f of list) try {
    const src = await loadRgba(await fileToDataUrl(f)), big = Math.max(src.w, src.h) > 160, { rgba, w, h: H } = big ? pixelize(src.rgba, src.w, src.h, { colors: 24 }) : src;
    made.push((await post("add", { name: f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "图片", kind, pivot: isCharacterKind(presets, kind) ? "bottom" : "center", tags: [], png: rgbaToDataUrl(rgba, w, H), palette: paletteOf(rgba).slice(0, 64), ...(big ? { raw: rgbaToDataUrl(src.rgba, src.w, src.h), params: { colors: 24 } } : {}) })).asset);
  } catch (err) { bad.push({ name: f.name, error: err.message }); }
  tell(bad, "有的没加进来");
  await after?.(made);
  if (made.length) done(made.length === 1 ? `加进来了：「${made[0].name}」` : `加进来 ${made.length} 张`, async () => { await post("remove", { ids: ids(made) }); await after?.(); return "放进回收站了"; });
  return made;
}

/** o: { presets, tags: every tag there is } */
export function menuLines(list, after, { presets, tags = [] }) {
  const a = list[0], one = list.length === 1, figure = one && isFigure(presets, a);
  return [
    figure ? { label: "总览与动作", icon: "character", act: "to-character", run: () => navigate(`#/character/${a.id}`) } : null,
    figure ? { label: a.skeleton ? "骨骼与特效" : "做骨骼", icon: "bone", act: "to-rig", run: () => navigate(`#/rig/${a.id}`) } : null,
    figure ? { label: "版本和手改像素", icon: "image", act: "to-detail", run: () => navigate(`#/library/${a.id}`) } : null,
    one && !figure ? { label: "拿来当人物做动画", icon: "character", act: "to-character", run: () => navigate(`#/character/${a.id}`) } : null,
    null,
    { label: "标签…", icon: "bookmark", act: "tags", run: () => tagAssets(list, after, tags) },
    { label: "换类型…", icon: "library", act: "kinds", run: () => kindAssets(list, after, presets) },
    null,
    one ? { label: "导出到引擎…", icon: "download", act: "export", run: async () => (await import("./export-dialog.js")).openExportDialog(a) } : null,
    { label: one ? "合批…" : `合批 ${list.length} 个…`, icon: "layers", act: "atlas", run: async () => (await import("./atlas-dialog.js")).openAtlasDialog(list) },
    one ? { label: "再出一张类似的", icon: "sparkle", act: "remix", run: () => { session.generateFrom = { subject: a.prompt || a.name, kind: a.kind }; navigate("#/generate"); } } : null
  ].filter((l, i, all) => l || (i && all[i - 1]));
}

/** a: { id, name }; after(name) when it is saved, also by 撤销 */
export function nameField(a, after) {
  const text = h("span", {}, a.name), b = h("button", { type: "button", class: "name-field", title: "点一下改名", "data-act": "name", onclick: e => { e.stopPropagation(); change(); } }, text, icon("edit", 12));
  const put = (n, who) => { a.name = n; text.textContent = n; after?.(n, who); };
  function change() {
    const was = a.name, inp = h("input", { class: "inp name-field-edit", value: was, maxlength: "120", "aria-label": "名字", "data-field": "page-name" });
    let open = true;
    const end = async save => {
      if (!open) return;
      open = false;
      const next = inp.value.trim();
      inp.replaceWith(b);
      if (!save || !next || next === was) return;
      put(next);
      try {
        const r = await post("edit", { list: [{ id: a.id, name: next }] });
        if (r.failed.length) throw new Error(r.failed[0].error);
        done(`改名叫「${next}」了`, async () => { const x = await post("edit", { list: r.before }); if (x.failed.length) throw new Error(x.failed[0].error); put(was); });
      } catch (err) { put(was); toast(`没改成：${err.message}`, "err"); }
    };
    b.replaceWith(inp); inp.focus(); inp.select();
    inp.addEventListener("keydown", e => { e.stopPropagation(); if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") { e.preventDefault(); end(false); } });
    inp.addEventListener("blur", () => end(true));
  }
  return b;
}
