/** Reusable widgets shared by pages. */
import { h, getServices, navigate } from "./util.js";
import { icon } from "./icons.js";

const LS_KEY = "pp.pickedModel";

/**
 * Service + model picker (only services saved in 设置).
 * @returns {Promise<{ el, get(): {serviceId, model, format} | null, refresh() }>}
 */
export async function servicePicker({ onChange } = {}) {
  const svcSel = h("select", { class: "inp" });
  const modelSel = h("select", { class: "inp" });
  const el = h("div", { class: "picker" },
    h("label", { class: "field" }, h("span", {}, "AI 服务"), svcSel),
    h("label", { class: "field" }, h("span", {}, "模型"), modelSel));
  let services = [];
  const saved = JSON.parse(localStorage.getItem(LS_KEY) || "{}");

  const fillModels = () => {
    const s = services.find(x => x.id === svcSel.value);
    modelSel.innerHTML = "";
    for (const m of s?.models || []) modelSel.append(h("option", { value: m }, m));
    if (s && saved.serviceId === s.id && s.models.includes(saved.model)) modelSel.value = saved.model;
  };
  const save = () => {
    const v = get();
    if (v) localStorage.setItem(LS_KEY, JSON.stringify(v));
    onChange?.(v);
  };
  async function refresh() {
    services = await getServices();
    svcSel.innerHTML = "";
    el.querySelector(".picker-empty")?.remove();
    if (!services.length) {
      svcSel.append(h("option", { value: "" }, "（还没有服务，去「设置」加）"));
      el.append(h("div", { class: "picker-empty" },
        h("span", { class: "row center", style: { gap: "6px" } }, icon("warn", 14), "还没有配置 AI 服务"),
        h("a", { href: "#/settings", onclick: () => navigate("#/settings") }, "去设置里添加 →")));
    }
    for (const s of services) svcSel.append(h("option", { value: s.id }, `${s.name}${s.hasKey ? "" : "（没填密钥）"}`));
    if (services.some(s => s.id === saved.serviceId)) svcSel.value = saved.serviceId;
    fillModels();
  }
  function get() {
    const s = services.find(x => x.id === svcSel.value);
    if (!s || !modelSel.value) return null;
    return { serviceId: s.id, model: modelSel.value, format: s.format, serviceName: s.name };
  }
  svcSel.addEventListener("change", () => { fillModels(); save(); });
  modelSel.addEventListener("change", save);
  await refresh();
  return { el, get, refresh };
}

/** Reference picture drop zone (drag / paste / pick). Returns { el, get(): dataUrl[] , add(dataUrl), clear() } */
export function refDropZone({ max = 4, label = "参考图（可选，拖进来 / 粘贴 / 点选）" } = {}) {
  const list = [];
  const thumbs = h("div", { class: "ref-thumbs" });
  const countEl = h("span", { class: "dropzone-count" }, `0 / ${max}`);
  const input = h("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" } });
  const el = h("div", { class: "dropzone", tabindex: 0, role: "button", "aria-label": label },
    h("div", { class: "dropzone-head" }, icon("upload", 14), h("span", {}, label), countEl),
    thumbs,
    input);
  const draw = () => {
    thumbs.innerHTML = "";
    countEl.textContent = `${list.length} / ${max}`;
    list.forEach((u, i) => thumbs.append(h("div", { class: "ref-thumb" },
      h("img", { src: u }),
      h("button", { type: "button", title: "移除参考图", onclick: e => { e.stopPropagation(); list.splice(i, 1); draw(); } }, "×"))));
  };
  const addFile = file => new Promise(res => {
    if (!file?.type?.startsWith("image/")) return res();
    const r = new FileReader();
    r.onload = () => { if (list.length < max) list.push(r.result); draw(); res(); };
    r.readAsDataURL(file);
  });
  el.addEventListener("click", () => input.click());
  el.addEventListener("keydown", e => { if (e.target !== el) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.addEventListener("change", async () => { for (const f of input.files) await addFile(f); input.value = ""; });
  el.addEventListener("dragover", e => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", async e => { e.preventDefault(); el.classList.remove("over"); for (const f of e.dataTransfer.files) await addFile(f); });
  el.addEventListener("paste", async e => { for (const it of e.clipboardData.items) if (it.kind === "file") await addFile(it.getAsFile()); });
  return { el, get: () => list.slice(), add: u => { if (list.length < max) list.push(u); draw(); }, clear: () => { list.length = 0; draw(); } };
}
