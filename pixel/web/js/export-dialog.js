/**
 * 导出到引擎: openExportDialog(asset). A character is brought up to date first (what the skeleton changed is baked, the animations are written into the asset: lib/ready.mjs), so there is
 * nothing to do before. Which actions, which engines; a name that was used already gets a new one, or the old export goes into the bin. Below: what was exported before (lib/exports.mjs).
 */
import { h, api, modal, toast, readyNow } from "./util.js";
import { icon } from "./icons.js";
import { done } from "./things.js";

const LS = "pp.spriteExport.v1", TARGETS = { generic: "通用 PNG+JSON", roblox: "Roblox", unity: "Unity", godot: "Godot 4" }, SHORT = { generic: "通用", roblox: "Roblox", unity: "Unity", godot: "Godot" };
function describe(t) {
  if (t.target === "generic") return `通用：图集 ${t.sheet[0]}×${t.sheet[1]}，${t.frames} 帧`;
  if (t.target === "unity") return `Unity：${t.sprites} 个 Sprite，${t.clips} 段动画，Pixels Per Unit ${t.ppu}`;
  if (t.target === "godot") return `Godot：放到 ${t.resDir}`;
  if (t.target === "roblox") return t.still ? `Roblox：单张图${t.enlarged > 1 ? `，另有放大 ${t.enlarged} 倍的给 3D 用` : ""}` : `Roblox：${t.sheets} 张动画图${(t.warnings || []).length ? "（" + t.warnings.join("；") + "）" : ""}`;
  return t.target;
}
const asciiName = s => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
/** the folder it will be in (safeFileName in shared/sprite-export.js) */
const folderOf = s => String(s || "").trim().normalize("NFKC").replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "");
const when = at => { const d = new Date(at), p = n => String(n).padStart(2, "0"); return `${d.toDateString() === new Date().toDateString() ? "今天" : `${d.getMonth() + 1} 月 ${d.getDate()} 日`} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const openFolder = relDir => api("/api/open-folder", { method: "POST", body: { relDir } }).catch(e => toast(e.message, "err"));

export function openExportDialog(asset) {
  const saved = JSON.parse(localStorage.getItem(LS) || "{}"), m = modal(`导出：${asset.name}`), on = new Set(saved.targets || Object.keys(TARGETS));
  const first = asciiName(asset.name) || asset.name;
  let ready = false, acts = [], picked = new Set(), items = [], relDir = "", busy = false;

  const nameInp = h("input", { class: "inp", value: first, placeholder: "英文名，Unity / Godot 里用它", "data-field": "export-name", oninput: () => sync() });
  const over = h("input", { type: "checkbox", "data-field": "export-over", onchange: () => sync() }), overBox = h("label", { class: "check hidden" }, over, "覆盖旧的（旧的放进回收站）"), nameNote = h("div", { class: "small warn hidden", "data-note": "taken" });
  const num = (val, min, max, field) => h("input", { class: "inp", type: "number", min, max, value: val, "data-field": field });
  const scale = num(saved.scale ?? 4, 1, 32, "scale"), padding = num(saved.padding ?? 1, 0, 16, "padding"), ppu = num(saved.unity?.pixelsPerUnit ?? 16, 1, 1024, "ppu"), resDir = h("input", { class: "inp", value: saved.godot?.resDir || "res://pixel_assets", "data-field": "res-dir" });
  const rmax = h("select", { class: "inp", "data-field": "max-texture" }, ...[1024, 512, 256].map(v => h("option", { value: v, selected: v === +(saved.roblox?.maxTexture ?? 1024) }, String(v))));
  const actBox = h("div", { class: "field" }), result = h("div", { class: "export-result hidden" }), past = h("div", { class: "export-past" });
  const openBtn = h("button", { class: "btn hidden", "data-act": "open-folder", onclick: () => openFolder(relDir) }, icon("folder", 14), "打开文件夹"), goBtn = h("button", { class: "btn primary", "data-act": "export-go", disabled: true, onclick: go });
  const chip = (label, checked, change, attrs) => h("label", { class: "target-chip" }, h("input", { type: "checkbox", checked, ...attrs, onchange: e => { change(e.target.checked); sync(); } }), h("span", {}, label));

  m.body.append(
    h("div", { class: "stack export-dialog", "data-screen": "export" },
      actBox,
      h("label", { class: "field" }, h("span", {}, "导出名（英文，引擎里用作文件名）"), nameInp), nameNote, overBox,
      h("div", { class: "field" }, h("span", {}, "导出到"), h("div", { class: "target-chips" }, Object.entries(TARGETS).map(([id, label]) => chip(label, on.has(id), v => { v ? on.add(id) : on.delete(id); }, { name: id })))),
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "通用：另存放大倍数"), scale), h("label", { class: "field" }, h("span", {}, "帧间空隙 px"), padding), h("label", { class: "field" }, h("span", {}, "Roblox 最大边长"), rmax)),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "Unity Pixels Per Unit"), ppu), h("label", { class: "field" }, h("span", {}, "Godot 放在哪（res://）"), resDir)),
      result, past),
    h("div", { class: "modal-foot" }, openBtn, h("span", { class: "grow" }), h("button", { class: "btn", onclick: () => m.close() }, "关闭"), goBtn));

  const taken = () => items.find(i => i.name.toLowerCase() === folderOf(nameInp.value).toLowerCase());
  const nextName = () => { const n = folderOf(nameInp.value), stem = n.replace(/_\d+$/, ""), has = s => items.some(i => i.name.toLowerCase() === s.toLowerCase()); let s = n; for (let k = 2; has(s); k++) s = `${stem}_${k}`; return s; };
  function sync() {
    const t = taken();
    overBox.classList.toggle("hidden", !t); nameNote.classList.toggle("hidden", !t);
    if (t) nameNote.textContent = over.checked ? `「${t.name}」（${when(t.at)}）会换成新的。` : `「${t.name}」已经导出过（${when(t.at)}），这次存成「${nextName()}」。`;
    goBtn.disabled = busy || !ready || !on.size || (acts.length > 0 && !picked.size);
    goBtn.replaceChildren(...(busy ? [h("span", { class: "spinner" }), "导出中…"] : [icon("download", 14), "导出"]));
    const all = actBox.querySelector('[data-act="all-actions"]');
    if (all) all.textContent = picked.size === acts.length ? "全不选" : "全选";
  }
  function drawActs(kept = []) {
    if (!acts.length) { actBox.replaceChildren(h("span", {}, "导出内容"), h("div", {}, h("span", { class: "tag blue" }, "单张图"))); return; }
    actBox.replaceChildren(...[
      h("div", { class: "row center nowrap" }, h("span", { class: "grow muted small" }, "要导出的动作"), h("button", { type: "button", class: "btn xs ghost", "data-act": "all-actions", onclick: () => { picked = new Set(picked.size === acts.length ? [] : acts.map(a => a.id)); drawActs(kept); sync(); } })),
      h("div", { class: "target-chips" }, acts.map(a => chip(`${a.name}（${a.frames} 帧）`, picked.has(a.id), v => { v ? picked.add(a.id) : picked.delete(a.id); }, { "data-action": a.id }))),
      kept.length ? h("div", { class: "muted small", "data-note": "kept" }, `${kept.map(k => `「${k.name}」（${k.why}）`).join("")}导出的是现在那段，不是骨骼的。`) : null].filter(Boolean));
  }
  async function drawPast() {
    try { ({ items } = await api("/api/exports")); } catch { items = []; }
    const mine = items.filter(i => i.id === asset.id || (!i.id && i.name.replace(/_\d+$/, "") === folderOf(first))), rest = items.filter(i => !mine.includes(i)), row = i => h("div", { class: "export-row", "data-export": i.name }, h("b", { title: i.name }, i.name), h("span", { class: "muted xs" }, when(i.at)), h("span", { class: "muted xs grow", title: i.actions.join("、") }, `${i.targets.map(t => SHORT[t] || t).join("、")}${i.actions.length ? ` · ${i.actions.length} 个动作` : ""}`), h("button", { type: "button", class: "btn xs", "data-act": "open-past", onclick: () => openFolder(i.relDir) }, icon("folder", 11), "打开文件夹"));
    past.replaceChildren(...(items.length ? [
      h("div", { class: "muted small" }, mine.length ? "以前导出的" : "这个还没有导出过"), ...mine.slice(0, 8).map(row),
      ...(rest.length ? [h("details", {}, h("summary", { class: "small" }, `别的素材的导出（${rest.length}）`), ...rest.slice(0, 30).map(row))] : [])] : []));
    sync();
  }

  async function prepare() {
    actBox.replaceChildren(h("span", {}, "导出内容"), h("div", { class: "row center" }, h("span", { class: "spinner" }), " 正在更新动画…"));
    let kept = [];
    const says = t => actBox.replaceChildren(h("span", {}, "导出内容"), h("div", { class: "row center" }, h("span", { class: "spinner" }), ` ${t}`));
    try { const r = await readyNow(asset.id, { alive: () => m.el.isConnected, waits: on => says(on ? "AI 正在改这个人物，好了会自动继续" : "正在更新动画…") }); if (!r) return; asset = r.asset; kept = r.kept.filter(k => !k.failed); for (const w of r.warnings) toast(w); const bad = r.kept.filter(k => k.failed); if (bad.length) toast(`${bad.map(k => `「${k.name}」`).join("")}没更新上：${bad[0].why}`, "err"); } catch (err) {
      actBox.replaceChildren(h("div", { class: "callout err" }, icon("warn", 14), h("div", {}, `动画没更新上：${err.message}`, " ", h("button", { class: "btn xs", "data-act": "again", onclick: () => prepare() }, "再试一次"))));
      return;
    }
    const by = new Map();
    for (const a of asset.animations || []) { const id = a.actionId || a.id, x = by.get(id) || { id, name: a.action || a.name, frames: a.count, dirs: 0 }; x.dirs++; by.set(id, x); }
    acts = [...by.values()]; picked = new Set(acts.map(a => a.id)); ready = true;
    drawActs(kept.filter(k => by.has(k.action)));
    sync();
  }

  async function go() {
    const targets = Object.keys(TARGETS).filter(id => on.has(id)), name = folderOf(nameInp.value) || first;
    const options = { exportName: nameInp.value.trim() || first, targets, scale: +scale.value || 1, padding: +padding.value || 0, unity: { pixelsPerUnit: +ppu.value || 16 }, godot: { resDir: resDir.value.trim() || "res://pixel_assets" }, roblox: { maxTexture: +rmax.value } };
    localStorage.setItem(LS, JSON.stringify({ ...options, exportName: undefined }));
    busy = true; sync();
    try {
      const r = await api(`/api/assets/${asset.id}/export`, { method: "POST", body: { options: { ...options, ifTaken: over.checked && taken() ? "replace" : "new", ...(acts.length ? { actions: [...picked] } : {}) } } }), s = r.summary, line = (t, cls = "muted small") => h("div", { class: cls }, t);
      relDir = r.relDir;
      result.replaceChildren(
        h("div", {}, h("b", {}, "导出好了"), ` ${r.files.length} 个文件 → `, h("code", {}, r.outDir)),
        ...s.targets.map(t => line(describe(t))), ...(s.warnings || []).map(w => line(`注意：${w}`, "small")),
        ...(s.handAnimations ? [line(`带了挂点：${s.handAnimations} 段动画每帧都有手的位置，武器另外导出一张图挂上去。`)] : []),
        ...(s.effects?.length ? [line(`带了特效：${s.effects.map(n => `「${n}」`).join("")}，怎么放出来写在 README.txt 里。`)] : []),
        ...(s.grip ? [line(`这是武器：握点 ${s.grip.x}, ${s.grip.y}（轴心 / 原点已设在握点上），图上朝向 ${s.aim ?? 0}°（0 = 朝右，-45 = 朝右上），挂上手时会按手的方向自动转。`)] : []),
        line("每个目标的文件夹里有 README.txt，写了怎么用（挂武器的步骤也在里面）。"));
      result.classList.remove("hidden"); openBtn.classList.remove("hidden");
      if (r.replaced) done(`导出好了，旧的「${name}」在回收站里`, async () => { const b = await api("/api/things/restore", { method: "POST", body: { keys: [r.replaced] } }); if (b.failed.length) throw new Error(b.failed[0].error); if (m.el.isConnected) drawPast(); return b.back[0].text; }); else toast(`导出好了：${r.name}`, "ok");
      over.checked = false;
      await drawPast();
      result.scrollIntoView({ block: "nearest" });
    } catch (e) { toast(`导出失败：${e.message}`, "err"); } finally { busy = false; sync(); }
  }
  drawPast(); prepare(); sync();
  return m;
}
