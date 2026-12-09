/**
 * The bar over both pages of a character (总览与动作, 骨骼与特效). Contract: docs/新界面-约定.md.
 *   mountWorkspace(el, { asset, tab: "overview" | "rig", act: () => id | null, flush: async () => boolean, changed: asset => void, more?: () => lines of the menu })
 *     → { state(s: "saved" | "saving" | "dirty" | "error", text?), asset(a): another name or picture, el }
 * It is put first into el. The other tab and 导出… wait for flush(): false (or an error) = what he has in his hands isn't saved, so he stays where he is.
 * It needs no end: when its page is gone, its keys are gone.
 *   openEarlier(asset, flush)   the window 回到以前的样子… (server: lib/rig-before.mjs)
 */
import { h, api, toast, modal, navigate } from "./util.js";
import { icon } from "./icons.js";
import { openMenu, done } from "./things.js";
import { nameField, copyAssets, removeAssets, tagAssets } from "./asset-acts.js";

const versionOf = a => a.versions?.find(v => v.v === a.current) || a.versions?.at(-1);
const typing = e => Boolean(e.target?.closest?.("input, textarea, select, [contenteditable]"));
const STATES = { saved: ["check", "已自动保存"], saving: ["spin", "保存中…"], dirty: ["dot", "有改动，马上保存"], error: ["warn", "没保存上"] };

export function mountWorkspace(el, { asset, tab, act = () => null, flush = async () => true, changed = () => {}, more = () => [] }) {
  let a = { ...asset }, busy = false;
  const pic = h("img", { class: "px", alt: "", draggable: "false" }), size = h("span", { class: "tag mono ws-size" }), nameBox = h("span", { class: "ws-name" }), note = h("button", { type: "button", class: "ws-state", "data-act": "ws-state", title: "点开可以回到以前的样子", onclick: () => earlier() });

  const draw = () => {
    const v = versionOf(a);
    if (v) { pic.src = `/data/library/${a.id}/${v.file}?v=${encodeURIComponent(a.updatedAt || "")}`; size.textContent = `${v.w}×${v.h}`; }
    nameBox.title = `${a.name}（点一下改名，或者按 F2）`;
    nameBox.replaceChildren(nameField(a, () => { nameBox.title = a.name; changed({ ...a }); }));
  };
  function state(s, text) {
    const [ico, word] = STATES[s] || STATES.saved;
    note.className = `ws-state is-${s}`;
    note.dataset.state = s;
    note.replaceChildren(ico === "spin" ? h("span", { class: "spinner" }) : ico === "dot" ? h("span", { class: "ws-dot" }) : icon(ico, 13), h("span", {}, text || word));
  }
  /** first what is in his hands, then f. → was it done */
  async function after(f) {
    if (busy) return false;
    busy = true;
    try {
      document.activeElement?.blur?.();   // (a field he is still in)
      let ok = false;
      try { ok = (await flush()) !== false; } catch (err) { toast(`还没保存上，先留在这里：${err.message}`, "err"); return false; }
      if (!ok) { toast("还有改动没保存上，先留在这里", "err"); return false; }
      await f();
      return true;
    } finally { busy = false; }
  }
  const go = to => after(() => { const id = act(); navigate(`#/${to === "rig" ? "rig" : "character"}/${a.id}${id ? `?act=${encodeURIComponent(id)}` : ""}`); });
  const exporting = () => after(async () => (await import("./export-dialog.js")).openExportDialog(a));
  const earlier = () => openEarlier(a, flush);
  const rename = () => nameBox.querySelector('[data-act="name"]')?.click();
  const seg = (id, text) => h("button", { type: "button", role: "tab", class: tab === id ? "on" : "", "aria-selected": String(tab === id), "data-tab": id, onclick: () => { if (tab !== id) go(id); } }, text);

  const menu = e => {
    const r = e.currentTarget.getBoundingClientRect(), lines = more();
    openMenu(r.right - 190, r.bottom + 4, [
      { label: "改名", icon: "edit", key: "F2", act: "ws-rename", run: rename },
      { label: "标签…", icon: "bookmark", act: "ws-tags", run: () => tagAssets([a], async () => { a = { ...a, ...(await api(`/api/assets/${a.id}`)).asset }; changed({ ...a }); }) },
      ...(lines.length ? [null, ...lines] : []),
      null,
      { label: "回到以前的样子…", icon: "undo", act: "ws-earlier", run: earlier },
      { label: "版本和详细记录", icon: "library", act: "ws-detail", run: () => after(() => navigate(`#/library/${a.id}`)) },
      null,
      { label: "复制整个人物", icon: "copy", act: "ws-copy", run: () => after(() => copyAssets([a], made => { if (made?.length) navigate(`#/character/${made[0].id}`); else navigate(`#/character/${a.id}`); })) },
      { label: "删除人物", icon: "trash", danger: true, act: "ws-remove", run: () => after(() => removeAssets([a], () => { navigate("#/library?kind=character"); })) }
    ]);
  };

  const bar = h("div", { class: "workspace", "data-tab": tab },
    h("a", { href: "#/library?kind=character", class: "btn ghost sm ws-back", "data-act": "ws-back", title: "回到素材" }, icon("arrowLeft", 13), "素材"),
    h("span", { class: "ws-pic checker" }, pic), nameBox, size,
    h("span", { class: "ws-sep" }),
    h("div", { class: "ws-tabs", role: "tablist" }, seg("overview", "总览与动作"), seg("rig", "骨骼与特效")),
    h("span", { class: "grow" }), note,
    h("button", { type: "button", class: "btn primary ws-export", "data-act": "export", title: "导出到引擎 (Ctrl+E)", onclick: exporting }, icon("download", 14), "导出…"),
    h("button", { type: "button", class: "btn ghost icon-only ws-more", "data-act": "ws-more", title: "更多", "aria-label": "更多", onclick: menu }, "⋯"));

  function onKey(e) {
    if (!bar.isConnected) { document.removeEventListener("keydown", onKey); return; }
    if (e.defaultPrevented || e.isComposing || typing(e) || document.querySelector(".modal-mask")) return;
    if (e.key === "F2") { e.preventDefault(); rename(); } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "e") { e.preventDefault(); exporting(); }
  }
  document.addEventListener("keydown", onKey);
  draw();
  state("saved");
  el.prepend(bar);
  return { el: bar, state, asset: next => { a = { ...a, ...next }; draw(); } };
}

// ─── back to how it was ────────────────────────────────────────────────────────

const when = at => { const d = new Date(at), two = n => String(n).padStart(2, "0"), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return `${days === 0 ? "今天" : days === 1 ? "昨天" : `${d.getMonth() + 1} 月 ${d.getDate()} 日`} ${two(d.getHours())}:${two(d.getMinutes())}`; };

export async function openEarlier(asset, flush = async () => true) {
  const url = `/api/rig-before/${asset.id}`;
  let items;
  try { if ((await flush()) === false) { toast("还有改动没保存上，先留在这里", "err"); return; } ({ items } = await api(url)); } catch (err) { toast(`打不开：${err.message}`, "err"); return; }
  const m = modal("回到以前的样子"), here = location.hash, again = () => { if (location.hash === here) navigate(here); };
  const back = async (key, b) => {
    b.disabled = true;
    try {
      const r = await api(url, { method: "POST", body: { key } });
      m.close();
      again();
      done("回到以前的骨骼了", async () => { if (r.undo) await api(url, { method: "POST", body: { key: r.undo } }); again(); return "换回刚才的了"; });
    } catch (err) { b.disabled = false; toast(`没换成：${err.message}`, "err"); }
  };
  m.body.append(h("div", { class: "stack-sm", "data-screen": "earlier" },
    h("div", { class: "muted small" }, "每次打开骨骼开始改之前，都会留一份原来的，最近 10 份。换回去以后，现在的这份也会留着。"),
    items.length
      ? h("div", { class: "ws-earlier" }, items.map(x => { const b = h("button", { type: "button", class: "btn sm", "data-act": "earlier-go", "data-key": x.key, disabled: x.same, onclick: () => back(x.key, b) }, x.same ? "和现在一样" : "换回这份"); return h("div", { class: "ws-earlier-row" }, h("span", { class: "ws-earlier-pic checker" }, h("img", { class: "px", src: `${url}/picture?key=${x.key}`, alt: "", onerror: e => e.target.remove() })), h("div", { class: "grow" }, h("b", {}, when(x.at)), h("div", { class: "muted small" }, x.text)), b); }))
      : h("div", { class: "empty-state compact" }, h("div", { class: "empty-state-title" }, "还没有以前的骨骼"), h("div", { class: "empty-state-desc" }, "改过一次骨骼或者动作以后，这里就有了。"))),
  h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "关闭")));
}
