/** Small shared helpers for every page. */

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

/** fetch JSON API; throws Error(message) when ok:false */
export async function api(path, { method = "GET", body, signal } = {}) {
  const r = await fetch(path, {
    method, signal,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data;
  try { data = await r.json(); } catch { throw new Error(`HTTP ${r.status}`); }
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

export function toast(msg, kind = "") {
  const box = document.getElementById("toasts");
  const t = h("div", { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), kind === "err" ? 7000 : 3500);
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

export async function getServices() {
  return (await api("/api/services")).services;
}

/**
 * Generate pictures with a saved AI service.
 * @returns {Promise<{ images: {file, url, mime}[], endpoint, text, errors, ms }>}
 */
export function generateImages({ serviceId, model, prompt, n = 1, size = "", refImages = [], extra = {}, signal }) {
  return api("/api/generate", { method: "POST", body: { serviceId, model, prompt, n, size, refImages, extra }, signal });
}

/** Simple modal. Returns { el, body, close }. */
export function modal(title, { wide = false, onClose } = {}) {
  const body = h("div", { class: "modal-body" });
  const box = h("div", { class: `modal ${wide ? "wide" : ""}` },
    h("div", { class: "modal-head" }, h("b", {}, title), h("span", { class: "grow" }), h("button", { class: "btn ghost sm", onclick: () => close() }, "×")),
    body);
  const mask = h("div", { class: "modal-mask" }, box);
  document.body.append(mask);
  const close = () => { mask.remove(); onClose?.(); };
  return { el: box, body, close };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
