/**
 * PixelPipeline: OpenAI "Responses" interface (POST {base}/responses) for the OpenAI-compatible AI channel
 * (not part of upstream anormal-vfx-pix). Some relays switched /chat/completions off and only take /responses.
 *
 * generator.mjs still builds its usual Chat Completions payload; this file turns that payload into a Responses
 * request, and turns the reply (SSE stream or JSON) back into the Chat Completions shape. So the upstream code for
 * streaming keep-alive, thinking handoff, 400 parameter fixes and "cut off → continue" runs unchanged.
 *
 * Config field: cfg.openaiApi = "chat" (default, old configs) | "responses".
 */

export const normalizeOpenAiApi = v => (v === "responses" ? "responses" : "chat");

export function normalizeResponsesUrl(baseUrl) {
  const clean = String(baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  if (/\/responses$/i.test(clean)) return clean;
  return `${clean.replace(/\/chat\/completions$/i, "")}/responses`;
}

/** Hint added to errors from the Chat Completions path when the site says it only takes /responses. */
export function responsesHint(apiMsg) {
  return /\/responses\b|responses\s*api|接口类型.{0,6}responses/i.test(String(apiMsg || ""))
    ? "（这个站只支持 Responses：在「AI 通道配置」→ OpenAI 兼容 → 接口类型，选 Responses）"
    : "";
}

// @section request | Chat Completions payload → Responses body

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : String(content);
  return content.map(p => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : "")).join("");
}

function toResponsesParts(role, content) {
  const textType = role === "assistant" ? "output_text" : "input_text";
  if (!Array.isArray(content)) return [{ type: textType, text: textOf(content) }];
  const parts = [];
  for (const p of content) {
    if (typeof p === "string") parts.push({ type: textType, text: p });
    else if (p?.type === "text" || p?.type === "input_text" || p?.type === "output_text") parts.push({ type: textType, text: String(p.text ?? "") });
    else if (p?.type === "image_url") {
      const url = typeof p.image_url === "string" ? p.image_url : p.image_url?.url;
      if (url) parts.push({ type: "input_image", image_url: url, ...(p.image_url?.detail ? { detail: p.image_url.detail } : {}) });
    } else if (p?.type === "input_image") parts.push(p);
  }
  return parts.length ? parts : [{ type: textType, text: "" }];
}

/**
 * @param {object} chat  the Chat Completions payload generator.mjs built ({ model, stream, messages, max_tokens, ... })
 * @param {object} rs    per-request switches flipped by adaptResponsesParams() after an HTTP 400
 */
export function chatPayloadToResponses(chat, rs = {}) {
  const sys = [];
  const input = [];
  for (const m of chat.messages || []) {
    if (!m) continue;
    if (m.role === "system" || m.role === "developer") {
      const t = textOf(m.content);
      if (t) sys.push(t);
      continue;
    }
    const role = m.role === "assistant" ? "assistant" : "user";
    input.push({ type: "message", role, content: toResponsesParts(role, m.content) });
  }
  const body = { model: chat.model, stream: Boolean(chat.stream) };
  const instructions = sys.join("\n\n");
  if (instructions && !rs.noInstructions) body.instructions = instructions;
  else if (instructions) input.unshift({ type: "message", role: "developer", content: [{ type: "input_text", text: instructions }] });
  body.input = input;
  const limit = chat.max_output_tokens ?? chat.max_completion_tokens ?? chat.max_tokens;
  if (limit && !rs.noTokens) body.max_output_tokens = rs.tokenCap ? Math.min(limit, rs.tokenCap) : limit;
  if (typeof chat.temperature === "number") body.temperature = chat.temperature;
  if (chat.reasoning_effort && !rs.noReasoning) body.reasoning = { effort: chat.reasoning_effort };
  if (!rs.noStore) body.store = false; // Codex-style relays insist on it; harmless elsewhere
  return body;
}

/** Responses-only fixes after an HTTP 400 (the chat-side fixes for temperature / stream still run too). */
export function adaptResponsesParams(apiMsg, rs) {
  const msg = String(apiMsg || "");
  let adapted = false;
  if (/max_output_tokens/i.test(msg) && !rs.noTokens) {
    const capMatch = msg.match(/(?:<=|maximum(?:\s+allowed)?(?:\s+is)?|at most|must be less than or equal to|range[^0-9]*\d+\s*,\s*|limit[^0-9]*)\s*(\d{3,6})/i);
    const cap = capMatch ? Number(capMatch[1]) : 0;
    if (cap >= 1024 && !rs.tokenCap) rs.tokenCap = cap;
    else rs.noTokens = true;
    adapted = true;
  }
  if (/\breasoning\b/i.test(msg) && !rs.noReasoning) { rs.noReasoning = true; adapted = true; }
  if (/\bstore\b/i.test(msg) && !rs.noStore) { rs.noStore = true; adapted = true; }
  if (/\binstructions?\b/i.test(msg) && !rs.noInstructions) { rs.noInstructions = true; adapted = true; }
  return adapted;
}

// @section reply | Responses reply → Chat Completions shape

const FINISH = { max_output_tokens: "length", content_filter: "content_filter" };

function finishOf(resp) {
  if (!resp) return null;
  if (resp.status === "incomplete") return FINISH[resp.incomplete_details?.reason] || "length";
  if (resp.status === "completed") return "stop";
  return null;
}

function outputText(resp) {
  if (typeof resp?.output_text === "string") return resp.output_text;
  let s = "";
  for (const item of resp?.output || []) {
    if (item?.type !== "message") continue;
    for (const c of item.content || []) if (c?.type === "output_text" && typeof c.text === "string") s += c.text;
  }
  return s;
}

function reasoningText(resp) {
  let s = "";
  for (const item of resp?.output || []) {
    if (item?.type !== "reasoning") continue;
    for (const part of [...(item.summary || []), ...(item.content || [])]) if (typeof part?.text === "string") s += part.text;
  }
  return s;
}

function errorMessage(obj) {
  return obj?.error?.message || obj?.response?.error?.message || (typeof obj?.error === "string" ? obj.error : "") || obj?.message || "";
}

function usageOf(resp) {
  const u = resp?.usage;
  return u ? { prompt_tokens: u.input_tokens ?? 0, completion_tokens: u.output_tokens ?? 0, total_tokens: u.total_tokens ?? 0 } : undefined;
}

/** A whole (non-streaming) Responses object → a Chat Completions object. */
export function responsesJsonToChat(data) {
  if (data?.choices) return data; // relay already answered in chat shape
  if (data?.status === "failed" || (data?.error && !data?.output)) {
    return { error: { message: errorMessage(data) || "模型返回失败（response.failed）" } };
  }
  const content = outputText(data);
  const thinking = reasoningText(data);
  return {
    choices: [{ index: 0, message: { role: "assistant", content, ...(thinking ? { reasoning_content: thinking } : {}) }, finish_reason: finishOf(data) }],
    ...(usageOf(data) ? { usage: usageOf(data) } : {})
  };
}

const chunk = obj => `data: ${JSON.stringify(obj)}\n\n`;
const deltaChunk = delta => chunk({ choices: [{ index: 0, delta }] });

/** Responses SSE text → Chat Completions SSE text (a TransformStream over bytes). */
function makeSseTransform() {
  const dec = new TextDecoder("utf-8");
  const enc = new TextEncoder();
  let buf = "";
  let raw = "";          // kept until the first SSE line, for relays that send plain JSON with an odd content-type
  let sawSse = false;
  let eventName = "";
  let dataLines = [];
  let sentText = false;   // any answer text sent yet
  const deltaItems = new Set(); // output items that streamed deltas (so their *.done must not repeat the text)
  let finished = false;

  const handle = (type, ev, out) => {
    if (ev?.choices) { out.push(chunk(ev)); if (ev.choices[0]?.delta?.content) sentText = true; return; }
    const key = `${ev?.item_id ?? ""}:${ev?.output_index ?? ""}:${ev?.content_index ?? ""}`;
    switch (type) {
      case "response.output_text.delta":
        if (ev.delta) { out.push(deltaChunk({ content: ev.delta })); sentText = true; deltaItems.add(key); }
        return;
      case "response.output_text.done":
        if (!deltaItems.has(key) && ev.text) { out.push(deltaChunk({ content: ev.text })); sentText = true; }
        return;
      case "response.reasoning_summary_text.delta":
      case "response.reasoning_text.delta":
        if (ev.delta) { out.push(deltaChunk({ reasoning_content: ev.delta })); deltaItems.add(`r${key}`); }
        return;
      case "response.completed":
      case "response.incomplete":
      case "response.done": {
        const resp = ev.response || {};
        if (!sentText) {
          const t = outputText(resp);
          if (t) { out.push(deltaChunk({ content: t })); sentText = true; }
        }
        const finish = finishOf(resp) || (type === "response.incomplete" ? "length" : "stop");
        out.push(chunk({ choices: [{ index: 0, delta: {}, finish_reason: finish }], ...(usageOf(resp) ? { usage: usageOf(resp) } : {}) }));
        out.push("data: [DONE]\n\n");
        finished = true;
        return;
      }
      case "response.failed":
      case "error":
        out.push(chunk({ error: { message: errorMessage(ev) || "模型返回失败" } }));
        return;
      default:
        if (!type && errorMessage(ev) && !ev?.output) out.push(chunk({ error: { message: errorMessage(ev) } }));
    }
  };

  const dispatch = out => {
    if (!dataLines.length) { eventName = ""; return; }
    const payload = dataLines.join("\n");
    dataLines = [];
    const name = eventName;
    eventName = "";
    if (payload === "[DONE]") { if (!finished) { out.push("data: [DONE]\n\n"); finished = true; } return; }
    let ev;
    try { ev = JSON.parse(payload); } catch { return; }
    handle(ev?.type || name, ev, out);
  };

  const feed = (text, out) => {
    buf += text;
    if (!sawSse && raw.length < 4194304) raw += text;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") { dispatch(out); continue; }
      if (line.startsWith(":")) { out.push(":\n\n"); continue; } // keep-alive comment: pass it on so bytes keep flowing
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "");
      if (field === "event") { sawSse = true; eventName = value; } else if (field === "data") { sawSse = true; dataLines.push(value); }
    }
  };

  return new TransformStream({
    transform(bytes, controller) {
      const out = [];
      feed(dec.decode(bytes, { stream: true }), out);
      // an empty string still counts as "data arrived" for the reader's idle timer
      controller.enqueue(enc.encode(out.join("") || ""));
    },
    flush(controller) {
      const out = [];
      feed(dec.decode() + "\n", out);
      dispatch(out);
      if (!sawSse && raw.trim().startsWith("{")) {
        // plain JSON with a non-JSON content-type: hand the chat-shaped JSON to the reader's own fallback
        try { out.push(JSON.stringify(responsesJsonToChat(JSON.parse(raw)))); } catch {}
      }
      if (out.length) controller.enqueue(enc.encode(out.join("")));
    }
  });
}

/** Wrap a successful fetch() Response from /responses so it reads like one from /chat/completions. */
export async function responsesToChatShape(res) {
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    return new Response(JSON.stringify(responsesJsonToChat(data)), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (!res.body) return res;
  return new Response(res.body.pipeThrough(makeSseTransform()), { status: 200, headers: { "content-type": "text/event-stream" } });
}
