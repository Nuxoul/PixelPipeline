/**
 * PixelPipeline: "导出到引擎" dialog for VFX Studio (not part of upstream anormal-vfx-pix).
 * Uses window.__vfxStudio (exposed at the end of upstream main.js) to read the open effect.
 */

function getActiveFile() {
  return window.__vfxStudio?.tabs?.activeTab?.store?.file || null;
}

const STORE_KEY = "pp.engineExport.v1";

const DEFAULTS = {
  exportName: "",
  targets: ["generic", "roblox", "unity", "godot"],
  layers: "auto",
  trim: "center",
  scale: 1,
  maxFrames: 0,
  padding: 2,
  trimFrames: true,
  roblox: { layout: "auto", maxTexture: 1024, pixelsPerStud: 6 },
  unity: { pixelsPerUnit: 32 },
  godot: { resDir: "res://pixel_vfx" }
};

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return {
      ...DEFAULTS, ...s,
      roblox: { ...DEFAULTS.roblox, ...(s.roblox || {}) },
      unity: { ...DEFAULTS.unity, ...(s.unity || {}) },
      godot: { ...DEFAULTS.godot, ...(s.godot || {}) }
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

function asciiName(s) {
  return String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

function toast(msg) {
  const t = document.createElement("div");
  t.className = "pp-toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function buildDialog(file, saved) {
  const defName = asciiName(file.name) || file.name || "vfx";
  const t = new Set(saved.targets);
  const opt = (v, cur, label) => `<option value="${v}"${String(cur) === String(v) ? " selected" : ""}>${label}</option>`;
  return el(`
<div class="pp-modal-mask">
  <div class="pp-modal glass" role="dialog" aria-label="导出到引擎">
    <div class="pp-head">
      <b>导出到引擎</b>
      <span class="pp-sub">${esc(file.name || "")}</span>
      <button class="pp-x" type="button" title="关闭">×</button>
    </div>
    <div class="pp-body">
      <label class="pp-row"><span>导出名</span>
        <input name="exportName" value="${esc(saved.exportName || defName)}" placeholder="英文名，Unity / Godot / Roblox 里用它" />
      </label>
      <div class="pp-row"><span>目标</span>
        <div class="pp-checks">
          <label><input type="checkbox" name="t_generic" ${t.has("generic") ? "checked" : ""}/> 通用（PNG + JSON）</label>
          <label><input type="checkbox" name="t_roblox" ${t.has("roblox") ? "checked" : ""}/> Roblox</label>
          <label><input type="checkbox" name="t_unity" ${t.has("unity") ? "checked" : ""}/> Unity</label>
          <label><input type="checkbox" name="t_godot" ${t.has("godot") ? "checked" : ""}/> Godot 4</label>
        </div>
      </div>
      <label class="pp-row"><span>前后层</span>
        <select name="layers">${opt("auto", saved.layers, "自动（Roblox 有后层时分开，其它合并）")}${opt("merged", saved.layers, "合并成一层")}${opt("split", saved.layers, "前层、后层分开")}</select>
      </label>
      <label class="pp-row"><span>四周空白</span>
        <select name="trim">${opt("center", saved.trim, "裁掉（以中心为准，挂点不偏）")}${opt("none", saved.trim, "不裁，保持 128×128")}</select>
      </label>
      <label class="pp-row"><span>首尾空帧</span>
        <select name="trimFrames">${opt("true", saved.trimFrames !== false, "去掉（时间从第一帧有画面算起，音效一起挪）")}${opt("false", saved.trimFrames !== false, "保留")}</select>
      </label>
      <div class="pp-grid">
        <label><span>放大倍数</span><input name="scale" type="number" min="1" max="16" value="${saved.scale}" /></label>
        <label><span>最多帧数（0=全部）</span><input name="maxFrames" type="number" min="0" max="999" value="${saved.maxFrames}" /></label>
        <label><span>帧间空隙 px</span><input name="padding" type="number" min="0" max="64" value="${saved.padding}" /></label>
      </div>
      <div class="pp-note">放大倍数和帧数只管通用 / Unity / Godot；Roblox 会自己按格子挑。</div>
      <fieldset class="pp-set"><legend>Roblox</legend>
        <div class="pp-grid">
          <label><span>格子</span><select name="r_layout">${opt("auto", saved.roblox.layout, "自动")}${opt("2x2", saved.roblox.layout, "2×2（4 格）")}${opt("4x4", saved.roblox.layout, "4×4（16 格）")}${opt("8x8", saved.roblox.layout, "8×8（64 格）")}${opt("custom", saved.roblox.layout, "自定义格子（正好放下所有帧，要新版 Roblox）")}</select></label>
          <label><span>贴图最大边长</span><select name="r_max">${opt(1024, saved.roblox.maxTexture, "1024")}${opt(512, saved.roblox.maxTexture, "512")}${opt(256, saved.roblox.maxTexture, "256")}</select></label>
          <label><span>多少像素 = 1 格</span><input name="r_pps" type="number" min="0.5" max="64" step="0.5" value="${saved.roblox.pixelsPerStud}" /></label>
        </div>
      </fieldset>
      <fieldset class="pp-set"><legend>Unity / Godot</legend>
        <div class="pp-grid">
          <label><span>Unity Pixels Per Unit</span><input name="u_ppu" type="number" min="1" max="1024" value="${saved.unity.pixelsPerUnit}" /></label>
          <label class="pp-wide"><span>Godot 放在哪（res://）</span><input name="g_dir" value="${esc(saved.godot.resDir)}" /></label>
        </div>
      </fieldset>
      <div class="pp-result hidden"></div>
    </div>
    <div class="pp-foot">
      <button class="tbtn sm pp-open hidden" type="button">打开文件夹</button>
      <span class="pp-grow"></span>
      <button class="tbtn sm pp-cancel" type="button">关闭</button>
      <button class="tbtn sm accent pp-go" type="button">导出</button>
    </div>
  </div>
</div>`);
}

function readForm(root) {
  const v = n => root.querySelector(`[name="${n}"]`);
  const targets = ["generic", "roblox", "unity", "godot"].filter(t => v(`t_${t}`).checked);
  return {
    exportName: v("exportName").value.trim(),
    targets,
    layers: v("layers").value,
    trim: v("trim").value,
    scale: Number(v("scale").value) || 1,
    maxFrames: Number(v("maxFrames").value) || 0,
    padding: Number(v("padding").value) || 0,
    trimFrames: v("trimFrames").value !== "false",
    roblox: { layout: v("r_layout").value, maxTexture: Number(v("r_max").value), pixelsPerStud: Number(v("r_pps").value) || 6 },
    unity: { pixelsPerUnit: Number(v("u_ppu").value) || 32 },
    godot: { resDir: v("g_dir").value.trim() || "res://pixel_vfx" }
  };
}

function renderResult(box, data) {
  const lines = [];
  lines.push(`<div><b>已导出</b> ${data.files.length} 个文件 → <code>${esc(data.outDir)}</code></div>`);
  for (const t of data.summary.targets) {
    if (t.target === "roblox") {
      const [tw, th] = t.textureSize || [t.texture, t.texture];
      lines.push(`<div>Roblox：${esc(t.layout)}，${tw}×${th}，每格 ${t.cell}px，放大 ${t.scale} 倍，${t.cells || t.frames} 格 ${t.frames} 帧，约 ${Number(t.sizeStuds).toFixed(1)} 格大（${t.layers.join(" / ")}）</div>`);
      for (const w of t.warnings || []) lines.push(`<div class="pp-warn">· ${esc(w)}</div>`);
    } else if (t.target === "unity") {
      lines.push(`<div>Unity：${t.frames} 帧，${t.fps} 帧/秒，PPU ${t.ppu}</div>`);
    } else if (t.target === "godot") {
      lines.push(`<div>Godot：${t.frames} 帧，${t.fps} 帧/秒，放到 ${esc(t.resDir)}</div>`);
    } else if (t.target === "generic") {
      lines.push(`<div>通用：${t.sheets.map(s => `${esc(s.image)}（${s.size[0]}×${s.size[1]}）`).join("、")}</div>`);
    }
  }
  const s = data.summary;
  const hitT = s.targets.find(t => t.target === "roblox")?.hitTime ?? s.targets[0]?.hitTime ?? -1;
  if (s.trimmedStart || s.trimmedEnd) lines.push(`<div>去掉了开头 ${s.trimmedStart} 帧、结尾 ${s.trimmedEnd} 帧空帧（${s.sourceFrames} → ${s.frames} 帧）</div>`);
  lines.push(`<div>命中时间：${hitT >= 0 ? `${hitT} 秒（顿帧 / 震屏用，已写进配置）` : "没有（循环或没有冲击帧）"}</div>`);
  lines.push(`<div class="pp-note">每个目标的文件夹里都有 README.txt，写了怎么用。</div>`);
  box.innerHTML = lines.join("");
  box.classList.remove("hidden");
}

async function openDialog() {
  const file = getActiveFile();
  if (!file) { toast("先打开一个特效文件"); return; }
  const saved = loadSaved();
  const root = buildDialog(file, saved);
  document.body.appendChild(root);
  const close = () => root.remove();
  root.querySelector(".pp-x").addEventListener("click", close);
  root.querySelector(".pp-cancel").addEventListener("click", close);
  root.addEventListener("mousedown", e => { if (e.target === root) close(); });
  let lastRelDir = "";
  root.querySelector(".pp-open").addEventListener("click", async () => {
    if (!lastRelDir) return;
    await fetch("/api/pp/open-folder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ relDir: lastRelDir }) });
  });
  root.querySelector(".pp-go").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const options = readForm(root);
    if (!options.targets.length) { toast("至少选一个目标"); return; }
    const { exportName, ...rest } = options;
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...rest, exportName: "" }));
    btn.disabled = true;
    btn.textContent = "导出中…";
    try {
      const r = await fetch("/api/pp/export/engine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: getActiveFile(), options })
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || `HTTP ${r.status}`);
      lastRelDir = data.relDir;
      renderResult(root.querySelector(".pp-result"), data);
      root.querySelector(".pp-open").classList.remove("hidden");
      toast(`已导出到 projects/${data.relDir}`);
    } catch (err) {
      toast(`导出失败：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "导出";
    }
  });
}

function boot() {
  const btn = document.getElementById("sp-btn-engine");
  if (btn) btn.addEventListener("click", openDialog);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
