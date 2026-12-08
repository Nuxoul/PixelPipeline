/**
 * OpenAI-compatible image services: model list + image generation.
 *   format "openai-images": POST {base}/images/generations  (with reference pictures: /images/edits, multipart)
 *   format "openai-chat"  : POST {base}/chat/completions, pictures come back inside the message
 *   format "openai-responses": POST {base}/responses with the image_generation tool (for sites that turned
 *                           /chat/completions off); pictures come back as image_generation_call results or inside the message
 */
import { sniffImage, dataUrlToBuffer } from "./png.mjs";

export const AI_FORMATS = [
  { id: "openai-images", name: "OpenAI Images（/images/generations）" },
  { id: "openai-chat", name: "OpenAI Chat Completions（回复里带图）" },
  { id: "openai-responses", name: "OpenAI Responses（/responses，回复里带图）" }
];

const TIMEOUT_MS = 300000;

function cleanBase(url) {
  return String(url || "").trim().replace(/\/+$/, "")
    .replace(/\/(chat\/completions|responses|images\/generations|images\/edits|models)$/i, "").replace(/\/+$/, "");
}

const hasVersion = b => /\/v\d+[a-z0-9]*$/i.test(b);

/** Try base+path; when the service answers 404 and the address has no /v1, try base+/v1+path. */
async function fetchWithV1Fallback(base, path, init) {
  const first = `${base}${path}`;
  let r = await fetch(first, init());
  if ((r.status === 404 || r.status === 405) && !hasVersion(base)) {
    const second = `${base}/v1${path}`;
    const r2 = await fetch(second, init());
    if (r2.status !== 404) return { res: r2, url: second };
  }
  return { res: r, url: first };
}

function friendly(status, msg, format = "") {
  const m = String(msg || "");
  if (status === 401 || status === 403) return `密钥不对、过期，或没有这个模型的使用资格（HTTP ${status}：${m}）`;
  if (status === 404) return `地址不对，或这个服务没有这个接口（HTTP 404：${m}）。接口地址一般以 /v1 结尾`;
  if (status === 429) return `请求太频繁或额度用完了（HTTP 429：${m}）`;
  if (format !== "openai-responses" && /\/responses\b|responses\s*api/i.test(m)) return `这个站只支持 Responses：把「接口格式」换成 OpenAI Responses（${m}）`;
  if (/not supported on the chat completions|not a chat model/i.test(m)) return `这个模型不能走 Chat Completions，把「接口格式」改成 OpenAI Images 试试（${m}）`;
  if (/images\/generations|not supported.*image|does not support image/i.test(m)) return `这个模型不能走 Images 接口，把「接口格式」改成 OpenAI Chat Completions 试试（${m}）`;
  return `HTTP ${status}：${m}`;
}

async function readError(res) {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text);
    return j?.error?.message || j?.message || j?.error || text.slice(0, 400);
  } catch {
    return text.slice(0, 400);
  }
}

export async function listModels({ baseUrl, apiKey }) {
  const base = cleanBase(baseUrl);
  if (!/^https?:\/\//i.test(base)) throw new Error("接口地址要以 http:// 或 https:// 开头");
  if (!apiKey) throw new Error("先填 API 密钥");
  const { res, url } = await fetchWithV1Fallback(base, "/models", () => ({
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  }));
  if (!res.ok) throw new Error(friendly(res.status, await readError(res)));
  const j = await res.json().catch(() => null);
  const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : Array.isArray(j) ? j : null;
  if (!list) throw new Error("返回里没有模型列表");
  return {
    url,
    models: list.map(m => (typeof m === "string" ? { id: m } : { id: String(m?.id || m?.name || "").replace(/^models\//, ""), owner: m?.owned_by || "" })).filter(m => m.id)
  };
}

async function download(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`下载图片失败（HTTP ${r.status}）`);
  return Buffer.from(await r.arrayBuffer());
}

function toImage(buf) {
  const t = sniffImage(buf);
  if (!t) throw new Error("返回的不是图片");
  return { buf, ...t };
}

// pictures inside a chat reply: message.images[], content parts, markdown / data urls / plain links
async function imagesFromChatMessage(msg) {
  const urls = [];
  for (const im of msg?.images || []) urls.push(im?.image_url?.url || im?.url || im);
  const content = msg?.content;
  const texts = [];
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part?.type === "image_url") urls.push(part.image_url?.url || part.image_url);
      else if (part?.type === "output_image" || part?.type === "image") urls.push(part.image_url || part.url || (part.b64_json ? `data:image/png;base64,${part.b64_json}` : null) || (part.data ? `data:${part.mime_type || "image/png"};base64,${part.data}` : null));
      else if (typeof part?.text === "string") texts.push(part.text);
    }
  } else if (typeof content === "string") texts.push(content);
  for (const t of texts) {
    for (const m of t.matchAll(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g)) urls.push(m[0]);
    for (const m of t.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) urls.push(m[1]);
    if (!urls.length) for (const m of t.matchAll(/https?:\/\/\S+?\.(?:png|jpe?g|webp)(?:\?\S*)?(?=[\s)"']|$)/gi)) urls.push(m[0]);
  }
  const out = [];
  for (const u of urls.filter(Boolean)) {
    const s = String(u);
    if (s.startsWith("data:")) out.push(toImage(dataUrlToBuffer(s)));
    else if (/^https?:/i.test(s)) out.push(toImage(await download(s)));
  }
  return { images: out, text: texts.join("\n").slice(0, 2000) };
}

/**
 * @returns {Promise<{ images: {buf, ext, mime}[], endpoint: string, text?: string }>}
 */
export async function generateImages({ service, model, prompt, n = 1, size = "", refImages = [], extra = {}, signal }) {
  const base = cleanBase(service.baseUrl);
  if (!/^https?:\/\//i.test(base)) throw new Error("服务的接口地址要以 http:// 或 https:// 开头");
  if (!service.apiKey) throw new Error("这个服务还没填 API 密钥");
  if (!model) throw new Error("先选模型");
  const auth = { Authorization: `Bearer ${service.apiKey}` };
  const timeout = () => (signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS));
  const merged = { ...(service.extra || {}), ...(extra || {}) };

  if ((service.format || "openai-images") === "openai-images") {
    // PNG wherever the service can do it: some send WebP when nothing is said. Asked for by us, not by him: when it refuses, for whatever reason, it is asked without
    const ours = !("output_format" in merged);
    if (ours) merged.output_format = "png";
    try {
      return await imagesApi(merged);
    } catch (err) {
      // some services refuse gpt-image's extra fields (background / output_format): try once without them
      const optional = ["background", "output_format"].filter(k => k in merged);
      if (ours && !("background" in merged) && [400, 415, 422].includes(err.status) && !/policy|safety|moderation|billing|quota/i.test(err.message)) { const { output_format: _, ...rest } = merged; return imagesApi(rest); }
      if (optional.length && [400, 422].includes(err.status) && /background|output_format|unknown|unrecognized|unsupported|not support|invalid/i.test(err.message)) {
        const rest = { ...merged };
        for (const k of optional) delete rest[k];
        const r = await imagesApi(rest);
        return { ...r, note: `服务不支持 ${optional.join(" / ")}，已去掉重试` };
      }
      throw err;
    }
  }

  async function imagesApi(merged) {
    const refs = refImages.map(dataUrlToBuffer).filter(Boolean);
    let res, url;
    if (!refs.length) {
      const body = { model, prompt, n: Math.max(1, n), ...(size ? { size } : {}), ...merged };
      ({ res, url } = await fetchWithV1Fallback(base, "/images/generations", () => ({
        method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: timeout()
      })));
    } else {
      ({ res, url } = await fetchWithV1Fallback(base, "/images/edits", () => {
        const fd = new FormData();
        fd.append("model", model);
        fd.append("prompt", prompt);
        fd.append("n", String(Math.max(1, n)));
        if (size) fd.append("size", size);
        for (const [k, v] of Object.entries(merged)) fd.append(k, typeof v === "string" ? v : JSON.stringify(v));
        refs.forEach((b, i) => {
          const t = sniffImage(b) || { ext: "png", mime: "image/png" };
          fd.append(refs.length > 1 ? "image[]" : "image", new Blob([b], { type: t.mime }), `ref${i}.${t.ext}`);
        });
        return { method: "POST", headers: auth, body: fd, signal: timeout() };
      }));
    }
    if (!res.ok) throw Object.assign(new Error(friendly(res.status, await readError(res))), { status: res.status });
    const j = await res.json();
    const images = [];
    for (const d of j?.data || []) {
      if (d?.b64_json) images.push(toImage(Buffer.from(d.b64_json, "base64")));
      else if (d?.url) images.push(String(d.url).startsWith("data:") ? toImage(dataUrlToBuffer(d.url)) : toImage(await download(d.url)));
    }
    if (!images.length) throw new Error("服务没返回图片");
    return { images, endpoint: url };
  }

  if (service.format === "openai-responses") return perPicture(n, () => responsesOne({ base, auth, model, prompt, size, refImages, merged, timeout }));

  // openai-chat: one request per picture
  const content = [{ type: "text", text: prompt }, ...refImages.map(u => ({ type: "image_url", image_url: { url: u } }))];
  const one = async () => {
    const body = { model, messages: [{ role: "user", content }], stream: false, ...merged };
    const { res, url } = await fetchWithV1Fallback(base, "/chat/completions", () => ({
      method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: timeout()
    }));
    if (!res.ok) throw new Error(friendly(res.status, await readError(res)));
    const j = await res.json();
    const r = await imagesFromChatMessage(j?.choices?.[0]?.message);
    return { ...r, url };
  };
  return perPicture(n, one);
}

// run one(): n times in parallel, keep the pictures that came back
async function perPicture(n, one) {
  const results = await Promise.allSettled(Array.from({ length: Math.max(1, n) }, one));
  const images = [], errors = [];
  let endpoint = "", text = "";
  for (const r of results) {
    if (r.status === "fulfilled") { images.push(...r.value.images); endpoint = r.value.url; text ||= r.value.text; }
    else errors.push(r.reason?.message || String(r.reason));
  }
  if (!images.length) throw new Error(errors[0] || (text ? `模型只回了文字，没有图：${text.slice(0, 300)}` : "服务没返回图片"));
  return { images, endpoint, text, errors };
}

// ─── openai-responses ───
// image options that belong inside the image_generation tool (the rest of "额外参数" goes on the request itself)
const TOOL_KEYS = ["quality", "background", "output_format", "output_compression", "moderation", "input_fidelity", "partial_images"];

async function responsesOne({ base, auth, model, prompt, size, refImages, merged, timeout }) {
  const content = [{ type: "input_text", text: prompt }, ...refImages.map(u => ({ type: "input_image", image_url: u }))];
  const tool = { type: "image_generation", ...(size ? { size } : {}) };
  const top = {};
  for (const [k, v] of Object.entries(merged)) (TOOL_KEYS.includes(k) ? tool : top)[k] = v;
  const opt = { tool: !("tools" in top), stream: false, store: true };
  for (let tries = 0; ; tries++) {
    const body = { model, input: [{ type: "message", role: "user", content }], stream: opt.stream, ...(opt.store ? { store: false } : {}), ...(opt.tool ? { tools: [tool] } : {}), ...top };
    const { res, url } = await fetchWithV1Fallback(base, "/responses", () => ({
      method: "POST", headers: { ...auth, "Content-Type": "application/json", Accept: opt.stream ? "text/event-stream" : "application/json" }, body: JSON.stringify(body), signal: timeout()
    }));
    if (!res.ok) {
      const msg = await readError(res);
      // a few relay quirks: "must stream", no tools, no store field → change that one thing and ask again
      if (res.status === 400 && tries < 3) {
        if (/\bstream/i.test(msg) && !opt.stream) { opt.stream = true; continue; }
        if (/\btools?\b|image_generation/i.test(msg) && opt.tool) { opt.tool = false; continue; }
        if (/\bstore\b/i.test(msg) && opt.store) { opt.store = false; continue; }
      }
      throw new Error(friendly(res.status, msg, "openai-responses"));
    }
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    const text = await res.text();
    const resp = !ct.includes("event-stream") && text.trim().startsWith("{") ? JSON.parse(text) : responseFromSse(text);
    if (resp?.status === "failed" || (resp?.error && !resp?.output)) throw new Error(`模型返回失败：${resp?.error?.message || JSON.stringify(resp.error).slice(0, 300)}`);
    return { ...(await imagesFromResponse(resp)), url };
  }
}

// a Responses SSE stream → the final response object (falls back to the items / text seen along the way)
function responseFromSse(text) {
  let final = null, err = "", deltaText = "";
  const items = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data || data === "[DONE]") continue;
    let ev;
    try { ev = JSON.parse(data); } catch { continue; }
    if (ev?.response && /^response\.(completed|incomplete|done|failed)$/.test(ev.type)) final = ev.response;
    else if (ev?.type === "response.output_item.done" && ev.item) items.push(ev.item);
    else if (ev?.type === "response.output_text.delta") deltaText += ev.delta || "";
    else if (ev?.type === "error") err = ev.message || ev.error?.message || "出错了";
  }
  if (!final && err) throw new Error(`模型返回失败：${err}`);
  const resp = final || {};
  if (!resp.output?.length && items.length) resp.output = items;
  if (!resp.output?.length && deltaText) resp.output = [{ type: "message", content: [{ type: "output_text", text: deltaText }] }];
  return resp;
}

async function imagesFromResponse(resp) {
  const images = [], parts = [];
  for (const item of resp?.output || []) {
    if (item?.type === "image_generation_call" && typeof item.result === "string" && item.result) images.push(toImage(Buffer.from(item.result, "base64")));
    else if (item?.type === "message") parts.push(...(item.content || [])); // output_text (links / data urls) and output_image parts
  }
  const r = await imagesFromChatMessage({ content: parts });
  return { images: [...images, ...r.images], text: r.text };
}
