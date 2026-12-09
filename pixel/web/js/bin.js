/** 回收站 (#/library/bin): everything that was deleted, from the pages and by an AI: assets, skeletons, effects. Server: lib/things.mjs */
import { h, api, toast } from "./util.js";
import { icon } from "./icons.js";
import { ask, createThings } from "./things.js";
import { kindName } from "./asset-acts.js";

const TYPE = { asset: "素材", rig: "骨骼", action: "动作", version: "旧版本", raw: "AI 原图", motion: "我的动作", effect: "特效", folder: "特效文件夹", cell: "画好的动画", export: "导出的文件" };
const when = t => { const d = new Date(t), p = n => String(n).padStart(2, "0"); return `${d.toDateString() === new Date().toDateString() ? "今天" : `${d.getMonth() + 1} 月 ${d.getDate()} 日`} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const post = (name, body) => api(`/api/things/${name}`, { method: "POST", body });

/** tabs: the tabs of 素材; count(n): how many there are */
export async function renderBin(el, presets, { tabs = null, count: tell = null } = {}) {
  let all = [], type = "all", off = false;
  const grid = h("div", { class: "thumbs bin" }), count = h("span", { class: "muted small" }), chips = h("div", { class: "lib-filters" }), bar = h("div", { class: "pick-bar hidden" }), note = h("div", { class: "callout hidden" }, icon("info", 14), h("span", {}, "特效工作台没开，删掉的特效这里看不到。"));
  const clear = h("button", { class: "btn danger", "data-act": "bin-empty", onclick: () => away(all, true) }, icon("trash", 14), "清空");

  async function back(list, replace = false) {
    let r;
    try { r = await post("restore", { keys: list.map(t => t.key), replace }); } catch (err) { toast(`没拿回来：${err.message}`, "err"); return; }
    await load();
    if (r.back.length) toast(r.back.length === 1 ? r.back[0].text : `${r.back.length} 个都回来了`, "ok");
    const taken = r.failed.filter(f => f.exists), bad = r.failed.filter(f => !f.exists);
    if (bad.length) toast(`没拿回来：${bad[0].error}${bad.length > 1 ? ` 等 ${bad.length} 个` : ""}`, "err");
    if (taken.length) { const l = list.filter(t => taken.some(f => f.key === t.key)); if (await ask("换回以前的骨骼？", [`「${l[0].name}」${l.length > 1 ? `等 ${l.length} 个人物` : ""}后来又做了新的骨骼。换回以前的，新的会放进回收站。`], [{ label: "留着新的", value: null }, { label: "换回以前的", value: "go", cls: "primary", act: "bin-replace" }]) === "go") await back(l, true); }
  }
  /** for good: the only thing here that asks */
  async function away(list, whole = false) {
    if (!list.length || (await ask(whole ? "清空回收站？" : list.length === 1 ? `彻底删掉「${list[0].name}」？` : `彻底删掉这 ${list.length} 个？`, [`${whole ? `里面的 ${list.length} 个` : "它们"}会从硬盘上删掉，再也拿不回来。`.replace("它们", list.length === 1 ? "它" : "它们")], [{ label: "留着", value: null }, { label: whole ? "清空" : "彻底删掉", value: "go", cls: "danger", act: "bin-empty-go" }])) !== "go") return;
    try { const r = await post("empty", { keys: list.map(t => t.key), sure: true }); toast(r.failed.length ? `有 ${r.failed.length} 个没删掉：${r.failed[0].error}` : whole ? "回收站清空了" : "彻底删掉了", r.failed.length ? "err" : "ok"); } catch (err) { toast(`没删掉：${err.message}`, "err"); }
    await load();
  }

  const T = createThings({
    grid, box: document.querySelector("main"), key: t => t.key, name: t => (t.type === "rig" ? `${t.name}的骨骼` : t.name),
    card: t => [h("div", { class: "pic checker" }, t.picture ? h("img", { src: t.picture, class: "px", loading: "lazy" }) : h("div", { class: "bin-none" }, icon({ folder: "folder", effect: "bolt", raw: "image", version: "image" }[t.type] || "bone", 34))),
      [h("div", { class: "thumb-meta" }, h("span", { class: `tag ${t.type === "asset" ? "" : "blue"}` }, t.type === "asset" && t.kind ? kindName(presets, t.kind) : TYPE[t.type]), h("span", { class: "muted xs" }, when(t.at))), h("div", { class: "thing-btns" }, h("button", { type: "button", class: "btn sm", "data-act": "card-back", onclick: () => back([t]) }, icon("undo", 12), "拿回来"))]],
    more: l => [{ label: l.length > 1 ? `拿回来 ${l.length} 个` : "拿回来", icon: "undo", act: "bin-back", run: () => back(l) }, null, { label: l.length > 1 ? `彻底删掉 ${l.length} 个…` : "彻底删掉…", icon: "trash", danger: true, act: "bin-away", run: () => away(l) }],
    empty: () => h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, icon("trash", 20)), h("div", { class: "empty-state-title" }, type === "all" ? "回收站是空的" : `没有删掉的${TYPE[type]}`), h("div", { class: "empty-state-desc" }, "删掉的素材、骨骼、动作、特效都会先放在这里。")),
    picked: l => {
      bar.classList.toggle("hidden", !l.length); el.classList.toggle("has-picked", l.length > 0);
      bar.replaceChildren(h("span", { class: "pick-count" }, `已选 ${l.length} 个`), h("button", { class: "btn sm", onclick: () => T.all() }, "全选"), h("button", { class: "btn sm ghost", onclick: () => T.none() }, "取消"), h("span", { class: "grow" }), h("button", { class: "btn sm ghost danger", "data-act": "bar-away", onclick: () => away(l) }, "彻底删掉…"), h("button", { class: "btn sm primary", "data-act": "bar-back", onclick: () => back(l) }, icon("undo", 13), "拿回来"));
    }
  });
  function draw() {
    const has = [...new Set(all.map(t => (t.type === "folder" ? "effect" : t.type)))];
    if (type !== "all" && !has.includes(type)) type = "all";
    const shown = all.filter(t => type === "all" || t.type === type || (type === "effect" && t.type === "folder"));
    count.textContent = `${all.length} 个`; tell?.(all.length); clear.disabled = !all.length; note.classList.toggle("hidden", !off);
    chips.replaceChildren(...(has.length > 1 ? ["all", ...has].map(t => h("button", { type: "button", class: `chip ${type === t ? "on" : ""}`, "data-type": t, onclick: () => { type = t; draw(); } }, t === "all" ? "全部" : TYPE[t])) : []));
    T.show(shown);
  }
  async function load() { const r = await api("/api/things/bin"); all = r.items; off = !r.vfx; draw(); }

  el.append(h("div", { class: "lib-toolbar" }, tabs, h("span", { class: "grow" }), count, clear), note, chips, grid, bar);
  await load();
  return { destroy: T.destroy, reload: load };
}
