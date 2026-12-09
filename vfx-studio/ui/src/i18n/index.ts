import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

export const LANGUAGE_STORAGE_KEY = "vfx-studio-language";

export type SupportedLanguage = "en-US" | "zh-CN";

export const SUPPORTED_LANGUAGES: Array<{ id: SupportedLanguage; label: string }> = [
  { id: "en-US", label: "English" },
  { id: "zh-CN", label: "中文" }
];

function resolveInitialLanguage(): SupportedLanguage {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === "en-US" || saved === "zh-CN") return saved;
  } catch {
    // localStorage unavailable (e.g. privacy mode) — fall through to default.
  }
  return "en-US";
}

void i18n.use(initReactI18next).init({
  resources: {
    "en-US": { translation: enUS },
    "zh-CN": { translation: zhCN }
  },
  lng: resolveInitialLanguage(),
  fallbackLng: "en-US",
  interpolation: {
    escapeValue: false
  },
  missingKeyHandler: (lngs, ns, key) => {
    console.warn(`[i18n] Missing key "${key}" for ${lngs.join(", ")}`);
  }
});

export function changeLanguage(lang: SupportedLanguage): void {
  void i18n.changeLanguage(lang);
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // ignore persistence failures
  }
}

export function getCurrentLanguage(): SupportedLanguage {
  return (i18n.language as SupportedLanguage) || "en-US";
}

export default i18n;
