/** PixelPipeline: the recycle bin (everything that was deleted in this page, pp-lists.mjs) and the window with all shortcuts. What is in KEYS has to be true: a key that changes changes here too */
import React, { useEffect, useState } from "react";
import { create } from "zustand";
import { useTranslation } from "react-i18next";
import { Undo2 } from "lucide-react";
import { emptyBin, readBin, restore, type BinItem } from "@ui/pp/files-acts";
import { oops, Window } from "@ui/pp/files-ask";
import { say } from "@ui/pp/texts-files";

export const useWindows = create<{ bin: boolean; keys: boolean }>(() => ({ bin: false, keys: false }));
export const openKeys = () => useWindows.setState({ keys: true });

const when = (at: number) => { const d = new Date(at), two = (x: number) => String(x).padStart(2, "0"); return `${d.getFullYear() === new Date().getFullYear() ? "" : `${d.getFullYear()}-`}${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };

export const BinWindow: React.FC<{ close: () => void }> = ({ close }) => {
  const [items, setItems] = useState<BinItem[] | null>(null), [type, setType] = useState("all"), read = () => readBin().then(setItems, err => { setItems([]); oops(err); });
  useEffect(() => { void read(); }, []);
  const types = [...new Set((items || []).map(i => i.type))], only = types.includes(type as any) ? type : "all", shown = (items || []).filter(i => only === "all" || i.type === only);
  return (
    <Window name="bin" title={say("binTitle")} about={say("binAbout")} onClose={close} foot={<><button type="button" className="v2-btn ppf-danger" data-act="empty" disabled={!items?.length} onClick={async () => { if (await emptyBin(items!)) await read(); }}>{say("emptyBin")}</button><span className="ppf-grow" /><button type="button" className="v2-btn" onClick={close}>{say("close")}</button></>}>
      {types.length > 1 && <div className="ppf-chips">{["all", ...types].map(x => <button key={x} type="button" className={`v2-btn sm ${only === x ? "active" : ""}`} onClick={() => setType(x)}>{x === "all" ? say("all") : say(`type.${x}`)}</button>)}</div>}
      <div className="ppf-rows">
        {shown.map(it => (
          <div key={it.key} className="ppf-row" data-bin={it.key}>
            <div className="ppf-grow"><b>{it.name}</b><div className="ppf-about">{say(`type.${it.type}`)} · {when(it.at)}{it.was ? ` · ${say("wasIn", { folder: it.was })}` : ""}</div></div>
            <button type="button" className="v2-btn sm" data-act="restore" onClick={async () => { await restore(it); await read(); }}><Undo2 size={12} />{say("restore")}</button>
          </div>
        ))}
        {items && !shown.length && <div className="ppf-empty">{say("binEmpty")}</div>}
      </div>
    </Window>
  );
};

/** [what, …keys] (words in key. are said in his language) */
const KEYS: Array<[string, string[][]]> = [
  ["everywhere", [["save", "Ctrl+S"], ["undo", "Ctrl+Z"], ["redo", "Ctrl+Y", "Ctrl+Shift+Z"], ["play", "key.space"], ["close", "Esc"], ["keys", "?"], ["closeTab", "key.middle"], ["renameTab", "key.dblName"]]],
  ["canvas", [["copyNode", "Ctrl+D"], ["renameNode", "F2"], ["delNode", "Delete"], ["hideNode", "B"], ["all", "Ctrl+A"], ["box", "key.empty"], ["addPick", "Shift+{key.click}"], ["tidy", "Shift+L"], ["focus", "F"], ["fit", "Shift+F"], ["zoom", "key.wheel"], ["pan", "key.rightDrag"], ["composer", "key.rightEmpty"]]],
  ["lists", [["open", "Enter"], ["rename", "F2", "key.dblName"], ["copy", "Ctrl+D"], ["del", "Delete"], ["undoList", "Ctrl+Z"], ["several", "Ctrl+{key.click}", "Shift+{key.click}"], ["all", "Ctrl+A"], ["none", "Esc"], ["up", "↑", "↓"], ["fold", "←", "→"], ["drag", "key.drag"]]],
  ["sketch", [["undo", "Ctrl+Z"], ["redo", "Ctrl+Y"], ["copyCurve", "Ctrl+D"], ["delCurve", "Delete"]]],
  ["words", [["send", "Enter"], ["line", "Shift+Enter"]]]
];
const word = (k: string) => (k.startsWith("key.") ? say(`k.${k}`) : k.replace(/\{(key\.\w+)\}/, (_, w) => say(`k.${w}`)));
export const Windows: React.FC = () => {
  useTranslation();
  const { bin, keys } = useWindows(), shut = () => useWindows.setState({ bin: false, keys: false });
  return <>
    {bin && <BinWindow close={shut} />}
    {keys && <Window name="keys" title={say("keys")} wide={860} onClose={shut}><div className="ppf-keys">{KEYS.map(([g, l]) => <section key={g}><h4>{say(`k.${g}`)}</h4>{l.map(([what, ...k]) => <div key={what}><span>{say(`k.${what}`)}</span><span>{k.map(x => <kbd key={x}>{word(x)}</kbd>)}</span></div>)}</section>)}</div></Window>}
  </>;
};
