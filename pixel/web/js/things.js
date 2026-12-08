/**
 * One way to handle whatever lies in a list: assets now, actions, motions, styles later. Contract: docs/列表里的基本操作.md. The look is css/things.css, nothing of it is in here.
 *   createThings(o) → T        o: {
 *     grid                     the element the cards go into                  key(item) → id, name(item) → text
 *     card(item)               its picture and whatever is under the name → [elements above the name, elements below]
 *     open(item)               click, Enter
 *     rename(item, name)       F2, double click on the name → promise of true (done)            (left out: can't be renamed; the same for copy, remove)
 *     copy(items), remove(items)                                             Ctrl+D, Delete
 *     more(items)              further lines of the menu                      → [{ label, icon, run, key?, danger?, off?, act? } | null = a line between]
 *     picked(items)            another choice: for the bar of the page        empty() → element when there is nothing to show
 *   }
 *   T.show(items)  T.items()  T.picked()  T.pick(ids)  T.all()  T.none()  T.mode(on): a click picks  T.rename(id)  T.destroy()
 * Picking: the mark on the card, Ctrl + click, Shift + click (from the last one), Ctrl+A, Space; as soon as something is picked a click picks too. Arrows move, Esc lets go.
 *
 * openMenu(x, y, lines)  the menu itself        ask(title, lines, buttons) → value        done(text, undo)  said, with 撤销; Ctrl+Z does the last one as well
 */
import { h, toast, modal } from "./util.js";
import { icon } from "./icons.js";

// ─── undo ──────────────────────────────────────────────────────────────────────

const undos = [];
/** something was done that can be taken back: undo() → promise, throws when it can't */
export function done(text, undo) {
  const u = { undo, note: null, run: async () => { if (!undos.includes(u)) return; undos.splice(undos.indexOf(u), 1); u.note?.remove(); try { const said = await undo(); toast(typeof said === "string" ? said : "撤销好了", "ok"); } catch (err) { toast(`撤销不了：${err.message}`, "err"); } } };
  u.note = toast(text, "ok", { label: "撤销", act: "undo", run: u.run });
  undos.push(u);
  if (undos.length > 30) undos.shift();
}
/** the last thing said with done(). → was there one */
export const undoLast = () => { const u = undos.at(-1); u?.run(); return Boolean(u); };

export function ask(title, lines, buttons) {
  return new Promise(resolve => {
    let v = null;
    const m = modal(title, { onClose: () => resolve(v) });
    m.body.append(h("div", { class: "stack-sm" }, lines.map(l => h("div", {}, l)), h("div", { class: "modal-foot" }, h("span", { class: "grow" }), buttons.map(b => h("button", { class: `btn ${b.cls || ""}`, "data-act": b.act || null, onclick: () => { v = b.value; m.close(); } }, b.label)))));
    m.body.querySelector(".btn.danger, .btn.primary")?.focus();
  });
}

// ─── the menu ──────────────────────────────────────────────────────────────────

let menu = null;
export const closeMenu = () => { if (!menu) return; const m = menu; menu = null; m.el.remove(); for (const [t, f, c] of m.on) window.removeEventListener(t, f, c); m.back?.focus?.({ preventScroll: true }); };

export function openMenu(x, y, lines) {
  closeMenu();
  const on = [], listen = (t, f, c = true) => { window.addEventListener(t, f, c); on.push([t, f, c]); };
  const list = lines.filter((l, i) => l || (i && lines[i - 1] && lines.slice(i + 1).some(Boolean)));
  const el = h("div", { class: "menu", role: "menu" }, list.map(l => (l ? h("button", { type: "button", class: `menu-item${l.danger ? " danger" : ""}`, role: "menuitem", tabindex: "-1", disabled: Boolean(l.off), title: typeof l.off === "string" ? l.off : null, "data-act": l.act || null, onclick: () => { closeMenu(); l.run(); } }, h("span", { class: "menu-ico" }, l.icon ? icon(l.icon, 14) : null), h("span", { class: "grow" }, l.label), l.key ? h("kbd", {}, l.key) : null) : h("div", { class: "menu-line", role: "separator" }))));
  menu = { el, on, back: document.activeElement };
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`;
  el.style.top = `${Math.max(6, y + r.height > innerHeight - 6 ? Math.min(y, innerHeight) - r.height : y)}px`;
  const items = [...el.querySelectorAll("button:not(:disabled)")], go = n => items[(n + items.length) % items.length]?.focus();
  el.addEventListener("mousemove", e => e.target.closest("button:not(:disabled)")?.focus({ preventScroll: true }));
  el.addEventListener("contextmenu", e => e.preventDefault());
  listen("pointerdown", e => { if (!el.contains(e.target)) closeMenu(); });
  listen("keydown", e => {
    const i = items.indexOf(document.activeElement), f = { ArrowDown: () => go(i + 1), ArrowUp: () => go(i < 0 ? -1 : i - 1), Home: () => go(0), End: () => go(-1), Escape: closeMenu, Tab: closeMenu }[e.key];
    if (f) { e.preventDefault(); f(); }
    e.stopPropagation();
  });
  listen("scroll", e => { if (!el.contains(e.target)) closeMenu(); });
  // (blur: the window's own, not that of an element in it)
  for (const t of ["resize", "blur", "hashchange"]) listen(t, e => { if (e.target === window) closeMenu(); });
  go(0);
}

// ─── the list ──────────────────────────────────────────────────────────────────

const typing = e => Boolean(e.target?.closest?.("input:not([type=checkbox]), textarea, select, [contenteditable]"));

export function createThings(o) {
  const { grid } = o, cards = new Map(), chosen = new Set();
  let list = [], mode = false, last = null, at = null, naming = null;
  grid.classList.add("things");

  const item = id => list.find(a => o.key(a) === id), picked = () => list.filter(a => chosen.has(o.key(a)));
  /** what a command is about: the picked ones when this is one of them, else only this one */
  const about = id => (id && !chosen.has(id) ? [item(id)].filter(Boolean) : picked());

  function sync() {
    grid.classList.toggle("is-choosing", mode || chosen.size > 0);
    for (const [id, c] of cards) { const on = chosen.has(id); c.classList.toggle("on", on); c.setAttribute("aria-selected", String(on)); c.tabIndex = id === (at && cards.has(at) ? at : o.key(list[0] || {})) ? 0 : -1; }
    o.picked?.(picked());
  }
  const focus = id => { if (!cards.has(id)) return; at = id; for (const [k, c] of cards) c.tabIndex = k === id ? 0 : -1; cards.get(id).focus({ preventScroll: true }); cards.get(id).scrollIntoView({ block: "nearest" }); };
  const toggle = id => { chosen.has(id) ? chosen.delete(id) : chosen.add(id); last = id; sync(); };
  function upTo(id, keep) {
    const ids = list.map(o.key), a = Math.max(0, ids.indexOf(last ?? at ?? ids[0])), b = ids.indexOf(id);
    if (!keep) chosen.clear();
    for (const k of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) chosen.add(k);
    sync();
  }

  function lines(id) {
    const l = about(id), one = l.length === 1, n = one ? "" : ` ${l.length} 个`, more = o.more?.(l) || [];
    return [
      one && o.open ? { label: "打开", icon: "external", key: "Enter", act: "open", run: () => o.open(l[0]) } : null,
      one && o.rename ? { label: "改名", icon: "edit", key: "F2", act: "rename", run: () => rename(o.key(l[0])) } : null,
      o.copy ? { label: `复制一份${n}`, icon: "copy", key: "Ctrl+D", act: "copy", run: () => o.copy(l) } : null,
      null, ...more, null,
      o.remove ? { label: `删除${n}`, icon: "trash", key: "Delete", act: "remove", danger: true, run: () => o.remove(l) } : null
    ];
  }

  function rename(id) {
    const a = item(id), c = cards.get(id), el = c?.querySelector(".name");
    if (!a || !el || !o.rename || naming) return;
    const was = o.name(a), inp = h("input", { class: "inp name-edit", value: was, "aria-label": "新名字", maxlength: "120" });
    const end = async save => {
      if (naming !== inp) return;
      const next = inp.value.trim();
      naming = null;
      inp.replaceWith(el);
      const back = document.activeElement === document.body || grid.contains(document.activeElement);
      if (back) focus(id);
      if (!save || !next || next === was) return;
      el.textContent = next;
      try { await o.rename(a, next); } catch (err) { el.textContent = was; toast(`没改成：${err.message}`, "err"); }
    };
    naming = inp;
    el.replaceWith(inp);
    inp.focus(); inp.select();
    inp.addEventListener("keydown", e => { e.stopPropagation(); if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") { e.preventDefault(); end(false); } });
    inp.addEventListener("blur", () => end(true));
    for (const t of ["click", "dblclick", "pointerdown"]) inp.addEventListener(t, e => e.stopPropagation());
  }

  function cardOf(a) {
    const id = o.key(a), [top, below] = o.card(a);
    const name = h("div", { class: "name", title: `${o.name(a)}${o.rename ? "\n双击改名" : ""}` }, o.name(a));
    const dots = h("button", { type: "button", class: "thing-dots", tabindex: "-1", title: "更多操作（右键也行）", "aria-label": `「${o.name(a)}」的更多操作`, "data-act": "dots" }, h("i"), h("i"), h("i"));
    const c = h("div", { class: "thumb thing", "data-id": id, role: "option", tabindex: "-1" },
      h("button", { type: "button", class: "pick-mark", tabindex: "-1", title: "选中（也可以按住 Ctrl 点）", "aria-label": `选中「${o.name(a)}」`, "data-act": "mark" }, icon("check", 13)), dots, top, name, below);
    c.addEventListener("click", e => {
      if (e.target.closest('[data-act="mark"]')) { e.shiftKey ? upTo(id, true) : toggle(id); focus(id); return; }
      if (e.target.closest('[data-act="dots"]')) { const r = dots.getBoundingClientRect(); focus(id); openMenu(r.left, r.bottom + 4, lines(id)); return; }
      if (e.shiftKey) { upTo(id, e.ctrlKey || e.metaKey); focus(id); return; }
      if (e.ctrlKey || e.metaKey || mode || chosen.size) { toggle(id); focus(id); return; }
      // the name: one click only goes there (two change it), the picture opens it
      if (o.rename && e.target.closest(".name")) { focus(id); last = id; return; }
      o.open?.(a);
    });
    name.addEventListener("dblclick", e => { e.preventDefault(); if (!mode && !chosen.size) rename(id); });
    c.addEventListener("contextmenu", e => { if (e.target.closest("input")) return; e.preventDefault(); if (!chosen.has(id)) { chosen.clear(); sync(); } focus(id); openMenu(e.clientX, e.clientY, lines(id)); });
    c.addEventListener("focus", () => { at = id; });
    // (Shift + click would mark the text between)
    c.addEventListener("mousedown", e => { if (e.shiftKey) e.preventDefault(); });
    return c;
  }

  function step(dx, dy) {
    const ids = list.map(o.key), i = Math.max(0, ids.indexOf(at)), cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    return ids[Math.max(0, Math.min(ids.length - 1, i + dx + dy * cols))];
  }
  function onKey(e) {
    if (menu || naming || e.isComposing || typing(e) || document.querySelector(".modal-mask") || !grid.isConnected) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key, inGrid = grid.contains(document.activeElement), id = inGrid ? at : null, l = chosen.size ? picked() : id ? [item(id)].filter(Boolean) : [];
    const go = f => { e.preventDefault(); f(); };
    if (ctrl && k.toLowerCase() === "a") return go(() => { for (const a of list) chosen.add(o.key(a)); sync(); });
    if (ctrl && !e.shiftKey && k.toLowerCase() === "z") { if (undoLast()) e.preventDefault(); return; }
    // (the browser's own Ctrl+D makes a bookmark)
    if (ctrl && k.toLowerCase() === "d") return go(() => { if (l.length && o.copy && !e.repeat) o.copy(l); });
    if (ctrl || e.altKey) return;
    if (k === "Escape" && (chosen.size || mode)) return go(() => { chosen.clear(); setMode(false); });
    if (k === "Delete" && l.length && o.remove) return go(() => { if (!e.repeat) o.remove(l); });
    if (k === "F2" && l.length === 1) return go(() => rename(o.key(l[0])));
    if (!inGrid || document.activeElement.closest("button")) return;
    if ((k === "ContextMenu" || (k === "F10" && e.shiftKey)) && id) return go(() => { const r = cards.get(id).getBoundingClientRect(); openMenu(r.left + 20, r.top + 40, lines(id)); });
    if (k === "Enter" && id) return go(() => o.open?.(item(id)));
    if (k === " " && id) return go(() => toggle(id));
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (mv) go(() => { const to = step(...mv); if (e.shiftKey) { last ??= at; upTo(to, false); } else last = null; focus(to); });
  }
  document.addEventListener("keydown", onKey);

  function setMode(on) { mode = on; o.mode?.(on); sync(); }
  function show(items) {
    const had = grid.contains(document.activeElement) && !naming ? at : null, i = list.findIndex(a => o.key(a) === had);
    list = items;
    cards.clear();
    for (const id of [...chosen]) if (!item(id)) chosen.delete(id);
    grid.setAttribute("role", "listbox"); grid.setAttribute("aria-multiselectable", "true");
    grid.replaceChildren(...(list.length ? list.map(a => { const c = cardOf(a); cards.set(o.key(a), c); return c; }) : [o.empty?.()].filter(Boolean)));
    sync();
    // the one he stood on is gone: the next one
    if (had !== null && had !== undefined && list.length) focus(item(had) ? had : o.key(list[Math.min(Math.max(0, i), list.length - 1)]));
  }
  grid.addEventListener("click", e => { if (e.target === grid && chosen.size) { chosen.clear(); sync(); } });

  return {
    show, items: () => list, picked, rename, focus,
    pick: ids => { chosen.clear(); for (const id of ids) if (item(id)) chosen.add(id); last = ids.at(-1) ?? null; sync(); },
    all: () => { for (const a of list) chosen.add(o.key(a)); sync(); }, none: () => { chosen.clear(); sync(); }, mode: setMode, choosing: () => mode,
    destroy: () => { document.removeEventListener("keydown", onKey); closeMenu(); }
  };
}
