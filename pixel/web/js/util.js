/** Small shared helpers for every page. */
import { icon } from "./icons.js";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** h("div", { class: "x", onclick: fn }, child, "text", [more]) → Element */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "value") { value = v; continue; }
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  if (value !== undefined) el.value = value;   // after children, so <select> options exist
  return el;
}

/** this page's name, in everything it saves (changes.js) */
export const CLIENT = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, "0")).join("");

// ─── asking the server ─────────────────────────────────────────────────────────

let page = new AbortController();
/** another page is opened (app.js): what the last one was still reading isn't needed any more. What it saves goes on */
export function leavePage() {
  for (const e of document.querySelectorAll('.toast[data-note="ai"]')) e.remove();   // (撤回 of the page he leaves)
  page.abort(); page = new AbortController(); drawSlow();
}
/** ends when this page is left (pictures, imageio.js) */
export const pageSignal = () => page.signal;

// a wait of more than ten seconds says what it waits for
const slow = new Map(), WHAT = [[/^\/api\/character\/[^/]+\/ready/, "把骨骼的改动做成动画"], [/^\/api\/character/, "读这个人物的动画"], [/^\/api\/rig/, "读这个人物的骨骼"], [/^\/api\/things\/list/, "读素材列表"], [/^\/api\/(assets|things)/, "处理素材"], [/^\/api\/(exports|atlas)/, "导出"], [/^\/api\/(generate|motions)/, null]];
function drawSlow() {
  let el = document.getElementById("slow-note");
  const l = [...slow.values()];
  if (!l.length) { el?.remove(); return; }
  if (!el) document.body.append(el = h("div", { id: "slow-note", role: "status" }));
  el.replaceChildren(h("span", { class: "spinner" }), h("span", {}, `还在等工作台${[...new Set(l)].join("、")}${slowAis ? `。它正在做 AI 的 ${slowAis} 件事` : ""}，好了会自动继续`));
}
let slowAis = 0, slowN = 0;
function watched(path, promise) {
  const what = WHAT.find(([r]) => r.test(path)), n = ++slowN;
  if (what && !what[1]) return promise;   // (says itself how far it is)
  const t = setTimeout(async () => { slow.set(n, what ? what[1] : "回答"); drawSlow(); try { slowAis = (await (await fetch("/api/doing")).json()).ais || 0; drawSlow(); } catch { /* only not said */ } }, 10000);
  const end = () => { clearTimeout(t); if (slow.delete(n)) drawSlow(); };
  promise.then(end, end);
  return promise;
}

/** fetch JSON API; throws Error(message) when ok:false, with the answer in err.data. What is only read ends when the page is left (then nothing comes any more): keep = not this one */
export async function api(path, { method = "GET", body, signal, keep = false } = {}) {
  const here = method === "GET" && !signal && !keep ? page.signal : null;
  let r, data;
  try {
    r = await watched(path, fetch(path, {
      method, signal: signal || here,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(method !== "GET" ? { "X-PP-Client": CLIENT } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined
    }));
    try { data = await r.json(); } catch (err) { if (here?.aborted) throw err; throw new Error(`HTTP ${r.status}`); }
  } catch (err) { if (here?.aborted) return new Promise(() => {}); throw err; }
  if (!r.ok || data.ok === false) throw Object.assign(new Error(data.error || `HTTP ${r.status}`), { status: r.status, data });
  return data;
}

/**
 * What the skeleton changed becomes pictures, and they go into the asset (lib/ready.mjs) → its answer. An AI is just working on this character: that isn't an error, it goes on by itself
 * when the AI is finished. alive(): false = nobody needs it any more (→ null); waits(on): an AI is at it, is finished
 */
export async function readyNow(id, { alive = () => true, waits = () => {} } = {}) {
  let told = false;
  for (;;) {
    if (!alive()) return null;
    try { const r = await api(`/api/character/${id}/ready`, { method: "POST", body: {} }); if (told) waits(false); return r; } catch (err) {
      if (!err.data?.busy) { if (told) waits(false); throw err; }
      if (!told) { told = true; waits(true); }
      await sleep(700);
    }
  }
}

/** button: { label, run, act? }: something to do about it (撤销). It stays longer then. → the element */
export function toast(msg, kind = "", button = null) {
  const box = document.getElementById("toasts");
  const ico = icon(kind === "ok" ? "check" : kind === "err" ? "warn" : "info", 15);
  const t = h("div", { class: `toast ${kind}` }, ico, h("span", {}, msg),
    button ? h("button", { type: "button", class: "btn sm", "data-act": button.act || null, onclick: async e => { e.currentTarget.disabled = true; try { await button.run(); } finally { t.remove(); } } }, icon("undo", 12), button.label) : null);
  box.append(t);
  setTimeout(() => t.remove(), button ? 15000 : kind === "err" ? 7000 : 3500);
  return t;
}

let aiNote = null;
/** an AI works and works: one message that counts, not one for every change */
export function aiSaid(text) {
  if (!aiNote?.el.isConnected) { aiNote = { n: 0, el: h("div", { class: "toast ok", "data-note": "ai-count" }) }; document.getElementById("toasts").append(aiNote.el); }
  const a = aiNote;
  a.n++;
  a.el.replaceChildren(icon("sparkle", 15), h("span", {}, a.n > 1 ? h("b", {}, `AI 改了 ${a.n} 处，`) : null, a.n > 1 ? `刚${text}` : `AI 刚${text}`));
  clearTimeout(a.t);
  a.t = setTimeout(() => a.el.remove(), a.n > 1 ? 6000 : 3500);
}

export function navigate(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = hash;
}

// in-memory hand-over between pages (e.g. "open this raw picture in the cleanup view")
export const session = {};

let presetsCache = null;
export async function getPresets(force = false) {
  if (!presetsCache || force) presetsCache = await api("/api/presets");
  return presetsCache;
}

export async function getStyles() {
  return (await api("/api/styles")).styles;
}

export async function getServices() {
  return (await api("/api/services")).services;
}

/**
 * Generate pictures with a saved AI service.
 * note: what he asked for (subject, kind, w, h …), kept with the pictures so that they can be found again on 出图
 * @returns {Promise<{ images: {file, url, mime}[], endpoint, text, errors, ms }>}
 */
export function generateImages({ serviceId, model, prompt, n = 1, size = "", refImages = [], extra = {}, note = null, signal }) {
  return api("/api/generate", { method: "POST", body: { serviceId, model, prompt, n, size, refImages, extra, note }, signal });
}

const openModals = [];

function onModalKey(e) {
  // Esc closes the top dialog, but not while typing (input method candidates use Esc too) and not
  // dialogs that hold unsaved work (the pixel editor passes escClose: false)
  if (e.key !== "Escape" || e.isComposing || e.defaultPrevented || !openModals.length) return;
  if (e.target?.closest?.("input, textarea, select, [contenteditable]")) return;
  const top = openModals.at(-1);
  if (top.escClose !== false) top.close();
}
document.addEventListener("keydown", onModalKey);
window.addEventListener("hashchange", () => {
  for (const m of openModals.slice()) m.close();
});

/** Simple modal. Returns { el, body, close }. */
export function modal(title, { wide = false, onClose, escClose = true } = {}) {
  let closed = false;
  const body = h("div", { class: "modal-body" });
  const closeBtn = h("button", { class: "btn ghost icon-only sm", type: "button", title: "关闭", "aria-label": "关闭", onclick: () => close() }, icon("close", 14));
  const box = h("div", { class: `modal ${wide ? "wide" : ""}`, role: "dialog", "aria-modal": "true" },
    h("div", { class: "modal-head" }, h("b", { class: "modal-title" }, title), h("span", { class: "grow" }), closeBtn),
    body);
  const mask = h("div", { class: "modal-mask" }, box);
  const entry = { close, escClose };
  function close() {
    if (closed) return;
    closed = true;
    const idx = openModals.indexOf(entry);
    if (idx >= 0) openModals.splice(idx, 1);
    mask.remove();
    (ret.onClose || onClose)?.();
  }
  openModals.push(entry);
  document.body.append(mask);
  const ret = { el: box, body, close, onClose: null };
  return ret;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
