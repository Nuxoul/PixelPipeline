/**
 * Zero-dependency Context Engineering module for AI VFX Surgical Editing:
 * 1. `indexModuleSections(source)`: Splits any generated ESM VFX plugin into semantic sections
 *    (imports/header, helper functions, export default metadata, draw/sample/apply/decorate sub-phases, audioFx sub-phases).
 * 2. `formatOutline(sections)`: Produces a compact ~30-50 line structural map (~500 tokens) for fast LLM targeting.
 * 3. `extractFocusedContext(source, sections, selectedIds)`: Extracts ONLY targeted sections (+ imports/meta & 4-line buffer),
 *    collapsing unrelated sections (like 270-line `audioFx` during visual edits) into 1-line placeholders.
 * 4. `parseAndApplyPatches(source, llmText)`: Applies `<<<SEARCH ... === ... >>>` incremental patches deterministically
 *    with exact match first and line-trimmed indentation-tolerant fallback.
 */

function countBraceDelta(line) {
  // Strip single-line comments and simple strings before counting braces
  const clean = line
    .replace(/\/\/.*$/, "")
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "");
  let d = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === "{") d++;
    else if (clean[i] === "}") d--;
  }
  return d;
}

function findBlockEnd(lines, startIdx) {
  let depth = 0;
  let seenOpen = false;
  for (let i = startIdx; i < lines.length; i++) {
    const d = countBraceDelta(lines[i]);
    if (lines[i].includes("{")) seenOpen = true;
    depth += d;
    if (seenOpen && depth <= 0) return i;
  }
  return lines.length - 1;
}

const AT_SECTION_RX = /^\s*\/\/\s*@section\s+([a-zA-Z0-9_.:-]+)\s*\|\s*(.+?)\s*$/;

function splitMethodSubsections(lines, methodName, startIdx, endIdx) {
  // Priority 1: Explicit `// @section <id> | <brief description>` anchors
  const atMarkers = [];
  for (let i = startIdx + 1; i < endIdx; i++) {
    const m = lines[i].match(AT_SECTION_RX);
    if (m) {
      atMarkers.push({ lineIdx: i, id: m[1].trim(), desc: m[2].trim().slice(0, 64) });
    }
  }
  if (atMarkers.length >= 1) {
    const subs = [];
    if (atMarkers[0].lineIdx > startIdx + 1) {
      subs.push({
        id: `${methodName}:init`,
        label: `${methodName} 初始化`,
        kind: methodName,
        startLine: startIdx + 1,
        endLine: atMarkers[0].lineIdx,
        preview: lines[startIdx].trim()
      });
    }
    for (let k = 0; k < atMarkers.length; k++) {
      const s = atMarkers[k].lineIdx;
      const e = k + 1 < atMarkers.length ? atMarkers[k + 1].lineIdx - 1 : endIdx;
      const secId = atMarkers[k].id.includes(":") ? atMarkers[k].id : `${methodName}:${atMarkers[k].id}`;
      subs.push({
        id: secId,
        label: atMarkers[k].desc,
        kind: methodName,
        startLine: s + 1,
        endLine: e + 1,
        preview: ""
      });
    }
    return subs;
  }

  // Priority 2: Legacy `// === PHASE ... ===` headings
  const headingRx = /^\s*\/\/\s*(?:={3,}|-{3,}|PHASE\s*\d+|段\s*\d+|Step\s*\d+|PART\s*\d+)\s*(.*?)\s*(?:={3,}|-{3,})?\s*$/i;
  const markers = [];

  for (let i = startIdx + 1; i < endIdx; i++) {
    const m = lines[i].match(headingRx);
    if (m) {
      const rawTitle = (m[1] || lines[i].replace(/^\s*\/\/\s*/, "")).replace(/[=-]{2,}/g, "").trim();
      if (rawTitle.length >= 2) {
        markers.push({ lineIdx: i, title: rawTitle.slice(0, 36) });
      }
    }
  }

  // If method has clear comment phase headings, split by them
  if (markers.length >= 2) {
    const subs = [];
    if (markers[0].lineIdx > startIdx + 1) {
      subs.push({
        id: `${methodName}:init`,
        label: `${methodName} 初始化`,
        kind: methodName,
        startLine: startIdx + 1,
        endLine: markers[0].lineIdx,
        preview: lines[startIdx].trim()
      });
    }
    for (let k = 0; k < markers.length; k++) {
      const s = markers[k].lineIdx;
      const e = k + 1 < markers.length ? markers[k + 1].lineIdx - 1 : endIdx;
      subs.push({
        id: `${methodName}:${markers[k].title}`,
        label: `${methodName} · ${markers[k].title}`,
        kind: methodName,
        startLine: s + 1,
        endLine: e + 1,
        preview: lines[s].trim()
      });
    }
    return subs;
  }

  // Fallback: if method is long (> 90 lines) without headings, split into ~65-line chunks
  const len = endIdx - startIdx + 1;
  if (len > 90) {
    const subs = [];
    let part = 1;
    for (let s = startIdx; s <= endIdx; s += 65) {
      const e = Math.min(endIdx, s + 64);
      subs.push({
        id: `${methodName}:part${part}`,
        label: `${methodName} 第${part}段`,
        kind: methodName,
        startLine: s + 1,
        endLine: e + 1,
        preview: lines[s].trim().slice(0, 72)
      });
      part++;
    }
    return subs;
  }

  return [{
    id: methodName,
    label: `${methodName}()`,
    kind: methodName,
    startLine: startIdx + 1,
    endLine: endIdx + 1,
    preview: lines[startIdx].trim().slice(0, 72)
  }];
}

/**
 * Parse a generated ESM VFX file into non-overlapping semantic sections (1-based inclusive line numbers).
 */
export function indexModuleSections(source) {
  const lines = String(source || "").split(/\r?\n/);
  const sections = [];
  let i = 0;

  // 1. Collect leading imports / top-level constants before first function or export default
  const firstDeclIdx = lines.findIndex(l => /^(?:export\s+default\b|function\s+[a-zA-Z0-9_$]+\s*\()/.test(l));
  const headerEndIdx = (firstDeclIdx > 0 && AT_SECTION_RX.test(lines[firstDeclIdx - 1])) ? firstDeclIdx - 1 : firstDeclIdx;
  if (headerEndIdx > 0) {
    sections.push({
      id: "imports_and_header",
      label: "导入与顶部常量",
      kind: "header",
      startLine: 1,
      endLine: headerEndIdx,
      preview: lines[0]?.trim().slice(0, 80) || ""
    });
    i = firstDeclIdx;
  }

  // 2. Scan top-level functions & `export default { ... }`
  while (i < lines.length) {
    const line = lines[i];

    const fnMatch = line.match(/^function\s+([a-zA-Z0-9_$]+)\s*\(/);
    if (fnMatch) {
      const endIdx = findBlockEnd(lines, i);
      // Check if line immediately above has `// @section <id> | <desc>`
      const prevAt = i > 0 ? lines[i - 1].match(AT_SECTION_RX) : null;
      const secStart = prevAt ? i - 1 : i;
      sections.push({
        id: prevAt ? prevAt[1].trim() : `fn:${fnMatch[1]}`,
        label: prevAt ? prevAt[2].trim().slice(0, 64) : `辅助函数 ${fnMatch[1]}()`,
        kind: "helper",
        startLine: secStart + 1,
        endLine: endIdx + 1,
        preview: prevAt ? "" : line.trim().slice(0, 84)
      });
      i = endIdx + 1;
      continue;
    }

    if (/^export\s+default\s*\{/.test(line)) {
      const exportEnd = findBlockEnd(lines, i);
      // Scan methods inside `export default { ... }`
      const methodStarts = [];
      let depth = 0;
      for (let j = i; j <= exportEnd; j++) {
        const l = lines[j];
        if (depth === 1) {
          const mm = l.match(/^\s{1,4}(draw|sample|apply|decorate|audioFx|timeline)\s*\(/);
          if (mm) {
            const mEnd = findBlockEnd(lines, j);
            methodStarts.push({ name: mm[1], startIdx: j, endIdx: mEnd });
            j = mEnd;
            continue;
          }
        }
        depth += countBraceDelta(l);
      }

      // Metadata block (export default { id, name, description, ... } before first method)
      const firstMethodStart = methodStarts.length ? methodStarts[0].startIdx : exportEnd;
      if (firstMethodStart > i) {
        sections.push({
          id: "meta",
          label: "资产元数据 (id/name/description/durationSec/audio)",
          kind: "meta",
          startLine: i + 1,
          endLine: firstMethodStart,
          preview: lines.slice(i, Math.min(i + 5, firstMethodStart)).map(s => s.trim()).join(" ").slice(0, 90)
        });
      }

      for (const m of methodStarts) {
        const subs = splitMethodSubsections(lines, m.name, m.startIdx, m.endIdx);
        sections.push(...subs);
      }

      i = exportEnd + 1;
      continue;
    }

    i++;
  }

  // Deduplicate section IDs if any collision occurred
  const seen = new Map();
  for (const s of sections) {
    s.lineCount = Math.max(1, s.endLine - s.startLine + 1);
    const n = seen.get(s.id) || 0;
    seen.set(s.id, n + 1);
    if (n > 0) s.id = `${s.id}#${n + 1}`;
  }
  return sections;
}

/**
 * Format compact structural outline (~30-50 lines) for Pass A LLM locator.
 */
export function formatOutline(sections) {
  return sections
    .map(s => `[${s.id}] L${s.startLine}-L${s.endLine} (${s.lineCount}L) | ${s.label}${s.preview ? ` :: ${s.preview}` : ""}`)
    .join("\n");
}

/**
 * Build focused source context containing ONLY selected sections (+ imports & meta),
 * collapsing all unselected sections into 1-line placeholders.
 */
export function extractFocusedContext(source, sections, selectedIds = []) {
  const lines = String(source || "").split(/\r?\n/);
  const wanted = new Set(["imports_and_header", "meta", ...selectedIds]);

  // Expand line ranges with 3-line safety margin around each wanted section
  const keep = new Uint8Array(lines.length);
  for (const s of sections) {
    if (!wanted.has(s.id)) continue;
    const s0 = Math.max(0, s.startLine - 1 - 2);
    const s1 = Math.min(lines.length - 1, s.endLine - 1 + 2);
    for (let k = s0; k <= s1; k++) keep[k] = 1;
  }

  const out = [];
  let skipping = false;
  let skipStart = 0;

  const flushSkip = endIdx => {
    if (!skipping) return;
    const skippedSec = sections
      .filter(s => s.startLine - 1 >= skipStart && s.endLine - 1 <= endIdx)
      .map(s => s.id);
    const tag = skippedSec.length ? ` (${skippedSec.join(", ")})` : "";
    out.push(`// ... [L${skipStart + 1}-L${endIdx + 1} omitted: ${endIdx - skipStart + 1} lines${tag}] ...`);
    skipping = false;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    if (keep[idx]) {
      flushSkip(idx - 1);
      out.push(lines[idx]);
    } else if (!skipping) {
      skipping = true;
      skipStart = idx;
    }
  }
  flushSkip(lines.length - 1);
  return out.join("\n");
}

/**
 * Extract ±radius lines around a 1-based line number for focused error repair.
 */
export function extractLineWindow(source, centerLine, radius = 25) {
  const lines = String(source || "").split(/\r?\n/);
  const c = Math.max(1, Math.min(lines.length, centerLine || 1));
  const a = Math.max(1, c - radius);
  const b = Math.min(lines.length, c + radius);
  return lines.slice(a - 1, b).map((l, idx) => `${a + idx}: ${l}`).join("\n");
}

/**
 * Parse `<<<SEARCH ... === ... >>>` patch blocks from LLM output and apply them to `source`.
 * Supports exact substring match first, then line-trimmed indentation-tolerant match.
 */
export function parseAndApplyPatches(source, llmText) {
  const text = String(llmText || "");
  const rx = /<<<SEARCH\s*\r?\n([\s\S]*?)\r?\n===\s*\r?\n([\s\S]*?)\r?\n>>>/g;
  const patches = [];
  let m;
  while ((m = rx.exec(text)) !== null) {
    patches.push({ search: m[1], replace: m[2] });
  }
  if (!patches.length) {
    return {
      ok: false,
      code: source,
      appliedCount: 0,
      error: "No valid <<<SEARCH ... === ... >>> patch blocks found in model output"
    };
  }

  let current = source;
  const failed = [];

  for (let pIdx = 0; pIdx < patches.length; pIdx++) {
    const { search, replace } = patches[pIdx];
    if (!search.trim()) {
      failed.push(`Patch #${pIdx + 1}: empty SEARCH block`);
      continue;
    }

    // 1. Exact match
    const exactPos = current.indexOf(search);
    if (exactPos !== -1) {
      current = current.slice(0, exactPos) + replace + current.slice(exactPos + search.length);
      continue;
    }

    // 2. Line-trimmed indentation-tolerant match
    const srcLines = current.split(/\r?\n/);
    const patLines = search.split(/\r?\n/).map(l => l.trim());
    let matchStart = -1;
    for (let i = 0; i <= srcLines.length - patLines.length; i++) {
      let ok = true;
      for (let j = 0; j < patLines.length; j++) {
        if (srcLines[i + j].trim() !== patLines[j]) { ok = false; break; }
      }
      if (ok) { matchStart = i; break; }
    }

    if (matchStart !== -1) {
      const repLines = replace.split(/\r?\n/);
      srcLines.splice(matchStart, patLines.length, ...repLines);
      current = srcLines.join("\n");
      continue;
    }

    failed.push(`Patch #${pIdx + 1}: SEARCH text did not match source ("${search.split(/\r?\n/)[0].trim().slice(0, 60)}...")`);
  }

  if (failed.length) {
    return {
      ok: false,
      code: current,
      appliedCount: patches.length - failed.length,
      error: failed.join("; ")
    };
  }

  return { ok: true, code: current, appliedCount: patches.length };
}
