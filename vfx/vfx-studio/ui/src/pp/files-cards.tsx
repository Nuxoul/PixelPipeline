/** PixelPipeline: what can be done with a reference card, on the card: into the open effect with one click, a new effect from it, a word for the AI. His own ones have name, copy and bin like everything else */
import React, { useState } from "react";
import { AtSign, Copy, Download, FilePlus2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { create } from "zustand";
import { useTranslation } from "react-i18next";
import { menu, type Item } from "@ui/pp/files-ask";
import { L, newEffect, useCard } from "@ui/pp/files-acts";
import { NameBox } from "@ui/pp/files-Dock";
import { say } from "@ui/pp/texts-files";

const useNaming = create<{ id: string | null }>(() => ({ id: null }));
const code = (c: any) => (c.srcFileNames || Object.keys(c.srcFiles || {})).length > 0;

export const CardName: React.FC<{ card: any }> = ({ card: c }) => {
  const naming = useNaming(s => s.id === c.id);
  return naming ? <NameBox name={c.name} end={v => { useNaming.setState({ id: null }); if (v !== null) void L.card.rename(c, v); }} /> : <span className="v2-gallery-card-name" title={c.name} onDoubleClick={e => { if (!c.builtin) { e.stopPropagation(); useNaming.setState({ id: c.id }); } }}>{c.name}</span>;
};

export const CardButtons: React.FC<{ card: any; ask: () => void; edit: () => void; save: () => void }> = ({ card: c, ask, edit, save }) => {
  const { t } = useTranslation(), [busy, setBusy] = useState(false), go = async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await f(); } finally { setBusy(false); } }, can = code(c);
  const more: Item[] = [{ text: t("gallery.editHint"), icon: <Pencil size={12} />, run: edit }, ...(c.builtin ? [] : [{ text: say("rename"), icon: <Pencil size={12} />, run: () => useNaming.setState({ id: c.id }) }]), { text: say("copy"), icon: <Copy size={12} />, run: () => L.card.copy(c) }, { text: t("gallery.exportHint"), icon: <Download size={12} />, run: save }, ...(c.builtin ? [] : [null, { text: say("remove"), icon: <Trash2 size={12} />, danger: true, run: () => L.card.remove(c) }])];
  return (
    <>
      <button type="button" className="v2-btn sm lime ppf-grow" data-act="card-use" disabled={busy || !can} title={can ? say("useCardHint") : ""} onClick={() => go(() => useCard(c))}><Plus size={12} /><span>{say(busy ? "cardBusy" : "useCard")}</span></button>
      <button type="button" className="v2-btn icon sm" data-act="card-new" disabled={busy || !can} title={say("newFromCard")} aria-label={say("newFromCard")} onClick={() => go(() => newEffect({ card: c }))}><FilePlus2 size={12} /></button>
      <button type="button" className="v2-btn icon sm" data-act="card-ask" title={say("askAiHint", { name: c.triggers?.[0] || c.id })} aria-label={say("askAi")} onClick={ask}><AtSign size={12} /></button>
      {!c.builtin && <button type="button" className="v2-btn icon sm danger" data-act="card-remove" title={say("remove")} aria-label={say("remove")} onClick={() => L.card.remove(c)}><Trash2 size={12} /></button>}
      <button type="button" className="v2-btn icon sm" data-act="card-more" title={say("more")} aria-label={say("more")} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 2, more); }}><MoreHorizontal size={12} /></button>
    </>
  );
};

/** in the drawer at the right; made: opens the copy */
export const CardTools: React.FC<{ card: any; made: (c: any) => void }> = ({ card: c, made }) => (c.builtin ? null : <button type="button" className="v2-btn sm" data-act="card-copy" onClick={async () => { const n = await L.card.copy(c); if (n) made(n); }}><Copy size={12} /><span>{say("copy")}</span></button>);
