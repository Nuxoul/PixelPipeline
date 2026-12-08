/**
 * PixelPipeline: nothing of his gets lost in the file tree (not part of upstream anormal-vfx-pix).
 *   create(H, path, file)   a new effect: never over one that is there, it gets a number → { path, file }
 *   remove(H, item)         an effect or a folder goes into the bin, with 撤销; its tabs are closed (a tab saves itself and would bring the file back)
 *   start(H)                the button 回收站 over the tree; F2, Delete, Ctrl+D for what was clicked last in it
 *   say(text, undo)         done, with 撤销        ask(text, yes) → bool        askName(title, value) → text or null       (instead of the browser's own boxes)
 * H: { fsClient, tabs, refreshTree, openFile, toast }. The server's side: pp-files.mjs.
 */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const post = async (name, body) => { const r = await fetch(`/api/pp/mcp/files/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`); return d; };

export async function create(H, path, file) {
  const r = await H.fsClient._json(`/api/fs/file?new=1&path=${encodeURIComponent(path)}`, { method: "PUT", body: JSON.stringify(file) });
  return { path: r.path, file: { ...file, name: r.name } };
}

let note = null;
export function say(text, undo) {
  note?.remove();
  const box = note = el("div", "pp-toast pp-undo"), b = el("button", "tbtn sm", "撤销");
  b.dataset.act = "bin-undo";
  b.addEventListener("click", async () => { b.disabled = true; try { await undo(); } finally { box.remove(); } });
  box.append(el("span", "", text), b);
  document.body.append(box);
  setTimeout(() => box.remove(), 15000);
}

async function back(H, id, tabs = []) {
  try {
    const r = await post("restore", { id, free: true });
    await H.refreshTree();
    for (const p of tabs) if (r.path) { try { await H.openFile(p.startsWith(`${r.path}/`) || p === r.path ? p : r.path); } catch { /* only not open */ } }
    H.toast(r.text);
    return true;
  } catch (err) { H.toast(`没拿回来：${err.message}`); return false; }
}

export async function remove(H, item) {
  const inside = p => p === item.path || p.startsWith(`${item.path}/`), open = H.tabs.tabs.filter(t => inside(t.path)), was = open.map(t => t.path);
  try {
    // the last second of work goes along into the bin
    for (const t of open) { H.fsClient.cancelSave(t.path); if (t.dirty && !(await H.fsClient.saveNow(t.path, t.store.file))) throw new Error("最后的改动没存上，先不删"); }
    const r = await H.fsClient.remove(item.path);
    for (const p of was) H.tabs.closeTab(p, true);
    await H.refreshTree();
    say(item.type === "file" ? `删掉了「${item.name}」` : `删掉了文件夹「${item.name}」`, () => back(H, r.bin, was));
  } catch (err) { H.toast(`删除失败：${err.message}`); }
}

/** a small window: the question, what is in it, 取消 and the button. → what `value` gives, null = he changed his mind */
function small(title, inner, yes, value, danger = false) {
  return new Promise(resolve => {
    const mask = el("div", "pp-modal-mask"), box = el("div", "pp-modal glass pp-small"), head = el("div", "pp-head"), body = el("div", "pp-body"), foot = el("div", "pp-foot"), no = el("button", "tbtn sm", "取消"), go = el("button", `tbtn sm ${danger ? "pp-danger" : "accent"}`, yes);
    const end = v => { mask.remove(); window.removeEventListener("keydown", key, true); resolve(v); }, key = e => { if (e.isComposing) return; if (e.key === "Escape") { e.preventDefault(); end(null); } else if (e.key === "Enter") { e.preventDefault(); end(value()); } e.stopPropagation(); };
    go.dataset.act = "pp-yes"; no.addEventListener("click", () => end(null)); go.addEventListener("click", () => end(value()));
    head.append(el("b", "", title)); if (inner) body.append(inner); foot.append(el("span", "pp-grow"), no, go); box.append(head, ...(inner ? [body] : []), foot); mask.append(box);
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", title); document.body.append(mask);
    window.addEventListener("keydown", key, true);
    (inner?.matches?.("input") ? inner : go).focus(); inner?.select?.();
  });
}
export const ask = async (title, yes, text = "") => (await small(title, text ? el("div", "", text) : null, yes, () => true, true)) === true;
export function askName(title, value = "") { const i = document.createElement("input"); i.value = value; i.maxLength = 80; i.dataset.field = "pp-name"; return small(title, i, "好", () => i.value.trim() || null); }

const when = id => { const d = new Date(+id); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

async function show(H) {
  const mask = el("div", "pp-modal-mask"), box = el("div", "pp-modal glass"), head = el("div", "pp-head"), x = el("button", "pp-x", "×"), body = el("div", "pp-body pp-bin"), foot = el("div", "pp-foot"), all = el("button", "tbtn sm pp-danger", "清空回收站"), shut = el("button", "tbtn sm", "关闭");
  const close = () => { mask.remove(); window.removeEventListener("keydown", esc, true); }, esc = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  window.addEventListener("keydown", esc, true);
  box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "回收站"); x.setAttribute("aria-label", "关闭");
  x.addEventListener("click", close); shut.addEventListener("click", close);
  head.append(el("b", "", "回收站"), el("span", "pp-sub", "删掉的特效和文件夹"), x);
  foot.append(all, el("span", "pp-grow"), shut); box.append(head, body, foot); mask.append(box); document.body.append(mask);
  let items = [];
  const draw = async () => {
    const d = await (await fetch("/api/pp/mcp/files/trash?all=1", { cache: "no-store" })).json();
    items = d.items || [];
    all.disabled = !items.length;
    body.replaceChildren(...(items.length ? items.map(it => {
      const row = el("div", "pp-bin-row"), b = el("button", "tbtn sm", "拿回来");
      row.dataset.bin = it.id;
      b.addEventListener("click", async () => { b.disabled = true; await back(H, it.id); draw(); });
      row.append(el("b", "", it.name), el("span", "pp-sub", `${it.folder ? "文件夹 · " : ""}原来在 ${it.was.includes("/") ? it.was.slice(0, it.was.lastIndexOf("/")) : "最外面"} · ${when(it.id)}`), b);
      return row;
    }) : [el("div", "pp-note", "回收站是空的。")]));
  };
  // (the only thing here that can't be taken back)
  all.addEventListener("click", async () => { if (!(await ask("清空回收站？", "清空", `里面的 ${items.length} 个会从硬盘上删掉，再也拿不回来。`))) return; try { const r = await post("empty", { ids: items.map(i => i.id) }); H.toast(r.stuck.length ? `有 ${r.stuck.length} 个正被别的程序占着，没删掉` : "回收站清空了"); } catch (err) { H.toast(`没清空：${err.message}`); } draw(); });
  await draw().catch(err => body.replaceChildren(el("div", "pp-warn", `读不出来：${err.message}`)));
}

export function start(H) {
  const b = el("button", "ibtn");
  b.id = "btn-bin"; b.title = "回收站：删掉的特效"; b.setAttribute("aria-label", "回收站");
  b.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.2 4.5V3.2h3.6v1.3M4.2 4.5l.6 8.3h6.4l.6-8.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  b.addEventListener("click", () => show(H));
  document.getElementById("btn-refresh-tree")?.after(b);
  // keys for what was clicked last in the tree, like in the lists of the pixel workbench
  const tree = document.getElementById("ft-tree"), find = (l, p) => { for (const x of l || []) { if (x.path === p) return x; const c = find(x.children, p); if (c) return c; } return null; };
  let last = null;
  if (!tree) return;
  tree.tabIndex = 0;
  tree.addEventListener("click", e => { const t = e.target.closest(".ft-row")?.querySelector(".ft-label")?.title || e.target.closest(".ft-row")?.dataset.path; if (t) { last = t; tree.focus({ preventScroll: true }); } }, true);
  tree.addEventListener("keydown", e => {
    const item = last && find(H.sidebar.entries, last), cb = H.sidebar.callbacks, f = !item ? null : e.key === "F2" ? () => cb.onRenameEntry(item) : e.key === "Delete" ? () => cb.onDeleteEntry(item) : (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && item.type === "file" ? () => cb.onDuplicateFile(item) : null;
    if (f) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) f(); }
  });
}
