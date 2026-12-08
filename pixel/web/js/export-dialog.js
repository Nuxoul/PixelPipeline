/** Export an asset from the library to engines.  openExportDialog(asset) */
import { h, api, modal, toast, esc } from "./util.js";
import { icon } from "./icons.js";

const LS = "pp.spriteExport.v1";
function describe(t) {
  if (t.target === "generic") return `通用：图集 ${t.sheet[0]}×${t.sheet[1]}，${t.frames} 帧`;
  if (t.target === "unity") return `Unity：${t.sprites} 个 Sprite，${t.clips} 段动画，Pixels Per Unit ${t.ppu}`;
  if (t.target === "godot") return `Godot：放到 ${t.resDir}`;
  if (t.target === "roblox") return t.still ? `Roblox：单张图${t.enlarged > 1 ? `，另有放大 ${t.enlarged} 倍的给 3D 用` : ""}` : `Roblox：${t.sheets} 张动画图${(t.warnings || []).length ? "（" + t.warnings.join("；") + "）" : ""}`;
  return t.target;
}

const asciiName = s => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

export function openExportDialog(asset) {
  const saved = JSON.parse(localStorage.getItem(LS) || "{}");
  const opts = {
    targets: saved.targets || ["generic", "roblox", "unity", "godot"],
    scale: saved.scale ?? 4, padding: saved.padding ?? 1,
    unity: { pixelsPerUnit: saved.unity?.pixelsPerUnit ?? 16 },
    godot: { resDir: saved.godot?.resDir || "res://pixel_assets" },
    roblox: { maxTexture: saved.roblox?.maxTexture ?? 1024 }
  };
  const m = modal(`导出：${asset.name}`);
  const t = new Set(opts.targets);
  const nameInp = h("input", { class: "inp", value: asciiName(asset.name) || asset.name, placeholder: "英文名，Unity / Godot 里用它" });
  const cb = (id, label) => h("label", { class: "target-chip" }, h("input", { type: "checkbox", name: id, checked: t.has(id) }), h("span", {}, label));
  const num = (val, min, max) => h("input", { class: "inp", type: "number", min, max, value: val });
  const scale = num(opts.scale, 1, 32), padding = num(opts.padding, 0, 16), ppu = num(opts.unity.pixelsPerUnit, 1, 1024);
  const resDir = h("input", { class: "inp", value: opts.godot.resDir });
  const rmax = h("select", { class: "inp" }, ...[1024, 512, 256].map(v => h("option", { value: v, selected: v === +opts.roblox.maxTexture }, String(v))));
  const result = h("div", { class: "export-result hidden" });
  const openBtn = h("button", { class: "btn hidden" }, icon("folder", 14), "打开文件夹");
  const goBtn = h("button", { class: "btn primary" }, icon("download", 14), "导出");
  const anims = asset.animations?.length ? `${asset.animations.length} 段动画` : "单张图";

  m.body.append(
    h("div", { class: "stack" },
      h("div", { class: "row center" },
        h("span", { class: "muted small" }, "导出内容"),
        h("span", { class: `tag ${asset.animations?.length ? "accent" : "blue"}` }, anims)),
      h("label", { class: "field" }, h("span", {}, "导出名（英文，引擎里用作文件名）"), nameInp),
      h("div", { class: "field" },
        h("span", {}, "导出目标"),
        h("div", { class: "target-chips" }, cb("generic", "通用 PNG+JSON"), cb("roblox", "Roblox"), cb("unity", "Unity"), cb("godot", "Godot 4"))),
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "通用：另存放大倍数"), scale),
        h("label", { class: "field" }, h("span", {}, "帧间空隙 px"), padding),
        h("label", { class: "field" }, h("span", {}, "Roblox 最大边长"), rmax)),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "Unity Pixels Per Unit"), ppu),
        h("label", { class: "field" }, h("span", {}, "Godot 放在哪（res://）"), resDir)),
      result),
    h("div", { class: "modal-foot" },
      openBtn,
      h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: () => m.close() }, "关闭"),
      goBtn));

  let relDir = "";
  openBtn.addEventListener("click", () => api("/api/open-folder", { method: "POST", body: { relDir } }).catch(e => toast(e.message, "err")));
  goBtn.addEventListener("click", async () => {
    const targets = ["generic", "roblox", "unity", "godot"].filter(id => m.body.querySelector(`[name=${id}]`).checked);
    if (!targets.length) return toast("至少选一个目标", "err");
    const options = {
      exportName: nameInp.value.trim(), targets,
      scale: +scale.value || 1, padding: +padding.value || 0,
      unity: { pixelsPerUnit: +ppu.value || 16 },
      godot: { resDir: resDir.value.trim() || "res://pixel_assets" },
      roblox: { maxTexture: +rmax.value }
    };
    localStorage.setItem(LS, JSON.stringify({ ...options, exportName: undefined }));
    goBtn.disabled = true; goBtn.textContent = "导出中…";
    try {
      const r = await api(`/api/assets/${asset.id}/export`, { method: "POST", body: { options } });
      relDir = r.relDir;
      result.innerHTML = `<div><b>已导出</b> ${r.files.length} 个文件 → <code>${esc(r.outDir)}</code></div>` +
        r.summary.targets.map(t => `<div class="muted small">${esc(describe(t))}</div>`).join("") +
        (r.summary.warnings || []).map(w => `<div class="small">注意：${esc(w)}</div>`).join("") +
        (r.summary.handAnimations ? `<div class="muted small">带了挂点：${r.summary.handAnimations} 段动画每帧都有手的位置，武器另外导出一张图挂上去。</div>` : "") +
        (r.summary.effects?.length ? `<div class="muted small">带了特效：${r.summary.effects.map(n => `「${esc(n)}」`).join("")}，怎么放出来写在 README.txt 里。</div>` : "") +
        (r.summary.grip ? `<div class="muted small">这是武器：握点 ${esc(r.summary.grip.x)}, ${esc(r.summary.grip.y)}（轴心 / 原点已设在握点上），图上朝向 ${esc(r.summary.aim ?? 0)}°（0 = 朝右，-45 = 朝右上），挂上手时会按手的方向自动转。</div>` : "") +
        `<div class="muted small">每个目标的文件夹里有 README.txt，写了怎么用（挂武器的步骤也在里面）。</div>`;
      result.classList.remove("hidden");
      openBtn.classList.remove("hidden");
      toast("导出好了", "ok");
    } catch (e) {
      toast(`导出失败：${e.message}`, "err");
    } finally {
      goBtn.disabled = false;
      goBtn.innerHTML = "";
      goBtn.append(icon("download", 14), "导出");
    }
  });
  return m;
}
