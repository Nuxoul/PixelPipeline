import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  FolderOutput,
  Moon,
  RefreshCw,
  Save,
  Sun,
  Terminal,
  Wifi,
  XCircle
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getHostBridge } from "@ui/bridge/index";
import { changeLanguage, SUPPORTED_LANGUAGES } from "@ui/i18n";
import { useStudioStore } from "@ui/store/studio-store";
import { AiSettings } from "@ui/pp/ai-settings"; // PixelPipeline
import { UPSTREAM } from "@ui/pp/ai-upstream"; // PixelPipeline
import { saveFolder } from "@ui/pp/export-notice"; // PixelPipeline

const OPENAI_PRESETS = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-4" },
  { id: "siliconflow", label: "SiliconFlow", baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen3-Coder-480B-A35B-Instruct" }
];

const ANTHROPIC_PRESETS = [
  { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-20250514" },
  { id: "deepseek_ant", label: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic", model: "deepseek-chat" },
  { id: "bigmodel", label: "BigModel", baseUrl: "https://open.bigmodel.cn/api/anthropic", model: "glm-4.6" },
  { id: "custom_ant", label: "Custom Relay", baseUrl: "", model: "claude-sonnet-4-20250514" }
];

const CLI_CANDIDATES = [
  { id: "claude", name: "Claude Code", cmd: "claude" },
  { id: "codex", name: "Codex CLI", cmd: "codex" },
  { id: "gemini", name: "Gemini CLI", cmd: "gemini" }
];

export const SettingsView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const studioSettings = useStudioStore(s => s.studioSettings);
  const updateStudioSettings = useStudioStore(s => s.updateStudioSettings);
  const aiConfig = useStudioStore(s => s.aiConfig);
  const refreshAiConfig = useStudioStore(s => s.refreshAiConfig);
  const showToast = useStudioStore(s => s.showToast);

  // Export settings draft
  const [exportDir, setExportDir] = useState(studioSettings.exportDir || "");
  const [alsoDownload, setAlsoDownload] = useState(studioSettings.alsoBrowserDownload !== false);

  // AI Channel Config state (Full V1 parity + auto CLI detection)
  const [provider, setProvider] = useState<"cli" | "openai" | "anthropic">("cli");
  const [cliTool, setCliTool] = useState("claude");
  const [cliModel, setCliModel] = useState("sonnet");
  const [codexHttpProvider, setCodexHttpProvider] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("gpt-4o-mini");
  const [anthropicBaseUrl, setAnthropicBaseUrl] = useState("https://api.anthropic.com");
  const [anthropicApiKey, setAnthropicApiKey] = useState("");
  const [anthropicModel, setAnthropicModel] = useState("claude-sonnet-4-20250514");
  const [anthropicVersion, setAnthropicVersion] = useState("2023-06-01");
  const [showOaiKey, setShowOaiKey] = useState(false);
  const [showAntKey, setShowAntKey] = useState(false);

  const [scanningCli, setScanningCli] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [probeResult, setProbeResult] = useState<{ ok: boolean; title: string; detail: string } | null>(null);

  useEffect(() => {
    setExportDir(studioSettings.exportDir || "");
    setAlsoDownload(studioSettings.alsoBrowserDownload !== false);
  }, [studioSettings]);

  // Auto-detect local CLI environment on entering Settings page
  useEffect(() => {
    refreshAiConfig();
  }, []);

  useEffect(() => {
    if (!aiConfig) return;
    setProvider(aiConfig.provider === "openai" || aiConfig.provider === "anthropic" ? aiConfig.provider : "cli");
    setCliTool(aiConfig.cliTool || "claude");
    setCliModel(aiConfig.cliModel || "sonnet");
    setCodexHttpProvider(aiConfig.codexHttpProvider || "");
    setBaseUrl(aiConfig.baseUrl || "https://api.openai.com/v1");
    setApiKey(aiConfig.apiKey || "");
    setModel(aiConfig.model || "gpt-4o-mini");
    setAnthropicBaseUrl(aiConfig.anthropicBaseUrl || "https://api.anthropic.com");
    setAnthropicApiKey(aiConfig.anthropicApiKey || "");
    setAnthropicModel(aiConfig.anthropicModel || "claude-sonnet-4-20250514");
    setAnthropicVersion(aiConfig.anthropicVersion || "2023-06-01");
  }, [aiConfig]);

  const detectedClis: Array<{ id: string; path: string }> = Array.isArray(aiConfig?.detectedClis) ? aiConfig.detectedClis : [];
  const claudeDirect = aiConfig?.claudeDirect || null;

  const buildAiDraft = () => ({
    provider,
    cliTool,
    cliModel,
    codexHttpProvider: codexHttpProvider.trim(),
    baseUrl: baseUrl.trim(),
    apiKey: apiKey.trim(),
    model: model.trim(),
    anthropicBaseUrl: anthropicBaseUrl.trim(),
    anthropicApiKey: anthropicApiKey.trim(),
    anthropicModel: anthropicModel.trim(),
    anthropicVersion: anthropicVersion.trim() || "2023-06-01"
  });

  const handleRescanCli = async () => {
    setScanningCli(true);
    try {
      await refreshAiConfig();
      showToast(t("settings.toastCliRescanned"));
    } finally {
      setScanningCli(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setProbeResult(null);
    try {
      const res = await getHostBridge().testAiConnection(buildAiDraft());
      if (res?.ok) {
        setProbeResult({
          ok: true,
          title: t("settings.probeOkTitle", { ms: res.latencyMs || 0 }),
          detail: t("settings.probeChannel", { channel: res.model || res.provider || provider }) + (res.reply ? t("settings.probeReply", { reply: res.reply }) : "")
        });
      } else {
        console.warn("[settings] probe failed", res?.error);
        setProbeResult({
          ok: false,
          title: t("settings.probeFailTitle"),
          detail: t("settings.probeFailHint")
        });
      }
    } catch (err: any) {
      console.error("[settings] probe error", err);
      setProbeResult({ ok: false, title: t("settings.probeErrorTitle"), detail: t("settings.probeFailHint") });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAi = async () => {
    setSavingAi(true);
    try {
      await getHostBridge().saveAiConfig(buildAiDraft());
      await refreshAiConfig();
      showToast(t("settings.toastAiSaved"));
    } catch (err: any) {
      console.error("[settings] save ai config failed", err);
      showToast(t("settings.toastSaveFailed"));
    } finally {
      setSavingAi(false);
    }
  };

  const handleSaveExportSettings = async () => {
    // PixelPipeline: a folder the server doesn't take isn't taken here either, and he is told why
    if (!(await saveFolder(exportDir.trim(), alsoDownload))) return;
    if (UPSTREAM) await updateStudioSettings({
      exportDir: exportDir.trim(),
      alsoBrowserDownload: alsoDownload
    });
    if (UPSTREAM) showToast(exportDir.trim() ? t("settings.toastExportDirSet", { dir: exportDir.trim() }) : t("settings.toastDefaultDownload"));
  };

  return (
    <div className="v2-page-shell">
      <header className="v2-page-header">
        <div>
          <h1 className="v2-page-title">{t("settings.pageTitle")}</h1>
          <p className="v2-page-sub">{t("settings.pageSub")}</p>
        </div>
      </header>

      <div className="v2-scroll" style={{ padding: "20px 28px 40px" }}>
        <div className="v2-settings-stack">
          {/* ==================== SECTION 1: Theme ==================== */}
          <section className="v2-settings-card">
            <div className="v2-settings-card-head">
              <div>
                <h2>{t("settings.themeTitle")}</h2>
                <p>{t("settings.themeDesc")}</p>
              </div>
            </div>

            <div className="v2-theme-grid">
              <button
                type="button"
                className={`v2-theme-opt ${studioSettings.theme === "dark" ? "active" : ""}`}
                onClick={() => updateStudioSettings({ theme: "dark" })}
              >
                <div className="v2-theme-swatch dark">
                  <span className="dot" style={{ background: "#0d0f14" }} />
                  <span className="dot" style={{ background: "#1c202d" }} />
                  <span className="dot" style={{ background: "#6390ff" }} />
                </div>
                <div style={{ textAlign: "left", flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                    <Moon size={13} />
                    <span>{t("settings.darkMode")}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
                    {t("settings.darkDesc")}
                  </div>
                </div>
                {studioSettings.theme === "dark" && <Check size={15} color="var(--accent-lime)" />}
              </button>

              <button
                type="button"
                className={`v2-theme-opt ${studioSettings.theme === "light" ? "active" : ""}`}
                onClick={() => updateStudioSettings({ theme: "light" })}
              >
                <div className="v2-theme-swatch light">
                  <span className="dot" style={{ background: "#eef0f4" }} />
                  <span className="dot" style={{ background: "#ffffff" }} />
                  <span className="dot" style={{ background: "#2563eb" }} />
                </div>
                <div style={{ textAlign: "left", flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                    <Sun size={13} />
                    <span>{t("settings.lightMode")}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
                    {t("settings.lightDesc")}
                  </div>
                </div>
                {studioSettings.theme === "light" && <Check size={15} color="var(--accent-lime)" />}
              </button>
            </div>
          </section>

          {/* ==================== SECTION 1.5: Interface Language ==================== */}
          <section className="v2-settings-card">
            <div className="v2-settings-card-head">
              <div>
                <h2>{t("settings.languageTitle")}</h2>
                <p>{t("settings.languageDesc")}</p>
              </div>
            </div>
            <div className="v2-theme-grid">
              {SUPPORTED_LANGUAGES.map(lang => {
                const active = (i18n.language || "zh-CN") === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    className={`v2-theme-opt ${active ? "active" : ""}`}
                    onClick={() => changeLanguage(lang.id)}
                  >
                    <div style={{ textAlign: "left", flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                        <span>{lang.label}</span>
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
                        {lang.id === "en-US" ? t("settings.languageEnDesc") : t("settings.languageZhDesc")}
                      </div>
                    </div>
                    {active && <Check size={15} color="var(--accent-lime)" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ==================== SECTION 2: Export Directory ==================== */}
          <section className="v2-settings-card">
            <div className="v2-settings-card-head">
              <div>
                <h2>{t("settings.exportTitle")}</h2>
                <p>{t("settings.exportDesc")}</p>
              </div>
              <FolderOutput size={16} color="var(--accent-lime)" />
            </div>

            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div className="v2-field" style={{ flex: 1 }}>
                <label>{t("settings.exportDirLabel")}</label>
                <input
                  className="v2-input mono"
                  style={{ height: 32 }}
                  value={exportDir}
                  onChange={e => setExportDir(e.target.value)}
                  placeholder={t("settings.exportDirPlaceholder")}
                />
              </div>
              <button className="v2-btn lime" style={{ height: 32 }} onClick={handleSaveExportSettings}>
                <Save size={13} />
                <span>{t("settings.saveExportBtn")}</span>
              </button>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--text-2)", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={alsoDownload}
                onChange={e => setAlsoDownload(e.target.checked)}
              />
              <span>{t("settings.alsoDownloadLabel")}</span>
            </label>
          </section>

          {/* ==================== SECTION 3: AI API & Auto Local CLI Detection ==================== */}
          <AiSettings />{/* PixelPipeline */}
          {UPSTREAM && <section className="v2-settings-card">
            <div className="v2-settings-card-head">
              <div>
                <h2>{t("settings.aiTitle")}</h2>
                <p>{t("settings.aiDesc")}</p>
              </div>
              <Cpu size={16} color="var(--accent-lime)" />
            </div>

            {/* Provider Segmented Tabs */}
            <div className="v2-mode-seg" style={{ alignSelf: "flex-start" }}>
              {[
                { id: "cli", label: t("settings.providerCli") },
                { id: "openai", label: t("settings.providerOpenai") },
                { id: "anthropic", label: t("settings.providerAnthropic") }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  className={`v2-mode-btn ${provider === tab.id ? "active" : ""}`}
                  onClick={() => {
                    setProvider(tab.id as any);
                    setProbeResult(null);
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Pane 1: Local CLI with Auto-Detection */}
            {provider === "cli" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)" }}>
                    {t("settings.cliDetected", { count: detectedClis.length })}
                  </span>
                  <button className="v2-btn sm" disabled={scanningCli} onClick={handleRescanCli}>
                    <RefreshCw size={12} />
                    <span>{scanningCli ? t("settings.scanning") : t("settings.rescanBtn")}</span>
                  </button>
                </div>

                <div className="v2-cli-grid">
                  {CLI_CANDIDATES.map(cand => {
                    const hit = detectedClis.find(c => c.id === cand.id);
                    const selected = cliTool === cand.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        className={`v2-cli-card ${selected ? "active" : ""} ${hit ? "detected" : "missing"}`}
                        onClick={() => {
                          setCliTool(cand.id);
                          setProbeResult(null);
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                          <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                            <Terminal size={13} color={hit ? "var(--accent-lime)" : "var(--text-3)"} />
                            <span>{cand.name}</span>
                          </span>
                          <span className={`v2-cli-status ${hit ? "ok" : ""}`}>
                            {hit ? t("settings.detected") : t("settings.notInstalled")}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: "var(--text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "left" }}>
                          {hit ? hit.path : t("settings.notInPath", { cmd: cand.cmd })}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {cliTool === "claude" && claudeDirect && (claudeDirect.label || claudeDirect.endpoint) && (
                  <div className="v2-settings-info-banner">
                    <CheckCircle2 size={14} color="var(--accent-lime)" style={{ flexShrink: 0 }} />
                    <span>
                      {t("settings.claudeBannerPre")}<strong className="mono">{claudeDirect.label}</strong>
                      {claudeDirect.endpoint ? (
                        <>
                          {t("settings.claudeBannerEndpoint")}<span className="mono">{claudeDirect.endpoint}</span>
                        </>
                      ) : null}
                      {t("settings.claudeBannerPost")}
                    </span>
                  </div>
                )}

                <div className="v2-grid-2">
                  <div className="v2-field">
                    <label>{t("settings.cliModelLabel")}</label>
                    <select className="v2-select" style={{ height: 32 }} value={cliModel} onChange={e => setCliModel(e.target.value)}>
                      <option value="sonnet">{t("settings.cliModelSonnet")}</option>
                      <option value="haiku">{t("settings.cliModelHaiku")}</option>
                      <option value="default">{t("settings.cliModelDefault")}</option>
                    </select>
                  </div>

                  {cliTool === "codex" && (
                    <div className="v2-field">
                      <label>{t("settings.codexProviderLabel")}</label>
                      <input
                        className="v2-input mono"
                        style={{ height: 32 }}
                        value={codexHttpProvider}
                        onChange={e => setCodexHttpProvider(e.target.value)}
                        placeholder={t("settings.codexPlaceholder")}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Pane 2: OpenAI Compatible */}
            {provider === "openai" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>{t("settings.quickPresets")}</span>
                  {OPENAI_PRESETS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className="v2-btn sm"
                      onClick={() => {
                        setBaseUrl(p.baseUrl);
                        setModel(p.model);
                        setProbeResult(null);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="v2-field">
                  <label>Base URL (POST /chat/completions · SSE)</label>
                  <input className="v2-input mono" style={{ height: 32 }} value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
                </div>

                <div className="v2-grid-2">
                  <div className="v2-field">
                    <label>API Key</label>
                    <div style={{ display: "flex", gap: 5 }}>
                      <input
                        type={showOaiKey ? "text" : "password"}
                        className="v2-input mono"
                        style={{ flex: 1, height: 32 }}
                        value={apiKey}
                        onChange={e => setApiKey(e.target.value)}
                        placeholder="sk-..."
                      />
                      <button className="v2-btn icon" style={{ height: 32, width: 32 }} onClick={() => setShowOaiKey(v => !v)}>
                        {showOaiKey ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    </div>
                  </div>
                  <div className="v2-field">
                    <label>Model</label>
                    <input className="v2-input mono" style={{ height: 32 }} value={model} onChange={e => setModel(e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {/* Pane 3: Anthropic Compatible */}
            {provider === "anthropic" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>{t("settings.quickPresets")}</span>
                  {ANTHROPIC_PRESETS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className="v2-btn sm"
                      onClick={() => {
                        if (p.baseUrl) setAnthropicBaseUrl(p.baseUrl);
                        setAnthropicModel(p.model);
                        setProbeResult(null);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="v2-field">
                  <label>Base URL (POST /v1/messages · x-api-key)</label>
                  <input
                    className="v2-input mono"
                    style={{ height: 32 }}
                    value={anthropicBaseUrl}
                    onChange={e => setAnthropicBaseUrl(e.target.value)}
                  />
                </div>

                <div className="v2-grid-2">
                  <div className="v2-field">
                    <label>API Key</label>
                    <div style={{ display: "flex", gap: 5 }}>
                      <input
                        type={showAntKey ? "text" : "password"}
                        className="v2-input mono"
                        style={{ flex: 1, height: 32 }}
                        value={anthropicApiKey}
                        onChange={e => setAnthropicApiKey(e.target.value)}
                        placeholder="sk-ant-..."
                      />
                      <button className="v2-btn icon" style={{ height: 32, width: 32 }} onClick={() => setShowAntKey(v => !v)}>
                        {showAntKey ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1.6fr 0.9fr", gap: 6 }}>
                    <div className="v2-field">
                      <label>Model</label>
                      <input
                        className="v2-input mono"
                        style={{ height: 32 }}
                        value={anthropicModel}
                        onChange={e => setAnthropicModel(e.target.value)}
                      />
                    </div>
                    <div className="v2-field">
                      <label>Version</label>
                      <input
                        className="v2-input mono"
                        style={{ height: 32 }}
                        value={anthropicVersion}
                        onChange={e => setAnthropicVersion(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Connectivity Test Banner */}
            {probeResult && (
              <div className={`v2-probe-banner ${probeResult.ok ? "ok" : "err"}`}>
                {probeResult.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                <div>
                  <div style={{ fontWeight: 600 }}>{probeResult.title}</div>
                  <div style={{ fontSize: 11, opacity: 0.88 }}>{probeResult.detail}</div>
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 4 }}>
              <button className="v2-btn" disabled={testing} onClick={handleTestConnection}>
                <Wifi size={13} />
                <span>{testing ? t("settings.testing") : t("settings.testBtn")}</span>
              </button>
              <button className="v2-btn lime" disabled={savingAi} onClick={handleSaveAi}>
                <Save size={13} />
                <span>{savingAi ? t("common.saving") : t("settings.saveAiBtn")}</span>
              </button>
            </div>
          </section>}
        </div>
      </div>
    </div>
  );
};
