/**
 * The actions of a character in the skeleton editor: the tabs over the frames, with 加动作, 改名, 英文名, 复制, 删除 and dragging. The server's side: lib/action-routes.mjs.
 * An action lives in three files, so this is done there at once, after what is unsaved here was saved. It is one step of the editor's undo all the same: an entry
 * { op: { undo, redo }, at } in S.undo between the snapshots of the document (rig.js step()). Undo goes strictly backwards, so a snapshot always meets the actions it was made with.
 * Somebody else changed the list (character page in another window, an AI): follow(); what is unsaved here stays.
 * rig.js calls createActs(R).
 */
import { h, api, toast, modal } from "./util.js";
import { icon } from "./icons.js";
import { createThings } from "./things.js";

export function createActs(R) {
  let S = null, T = null, tabs = null, working = false;

  function open(s) {
    S = s;
    T?.destroy();
    tabs = h("div", { class: "rig-tabs" });
    T = createThings({
      grid: tabs, local: true, quiet: true, line: "x", key: a => a.id, name: a => a.name,
      make: a => h("div", { class: "rig-tab", "data-action": a.id, title: "点一下打开 · 双击改名 · 右键更多 · 拖动换顺序" }, h("span", { class: "name" }, a.name), h("i", { title: "改过，和模板不一样" })),
      open: a => R.setAction(a.id), rename: (a, name) => change({ do: "name", act: a.id, name }, r => ({ do: "name", act: a.id, name: r.before })),
      copy: l => both("copy", l), remove: l => both("remove", l), sort: ids => change({ do: "order", acts: ids }, r => ({ do: "order", acts: r.before })),
      more: l => [...(l.length === 1 ? [{ label: "英文名…", icon: "edit", act: "act-id", run: () => askId(l[0]) }] : []), { label: "加一个动作", icon: "plus", act: "act-add", run: add }]
    });
    T.show(S.data.actions);
    const now = () => S.data.actions.find(a => a.id === S.act), small = (act, ico, title, run, cls = "") => h("button", { type: "button", class: `btn ghost icon-only sm ${cls}`, "data-act": act, title, "aria-label": title, onclick: run }, icon(ico, 13));
    return h("div", { class: "rig-tabs-box" }, tabs, h("button", { type: "button", class: "btn ghost sm", "data-act": "add-action", title: "加一个动作", onclick: add }, icon("plus", 13), "加动作"),
      small("act-rename", "edit", "给这个动作改名（双击名字也行）", () => T.rename(S.act)), small("act-copy", "copy", "把这个动作复制一份", () => both("copy", [now()])), small("act-remove", "trash", "删掉这个动作（能撤销）", () => both("remove", [now()]), "danger"));
  }
  function close() { T?.destroy(); T = S = tabs = null; }

  /** the server does it, then everything here is what it is there. → its answer or null */
  async function send(url, body, { select = null, map = null } = {}) {
    const s = S;
    while (s && S === s && (working || s.saving)) await new Promise(r => setTimeout(r, 60));   // (one after the other)
    if (!s || S !== s) return null;
    if (s.busy) { toast("正在处理，等它好了再改"); return null; }
    working = true;
    try {
      R.endLive(); R.setPlaying(false);
      if (R.dirty() && !(await R.save())) return null;
      const r = await R.post(url, body === null ? {} : url.startsWith("/api/actions/") ? { ...body, base: s.rev } : body);
      if (S !== s) return null;
      const bad = !r.ok ? r.error : r.failed?.length ? r.failed[0].error : null;
      if (bad) { toast(bad, "err"); if (r.changed) await follow({}); return null; }
      await reread({ select: select?.(r), map: map?.(r) });
      return r;
    } catch (err) { toast(`没做成：${err.message}`, "err"); return null; } finally { working = false; }
  }
  const at = id => `/api/actions/${id}`;

  /** what is on the disk: the list, and the poses of actions that weren't here. map: { from: to } = another id */
  async function reread({ select = null, map = null, data = null } = {}) {
    const s = S, [d, { work }] = await Promise.all([data || api(`/api/rig/${s.id}`), api(`/api/character/${s.id}/work?again`)]);
    if (S !== s || !d.rig) return;
    const clean = !R.dirty(), was = s.doc.anims, from = Object.fromEntries(Object.entries(map || {}).map(([a, b]) => [b, a]));
    s.data = { ...s.data, actions: d.actions, rig: d.rig }; s.work = work; s.rev = d.rev;
    s.doc.anims = Object.fromEntries(d.actions.map(a => [a.id, was[from[a.id] || a.id] || R.loadAnim(a, d.rig)]));
    for (const k of ["fresh", "mine"]) s.news[k] = s.news[k].map(a => map?.[a] || a).filter(a => s.doc.anims[a]);
    s.derived.clear();
    const now = map?.[s.act] || s.act, next = select && s.doc.anims[select] ? select : s.doc.anims[now] ? now : d.actions[Math.min(Math.max(0, Object.keys(was).indexOf(s.act)), d.actions.length - 1)].id;
    if (clean) s.saved = R.docKey();
    T.show(d.actions);
    if (next !== s.act) { s.act = next; R.setAction(next); } else { R.changed(); }
    R.syncNews();
    tabs.querySelector(`[data-action="${CSS.escape(next)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /** one step of undo; the message has a button too */
  function keep(text, op) {
    const s = S, e = { op, at: R.where() };
    s.undo.push(e); s.redo.length = 0;
    R.syncTop();
    toast(text, "ok", { label: "撤销", act: "act-undo", run: async () => { if (S !== s) return; if (s.undo.at(-1) === e) await R.undo(); else toast("后面还改过别的：按 Ctrl+Z 一步步退回去就有"); } });
  }

  /** there and back are both one change at the server: back(answer) → the body that takes it back */
  async function change(body, back, o = {}) {
    const id = S.id, r = await send(at(id), body, o);
    if (!r) return false;
    if (r.same) return true;
    const rev = back(r);
    keep(r.text, { undo: async () => Boolean(await send(at(id), rev, o.back)), redo: async () => Boolean(await send(at(id), body, o)) });
    return true;
  }
  const gone = keys => ["/api/things/restore", { keys }];
  async function both(what, l) {
    const id = S.id, acts = l.map(a => a.id), first = r => r.acts?.[0] || r.back?.[0]?.act;
    let r = await send(at(id), { do: what, acts }, { select: first });
    if (!r) return;
    let made = r.acts, keys = r.keys;
    const away = async () => { const x = await send(at(id), { do: "remove", acts: made || acts }); if (x) keys = x.keys; return Boolean(x); }, back = async () => Boolean(await send(...gone(keys), { select: first }));
    keep(r.text, what === "copy" ? { undo: away, redo: back } : { undo: back, redo: away });
  }
  async function add() {
    const id = S.id, r = await send(at(id), { do: "add" }, { select: x => x.act });
    if (!r) return;
    let keys = null;
    keep(`${r.text}。双击名字改名，点「换动作 / AI…」挑动作`, { undo: async () => { const x = await send(at(id), { do: "remove", acts: [r.act] }); if (x) keys = x.keys; return Boolean(x); }, redo: async () => Boolean(await send(...gone(keys), { select: x => x.back[0].act })) });
    T?.rename(r.act);
  }
  function askId(a) {
    const m = modal(`「${a.name}」的英文名`), inp = h("input", { class: "inp mono", value: a.id, maxlength: "40", "data-field": "act-id" });
    const go = () => { const to = inp.value.trim(); m.close(); if (to && to !== a.id) change({ do: "id", act: a.id, to }, r => ({ do: "id", act: r.act, to: r.before }), { map: r => ({ [r.before]: r.act }), back: { map: r => ({ [r.before]: r.act }) } }); };
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } });
    m.body.append(h("div", { class: "stack-sm" }, inp, h("div", { class: "muted small" }, "导出的文件和引擎里用这个名字。图、姿势、特效都跟着走。"), h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "取消"), h("button", { class: "btn primary", "data-act": "act-id-go", onclick: go }, "好"))));
    inp.focus(); inp.select();
  }

  /** c: what changes.js said. → was it only the list, so that nothing else has to be looked at */
  async function follow(c) {
    const s = S;
    while (working) { await new Promise(r => setTimeout(r, 100)); if (S !== s) return true; }
    const data = await api(`/api/rig/${s.id}`);
    if (S !== s || !data.rig) return false;
    const list = l => JSON.stringify(l.map(a => [a.id, a.name])), other = list(data.actions) !== list(s.data.actions), only = data.rev === s.rev || (c.list && data.rev === c.rev);
    if (!only) return false;
    if (other || data.rev !== s.rev) await reread({ data, map: c.map });
    return true;
  }
  /** a snapshot of the document for the actions there are now */
  function fit(doc) {
    doc.anims = Object.fromEntries(S.data.actions.map(a => [a.id, doc.anims[a.id] || S.doc.anims[a.id] || R.loadAnim(a, S.data.rig)]));
    return doc;
  }
  return { open, close, follow, fit, tabs: () => (tabs ? [...tabs.children] : []) };
}
