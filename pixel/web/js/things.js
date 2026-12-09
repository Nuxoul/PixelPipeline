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
 *     box                      an element (the page): dragging over its empty places draws a frame and picks what is in it
 *   Other shapes than cards (a list of rows, tabs):
 *     make(item)               the whole element instead of card(); the name in it has the class "name", `dots` (class) is where the 「…」 goes (left out: only the right click)
 *     local                    keys only while the list has the focus (several lists on a page, or a page with keys of its own)
 *     quiet                    a click doesn't keep the focus (the page's own keys go on)      edit(item) → what is in the field when it is renamed, mayEmpty
 *     still                    a click on the name doesn't open it (where opening goes somewhere else, two clicks could never change the name)
 *     can(what, items)         "rename" | "copy" | "remove": false = not with these (built-in ones)
 *     word(item)               all there is to say about it as text: while that is the same its card stays (long lists that change all the time)
 *     single                   nothing to pick several of                     line: "x" | "y"    which way it goes, for the arrows and for dragging
 *     sort(ids)                dragging changes the order → promise
 *   }
 *   T.show(items)  T.items()  T.picked()  T.pick(ids)  T.all()  T.none()  T.mode(on): a click picks  T.rename(id)  T.destroy()
 * Picking: the mark on the card, Ctrl + click, Shift + click (from the last one), Ctrl+A, Space; as soon as something is picked a click picks too. Arrows move, Esc lets go.
 *
 * fold(key, title, body, { open, side })  a group that can be shut; how he left it is remembered (details.sub-fold)
 * openMenu(x, y, lines)  the menu itself        ask(title, lines, buttons) → value        askName(title, value) → text        done(text, undo)  said, with 撤销; Ctrl+Z does the last one as well
 */
import { h, toast, modal } from "./util.js";
import { icon } from "./icons.js";

// ─── undo ──────────────────────────────────────────────────────────────────────

const undos = [];
/** something was done that can be taken back: undo() → promise, throws when it can't */
export function done(text, undo) {
  const u = { undo, note: null, page: location.hash, run: async () => { if (!undos.includes(u)) return; undos.splice(undos.indexOf(u), 1); u.note?.remove(); try { const said = await undo(); toast(typeof said === "string" ? said : "撤销好了", "ok"); } catch (err) { toast(`撤销不了：${err.message}`, "err"); } } };
  u.note = toast(text, "ok", { label: "撤销", act: "undo", run: u.run });
  undos.push(u);
  if (undos.length > 30) undos.shift();
}
/** the last thing said with done() on this page. → was there one */
export const undoLast = () => { const u = undos.findLast(x => x.page === location.hash); u?.run(); return Boolean(u); };
// (the skeleton editor and windows have an undo of their own)
document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !e.defaultPrevented && !e.isComposing && !typing(e) && !document.querySelector(".rig-editor, .modal-mask") && undoLast()) e.preventDefault(); });

export function ask(title, lines, buttons) {
  return new Promise(resolve => {
    let v = null;
    const m = modal(title, { onClose: () => resolve(v) });
    m.body.append(h("div", { class: "stack-sm" }, lines.map(l => h("div", {}, l)), h("div", { class: "modal-foot" }, h("span", { class: "grow" }), buttons.map(b => h("button", { class: `btn ${b.cls || ""}`, "data-act": b.act || null, onclick: () => { v = b.value; m.close(); } }, b.label)))));
    m.body.querySelector(".btn.danger, .btn.primary")?.focus();
  });
}

/** a question for a name → the text, null = he changed his mind */
export function askName(title, value = "") {
  return new Promise(resolve => {
    let v = null;
    const m = modal(title, { onClose: () => resolve(v) }), inp = h("input", { class: "inp", value, maxlength: "120", "data-field": "ask-name" }), go = () => { v = inp.value.trim() || null; m.close(); };
    inp.addEventListener("keydown", e => { if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); go(); } else if (e.key === "Escape") { e.preventDefault(); m.close(); } });
    m.body.append(h("div", { class: "stack-sm" }, inp, h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "取消"), h("button", { class: "btn primary", "data-act": "ask-name-go", onclick: go }, "好"))));
    inp.focus(); inp.select();
  });
}

/** side: what is said at the right of the title while it is shut */
export function fold(key, title, body, { open = false, side = null, cls = "" } = {}) {
  const K = `pp.fold.${key}`, was = localStorage.getItem(K), d = h("details", { class: `sub-fold ${cls}`, "data-fold": key }, h("summary", {}, h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)), h("span", {}, title), side), h("div", { class: "sub-fold-body" }, body));
  d.open = was === null ? open : was === "1";
  d.addEventListener("toggle", () => localStorage.setItem(K, d.open ? "1" : "0"));
  return d;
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
  const { grid } = o, cards = new Map(), words = new Map(), chosen = new Set(), own = Boolean(o.make);
  let list = [], mode = false, last = null, at = null, naming = null, dragged = false;
  grid.classList.add("things"); if (own) grid.classList.add("things-own"); if (o.line === "x") grid.classList.add("things-x");

  const item = id => list.find(a => o.key(a) === id), picked = () => list.filter(a => chosen.has(o.key(a)));
  /** what a command is about: the picked ones when this is one of them, else only this one */
  const about = id => (id && !chosen.has(id) ? [item(id)].filter(Boolean) : picked());

  function sync() {
    grid.classList.toggle("is-choosing", mode || chosen.size > 0);
    for (const [id, c] of cards) { const on = chosen.has(id); if (!own) c.classList.toggle("on", on); c.setAttribute("aria-selected", String(on)); c.tabIndex = id === (at && cards.has(at) ? at : o.key(list[0] || {})) ? 0 : -1; }
    o.picked?.(picked());
  }
  const focus = (id, scroll = true) => { if (!cards.has(id)) return; at = id; for (const [k, c] of cards) c.tabIndex = k === id ? 0 : -1; cards.get(id).focus({ preventScroll: true }); if (scroll) cards.get(id).scrollIntoView({ block: "nearest" }); };
  const toggle = id => { if (o.single) return; chosen.has(id) ? chosen.delete(id) : chosen.add(id); last = id; sync(); };
  function upTo(id, keep) {
    if (o.single) return;
    const ids = list.map(o.key), a = Math.max(0, ids.indexOf(last ?? at ?? ids[0])), b = ids.indexOf(id);
    if (!keep) chosen.clear();
    for (const k of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) chosen.add(k);
    sync();
  }

  const can = (what, l) => Boolean(o[what]) && l.length > 0 && o.can?.(what, l) !== false;
  function lines(id) {
    const l = about(id), one = l.length === 1, n = one ? "" : ` ${l.length} 个`, more = o.more?.(l) || [];
    return [
      one && o.open && !own ? { label: "打开", icon: "external", key: "Enter", act: "open", run: () => o.open(l[0]) } : null,
      one && can("rename", l) ? { label: "改名", icon: "edit", key: "F2", act: "rename", run: () => rename(o.key(l[0])) } : null,
      can("copy", l) ? { label: `${o.copyLabel || "复制一份"}${n}`, icon: "copy", key: "Ctrl+D", act: "copy", run: () => o.copy(l) } : null,
      null, ...more, null,
      can("remove", l) ? { label: `删除${n}`, icon: "trash", key: "Delete", act: "remove", danger: true, run: () => o.remove(l) } : null
    ];
  }

  function rename(id) {
    const a = item(id), c = cards.get(id), el = c?.querySelector(".name");
    if (!a || !el || !can("rename", [a]) || naming) return;
    const was = (o.edit || o.name)(a), inp = h("input", { class: "inp name-edit", value: was, "aria-label": "新名字", maxlength: "120" });
    const end = async save => {
      if (naming !== inp) return;
      const next = inp.value.trim();
      naming = null;
      inp.replaceWith(el);
      if (!o.quiet && (document.activeElement === document.body || grid.contains(document.activeElement))) focus(id);
      if (!save || (!next && !o.mayEmpty) || next === was) return;
      const text = el.textContent;
      el.textContent = next;
      try { if ((await o.rename(a, next)) === false) el.textContent = text; } catch (err) { el.textContent = text; toast(`没改成：${err.message}`, "err"); }
    };
    naming = inp;
    el.replaceWith(inp);
    inp.focus(); inp.select();
    inp.addEventListener("keydown", e => { e.stopPropagation(); if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") { e.preventDefault(); end(false); } });
    inp.addEventListener("blur", () => end(true));
    for (const t of ["click", "dblclick", "pointerdown"]) inp.addEventListener(t, e => e.stopPropagation());
  }

  const dotsFor = a => h("button", { type: "button", class: "thing-dots", tabindex: "-1", title: "更多操作（右键也行）", "aria-label": `「${o.name(a)}」的更多操作`, "data-act": "dots" }, h("i"), h("i"), h("i"));
  function ownCard(a) {
    const id = o.key(a), c = o.make(a), name = c.querySelector(".name"), hole = c.querySelector(".dots"), dots = hole ? dotsFor(a) : null;
    c.classList.add("thing-own"); c.dataset.id = id; c.setAttribute("role", "option"); c.tabIndex = -1;
    if (dots) hole.append(dots);
    c.addEventListener("click", e => {
      if (dragged || e.target.closest(".name-edit")) return;
      if (dots && e.target.closest('[data-act="dots"]')) { const r = dots.getBoundingClientRect(); focus(id, false); openMenu(r.left, r.bottom + 4, lines(id)); return; }
      if (e.target.closest("button, input, select, textarea, a")) return;
      if (!o.single && e.shiftKey) { upTo(id, e.ctrlKey || e.metaKey); focus(id, false); return; }
      if (!o.single && (e.ctrlKey || e.metaKey)) { if (!chosen.size && at && at !== id && cards.has(at)) chosen.add(at); toggle(id); focus(id, false); return; }
      if (chosen.size) { chosen.clear(); sync(); }
      if (o.quiet) document.activeElement?.blur?.(); else focus(id, false);
      last = at = id;
      if (o.still && e.target.closest(".name") && can("rename", [a])) return;
      o.open?.(a);
    });
    name?.addEventListener("dblclick", e => { e.preventDefault(); rename(id); });
    c.addEventListener("contextmenu", e => { if (e.target.closest("input, textarea, select")) return; e.preventDefault(); if (!chosen.has(id) && chosen.size) { chosen.clear(); sync(); } focus(id, false); openMenu(e.clientX, e.clientY, lines(id)); });
    c.addEventListener("focus", () => { at = id; });
    c.addEventListener("mousedown", e => { if (e.shiftKey) e.preventDefault(); });
    if (o.sort) c.addEventListener("pointerdown", e => drag(e, id, c));
    return c;
  }
  /** picked up and put down somewhere else in the list */
  function drag(e, id, c) {
    if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.target.closest("button:not(.thing-own), input, select, textarea")) return;
    const x0 = e.clientX, y0 = e.clientY, x = o.line === "x";
    let to = null, on = false;
    const clean = () => { for (const k of cards.values()) k.classList.remove("drop-before", "drop-after", "dragging"); };
    const move = ev => {
      if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!on) { on = true; c.setPointerCapture(e.pointerId); }
      ev.preventDefault(); clean(); c.classList.add("dragging"); to = null;
      for (const [k, el] of cards) { const r = el.getBoundingClientRect(), p = x ? ev.clientX : ev.clientY, a = x ? r.left : r.top, b = x ? r.right : r.bottom; if (p >= a && p <= b + 4) { const after = p > (a + b) / 2; if (k !== id) el.classList.add(after ? "drop-after" : "drop-before"); to = [k, after]; break; } }
    };
    const end = ev => {
      for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) window.removeEventListener(t, f);
      clean();
      if (!on) return;
      // (the click that comes after it)
      dragged = true; setTimeout(() => { dragged = false; }, 0);
      if (ev.type === "pointercancel" || !to || to[0] === id) return;
      const was = list.map(o.key), ids = was.filter(k => k !== id);
      ids.splice(ids.indexOf(to[0]) + (to[1] ? 1 : 0), 0, id);
      if (ids.join("\n") !== was.join("\n")) o.sort(ids);
    };
    for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) window.addEventListener(t, f);
  }

  function cardOf(a) {
    if (own) return ownCard(a);
    const id = o.key(a), [top, below] = o.card(a);
    const name = h("div", { class: "name", title: `${o.name(a)}${o.rename ? "\n双击改名" : ""}` }, o.name(a));
    const dots = dotsFor(a);
    const c = h("div", { class: "thumb thing", "data-id": id, role: "option", tabindex: "-1" },
      h("button", { type: "button", class: "pick-mark", tabindex: "-1", title: "选中（也可以按住 Ctrl 点）", "aria-label": `选中「${o.name(a)}」`, "data-act": "mark" }, icon("check", 13)), dots, top, name, below);
    c.addEventListener("click", e => {
      if (e.target.closest('[data-act="mark"]')) { e.shiftKey ? upTo(id, true) : toggle(id); focus(id, false); return; }
      if (e.target.closest('[data-act="dots"]')) { const r = dots.getBoundingClientRect(); focus(id, false); openMenu(r.left, r.bottom + 4, lines(id)); return; }
      if (e.target.closest("button, a")) return;   // (buttons of the card: what they do is their own)
      if (e.shiftKey) { upTo(id, e.ctrlKey || e.metaKey); focus(id, false); return; }
      if (e.ctrlKey || e.metaKey || mode || chosen.size) { toggle(id); focus(id, false); return; }
      // the name: one click only goes there (two change it), the picture opens it
      if (o.rename && e.target.closest(".name")) { focus(id, false); last = id; return; }
      o.open?.(a);
    });
    name.addEventListener("dblclick", e => { e.preventDefault(); if (!mode && !chosen.size) rename(id); });
    c.addEventListener("contextmenu", e => { if (e.target.closest("input")) return; e.preventDefault(); if (!chosen.has(id)) { chosen.clear(); sync(); } focus(id, false); openMenu(e.clientX, e.clientY, lines(id)); });
    c.addEventListener("focus", () => { at = id; });
    // (Shift + click would mark the text between)
    c.addEventListener("mousedown", e => { if (e.shiftKey) e.preventDefault(); });
    return c;
  }

  function step(dx, dy) {
    const ids = list.map(o.key), i = Math.max(0, ids.indexOf(at)), cols = own ? 1 : Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    return ids[Math.max(0, Math.min(ids.length - 1, i + dx + dy * cols))];
  }
  function onKey(e) {
    if (menu || naming || e.isComposing || typing(e) || !grid.isConnected || [...document.querySelectorAll(".modal-mask")].some(m => !m.contains(grid))) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key, inGrid = grid.contains(document.activeElement), id = inGrid ? at : null, l = chosen.size ? picked() : id ? [item(id)].filter(Boolean) : [];
    const go = f => { e.preventDefault(); if (o.local) e.stopPropagation(); f(); };
    if (ctrl && !o.single && k.toLowerCase() === "a") return go(() => { for (const a of list) chosen.add(o.key(a)); sync(); });
    // (the browser's own Ctrl+D makes a bookmark)
    if (ctrl && k.toLowerCase() === "d") return go(() => { if (can("copy", l) && !e.repeat) o.copy(l); });
    if (ctrl || e.altKey) return;
    if (k === "Escape" && (chosen.size || mode)) return go(() => { chosen.clear(); setMode(false); });
    if (k === "Delete" && can("remove", l)) return go(() => { if (!e.repeat) o.remove(l); });
    if (k === "F2" && l.length === 1) return go(() => rename(o.key(l[0])));
    if (!inGrid || document.activeElement.closest("button:not(.thing-own)")) return;
    if ((k === "ContextMenu" || (k === "F10" && e.shiftKey)) && id) return go(() => { const r = cards.get(id).getBoundingClientRect(); openMenu(r.left + 20, r.top + 40, lines(id)); });
    if (k === "Enter" && id) return go(() => o.open?.(item(id)));
    if (k === " " && id && !o.single) return go(() => toggle(id));
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (mv && !(o.line === "x" && mv[1]) && !(o.line === "y" && mv[0])) go(() => { const to = step(...mv); if (e.shiftKey) { last ??= at; upTo(to, false); } else last = null; focus(to); });
  }
  const keys = o.local ? grid : document;
  keys.addEventListener("keydown", onKey);

  function setMode(on) { mode = on; o.mode?.(on); sync(); }
  function show(items) {
    const had = grid.contains(document.activeElement) && !naming ? at : null, i = list.findIndex(a => o.key(a) === had);
    list = items;
    const was = new Map(cards), words2 = new Map(words);
    cards.clear(); words.clear();
    for (const id of [...chosen]) if (!item(id)) chosen.delete(id);
    grid.setAttribute("role", "listbox"); grid.setAttribute("aria-multiselectable", "true");
    // (word: a card that says the same as before stays as it is, its picture isn't loaded again)
    const next = list.length ? list.map(a => { const k = o.key(a), w = o.word?.(a), c = w !== undefined && words2.get(k) === w && was.has(k) ? was.get(k) : cardOf(a); cards.set(k, c); if (w !== undefined) words.set(k, w); return c; }) : [o.empty?.()].filter(Boolean);
    if (o.word) { const stay = new Set(next); for (const e of [...grid.children]) if (!stay.has(e)) e.remove(); next.forEach((e, i) => { if (grid.children[i] !== e) grid.insertBefore(e, grid.children[i] || null); }); } else grid.replaceChildren(...next);
    sync();
    // the one he stood on is gone: the next one
    if (had !== null && had !== undefined && list.length) focus(item(had) ? had : o.key(list[Math.min(Math.max(0, i), list.length - 1)]));
  }
  grid.addEventListener("click", e => { if (e.target === grid && chosen.size && !dragged) { chosen.clear(); sync(); } });

  /** a frame drawn over an empty place of the page. (A click there lets go) */
  function onBox(e) {
    if (e.button !== 0 || naming || e.target.closest(".thumb, button, a, input, select, textarea, label, summary, .menu, .pick-bar, .modal-mask") || e.clientX > document.documentElement.clientWidth - 2) return;
    const x0 = e.pageX, y0 = e.pageY, keep = e.ctrlKey || e.metaKey || e.shiftKey ? new Set(chosen) : new Set(), box = h("div", { class: "pick-box" });
    let on = false;
    const move = ev => {
      if (!on && Math.hypot(ev.pageX - x0, ev.pageY - y0) < 6) return;
      if (!on) { on = true; document.body.append(box); document.body.style.userSelect = "none"; getSelection()?.removeAllRanges(); }
      ev.preventDefault();
      const l = Math.min(x0, ev.pageX), t = Math.min(y0, ev.pageY), r = Math.max(x0, ev.pageX), b = Math.max(y0, ev.pageY), sx = scrollX, sy = scrollY;
      Object.assign(box.style, { left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${b - t}px` });
      chosen.clear(); for (const k of keep) chosen.add(k);
      for (const [k, c] of cards) { const q = c.getBoundingClientRect(); if (q.left + sx < r && q.right + sx > l && q.top + sy < b && q.bottom + sy > t) chosen.add(k); }
      sync();
    };
    const end = () => {
      for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) window.removeEventListener(t, f);
      box.remove(); document.body.style.userSelect = "";
      if (on) { dragged = true; setTimeout(() => { dragged = false; }, 0); last = null; } else if (chosen.size) { chosen.clear(); sync(); }
    };
    for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) window.addEventListener(t, f);
  }
  o.box?.addEventListener("pointerdown", onBox);

  return {
    show, items: () => list, picked, rename, focus, copy: l => o.copy(l), remove: l => o.remove(l),
    pick: ids => { chosen.clear(); for (const id of ids) if (item(id)) chosen.add(id); last = ids.at(-1) ?? null; sync(); },
    all: () => { for (const a of list) chosen.add(o.key(a)); sync(); }, none: () => { chosen.clear(); sync(); }, mode: setMode, choosing: () => mode,
    destroy: () => { keys.removeEventListener("keydown", onKey); o.box?.removeEventListener("pointerdown", onBox); closeMenu(); }
  };
}
