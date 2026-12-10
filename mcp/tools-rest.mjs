/**
 * Tools of the MCP server for the library and everything around it: weapons, export, atlas, styles, the files of the VFX workbench, animations drawn by the image service
 * (tools.mjs has the others).
 * The work is done in pixel/lib/mcp-rest.mjs, mcp-cells.mjs and vfx/vfx-studio/pp-files.mjs. Several things share a tool with an "action": every client pays for the list.
 */
import { no, change, q, one, str, WHO, ACT, obj } from "./common.mjs";

const pick = (values, description) => ({ type: "string", enum: values, description }), int = description => ({ type: "integer", ...(description ? { description } : {}) }), words = description => ({ type: "array", items: { type: "string" }, description }), bool = description => ({ type: "boolean", ...(description ? { description } : {}) });
const ANY = str("name or id from library"), UNDO = "To take it back: undo_last.";
const need = (a, ...names) => { for (const n of names) if (a[n] === undefined || a[n] === null || a[n] === "") throw no(`action "${a.action}" needs "${n}"`); };
const line = x => `- ${x.id}: "${x.name}", ${x.kind || "no kind"}${x.size ? `, ${x.size.join("x")}` : ""}${x.tags.length ? `, tags: ${x.tags.join(" ")}` : ""}${x.versions > 1 ? `, version ${x.version} of ${x.versions}` : ""}${x.animations ? `, ${x.animations} animations` : ""}${x.skeleton ? ", skeleton" : ""}`;
const notes = w => (w?.length ? `\nNote:\n${w.map(x => `- ${x}`).join("\n")}` : "");
const pass = (a, ...names) => Object.fromEntries(names.filter(n => a[n] !== undefined).map(n => [n, a[n]]));

const CELLS = `An action in one view is a cell. Frames are counted from 1. The skeleton already moves the side views: this is for the other views, and for what it can't do.
Views: "right" is the side. Others need a standing picture first (directions). "left" is the mirror image of "right" and comes along.
How an action is made ("make"):
- steps: a walk. Each pose is one picture: 2 for front and back, 4 for the side and the diagonals (step, passing, step, passing). The prompt is fixed, "note" adds words.
- strip: all frames in one picture. "describe": the poses in order, e.g. "a jump. Poses in order: crouching, pushing off with stretched legs, highest point with bent knees, falling, landing in a crouch". "frames": 4 to 8 work best.
- breathe: standing and breathing, made here, no picture needed.
A new action: "on" is its English id, with "name" (for the user, Chinese), "describe", "frames", "fps", "loop".
draw: uses the image service the user set up. "dry": true only shows the prompts. Frames that are drawn already are only replaced with "replace_drawn": true, after he agreed.
A wrong pose is drawn once more by itself; still wrong: "step": 2 draws only that one. A service that failed in the middle: the answer names the pictures that came, send them back as "pictures": ["r…", "", "r…", "r…"], only the empty ones are drawn.
cut: without "pictures" it cuts the ones it was made of again ("frames": another number). With "pictures": ["r…"] (from import_image or generate_image) it takes yours: one for strip, 2 or 4 for steps.
edit: "order": [1, 2, 2, 4] leaves out, repeats and sorts frames. "shift": { "3": [1, 0] } moves frame 3 right / up by pixels. "pictures": { "3": "c…" } puts a cleaned picture (cleanup_image) in its place.
  "hands": { "3": { "x": 6, "y": 14, "angle": -45, "behind": false, "flip": false } }, "all" instead of a number for every frame, or "guess". "fps", "loop".`;
/** the files of the effects workbench (pp-files.mjs) */
const files = (s, signal) => ({ get: (n, o = {}) => s.vfx(`/api/pp/mcp/files/${n}?${q(o)}`, { signal }), post: (n, body) => s.vfx(`/api/pp/mcp/files/${n}`, { body, signal }) });
const SHAPE = `A shape: { name, frames (4 to 240, default 24), curves: 1 to 12 }. The canvas is 128 x 128, y goes down, the figure stands in the middle. A curve:
{ "mode": "bezier", "points": [[20, 90], [40, 20], [90, 20], [110, 90]], "frameStart": 1, "frameEnd": 10, "peakFrame": 5, "widthPeak": 12 }: exactly 4 points.
{ "mode": "polyline", "points": [[x, y], …] }: 2 to 64 points. { "mode": "ellipse", "cx": 64, "cy": 64, "rx": 30, "ry": 12, "rotation": 0 }.
It is drawn from frameStart to frameEnd and is widest (widthPeak pixels, 1 to 60) at peakFrame.`;
/** library edit / delete / restore for an effect "file:…", a folder "folder:…", something in the trash "effect:…" */
async function effectFile(s, a, signal) {
  const { post } = files(s, signal), [, kind, rest] = /^(\w+):([\s\S]*)$/.exec(a.asset), it = kind === "folder" ? { folder: rest } : { key: a.asset };
  if (a.action === "get") throw no("An effect: get_effect shows it");
  if (a.action === "restore") { const r = await post("restore", { id: rest }); return `Done: ${r.text}, ${r.key}. ${UNDO}`; }
  if (kind === "effect") throw no(`"${a.asset}" is in the trash: restore it first`);
  if (a.action === "delete") return `Done: ${(await post("delete", it)).text}. Characters that use it keep the pictures from their last baking. ${UNDO}`;
  if (a.tags || a.pivot || a.version !== undefined) throw no("An effect has only a name and a folder");
  if ((a.name === undefined) === (a.folder === undefined)) throw no('Give "name" or "folder", one at a time');
  const r = await post(a.name !== undefined ? "rename" : "move", { ...it, ...(a.name !== undefined ? { name: a.name } : { to: a.folder }) });
  const m = r.from === r.to ? { characters: [] } : await s.pixel("/api/mcp/effect_moved", { body: { from: r.from, to: r.to, vfx: r.undo, text: r.text, ...(it.key && a.name !== undefined ? { name: r.name } : {}) }, signal }).catch(async err => { await s.vfx("/api/pp/mcp/undo", { body: { undo: r.undo } }); throw no(`Nothing was changed: the keyframes that use it could not follow (${err.message}).`); });
  return `Done: ${r.text}. It is now ${it.key ? r.to : r.to.replace(/^file:/, "folder:")}.${m.characters.length ? ` The keyframes of ${m.characters.join(", ")} follow.` : ""} ${UNDO}`;
}

export const REST_TOOLS = [
  {
    name: "library", description: "The user's pictures (characters, weapons, items, tiles), and the files and folders of his effects. action: search; get (shows the picture); edit (name, tags, pivot, older version; an effect: name, folder; characters' keyframes follow); delete (into a trash, only what he asked for); trash; restore. 素材库。",
    inputSchema: obj({ action: pick(["search", "get", "edit", "delete", "trash", "restore"]), asset: str('name or id; an effect: its key "file:…"; a folder of effects: "folder:技能/火"'), search: str("words in name, tags, kind"), kind: str("e.g. weapon"), name: str("new name"), tags: words("replace all tags"), pivot: pick(["center", "bottom"]), version: int("which one to show, or to make current"), folder: str('move the effect in here, "" = the top') }, ["action"]),
    async run(s, a, signal) {
      if (a.action === "search") { const r = await s.pixel(`/api/mcp/library?${q({ q: a.search, kind: a.kind })}`, { signal }); return r.items.length ? `${r.total} found${r.total > r.items.length ? `, the newest ${r.items.length}` : ""}:\n${r.items.map(line).join("\n")}` : `Nothing found. Kinds there are: ${r.kinds.join(", ") || "none, the library is empty"}. (Effects: effect_files.)`; }
      if (a.action === "trash") {
        const r = await s.pixel("/api/mcp/trash", { signal }), fx = await files(s, signal).get("trash").catch(() => null);
        return `${r.items.length || fx?.items.length ? `In the trash, newest first (restore takes the id):\n${[...r.items.map(t => `- ${t.id}: "${t.name}", ${t.kind}, deleted ${t.at}`), ...(fx?.items || []).map(t => `- effect:${t.id}: ${t.folder ? "folder of effects" : "effect"} "${t.name}", was ${t.was}, deleted ${t.at}`)].join("\n")}` : "The trash is empty."}${fx ? "" : "\n(The effects workbench isn't running: its trash isn't in here.)"}`;
      }
      need(a, "asset");
      if (/^(file|tpl|folder|effect):/.test(a.asset)) return effectFile(s, a, signal);
      if (a.folder !== undefined) throw no('"folder" is for effects (asset "file:…")');
      if (a.action === "get") {
        const r = await s.pixel(`/api/mcp/asset?${q({ who: a.asset, version: a.version })}`, { signal });
        return { text: `${line(r).slice(2)}; pivot ${r.pivot}; changed ${r.changed}\nVersions: ${r.all.map(v => `${v.v} (${v.size.join("x")}${v.note ? `, ${v.note}` : ""})${v.v === r.version ? " = current" : ""}`).join(", ")}${r.parts.length ? `\nAnimations: ${r.parts.map(x => `${x.id} (${x.frames} frames, ${x.fps} fps${x.loop ? ", loops" : ""})`).join(", ")}` : ""}${r.prompt ? `\nDescribed as: ${one(r.prompt)}` : ""}\nPicture: version ${r.shown}, ${r.scale} times as big.`, images: [r.png] };
      }
      const body = { who: a.asset, ...(a.action === "edit" ? pass(a, "name", "tags", "pivot", "version") : {}) }, r = await s.pixel(`/api/mcp/${{ edit: "asset", delete: "remove", restore: "restore" }[a.action]}`, { body, signal });
      return `Done: ${r.text}.${r.held_by?.length ? ` It was the weapon of ${r.held_by.join(", ")}: they have empty hands now.` : ""} ${UNDO}`;
    }
  },
  {
    name: "weapon", description: "Weapons. action: list; show (picture with grip and direction); set (grip, aim); give (into a character's hand, without \"weapon\" = empty hands); size (how big the weapon in a character's hand is drawn, every action: scale); on_action (is it seen during an action). Moved away from the hand, turned, mirrored on single frames: edit_frames. 武器。",
    inputSchema: obj({ action: pick(["list", "show", "set", "give", "size", "on_action"]), weapon: ANY, grip: { type: "array", items: { type: "number" }, description: "[x, y] pixel of its picture that the hand holds" }, aim: { type: "number", description: "where it points in its picture: degrees, 0 right, -45 up right, -90 up" }, character: WHO, on: ACT, show: pick(["hide", "hold", "swing"]), scale: { type: "number", description: "size: 1 = as drawn, 0.5 half, 2 twice; 0.5 / 1 / 2 / 3 keep it pixel art, other sizes (0.1 to 10) make its pixels uneven" } }, ["action"]),
    async run(s, a, signal) {
      if (a.action === "list") { const { items } = await s.pixel("/api/mcp/weapons", { signal }); return items.length ? items.map(w => `- ${w.id}: "${w.name}", ${w.size.join("x")}, grip ${w.grip.join(", ")}${w.grip_set ? "" : " (guessed)"}, points ${w.aim}°${w.aim_set ? "" : " (worked out)"}${w.held_by.length ? `, held by ${w.held_by.join(", ")}` : ""}`).join("\n") : "There are no weapons in the library yet (assets of the kind weapon)."; }
      if (a.action === "give") { need(a, "character"); const r = await change(s, "hold", a.character, { weapon: a.weapon ?? null }, signal); return `Done: ${r.text}.${!a.weapon ? (r.drawn_in ? " What is drawn in his own picture is in his hand again." : "") : r.drawn_in === "near" ? " What is drawn in that hand is put away as long as he holds this." : r.drawn_in ? " In the other hand he still holds what is drawn in his own picture." : ""} Motions made from scripts adapt to it: check with look. ${UNDO}`; }
      if (a.action === "size") { need(a, "character", "scale"); const r = await change(s, "weapon_size", a.character, { scale: a.scale }, signal); return `Done: ${r.text}. ${r.clean ? "" : "Only 0.5, 1, 2 and 3 keep its pixels whole. "}${r.weapon ? "" : "He holds no weapon at the moment: the size is for the one he gets. "}Baked frames show it after the next bake (export bakes by itself). ${UNDO}`; }
      if (a.action === "on_action") { need(a, "character", "on", "show"); const r = await change(s, "weapon_on", a.character, { action: a.on, show: a.show }, signal); return `Done: ${r.text}. ${UNDO}`; }
      need(a, "weapon");
      if (a.action === "set" && a.grip === undefined && a.aim === undefined) throw no('action "set" needs "grip" or "aim"');
      const r = await s.pixel("/api/mcp/weapon", { body: { who: a.weapon, ...(a.action === "set" ? pass(a, "grip", "aim") : {}) }, signal });
      return { text: `${r.text ? `Done: ${r.text}. ${UNDO}\n` : ""}"${r.name}", ${r.size.join("x")} pixels: grip ${r.grip.join(", ")}, points ${r.aim}°. Picture ${r.scale} times as big: pink cross = grip, yellow line = where it points (along the blade is right). Correct with action "set".`, images: [r.png] };
    }
  },
  {
    name: "export", description: "Writes files for game engines and returns the folder: a character with all animations, effects and sounds (bakes what changed first), any other asset, or an effect. Several assets on one big picture: pack_atlas. Replaces the last export of that name. Only when the user asks. 导出。",
    inputSchema: obj({ character: str('a character, any asset from library, or an effect "file:…"'), engine: pick(["unity", "godot", "roblox", "generic", "mp4"], "generic = PNG + JSON; mp4: effects only"), engines: words("instead: several at once"), name: str("file name, better in English"), scale: int("enlarge: effects, and the generic copy"), padding: int("pixels between frames"), pixels_per_unit: int("Unity"), godot_folder: str("res://…"), roblox_max: int("256, 512 or 1024"), layers: pick(["auto", "merged", "split"], "effects: before / behind the figure"), sound: bool("effects"), max_size: int("mp4: longest side") }, ["character"]),
    async run(s, a, signal) {
      const { character } = a, engines = [...(a.engines || []), ...(a.engine ? [a.engine] : [])], opts = pass(a, "engine", "engines", "name", "scale", "padding", "pixels_per_unit", "godot_folder", "roblox_max");
      if (/^(file|tpl):/.test(character)) {
        const { post } = files(s, signal), out = [], rest = engines.filter(e => e !== "mp4");
        if (!engines.length) throw no("For which engine? unity, godot, roblox, generic or mp4");
        if (rest.length) { const r = await post("export", { key: character, engines: rest, ...pass(a, "name", "scale", "padding", "pixels_per_unit", "godot_folder", "layers", "sound") }); out.push(`Exported "${r.name}": ${r.files} files in\n${r.folder}${notes(r.warnings)}`); }
        if (rest.length < engines.length) { const r = await post("mp4", { key: character, ...pass(a, "sound"), ...(a.max_size ? { size: a.max_size } : {}) }).catch(err => { if (!out.length) throw err; return { error: err.message }; }); out.push(r.error ? `No video: ${r.error}` : `"${r.name}" as a video, ${r.frames} frames${r.transparent ? ", transparent background" : ", with a background (this computer can't write transparent ones)"}:\n${r.file}`); }
        return out.join("\n");
      }
      if (engines.includes("mp4")) throw no('mp4 is for effects ("file:…"). For this: unity, godot, roblox, generic');
      const { id } = await s.pixel(`/api/mcp/which?${q({ who: character })}`, { signal }), base = s.seen.get(id);
      const r = s.saw(await s.pixel("/api/mcp/export", { body: { who: id, ...opts, ...(base ? { base } : {}) }, signal }).catch(err => { throw err.body?.changed ? no(`${err.message}. Nothing was exported. The user saved this character after you last looked at it: call get_character or look again, then repeat it.`) : err; }));
      return `Exported "${r.name}" for ${r.engine}: ${r.files} files in\n${r.folder}\n${r.baked.length ? `Baked before, because it was new or changed: ${r.baked.join(", ")}.\n` : ""}${r.animations.length ? `Animations: ${r.animations.join(", ")}` : "A still picture"}${r.effects.length ? `. Effects: ${r.effects.join(", ")}` : ""}.${notes(r.warnings)}\nREADME.txt in there says how to use it in the engine.`;
    }
  },
  {
    name: "pack_atlas", description: "合批 / 图集：packs several library assets (pictures, weapons, characters with every animation frame) onto as few big pictures as possible, with the slicing data for the engines. Returns the folder and the first page. Animations go in as last baked: bake first after changes. Replaces the last atlas of that name. A big batch (a hundred characters with every frame) takes a minute or two: progress is reported, and cancelling the call stops it.",
    inputSchema: obj({ assets: words("names or ids from library"), engines: { type: "array", items: { type: "string", enum: ["unity", "godot", "roblox", "generic"] }, description: "without: all four" }, name: str("file name, better in English"), max_size: int("longest side of a page: 256 to 4096, 1024"), padding: int("pixels between pictures"), power_of_two: bool("sides of 256, 512, …"), first_frame_only: bool("of every animation"), pixels_per_unit: int("Unity"), godot_folder: str("res://…") }, ["assets"]),
    async run(s, a, signal, progress) {
      let r = await s.pixel("/api/mcp/atlas", { body: { ...pass(a, "assets", "name", "max_size", "padding", "power_of_two", "first_frame_only", "pixels_per_unit", "godot_folder"), engines: a.engines?.length ? a.engines : ["unity", "godot", "roblox", "generic"], start: true }, signal });
      // (a workbench from before answers at once with the result)
      if (r.job) {
        let j = r.job, n = 0, said = "";
        const stop = () => s.pixel(`/api/atlas/job/${j.id}/stop`, { body: {} }).catch(() => null);
        signal?.addEventListener("abort", stop, { once: true });
        try {
          while (j.state === "waiting" || j.state === "running") {
            if (j.text !== said) { said = j.text; progress?.(++n, j.text); }
            await new Promise(ok => setTimeout(ok, 1500));
            if (signal?.aborted) throw no("Cancelled. The atlas was stopped; the last one of that name is untouched.");
            j = (await s.pixel(`/api/atlas/job/${j.id}`, { signal })).job;
          }
        } finally { signal?.removeEventListener("abort", stop); }
        if (j.state === "stopped") throw no("The atlas was stopped (by the user or by you). The last one of that name is untouched.");
        if (j.state !== "done") throw no(`The atlas failed: ${j.error || "?"}`);
        r = j.result;
      }
      return { text: `Packed ${r.pictures} pictures${r.animations ? ` (${r.animations} animations)` : ""} of ${r.assets.length} assets onto ${r.pages.length} page${r.pages.length > 1 ? "s" : ""} (${r.pages.map(p => p.join("x")).join(", ")}), ${r.fill}% full. ${r.files} files in\n${r.folder}${r.effects.length ? `\nEffects: ${r.effects.join(", ")}` : ""}${notes(r.warnings)}`, images: r.png ? [r.png] : [] };
    }
  },
  {
    name: "styles", description: "Art styles (words before every picture prompt, colours, reference pictures) and kinds of pictures (size, view, colours). save_…: new, or with \"id\" one of the user's own; the team's can't be changed. 风格和预设。",
    inputSchema: obj({ action: pick(["list", "save_style", "delete_style", "save_kind", "delete_kind"]), id: str("id or name from list"), name: str("its name"), prefix: str("style: the words, English"), palette: words("style: #rrggbb"), refs: words("style: up to 4 assets"), colors: int("how many colours"), outline: bool("dark outline"), note: str("for the user"), like: str("kind: start from this one"), size: { type: "array", items: { type: "integer" }, description: "kind: [width, height]" }, view: str("kind: id from list"), pivot: pick(["center", "bottom"]), hint: str("kind: what it shows") }, ["action"]),
    async run(s, a, signal) {
      if (a.action === "list") {
        const r = await s.pixel("/api/mcp/styles", { signal });
        return `Styles:\n${r.styles.map(x => `- ${x.id}: "${x.name}"${x.mine ? " (the user's own)" : ""}${x.colors ? `, ${x.colors} colours` : ""}${x.palette.length ? `, palette of ${x.palette.length}` : ""}${x.refs ? `, ${x.refs} reference pictures` : ""}${x.outline ? "" : ", no outline"}: ${String(x.prefix).replace(/\s+/g, " ").slice(0, 160)}`).join("\n") || "none"}\nKinds of pictures:\n${r.kinds.map(k => `- ${k.id}: "${k.name}"${k.mine ? " (the user's own)" : ""}, ${k.size?.join("x")}, ${k.view}, ${k.colors} colours`).join("\n")}\nViews: ${r.views.map(v => v.id).join(", ")}`;
      }
      const [what, kind] = a.action.split("_");
      if (what === "delete") need(a, "id");
      const { action: _, ...rest } = a, r = await s.pixel(`/api/mcp/${kind}`, { body: what === "delete" ? { id: a.id, remove: true } : rest, signal });
      return `Done: ${r.text}.${r.style || r.kind ? ` Its id: ${(r.style || r.kind).id}.` : ""} ${UNDO}`;
    }
  },
  {
    name: "effect_files", description: "The user's own effect files. action: list; new (copy of \"effect\", or empty); folder (makes one); shape_get / shape_save / shape_delete: curves he starts new effects from. Rename, move, delete: library. Export: export. 特效的文件。",
    inputSchema: obj({ action: pick(["list", "new", "folder", "shape_get", "shape_save", "shape_delete"]), effect: str("key from list_effects"), folder: str('e.g. "技能/火"'), name: str("of the new one"), id: str("shape; shape_get without it explains the format"), frames: int("shape"), curves: { type: "array", items: { type: "object" }, description: "shape" } }, ["action"]),
    async run(s, a, signal) {
      const { get, post } = files(s, signal);
      if (a.action === "list") { const r = await get("list"); return `${r.folders.length ? `Folders: ${r.folders.join(", ")}\n` : ""}${r.files.length ? `The user's own effects:\n${r.files.map(f => `- ${f.key}: "${f.name}"`).join("\n")}` : "He has no effects of his own yet (the built-in ones: list_effects)."}${r.shapes.length ? `\nShapes: ${r.shapes.map(x => `${x.id} "${x.name}" (${x.curves} curves)`).join(", ")}` : ""}`; }
      if (a.action === "new") { const r = await post("new", { from: a.effect ?? null, ...pass(a, "name", "folder") }); return `Done: ${r.text}, ${r.key}. Change it with get_effect and try_effect. ${UNDO}`; }
      if (a.action === "folder") { need(a, "folder"); return `Done: ${(await post("folder", { folder: a.folder })).text}.`; }
      if (a.action === "shape_get") return a.id ? JSON.stringify((await get("shape", { id: a.id })).shape) : SHAPE;
      if (a.action === "shape_delete") need(a, "id");
      const r = await post("shape", a.action === "shape_delete" ? { id: a.id, remove: true } : pass(a, "id", "name", "frames", "curves"));
      return `Done: ${r.text}.${r.id ? ` Its id: ${r.id}.` : ""} ${UNDO}`;
    }
  },
  {
    name: "draw_animation", description: "Animations drawn by the user's image service instead of moved by the skeleton: for other views than the side, or what a skeleton can't do. action: guide (first); look; draw; cut (your own or earlier pictures); edit (frames, hands, speed). AI 画的动画。",
    inputSchema: obj({ action: pick(["guide", "look", "draw", "cut", "edit"]), character: WHO, on: ACT, view: str("right (default), down = front, up = back, …"), describe: str("the poses in order, English"), make: pick(["strip", "steps", "breathe"]), name: str("of a new action"), frames: int("strip"), fps: int(), loop: bool(), step: int("draw only this pose of a walk again"), note: str("more words"), prompt: str("instead of the usual one"), style: { type: "string" }, service: { type: "string" }, model: { type: "string" }, dry: bool("only show the prompts"), pictures: { description: "see guide" }, order: { type: "array", items: { type: "integer" } }, shift: { type: "object" }, hands: { description: "see guide" }, replace_drawn: bool("the user agreed"), job: str("wait for it") }, ["action"]),
    async run(s, a, signal) {
      if (a.action === "guide") return CELLS;
      need(a, "character");
      const hands = r => (r.hands.length ? `\nHands (pink cross; x to the right of the middle of the feet, y up, angle the weapon points, 90 = down): ${r.hands.map(h => `${h.frame}: ${h.x}, ${h.y}, ${h.angle}°${h.behind ? " behind" : ""}`).join("; ")}` : ""), about = r => `${r.frames} frames, ${r.fps} a second${r.loop ? ", loops" : ""}`;
      if (a.action === "look") {
        const r = s.saw(await s.pixel("/api/mcp/cells", { body: { who: a.character, ...pass(a, "view"), ...(a.on ? { action: a.on } : {}) }, signal })), c = r.cell;
        if (c) return { text: `"${c.action_name}" (${c.action}), ${c.view}: ${about(c)}, ${c.state}.${c.describe ? `\nDescribed as: ${c.describe}` : ""}${c.note ? `\nNote: ${c.note}` : ""}${c.pictures.length ? `\nMade of: ${c.pictures.join(", ")}` : ""}${notes(c.warnings)}${hands(c)}`, images: [c.png] };
        return `"${r.name}", views: ${r.views.join(", ")}${r.missing.length ? ` (no standing picture yet: ${r.missing.join(", ")}, see directions)` : ""}\n${r.actions.map(x => `- ${x.id} "${x.name}": ${x.make}, ${x.frames} frames, ${x.fps} fps; ${Object.entries(x.cells).map(([d, v]) => `${d} ${v}`).join(", ")}`).join("\n")}`;
      }
      const { action, character, on, job, ...rest } = a;
      if (!job) need(a, "on");
      const r = job ? s.saw(await s.pixel("/api/mcp/generated", { body: { job }, signal })) : await change(s, `cell_${action}`, character, { action: on, ...rest }, signal);
      if (r.running) return `Still being drawn (${r.seconds} seconds so far), it goes on by itself. Call draw_animation { "action": "draw", "character": "${character}", "job": "${r.job}" } to wait.`;
      if (r.dry) return `Nothing was drawn. It would be ${r.count} picture${r.count === 1 ? "" : "s"}${r.count ? ` with ${r.model} of "${r.service}":\n${r.prompts.map(p => `${p.name}: ${p.prompt}`).join("\n\n")}` : ""}`;
      return { text: `${r.made ? `${r.made} picture${r.made === 1 ? "" : "s"} made (${r.model}, ${r.service}): ${r.got.join(", ")}. ` : ""}Done: ${r.text}: ${about(r)}${r.mirrored.length ? `; ${r.mirrored.join(", ")} mirrored` : ""}. It is in the asset, export takes it along.${r.wrong?.length ? `\nDrawn wrong, the standing picture is there instead: pose ${r.wrong.join(", ")}. "step": ${r.wrong[0]} with "replace_drawn" draws only that one again.` : ""}${notes(r.warnings)}${hands(r)}\nCheck the picture: same figure in every frame, same size, nothing cut off. ${UNDO}`, images: [r.png] };
    }
  }
];
