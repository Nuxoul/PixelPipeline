/** 合批：选中的多个素材拼进一张（或几张）大图，出各引擎的切图数据。 openAtlasDialog(assets) */
import { h, api, modal, toast, esc } from "./util.js";
import { icon } from "./icons.js";

const LS = "pp.atlas.v1";

export function openAtlasDialog(assets) {
  const saved = JSON.parse(localStorage.getItem(LS) || "{}");
  const m = modal(`合批：${assets.length} 个素材`, { wide: true });
  const name = h("input", { class: "inp", value: saved.name || "atlas", placeholder: "英文名，文件名和引擎里用它" });
  const padding = h("input", { class: "inp", type: "number", min: 0, max: 16, value: saved.padding ?? 1 });
  const sizes = [512, 1024, 2048, 4096];
  const maxSize = h("select", { class: "inp" }, ...sizes.map(v => h("option", { value: v, selected: v === (sizes.includes(saved.maxSize) ? saved.maxSize : 1024) }, `${v}`)));
  const pow2 = h("input", { type: "checkbox", checked: saved.pow2 !== false });
  const frames = h("select", { class: "inp" }, h("option", { value: "all" }, "动画素材：放全部帧"), h("option", { value: "first" }, "动画素材：只放第一帧"));
  frames.value = saved.frames || "all";
  const ppu = h("input", { class: "inp", type: "number", min: 1, max: 1024, value: saved.unity?.pixelsPerUnit ?? 16 });
  const resDir = h("input", { class: "inp", value: saved.godot?.resDir || "res://pixel_assets" });
  const t = new Set(saved.targets || ["generic", "roblox", "unity", "godot"]);
  const cb = (id, label) => h("label", { class: "target-chip" }, h("input", { type: "checkbox", name: id, checked: t.has(id) }), h("span", {}, label));
  const countText = () => {
    const first = frames.value === "first";
    const n = assets.reduce((s, a) => s + (a.animations?.length ? (first ? a.animations.length : a.animations.reduce((k, an) => k + an.count, 0)) : 1), 0);
    return `一共 ${n} 张小图${first ? "（动画素材每段只放第一帧）" : "（动画素材按帧算）"}`;
  };
  const countEl = h("span", { class: "muted small" }, countText());
  frames.addEventListener("change", () => { countEl.textContent = countText(); });
  const result = h("div", { class: "atlas-result hidden" });
  const openBtn = h("button", { class: "btn hidden" }, icon("folder", 14), "打开文件夹");
  const goBtn = h("button", { class: "btn primary" }, icon("layers", 14), "开始合批");
  let relDir = "";

  m.body.append(
    h("div", { class: "atlas-dialog" },
      h("div", { class: "stack" },
        h("div", { class: "row center" },
          h("span", { class: "tag blue" }, `${assets.length} 个素材`),
          countEl),
        h("label", { class: "field" }, h("span", {}, "合批名字"), name),
        h("div", { class: "field" },
          h("span", {}, "导出目标"),
          h("div", { class: "target-chips" }, cb("generic", "通用 PNG+JSON"), cb("roblox", "Roblox"), cb("unity", "Unity"), cb("godot", "Godot 4"))),
        h("div", { class: "grid3" },
          h("label", { class: "field" }, h("span", {}, "小图空隙 px"), padding),
          h("label", { class: "field" }, h("span", {}, "大图最大边长"), maxSize),
          h("label", { class: "check", style: { alignSelf: "end", height: "34px" } }, pow2, "2 的次方边长")),
        h("label", { class: "field" }, h("span", {}, "动画帧处理"), frames),
        h("div", { class: "grid2" },
          h("label", { class: "field" }, h("span", {}, "Unity Pixels Per Unit"), ppu),
          h("label", { class: "field" }, h("span", {}, "Godot 放在哪（res://）"), resDir)),
        h("div", { class: "callout" },
          icon("info", 14),
          h("span", {}, "Roblox 的大图不会超过 1024（超过会被 Roblox 缩小），放不下就自动分成几张。"))),
      h("div", { class: "atlas-side stack" },
        h("div", { class: "field" },
          h("span", {}, `已选素材（${assets.length}）`),
          h("div", { class: "atlas-picked" }, ...assets.map(a => {
            const v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
            return h("div", { class: "ref-thumb", title: a.name }, h("img", { src: `/data/library/${a.id}/${v.file}`, class: "px" }));
          }))),
        result)),
    h("div", { class: "modal-foot" },
      openBtn,
      h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: () => m.close() }, "关闭"),
      goBtn));

  openBtn.addEventListener("click", () => api("/api/open-folder", { method: "POST", body: { relDir } }).catch(e => toast(e.message, "err")));
  // how far it is: one line, a bar, and 停下. Closing the window doesn't stop it: it says when it is done
  const line = h("span", { class: "grow" }), bar = h("progress", { class: "atlas-bar", max: 1, value: 0 }), stopBtn = h("button", { class: "btn sm", "data-act": "atlas-stop" }, "停下");
  const doing = h("div", { class: "atlas-doing callout hidden", "data-state": "idle" }, h("span", { class: "spinner" }), h("div", { class: "stack-sm grow" }, h("div", { class: "row center" }, line, stopBtn), bar));
  result.before(doing);
  let job = null, open = true;
  m.onClose = () => { open = false; };
  stopBtn.addEventListener("click", async () => { if (!job) return; stopBtn.disabled = true; try { await api(`/api/atlas/job/${job}/stop`, { method: "POST", body: {} }); } catch (e) { toast(e.message, "err"); } });

  goBtn.addEventListener("click", async () => {
    const targets = ["generic", "roblox", "unity", "godot"].filter(id => m.body.querySelector(`[name=${id}]`).checked);
    if (!targets.length) return toast("至少选一个目标", "err");
    const options = {
      name: name.value.trim() || "atlas", targets, padding: +padding.value || 0, maxSize: +maxSize.value, pow2: pow2.checked, frames: frames.value,
      unity: { pixelsPerUnit: +ppu.value || 16 }, godot: { resDir: resDir.value.trim() || "res://pixel_assets" }
    };
    localStorage.setItem(LS, JSON.stringify(options));
    goBtn.disabled = true; goBtn.textContent = "合批中…";
    result.classList.add("hidden"); openBtn.classList.add("hidden");
    doing.classList.remove("hidden"); doing.dataset.state = "running"; stopBtn.disabled = false; line.textContent = "开始合批…"; bar.removeAttribute("value");
    try {
      let j = (await api("/api/atlas", { method: "POST", body: { assetIds: assets.map(a => a.id), options, start: true } })).job;
      job = j.id;
      // (asked every second, also when he has gone to another page meanwhile)
      for (let miss = 0; j.state === "waiting" || j.state === "running";) {
        line.textContent = `${j.text}（${Math.round(j.sec)} 秒）`;
        if (j.n) bar.value = Math.min(1, j.i / j.n); else bar.removeAttribute("value");
        await new Promise(r => setTimeout(r, 800));
        try { j = (await (await fetch(`/api/atlas/job/${job}`)).json()).job || { state: "failed", error: "这个合批已经不在了（工作台重启过）。再点一次「开始合批」" }; miss = 0; } catch { if (++miss > 20) throw new Error("连不上工作台了。看看它是不是关了，再点一次「开始合批」"); }
      }
      if (j.state === "stopped") { doing.classList.add("hidden"); toast("合批停下了，上次合批的文件没动", "ok"); return; }
      if (j.state !== "done") throw new Error(j.error || "合批没做完");
      const r = j.result, s = r.summary;
      relDir = r.relDir;
      doing.classList.add("hidden");
      result.innerHTML = `<div><b>合批完成</b>：${s.sprites} 张小图${s.animations ? `、${s.animations} 段动画` : ""} → ${s.pages.length} 张大图（${s.pages.slice(0, 6).map(p => `${p.w}×${p.h}`).join("、")}${s.pages.length > 6 ? " …" : ""}），占满 ${s.fill}%，用了 ${Math.round(j.sec)} 秒</div>` +
        `<div class="muted small">${r.files.length} 个文件，在 <code>${esc(r.outDir)}</code></div>` +
        (s.effects?.length ? `<div class="muted small">带了特效：${s.effects.map(n => `「${esc(n)}」`).join("")}</div>` : "") +
        (s.warnings || []).map(w => `<div class="small">注意：${esc(w)}</div>`).join("");
      // the first pages, enlarged by a whole number so the pixels stay sharp (all of them are in the folder)
      const all = r.previews?.length ? r.previews : r.preview ? [r.preview] : [], pics = all.slice(0, 6);
      const t = Date.now();
      pics.forEach((src, k) => {
        const img = h("img", { class: "px atlas-preview", src: `${src}?t=${t}` });
        img.addEventListener("load", () => {
          const box = img.parentElement;
          const z = Math.max(1, Math.floor(Math.min(((box?.clientWidth || 400) - 24) / img.naturalWidth, 360 / img.naturalHeight)));
          img.style.width = `${img.naturalWidth * z}px`;
          img.title = `${img.naturalWidth}×${img.naturalHeight}${z > 1 ? `，放大 ${z} 倍显示` : ""}`;
        });
        if (all.length > 1) result.append(h("div", { class: "muted small" }, `第 ${k + 1} 张`));
        result.append(h("div", { class: "checker pic-box atlas-page" }, img));
      });
      if (all.length > pics.length) result.append(h("div", { class: "muted small" }, `还有 ${all.length - pics.length} 张，在文件夹里`));
      result.classList.remove("hidden");
      openBtn.classList.remove("hidden");
      if (open) toast("合批好了", "ok");
      else toast(`合批好了：${s.pages.length} 张大图，在 ${r.outDir}`, "ok", { label: "打开文件夹", act: "atlas-open", run: () => api("/api/open-folder", { method: "POST", body: { relDir } }) });
    } catch (e) {
      doing.classList.add("hidden");
      toast(`合批没做成：${e.message}`, "err");
      if (!open) return;
      result.innerHTML = "";
      result.append(h("div", { class: "callout err", "data-note": "atlas-failed" }, icon("warn", 14), h("span", {}, `合批没做成：${e.message}`)));
      result.classList.remove("hidden");
    } finally {
      job = null;
      goBtn.disabled = false;
      goBtn.innerHTML = "";
      goBtn.append(icon("layers", 14), "开始合批");
    }
  });
}
