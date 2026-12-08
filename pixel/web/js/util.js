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

/** fetch JSON API; throws Error(message) when ok:false */
export async function api(path, { method = "GET", body, signal } = {}) {
  const r = await fetch(path, {
    method, signal,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(method !== "GET" ? { "X-PP-Client": CLIENT } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data;
  try { data = await r.json(); } catch { throw new Error(`HTTP ${r.status}`); }
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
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
    onClose?.();
  }
  openModals.push(entry);
  document.body.append(mask);
  return { el: box, body, close };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
