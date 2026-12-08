/**
 * PixelPipeline: this page follows what an AI changes through the MCP server (not part of upstream anormal-vfx-pix): effects that are new, changed, renamed, moved or
 * deleted. Every open tab saves itself under its own name, so a tab that doesn't know the new name would bring the old file back.
 * What he is changing himself is never replaced: such a tab stays, and a note says so. rig-stage.js calls followFiles() when the page has started.
 */
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function followFiles(H) {
  const ask = async () => { const r = await fetch("/api/pp/mcp/undo", { cache: "no-store" }), d = await r.json(); if (!r.ok || !d.ok) throw Object.assign(new Error(), { gone: r.status === 404 }); return d.last; };
  let was;
  try { was = await ask(); } catch (err) { if (err.gone) return; }
  for (;;) {
    await sleep(2000);
    if (document.visibilityState !== "visible") continue;
    let now;
    try { now = await ask(); } catch { continue; }
    if ((now?.n || 0) === (was?.n || 0) && now?.at === was?.at) continue;
    // a smaller number: the last one was taken back
    const back = (now?.n || 0) < (was?.n || 0), e = back ? was : now, moves = (e?.moves || []).map(m => (back ? { from: m.to, to: m.from } : m));
    was = now;
    if (!e) continue;
    for (const m of moves) for (const t of [...H.tabs.tabs]) {
      const to = t.path === m.from ? m.to : t.path.startsWith(`${m.from}/`) ? m.to + t.path.slice(m.from.length) : null;
      if (!to) continue;
      H.fsClient.cancelSave(t.path);
      if (to.startsWith(".")) { if (!t.dirty) H.tabs.closeTab(t.path, true); else { H.toast(`AI 把「${t.store.file.name}」挪进了回收站，你这边还有没存完的改动，先留着`); H.fsClient.saveNow(t.path, t.store.file); } } else {
        const dirty = t.dirty;
        // (the name is inside the file too)
        try { const f = await H.fsClient.readFile(to); if (f.name) t.store.file.name = f.name; } catch { /* as it was */ }
        H.tabs.renamePath(t.path, to);
        if (dirty) H.fsClient.saveNow(to, t.store.file);
      }
    }
    for (const rel of e.changed || []) {
      const path = moves.reduce((p, m) => (p === m.from ? m.to : p), rel), t = H.tabs.getTab(path);
      if (!t || t.dirty || t.saving) continue;
      const active = H.tabs.activePath === path;
      let file = null;
      try { file = await H.fsClient.readFile(path); } catch { /* gone */ }
      if (H.tabs.getTab(path)?.dirty || (file && JSON.stringify(file) === JSON.stringify(t.store.file))) continue;
      const other = H.tabs.activePath;
      H.tabs.closeTab(path, true);
      if (file) { await H.openFile(path); if (!active) H.tabs.switchTab(other); }
    }
    await H.refreshTree();
    H.toast(back ? `撤回了：${e.text}` : `AI 刚${e.text}`);
  }
}
