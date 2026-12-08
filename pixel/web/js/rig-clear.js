/**
 * 清除骨骼 on the skeleton pages: the question before it, 撤销 right after it, 恢复上次清掉的骨骼, several characters at once on the list. The server's side: lib/rig-clear.mjs.
 * rig.js calls createClear(R):
 *   R.reopen(id)   that character's page is read again if it is the open one, unsaved changes or not → was it
 *   clear(list, { dirty, save, base })   list: [{ id, name }] → [{ id, name, key }] that were cleared, null = he changed his mind
 *   restoreBox(id)       an element: the way back to the last one that was cleared, empty when there is none
 *   picker(grid, done)   the list of characters: { tools, bar (elements), add(asset, card) } for every character with a skeleton
 */
import { h, api, toast, modal, navigate, CLIENT } from "./util.js";
import { icon } from "./icons.js";

const quote = l => l.map(n => `「${n}」`).join("");
const when = at => { const d = new Date(at), two = n => String(n).padStart(2, "0"); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${two(d.getHours())}:${two(d.getMinutes())}`; };
/** like api(), but a refusal comes back with everything the server says about it. (撤销 clicked on the character page: that page hears of it like of somebody else's change, changes.js) */
async function post(url, body) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(/^#\/character/.test(location.hash) ? {} : { "X-PP-Client": CLIENT }) }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    return r.ok && d.ok !== false ? d : { ...d, ok: false, error: d.error || `HTTP ${r.status}` };
  } catch (err) { return { ok: false, error: `连不上工作台（${err.message}）` }; }
}

export function createClear(R) {
  /** the question → null | { baked, save } */
  function question(list, infos, dirty) {
    const many = list.length > 1, of = f => list.map((a, i) => [a.name, f(infos[i])]).filter(([, v]) => v?.length), say = l => l.map(([n, v]) => (many ? `${n}（${v.join("、")}）` : v.join("、"))).join("，");
    const edited = of(x => x.rig?.edited), baked = of(x => x.baked.map(b => b.name)), effects = infos.reduce((n, x) => n + (x.rig?.effects || 0), 0);
    return new Promise(resolve => {
      let out = null;
      const m = modal(many ? `清除 ${list.length} 个人物的骨骼？` : `清除「${list[0].name}」的骨骼？`, { onClose: () => resolve(out) }), tick = h("input", { type: "checkbox", "data-field": "clear-baked" }), stays = h("li", { "data-note": "baked-stays" }, "烘好的动画");
      tick.addEventListener("change", () => stays.classList.toggle("hidden", tick.checked));
      const go = (label, cls, act, save) => h("button", { class: `btn ${cls}`, "data-act": act, onclick: () => { out = { baked: tick.checked, save }; m.close(); } }, label);
      m.body.append(
        h("div", { class: "stack rig-clear", "data-screen": "clear" },
          many ? h("div", { class: "text-2" }, quote(list.map(a => a.name))) : null,
          h("div", { class: "rig-clear-two" },
            h("div", {}, h("b", {}, "会清掉"), h("ul", {},
              h("li", {}, "部件和关节，包括你涂过、挪过的"),
              h("li", {}, edited.length ? `摆好的姿势。你改过的：${say(edited)}` : "摆好的姿势"),
              effects ? h("li", {}, `动作上加的 ${effects} 个特效`) : null)),
            h("div", {}, h("b", {}, "会留下"), h("ul", {},
              h("li", {}, "人物和站立图"), h("li", {}, "素材库里的武器和特效"), h("li", {}, "AI 画的动画"), baked.length ? stays : null))),
          baked.length ? h("label", { class: "check rig-clear-baked" }, tick, h("span", {}, "烘好的动画也一起清掉", h("small", { class: "muted" }, say(baked)))) : null,
          dirty ? h("div", { class: "callout warn" }, icon("warn", 14), "有改动还没保存。先保存再清，恢复的时候才有这些改动。") : null,
          h("div", { class: "muted small" }, "清掉以后还能恢复。")),
        h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "取消"),
          dirty ? [go("不保存，直接清除", "danger", "clear-drop", false), go("先保存，再清除", "primary", "clear-go", true)] : go("清除骨骼", "danger", "clear-go", false)));
    });
  }

  async function clear(list, { dirty = false, save = null, base } = {}) {
    let infos;
    try { infos = await Promise.all(list.map(a => api(`/api/rig-clear/${a.id}`))); } catch (err) { toast(`没法清除：${err.message}`, "err"); return null; }
    const v = await question(list, infos, dirty);
    if (!v || (v.save && !(await save()))) return null;
    const done = [], bad = [];
    for (const a of list) { const b = typeof base === "function" ? base() : undefined, r = await post(`/api/rig-clear/${a.id}`, { baked: v.baked, ...(b ? { base: b } : {}) }); if (r.ok) done.push({ ...a, key: r.key }); else bad.push(`「${a.name}」${r.error}`); }
    if (bad.length) toast(`没清掉：${bad.join("；")}`, "err");
    if (done.length) said(done);
    return done;
  }

  /** what was done, with the way back */
  function said(done) {
    const b = h("button", { type: "button", class: "btn sm", "data-act": "clear-undo" }, icon("undo", 12), "撤销");
    const el = h("div", { class: "toast ok", "data-note": "cleared" }, icon("check", 15), h("span", {}, done.length > 1 ? `清掉了 ${done.length} 个人物的骨骼` : `清掉了「${done[0].name}」的骨骼`), b);
    b.addEventListener("click", async () => { b.disabled = true; const back = []; for (const a of done) if (await restore(a, a.key, { quiet: true })) back.push(a); el.remove(); if (back.length) toast(back.length > 1 ? `${back.length} 个人物的骨骼都回来了` : `「${back[0].name}」的骨骼回来了`, "ok"); });
    document.getElementById("toasts").append(el);
    setTimeout(() => el.remove(), 20000);
  }

  /** → is it back */
  async function restore(a, key, { quiet = false } = {}) {
    const url = `/api/rig-clear/${a.id}/restore`;
    let r = await post(url, { key });
    if (r.exists) {
      const ok = await new Promise(resolve => {
        let v = false;
        const m = modal("换回以前的骨骼？", { onClose: () => resolve(v) });
        m.body.append(h("div", { class: "stack-sm rig-ask", "data-screen": "restore-over" }, h("div", {}, `「${a.name}」清掉以后又做了一套新的骨骼。换回以前的，新的这套会放进回收站，也能再恢复。`), h("div", { class: "muted small" }, "新的这套里没保存的改动不会留下。")),
          h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "留着新的"), h("button", { class: "btn primary", "data-act": "restore-over", onclick: () => { v = true; m.close(); } }, "换回以前的")));
      });
      if (!ok) return false;
      r = await post(url, { key, replace: true });
    }
    if (!r.ok) { toast(`「${a.name}」没恢复：${r.error}`, "err"); return false; }
    if (r.left.length) toast(`${quote(r.left)}的动画现在有别的，没有换回去。要的话再烘一次`, "");
    else if (!quiet) toast("骨骼回来了", "ok");
    if (!R.reopen(a.id) && /^#\/rig\/?$/.test(location.hash)) navigate(location.hash);
    return true;
  }

  function restoreBox(id, name, { close = null } = {}) {
    const box = h("div", { class: "rig-restore hidden", "data-screen": "restore" });
    api(`/api/rig-clear/${id}?last=1`).then(({ last }) => {
      if (!last) return;
      const b = h("button", { type: "button", class: "btn", "data-act": "restore", onclick: async () => { b.disabled = true; if (await restore({ id, name }, last.key)) close?.(); else b.disabled = false; } }, icon("undo", 14), "恢复上次清掉的骨骼");
      box.replaceChildren(b, h("span", { class: "muted small" }, `${last.body ? `「${last.body}」，` : ""}${when(last.at)} 清掉的${last.baked.length ? "，烘好的动画一起回来" : ""}`));
      box.classList.remove("hidden");
    }).catch(() => null);   // (an older server)
    return box;
  }

  // ─── the list of characters ──────────────────────────────────────────────────

  function picker(grid, done) {
    const all = new Map(), on = new Set();   // all: id → { a, card }, those with a skeleton
    let picking = false;
    const tools = h("button", { type: "button", class: "btn sm hidden", "data-act": "pick", onclick: () => set(!picking) }), bar = h("div", { class: "pick-bar hidden" });
    const some = async list => { const r = await clear(list); if (r?.length) { set(false); for (const a of r) { all.get(a.id)?.btn.remove(); all.delete(a.id); done(a.id); } draw(); } };
    const set = v => { picking = v; on.clear(); draw(); };
    function draw() {
      tools.classList.toggle("hidden", !all.size);
      tools.replaceChildren(icon(picking ? "close" : "checkSquare", 13), picking ? "退出多选" : "多选");
      grid.classList.toggle("is-picking", picking);
      for (const card of grid.children) {
        const id = card.dataset.id, can = all.has(id);
        card.querySelector(".pick-mark")?.remove();
        card.classList.toggle("on", on.has(id));
        card.classList.toggle("no-pick", picking && !can);
        if (picking && can) card.prepend(h("div", { class: "pick-mark" }, on.has(id) ? "✓" : ""));
      }
      bar.classList.toggle("hidden", !picking);
      if (picking) bar.replaceChildren(
        h("span", { class: "pick-count" }, `已选 ${on.size} 个`),
        h("button", { class: "btn sm", "data-act": "pick-all", onclick: () => { for (const id of all.keys()) on.add(id); draw(); } }, "全选有骨骼的"),
        h("span", { class: "grow" }),
        h("button", { class: "btn sm ghost", onclick: () => set(false) }, "退出多选"),
        h("button", { class: "btn sm danger", "data-act": "clear-picked", disabled: !on.size, onclick: () => some([...on].map(id => all.get(id).a)) }, icon("trash", 13), "清除骨骼"));
    }
    // (before the card's own click, which opens the character)
    grid.addEventListener("click", e => {
      const id = picking && e.target.closest("[data-id]")?.dataset.id;
      if (!id) return;
      e.stopPropagation();
      if (all.has(id)) { if (!on.delete(id)) on.add(id); draw(); }
    }, true);
    const add = ({ id, name }, card) => {
      const a = { id, name }, btn = h("button", { type: "button", class: "btn xs ghost danger rig-clear-one", "data-act": "clear-one", title: "清除这个人物的骨骼", onclick: e => { e.stopPropagation(); some([a]); } }, icon("trash", 11), "清除骨骼");
      all.set(id, { a, btn });
      card.querySelector(".thumb-meta").append(btn);
      draw();
    };
    return { tools, bar, add };
  }

  return { clear, restoreBox, picker };
}
