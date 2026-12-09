/**
 * The skeleton editor follows what others change: an AI through the MCP server, or the same character in another window (changes.js says when).
 * Nothing unsaved here → the new version is taken at once, as one step of undo, with a message (撤回 takes an AI's change back on the disk too).
 * Something unsaved → a line over the editor: 都要 when both changed different actions, 用我的, 用 AI 的. Nothing of his ever goes without a click,
 * and after 用 AI 的 his own is one Ctrl+Z away. The same line comes when saving meets a newer version on the disk (409, base in rig-routes.mjs).
 * The skeleton was cleared elsewhere (rig-clear.js): the start page, or, with something unsaved here, the same line: 放回去，留着我的 / 清掉吧.
 * rig.js calls createFollow(R): S.rev = the version on the disk this document belongs to.
 */
import { h, api, toast, aiSaid } from "./util.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createFollow(R) {
  let S = null, box = null, stop = null;
  let clash = null;    // { data (as on the disk), by, text }
  let news = [];       // changes that came while he had something in his hands that can't be interrupted
  let looking = false;
  let deciding = false;   // he has chosen, it is being done
  let reading = 0;        // saving was refused, the other version is being read

  function open(s) {
    S = s;
    clash = null;
    news = [];
    box = h("div", { class: "rig-clash hidden" });
    stop?.();
    stop = follow(c => heard(c));
    return box;
  }
  function close() { stop?.(); stop = null; S = box = clash = null; news = []; }

  /** a window is open, something is being dragged, saved, worked on: not now */
  const busy = () => Boolean(S.live || S.drag || S.busy || S.saving || document.querySelector(".modal-mask"));

  function heard(c) {
    if (!S?.doc) return;
    if (c.what === "motion" && c.by === "mcp") { R.motionsChanged(); toast(`AI 刚${c.text}`, "ok"); return; }
    if (!c.reset && c.id !== S.id) return;
    if (c.what === "actions" || c.what === "undo") { const s = S; api(`/api/character/${s.id}/work?again`).then(({ work }) => { if (S === s) { s.work = work; R.redraw(); } }).catch(() => null);
      // (another list of actions, here or in another window: only that is read again)
      if (c.what === "actions") { if (c.by === "mcp") toast(`AI 刚${c.text}`, "ok"); R.acts(c).then(only => { if (!only && S === s) { news.push(c); look(); } }).catch(err => console.warn("actions:", err.message)); return; } }
    if (c.by === "mcp" && c.rev && c.rev === S.rev) { if (c.what === "bake") toast(`AI 刚${c.text}`, "ok"); return; }
    if (c.rev && c.rev === S.rev) return;
    news.push(c);
    look();
  }

  async function look() {
    if (looking) return;
    looking = true;
    try {
      while (news.length && S) {
        if (busy()) { await new Promise(r => setTimeout(r, 400)); continue; }
        const s = S, list = news.splice(0), last = [...list].reverse().find(c => !c.reset) || {};
        const data = await api(`/api/rig/${s.id}`);
        if (S !== s || !s.doc || data.rev === s.rev) continue;
        if (!data.rig && !busy()) { gone({ by: last.by || null, text: last.text || "", undo: list.length === 1 ? last.undo : null }); continue; }
        if (busy()) { news.unshift(...list); continue; }   // meanwhile he has begun something
        await decide(data, { by: last.by || null, what: last.what, text: list.filter(c => c.by === "mcp" && c.text).map(c => c.text).join("；"), undo: list.length === 1 ? last.undo : null });
      }
    } catch (err) { console.warn("changes:", err.message); } finally { looking = false; }
  }

  /** there is no skeleton any more */
  function gone({ by, text, undo }) {
    if (R.dirty()) { clash = { cleared: true, by, text }; draw(); R.decided(); return; }
    R.reopen(S.id);
    if (by === "mcp") said(by, "clear", text, undo); else toast("这个人物的骨骼在另一个窗口里清掉了", "ok");
  }
  const goneBar = btn => [h("span", { class: "grow" }, h("b", {}, clash.by === "mcp" ? "AI 把这个人物的骨骼清掉了。" : "这个人物的骨骼在别处清掉了。"), "你这边也有刚改的。"),
    btn("gone-back", "primary", "放回去，留着我的", "骨骼恢复，再保存你的改动", () => end(async () => {
      const { rev } = await api(`/api/rig-clear/${S.id}/restore`, { method: "POST", body: {} });
      S.rev = rev;
      if (await R.save()) toast("骨骼回来了，你的改动也保存了", "ok");
    })),
    btn("gone-ok", "", "清掉吧", "你没保存的改动就没有了", () => end(async () => { R.reopen(S.id); }))];

  async function decide(data, { by, what, text, undo }) {
    const s = S, rev = s.rev;
    if (R.dirty() || !(await R.take(data, { onlyClean: true }))) {
      // (reading it took a while: saving has met the same version meanwhile and he is being asked already, or has chosen)
      if (S === s && s.rev === rev && clash?.data?.rev !== data.rev) { clash = { data, by, text }; draw(); R.decided(); }
      return;
    }
    said(by, what, text, undo);
  }
  function said(by, what, text, undo) {
    if (what === "undo") { toast(text || "撤回了", "ok"); return; }   // (from here, or the AI itself)
    if (by !== "mcp") { toast("这个人物在另一个窗口里改过，这里已经换成新的", "ok"); return; }
    const t = `AI 刚${text || "改了这个人物"}`;
    if (undo == null) { aiSaid(text || "改了这个人物"); return; }
    const b = h("button", { type: "button", class: "btn sm", "data-act": "change-undo" }, icon("undo", 12), "撤回"), el = h("div", { class: "toast ok", "data-note": "ai" }, icon("sparkle", 15), h("span", {}, t), b);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const r = await fetch("/api/mcp/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ undo }) }), d = await r.json();
        if (!d.ok) toast(`撤不回：${d.error}`, "err");   // (done: the change comes like every other one, with its own words)
      } catch (err) { toast(`撤不回：${err.message}`, "err"); }
      el.remove();
    });
    for (const e of document.querySelectorAll('.toast[data-note="ai"]')) e.remove();   // (it works and works: the last one is enough)
    document.getElementById("toasts").append(el);
    setTimeout(() => el.remove(), 20000);
  }

  // ─── both changed it ─────────────────────────────────────────────────────────

  /** actions he changed, actions the others changed; null = more than actions is different on the disk */
  function sides() {
    const was = JSON.parse(S.saved).anims, theirs = R.animsOf(clash.data);
    if (!theirs) return null;
    const diff = a => Object.keys(a).filter(k => !same(a[k], was[k]));
    return { mine: diff(S.doc.anims), theirs: diff(theirs) };
  }

  const button = (act, cls, text, title, onclick) => h("button", { type: "button", class: `btn sm ${cls}`, "data-act": act, title, onclick: async e => { for (const b of e.currentTarget.parentNode.querySelectorAll("button")) b.disabled = true; try { await onclick(); } catch (err) { toast(`没弄成：${err.message}`, "err"); } draw(); } }, text);

  function draw() {
    if (!box) return;
    box.classList.toggle("hidden", !clash);
    if (!clash) { box.replaceChildren(); return; }
    if (clash.cleared) { box.replaceChildren(h("div", { class: "callout warn rig-notice", "data-notice": "gone" }, icon("warn", 15), ...goneBar(button))); return; }
    const ai = clash.by === "mcp", d = sides(), both = d && !d.mine.some(k => d.theirs.includes(k)), names = l => l.map(k => `「${R.actionName(k)}」`).join("");
    const btn = button;
    box.replaceChildren(h("div", { class: "callout warn rig-notice", "data-notice": "clash" }, icon("warn", 15),
      h("span", { class: "grow" }, h("b", {}, ai ? "AI 也改了这个人物" : "你在另一个窗口里也改了这个人物"), ai && clash.text ? `：${clash.text}。` : "。",
        both && d.mine.length ? `你改的是${names(d.mine)}，不冲突。` : "你这边也有刚改的。"),
      both ? btn("clash-both", "primary", "都要", "两边改的都留着，然后保存", () => end(async () => { await R.take(clash.data, { keep: d.mine }); if (await R.save()) toast("两边改的都留下了", "ok"); })) : null,
      btn("clash-mine", both ? "" : "primary", ai ? "用我的" : "用这边的", ai ? "保存你的，AI 改的不要了" : "保存这边的，那边改的不要了", () => end(async () => { S.rev = clash.data.rev; if (!d) S.savedSlice = null; /* other parts are on the disk: his cut has to go along */ if (await R.save()) toast(ai ? "用了你的" : "用了这边的", "ok"); })),
      btn("clash-theirs", "", ai ? "用 AI 的" : "用那边的", d ? "你没保存的先放一边，按 Ctrl+Z 还能找回来" : "你没保存的就没有了", () => end(async () => {
        if (!d && await R.ask("那边连部件都改了", ["换过去以后，你这边没保存的改动找不回来。"], [{ label: "先不换", value: null }, { label: "不要了，换过去", value: "go", cls: "danger" }]) !== "go") return false;
        await R.take(clash.data);
        toast(d ? "换好了。要找回你刚才的，按 Ctrl+Z" : "换好了", "ok");
      }))));
  }
  /** f → false = he would rather think about it */
  async function end(f) { const c = clash; deciding = true; try { if ((await f()) !== false && clash === c) clash = null; } finally { deciding = false; R.decided(); } }

  /** saving met another version on the disk (the 409's body) */
  async function refused(r) {
    const s = S;
    let data;
    reading++;
    try { data = await api(`/api/rig/${s.id}`); } catch (err) { if (S === s) setTimeout(R.decided); throw err; } finally { reading--; }   // (no answer: saving tries again)
    if (S !== s) return;
    if (!data.rig) { clash = { cleared: true, by: r.by, text: r.text || "" }; draw(); R.decided(); toast("这个人物的骨骼在别处清掉了，先选一下", "err"); return; }
    clash = { data, by: r.by, text: r.by === "mcp" ? r.text || "" : "" };
    draw();
    R.decided();
    toast(r.by === "mcp" ? "AI 刚改过这个人物，先选一下用哪边的" : "这个人物在别处改过，先选一下用哪边的", "err");
  }

  /** both changed it and he hasn't chosen yet: nothing is saved until then */
  const clashing = () => Boolean(clash) && !deciding;
  /** … or what he chose is being done: no saving by itself now, the choice does its own */
  const asking = () => Boolean(clash) || reading > 0;
  return { open, close, refused, clashing, asking, look: draw };
}
