/**
 * PixelPipeline: the AI channel in the settings (SettingsView.tsx shows this in place of upstream's card). As upstream: a program on this computer, OpenAI or Anthropic compatible sites.
 * Ours: 接口类型 (Chat Completions / Responses), 获取模型列表, plain words when it doesn't work, one click to Responses.
 * The saved key never comes to the page: the box is empty, and empty means "as it is" (the server says only that there is one).
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Cpu, Eye, EyeOff, List, Loader2, RefreshCw, Save, Terminal, Wifi, XCircle } from "lucide-react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import { cameForAi, channelOf, openAiSettings } from "./ai-channel";
import { plainWhy, type Why } from "./ai-words";
import { ExportNotes } from "./export-notice";
import "./texts-export";
import "./export.css";

const OPENAI = [["OpenAI", "https://api.openai.com/v1", "gpt-4o-mini"], ["DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"], ["OpenRouter", "https://openrouter.ai/api/v1", "anthropic/claude-sonnet-4"], ["SiliconFlow", "https://api.siliconflow.cn/v1", "Qwen/Qwen3-Coder-480B-A35B-Instruct"]];
const ANTHROPIC = [["Anthropic", "https://api.anthropic.com", "claude-sonnet-4-20250514"], ["DeepSeek", "https://api.deepseek.com/anthropic", "deepseek-chat"], ["BigModel", "https://open.bigmodel.cn/api/anthropic", "glm-4.6"]];
const CLIS = [["claude", "Claude Code"], ["codex", "Codex CLI"], ["gemini", "Gemini CLI"]];

/** models that don't write text: they can be chosen, but he is told */
const KINDS: Array<[string, RegExp]> = [
  ["image", /(gpt-image|dall-?e|imagen|flux|banana|midjourney|\bmj[-_]|stable-?diffusion|sdxl|\bsd3|seedream|seededit|kolors|recraft|ideogram|cogview|wanx|qwen-image|jimeng|playground|[-_/]image|image[-_]?gen)/i],
  ["video", /(sora|veo|kling|hailuo|seedance|vidu|wan2|video)/i], ["voice", /(tts|whisper|audio|speech|voice|transcri|realtime)/i], ["vector", /(embed|bge-|m3e|rerank)/i], ["check", /moderation/i]
];
export const modelKind = (id: string) => KINDS.find(([, re]) => re.test(id))?.[0] || "";
const host = (u: string) => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };

type Form = { provider: "cli" | "openai" | "anthropic"; cliTool: string; cliModel: string; codexHttpProvider: string; baseUrl: string; openaiApi: "chat" | "responses"; apiKey: string; model: string; anthropicBaseUrl: string; anthropicApiKey: string; anthropicModel: string; anthropicVersion: string };
const formOf = (c: any): Form => ({
  provider: ["cli", "openai", "anthropic"].includes(c?.provider) ? c.provider : "openai", cliTool: c?.cliTool || "claude", cliModel: c?.cliModel || "sonnet", codexHttpProvider: c?.codexHttpProvider || "",
  baseUrl: c?.baseUrl || "https://api.openai.com/v1", openaiApi: c?.openaiApi === "responses" ? "responses" : "chat", apiKey: "", model: c?.model || "gpt-4o-mini",
  anthropicBaseUrl: c?.anthropicBaseUrl || "https://api.anthropic.com", anthropicApiKey: "", anthropicModel: c?.anthropicModel || "claude-sonnet-4-20250514", anthropicVersion: c?.anthropicVersion || "2023-06-01"
});
/** what is sent: an empty key isn't in it, so the saved one stays */
function patchOf(f: Form): Record<string, any> {
  const { apiKey, anthropicApiKey, ...rest } = f, out: Record<string, any> = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
  if (apiKey.trim()) out.apiKey = apiKey.trim();
  if (anthropicApiKey.trim()) out.anthropicApiKey = anthropicApiKey.trim();
  return out;
}

export const AiSettings: React.FC = () => {
  const { t: tt } = useTranslation(), t = (k: string, v?: Record<string, unknown>) => String(tt(`ppx.${k}`, v as any));
  const config = useStudioStore(s => s.aiConfig), refresh = useStudioStore(s => s.refreshAiConfig), showToast = useStudioStore(s => s.showToast);
  const [form, setForm] = useState<Form>(() => formOf(config)), [busy, setBusy] = useState<"" | "scan" | "test" | "save" | "models">(""), [showKey, setShowKey] = useState(false);
  const [probe, setProbe] = useState<{ ok: boolean; title: string; text: string; why?: Why } | null>(null), [models, setModels] = useState<Array<{ id: string; owner?: string }> | null>(null), [noModels, setNoModels] = useState(""), [find, setFind] = useState("");
  const card = useRef<HTMLElement | null>(null), said = useRef<HTMLDivElement | null>(null), touched = useRef(false), saved = useMemo(() => formOf(config), [config]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (config && !touched.current) setForm(formOf(config)); }, [config]);
  // (he came for this: from the button at the top, or the skeleton editor sent him: ?pp-ai=1)
  useEffect(() => { if (cameForAi()) card.current?.scrollIntoView({ block: "start" }); }, []);
  useEffect(() => { if (probe) said.current?.scrollIntoView({ block: "nearest" }); }, [probe]);

  const set = (p: Partial<Form>) => { touched.current = true; setForm(f => ({ ...f, ...p })); setProbe(null); };
  const ant = form.provider === "anthropic", url = ant ? form.anthropicBaseUrl : form.baseUrl, key = ant ? form.anthropicApiKey : form.apiKey, model = ant ? form.anthropicModel : form.model, hasKey = ant ? config?.hasAnthropicApiKey : config?.hasApiKey;
  const setUrl = (v: string) => { set(ant ? { anthropicBaseUrl: v } : { baseUrl: v }); setModels(null); setNoModels(""); }, setModel = (v: string) => set(ant ? { anthropicModel: v } : { model: v }), setKey = (v: string) => set(ant ? { anthropicApiKey: v } : { apiKey: v });
  const otherSite = hasKey && !key && host(url) !== host(ant ? saved.anthropicBaseUrl : saved.baseUrl), dirty = JSON.stringify(form) !== JSON.stringify(saved), kind = form.provider === "cli" ? "" : modelKind(model);
  const clis: Array<{ id: string; path: string }> = Array.isArray(config?.detectedClis) ? config.detectedClis : [], direct = config?.claudeDirect, use = channelOf(config);

  const scan = async () => { setBusy("scan"); try { await refresh(); } finally { setBusy(""); } };
  const test = async (more: Partial<Form> = {}) => {
    const f = { ...form, ...more };
    if (Object.keys(more).length) set(more);
    setBusy("test"); setProbe(null);
    try {
      const r: any = await getHostBridge().testAiConnection(patchOf(f));
      if (r?.ok) setProbe({ ok: true, title: t("testOk", { ms: r.latencyMs || 0 }), text: t("testReply", { model: r.model || r.provider, reply: r.reply || "OK" }) });
      else { const why = plainWhy(r?.error); setProbe({ ok: false, title: t("testFailed"), text: why.text, why }); }
    } catch (err: any) { const why = plainWhy(err); setProbe({ ok: false, title: t("testFailed"), text: why.text, why }); } finally { setBusy(""); }
  };
  const save = async () => {
    setBusy("save");
    try {
      const now: any = await getHostBridge().saveAiConfig(patchOf(form));
      touched.current = false;
      useStudioStore.setState({ aiConfig: now });
      setForm(formOf(now));
      showToast(t("saveOk", { what: channelOf(now).what }));
    } catch (err: any) { showToast(t("saveFailed", { why: err.message || err })); } finally { setBusy(""); }
  };
  const getModels = async () => {
    if (models) { setModels(null); return; }
    setBusy("models"); setNoModels("");
    try {
      const r = await fetch("/api/pp/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: form.provider, baseUrl: url.trim(), apiKey: key.trim(), anthropicVersion: form.anthropicVersion }) }), j = await r.json();
      if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setModels([...j.models].sort((a: any, b: any) => Number(Boolean(modelKind(a.id))) - Number(Boolean(modelKind(b.id))) || a.id.localeCompare(b.id)));
      setFind("");
    } catch (err: any) { setNoModels(t("modelsFailed", { why: err.message || err })); } finally { setBusy(""); }
  };
  const q = find.trim().toLowerCase(), shown = (models || []).filter(m => !q || m.id.toLowerCase().includes(q) || (m.owner || "").toLowerCase().includes(q));

  return (
    <section className="v2-settings-card ppx-ai" ref={card} data-pp="ai-settings">
      {createPortal(<ExportNotes />, document.body)}
      <div className="v2-settings-card-head"><div><h2>{t("aiTitle")}</h2><p>{t("aiAbout")}</p></div><Cpu size={16} color="var(--accent-lime)" /></div>
      <div className="ppx-now"><span className={`v2-dot ${use.ready ? "ok" : ""}`} />{use.ready ? t("now", { what: use.what }) : use.what}</div>
      <div className="v2-mode-seg" style={{ alignSelf: "flex-start" }}>
        {(["cli", "openai", "anthropic"] as const).map(p => <button key={p} type="button" data-provider={p} className={`v2-mode-btn ${form.provider === p ? "active" : ""}`} onClick={() => { set({ provider: p }); setModels(null); setNoModels(""); }}>{t(p)}</button>)}
      </div>

      {form.provider === "cli" ? (
        <div className="ppx-form">
          <div className="ppx-line"><span>{clis.length ? t("cliFound", { n: clis.length }) : t("cliNone")}</span><button type="button" className="v2-btn sm" disabled={Boolean(busy)} onClick={scan}><RefreshCw size={12} className={busy === "scan" ? "v2-spin" : ""} /><span>{busy === "scan" ? t("scanning") : t("rescan")}</span></button></div>
          <div className="v2-cli-grid">
            {CLIS.map(([id, name]) => { const hit = clis.find(c => c.id === id); return (
              <button key={id} type="button" data-cli={id} className={`v2-cli-card ${form.cliTool === id ? "active" : ""} ${hit ? "detected" : "missing"}`} title={hit?.path || t("notFound", { cmd: id })} onClick={() => set({ cliTool: id })}>
                <div className="ppx-line"><span className="ppx-cli"><Terminal size={13} />{name}</span><span className={`v2-cli-status ${hit ? "ok" : ""}`}>{hit ? t("there") : t("notThere")}</span></div>
                <div className="mono ppx-path">{hit ? hit.path : t("notFound", { cmd: id })}</div>
              </button>); })}
          </div>
          {form.cliTool === "claude" && direct?.label && <div className="ppx-dim">{t("claudeDirect", { label: direct.label, endpoint: direct.endpoint || "" })}</div>}
          <label className="ppx-row"><span>{t("cliModel")}</span><select className="v2-select" name="cliModel" value={form.cliModel} onChange={e => set({ cliModel: e.target.value })}>{[["sonnet", "sonnet"], ["haiku", "haiku"], ["default", "dflt"]].map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}{!["sonnet", "haiku", "default"].includes(form.cliModel) && <option value={form.cliModel}>{form.cliModel}</option>}</select></label>
          {form.cliTool === "codex" && <><label className="ppx-row"><span>{t("codexProvider")}</span><input className="v2-input mono" name="codexHttpProvider" value={form.codexHttpProvider} placeholder="custom" onChange={e => set({ codexHttpProvider: e.target.value })} /></label><div className="ppx-dim">{t("codexNote")}</div></>}
        </div>
      ) : (
        <div className="ppx-form" onKeyDown={e => e.stopPropagation()}>
          <div className="ppx-line left"><span className="ppx-dim">{t("presets")}</span>{(ant ? ANTHROPIC : OPENAI).map(([name, u, m]) => <button key={name} type="button" className="v2-btn sm" onClick={() => { setUrl(u); setModel(m); }}>{name}</button>)}</div>
          <label className="ppx-row"><span>{t("url")}</span><input className="v2-input mono" name="url" value={url} placeholder={ant ? "https://api.anthropic.com" : "https://api.openai.com/v1"} onChange={e => setUrl(e.target.value)} /></label>
          {!ant && <label className="ppx-row"><span>{t("api")}</span><select className="v2-select" name="openaiApi" value={form.openaiApi} onChange={e => set({ openaiApi: e.target.value as any })}><option value="chat">{t("apiChat")}</option><option value="responses">{t("apiResponses")}</option></select></label>}
          <label className="ppx-row"><span>{t("key")}</span><span className="ppx-with"><input className="v2-input mono" name="key" type={showKey ? "text" : "password"} autoComplete="off" value={key} placeholder={hasKey ? t("keySaved") : ant ? "sk-ant-…" : "sk-…"} onChange={e => setKey(e.target.value)} /><button type="button" className="v2-btn icon" title={t("keyShow")} onClick={() => setShowKey(v => !v)}>{showKey ? <EyeOff size={13} /> : <Eye size={13} />}</button></span></label>
          {otherSite && <div className="ppx-warn" data-other-site><span>{t("keyOther")}</span></div>}
          <div className="ppx-row"><span>{t("model")}</span><span className="ppx-with"><input className="v2-input mono" name="model" aria-label={t("model")} value={model} onChange={e => setModel(e.target.value)} /><button type="button" className={`v2-btn ${models ? "active" : ""}`} data-act="models" disabled={Boolean(busy)} onClick={getModels}>{busy === "models" ? <Loader2 size={13} className="v2-spin" /> : <List size={13} />}<span>{busy === "models" ? t("gettingModels") : t("getModels")}</span></button></span></div>
          {noModels && <div className="ppx-warn" data-no-models><span>{noModels}</span></div>}
          {models && (
            <div className="ppx-models">
              <div className="ppx-line"><input className="v2-input" name="find" autoFocus value={find} placeholder={t("searchModel")} onChange={e => setFind(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && shown[0]) { setModel(shown[0].id); setModels(null); } else if (e.key === "Escape") { e.stopPropagation(); setModels(null); } }} /><span className="ppx-dim mono">{shown.length} / {models.length}</span></div>
              <div className="ppx-model-list v2-scroll">
                {shown.map(m => { const k = modelKind(m.id); return <button key={m.id} type="button" data-model={m.id} className={m.id === model ? "on" : ""} onClick={() => { setModel(m.id); setModels(null); }}><span className="mono">{m.id}</span>{k && <i>{t(`kinds.${k}`)}</i>}{m.owner && <small>{m.owner}</small>}</button>; })}
                {!shown.length && <div className="ppx-dim">{t("noModel")}</div>}
              </div>
            </div>
          )}
          {kind && <div className="ppx-warn" data-wrong-kind><span>{t("wrongKind", { id: model, kind: t(`kinds.${kind}`) })}</span></div>}
          {ant && <label className="ppx-row"><span>{t("version")}</span><input className="v2-input mono" name="version" value={form.anthropicVersion} onChange={e => set({ anthropicVersion: e.target.value })} /></label>}
        </div>
      )}

      {probe && (
        <div className={`v2-probe-banner ${probe.ok ? "ok" : "err"}`} role="status" ref={said} data-probe={probe.ok ? "ok" : "bad"}>
          {probe.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
          <div className="ppx-probe"><b>{probe.title}</b><span>{probe.text}</span>
            {probe.why?.todo === "responses" && form.provider === "openai" && form.openaiApi === "chat" && <button type="button" className="v2-btn sm" data-act="use-responses" onClick={() => test({ openaiApi: "responses" })}>{t("useResponses")}</button>}
            {probe.why?.raw && probe.why.raw !== probe.text && <details><summary>{t("raw")}</summary><span className="mono">{probe.why.raw.slice(0, 600)}</span></details>}
          </div>
        </div>
      )}
      <div className="ppx-line">
        <span className="ppx-with-text"><button type="button" className="v2-btn" data-act="test" disabled={Boolean(busy)} onClick={() => test()}>{busy === "test" ? <Loader2 size={13} className="v2-spin" /> : <Wifi size={13} />}<span>{busy === "test" ? t("testing") : t("test")}</span></button><span className="ppx-dim">{t("testNote")}</span></span>
        <span className="ppx-with-text">{dirty && <span className="ppx-dim">{t("unsaved")}</span>}<button type="button" className="v2-btn lime" data-act="save-ai" disabled={Boolean(busy)} onClick={save}><Save size={13} /><span>{busy === "save" ? t("saving") : t("save")}</span></button></span>
      </div>
    </section>
  );
};

/** the button at the top: which AI, and whether it can be used */
export const AiChip: React.FC = () => {
  const { t } = useTranslation(), config = useStudioStore(s => s.aiConfig), go = useStudioStore(s => s.setActiveSection), c = channelOf(config);
  // (the skeleton editor's 去配 AI)
  useEffect(() => { if (new URLSearchParams(location.search).has("pp-ai")) openAiSettings(go); }, [go]);
  return <button type="button" className="v2-btn" data-act="ai-chip" title={String(t("ppx.chipHint", { what: c.what }))} onClick={() => openAiSettings(go)}><span className={`v2-dot ${c.ready ? "ok" : ""}`} /><Cpu size={13} /><span>{c.text}</span></button>;
};
