/**
 * New characters from nothing (routes: pixel/lib/mcp-make.mjs): a picture from the user's image service or one the other AI drew itself → real pixels → a character →
 * its skeleton. Every answer shows the picture. The long explanations are in character_guide, the list of tools is paid for in every conversation.
 */
import fs from "node:fs";
import path from "node:path";
import { no, change, q, one, str, WHO, ACT, obj, READ, parsed } from "./common.mjs";
import { effectSheet } from "./effect-sheet.mjs";

const MINUTES = 11 * 60000, yes = description => ({ type: "boolean", description }), AGREED = yes("only after the user agreed to lose his own work"), num = description => ({ type: "number", description }), PICTURE = str("r… (raw), c… (cleaned) or an asset's name"), WORD = { type: "string" }, ON = { type: "boolean" }, NUM = { type: "number" };
const list = a => a.map(x => `${x.id} (${x.name})`).join(", "), notes = r => (r.notes?.length ? `\n${r.notes.map(n => `- ${n}`).join("\n")}` : "");

/** one picture file of his: only real pictures, nothing else is ever read */
function file(p) {
  const full = String(p).replace(/^file:\/\/\/?(?=[A-Za-z]:|\/)/, m => (m.endsWith("///") && process.platform !== "win32" ? "/" : "")).trim();
  if (!path.isAbsolute(full) || /^[\\/]{2}/.test(full)) throw no("Give the full path of a file on this computer, like D:\\pictures\\hero.png.");
  if (!/\.(png|jpe?g|webp)$/i.test(full)) throw no("Only picture files can be read: .png, .jpg or .webp.");
  let buf;
  try { const st = fs.statSync(full); if (!st.isFile()) throw no("That isn't a file."); if (st.size > 40 * 1024 * 1024) throw no("The file is bigger than 40 MB."); buf = fs.readFileSync(full); } catch (err) { throw err.expected ? err : no(`This file can't be read: ${full} (${err.code || err.message})`); }
  const type = buf.length > 12 && buf.readUInt32BE(0) === 0x89504e47 ? "png" : buf[0] === 0xff && buf[1] === 0xd8 ? "jpeg" : buf.toString("latin1", 8, 12) === "WEBP" ? "webp" : null;
  if (!type) throw no("The file is called a picture but isn't one.");
  return `data:image/${type};base64,${buf.toString("base64")}`;
}
/** base64 with or without "data:…", or a path */
function given(v) {
  const s = String(v).trim();
  if (s.startsWith("data:image/")) return s;
  if (s.length > 500 && /^[A-Za-z0-9+/=\s]+$/.test(s)) return `data:image/png;base64,${s.replace(/\s+/g, "")}`;
  return file(s);
}

const cleanedText = c => `Cleaned into real pixels as "${c.picture}": ${c.w}x${c.h}, ${c.colors} colors${c.pixel_size > 1 ? ` (one pixel was ${c.pixel_size} wide in the original)` : ""}.${notes(c)}`;
const next = person => (person ? "Check the cleaned picture: exactly ONE figure, whole body, standing, seen from the side, facing RIGHT, both legs and both arms visible, no background left. Not good: cleanup_image with other settings. Good: save_character." : "Not good: cleanup_image with other settings. Good: save_character (it also saves other assets).");

function made(r) {
  if (r.running) return `The image service is still drawing (${r.seconds} seconds so far). It goes on by itself. Call generate_image { "job": "${r.job}" } to wait for it, don't start it again.`;
  const images = r.images.flatMap(i => (i.png ? [i.png] : [])), few = r.got < r.asked ? ` Only ${r.got} of ${r.asked} came.` : "";
  return { text: `${r.asked} picture${r.asked === 1 ? "" : "s"} made (${r.model}, ${r.service}, ${r.seconds} s).${few}\n${r.images.map(i => `- ${i.picture}${i.w ? `: ${i.w}x${i.h}` : ""}${i.unreadable ? " (kept, but can't be read here)" : ""}`).join("\n")}${r.errors.length ? `\nErrors: ${r.errors.join("; ")}` : ""}${r.note ? `\n${r.note}` : ""}\n${r.cleaned ? `${cleanedText(r.cleaned)} (second picture, with a ruler)\n${next(r.character)}` : r.cleaned_error ? `It couldn't be cleaned by itself: ${r.cleaned_error}` : "Pick the best one and call cleanup_image with its name."}`, images: [...images, ...(r.cleaned ? [r.cleaned.png] : [])] };
}

const CHANGES = `"changes" is a list, done one after the other (frame numbers as they are at that moment):
{ "do": "pose", "frame": 3 or [3, 4] or "all", "turn": { "arm_front_upper": -20 }, "move": [x, y] (the whole figure), "shift": { "head": [0, -1] } (one part), "weapon_behind": true, "weapon_offset": [x, y] (the weapon moved away from the hand, pixels), "weapon_flip": true (the weapon mirrored) } adds to what is there; with "set": true these are the new values. "turn": { "weapon": 30 } turns the weapon at the wrist. The weapon's size: weapon { "action": "size" }
{ "do": "feet", "frame": 3 or [3, 4] or "all", "feet": "auto" (standing: as drawn, moving: forward) | "as_drawn" | "forward" }
{ "do": "insert", "frame": 2 } a new frame halfway between 2 and 3 · { "do": "copy", "frame": 2, "to": 5 } (with "over": true in the place of 5) · { "do": "delete", "frame": 4 } · { "do": "move", "frame": 4, "to": 1 } · { "do": "mirror_order" } backwards`;

export const CHARACTER_TOOLS = [
  {
    name: "character_guide", annotations: READ, description: "How to make a new character from nothing, what picture is needed, what can be chosen (kinds, styles, image services, palettes, bodies), and how to draw one yourself. Read it before the first new character. 新人物怎么做。", inputSchema: obj({}),
    async run(s, _, signal) {
      const m = await s.pixel("/api/mcp/making", { signal }), chars = m.kinds.filter(k => k.character);
      return `A NEW CHARACTER, step by step
1. A picture of it, one of two ways:
   a) generate_image: the image service the user set up in the workbench draws it. Use it whenever a picture is wanted, no need to ask first; 1 picture unless he wants more. ${m.usual ? `It would use ${m.usual.model} of "${m.usual.service}".` : "He has no working image service at the moment: use b), or ask him to add one in the workbench (设置)."}
   b) import_image: you draw it yourself: with your own image tool (give the file path or base64), or in letters, one row of text per row of pixels (below). Or a picture the user has.
2. cleanup_image when the cleaned picture isn't right yet: "height" says how many real pixels high the figure is to be (24 to 64 is usual, 32 to 48 animates well), "paint" changes single pixels.
3. save_character, then cut_skeleton: the figure is cut into parts (head, arms, legs …) and can walk, stand, attack and die at once. Look at the two pictures, correct with "paint" and "joints".
4. Other motions: list_motions, look with "motion", set_action; a new one: motion_guide. Effects: set_action_effects. 5. export.

WHAT THE PICTURE MUST BE LIKE
One figure alone, whole body, standing still and relaxed, strictly from the side, facing RIGHT, every foot pointing right, near and far leg a little apart, arms hanging, not crossed in front of the body. No ground, no shadow, no text, background transparent or of one color. What it holds in its hands moves with them: a knife in each hand is fine, hanging down or a little forward. generate_image adds all this to your words by itself: only describe the character (who, clothes, colors, what it holds), in any language.
Not only people: four legs, wings, dragons, slimes, snakes and spiders have skeletons of their own: ${m.bodies.map(b => `${b.id} (${b.name}: ${b.about})`).join("; ")}.

DRAWING IN LETTERS: import_image { "pixels": { "colors": { "k": "#1a1c2c", "w": "#f4f4f4", "r": "#b13e53" }, "rows": ["....kkkk....", "...kwwwwk...", …] } }. "." is transparent. 32 to 48 rows for a person. A closed dark outline all around and between the limbs (the arm against the body, the near leg against the far leg) makes the cutting right; the far arm and leg a little darker than the near ones; 8 to 16 colors, light from above.

TO CHOOSE FROM
Kinds of characters ("kind"): ${list(chars)}
Other kinds: ${list(m.kinds.filter(k => !k.character))}
Styles ("style", the user's own look: use one when he has some and the new character belongs to the others): ${m.styles.length ? m.styles.map(x => `${x.id} (${x.name}${x.mine ? ", his own" : ""})`).join(", ") : "none"}
Views: ${list(m.views)}. Characters are drawn from the side unless you say something else (a skeleton needs the side).
Palettes for cleanup_image: ${list(m.palettes)}, or colors like "#1a1c2c #5d275d …"
Image services: ${m.services.length ? m.services.map(x => `"${x.name}"${x.ready ? `: ${x.models.join(", ")}` : " (not set up)"}`).join("; ") : "none"}${m.pictures.length ? `\nThe last pictures (they are kept, and can still be used): ${m.pictures.map(x => `${x.picture}${x.subject ? ` "${x.subject}"` : ""}`).join(", ")}` : ""}`;
    }
  },
  {
    name: "generate_image", description: "Draws a new picture with the image service the user set up in the workbench. It is there for you to use whenever a picture is wanted, no need to ask first. Only describe who or what it is: view, pixel look and background are added. 出图。",
    inputSchema: obj({
      subject: str("what to draw, e.g. 拿双刀的兔子刺客，黑色兜帽"), kind: str('from character_guide, default "character"'), style: WORD, count: { type: "integer", description: "1 to 4, default 1" },
      references: { type: "array", items: { type: "string" }, description: "up to 4 pictures, assets or file paths to look like" }, view: str("default: side for characters"), width: num("of the finished sprite"), height: NUM, colors: NUM, outline: ON,
      prompt: str("your own whole prompt instead"), service: WORD, model: WORD, dry: yes("only show the prompt, free"), job: str("wait for one still being drawn")
    }),
    async run(s, a, signal) {
      if (a.job) return made(await s.pixel("/api/mcp/generated", { body: { job: a.job }, signal }));
      if (!a.subject && !a.prompt) throw no('generate_image: say in "subject" what to draw.');
      const { job: _, references, ...rest } = a, refs = references?.map(r => (/^[rc]\d{8}_/.test(r) || !/[\\/]|^data:/.test(r) ? r : given(r)));
      const r = await s.pixel("/api/mcp/generate", { body: { ...rest, ...(refs ? { references: refs } : {}) }, signal, ms: MINUTES });
      if (a.dry) return `Nothing was ordered. It would make ${r.count} picture${r.count === 1 ? "" : "s"} with ${r.model} of "${r.service}", ${r.size}, ${r.references} reference pictures. The prompt:\n${r.prompt}`;
      return made(r);
    }
  },
  {
    name: "import_image", description: "Brings in a picture you drew yourself or the user has, free: PNG, JPEG or WebP file, base64, or pixel art in letters. Up to 160 pixels it is taken as real pixels, bigger ones are cleaned. 自己画的图、现成的图。",
    inputSchema: obj({ image: str("full path of a picture file on this computer, or base64"), pixels: { type: "object", description: '{ "colors": { "k": "#1a1c2c" }, "rows": ["..kk..", …] }, "." = transparent' }, subject: WORD, kind: str("default character"), style: WORD }),
    async run(s, a, signal) {
      if (!a.image === !a.pixels) throw no('import_image: give either "image" (file path or base64) or "pixels" (drawn in letters).');
      const r = await s.pixel("/api/mcp/import", { body: { ...(a.pixels ? { pixels: parsed(a.pixels) } : { png: given(a.image) }), subject: a.subject, kind: a.kind, style: a.style }, signal });
      return { text: `Taken in as ${r.picture} (${r.w}x${r.h}${r.real_pixels ? ", real pixels, unchanged" : ""}).\n${r.cleaned ? `${r.real_pixels ? `Ready as "${r.cleaned.picture}": ${r.cleaned.w}x${r.cleaned.h}, ${r.cleaned.colors} colors.${notes(r.cleaned)}` : cleanedText(r.cleaned)}\n${next(r.character)}` : `It couldn't be cleaned by itself: ${r.cleaned_error}`}`, images: [...(r.png ? [r.png] : []), ...(r.cleaned ? [r.cleaned.png] : [])] };
    }
  },
  {
    name: "cleanup_image", description: "Turns a picture into real pixels with the settings you give (the rest as before), or changes pixels of a cleaned one (paint, mirror). Free; each try gives a new name. 整理成真像素。",
    inputSchema: obj({
      picture: PICTURE, height: num("wanted height of the figure in pixels"), pixel_size: { type: ["number", "string"], description: '"auto" or the width of one pixel in the original' }, colors: num("at most, 0 = all"), merge: num("similar colors, 0 to 80"), palette: { type: ["string", "array"], description: 'palette id, "auto" or hex colors' },
      background: { type: "string", enum: ["remove", "keep"] }, background_tolerance: num("5 to 120, default 40: higher removes more"), remove_single_pixels: ON, outline: { type: ["boolean", "string"], description: "true or a color: add a 1 pixel outline" }, trim: ON, canvas: { type: "array", items: { type: "number" }, description: "[width, height]" }, align: { type: "string", enum: ["center", "bottom"] },
      mirror: ON, paint: { type: "array", items: { type: "object" }, description: 'pixels by the ruler: [{ "color": "#rrggbb" ("" erases), "box": [x0, y0, x1, y1] or "pixels": [[x, y], …] }]' }
    }, ["picture"]),
    async run(s, a, signal) { const r = await s.pixel("/api/mcp/cleanup", { body: a, signal }); return { text: `${cleanedText(r)}\nColors: ${r.palette.map(c => `#${c}`).join(" ")}\nNext: save_character with "${r.picture}", or change more.`, images: [r.png] }; }
  },
  {
    name: "save_character", description: "Saves a cleaned picture in the user's library as a new character (next: cut_skeleton), or with another kind as a prop, weapon, icon … With \"replace\" it becomes the new picture of something that is there: a character keeps its motions. 存成人物 / 素材，换图。",
    inputSchema: obj({ picture: PICTURE, name: WORD, faces: { type: "string", enum: ["right", "left"], description: "in the picture; left is turned around" }, kind: str("default: as it was made"), tags: { type: "array", items: { type: "string" } }, replace: str("asset that gets this picture, instead of name"), replace_edited: AGREED }, ["picture"]),
    async run(s, a, signal) {
      if (!a.name === !a.replace) throw no('save_character: give "name" for a new one, or "replace" for another picture of one that is there.');
      const r = s.saw(await s.pixel("/api/mcp/save", { body: a, signal }));
      if (r.replaced) return { text: `Done: ${r.text}, ${r.w}x${r.h}. The old one is still there as an older version.${r.recut === "same" ? " The skeleton was cut from the new picture with the same parts and joints: look at an action." : r.recut ? " It has another size, so the skeleton was cut anew: check it with cut_skeleton (nothing_new)." : ""}${notes(r)} To take it back: undo_last.`, images: [r.png] };
      return { text: `Saved: "${r.name}" (id ${r.id}), ${r.w}x${r.h}.${r.twins ? ` There ${r.twins === 1 ? "is another one" : `are ${r.twins} others`} with this name: use the id from now on.` : ""} ${r.character ? `Next: cut_skeleton { "character": "${r.id}" }.` : "It is in the library."} To take it back: undo_last.`, images: [r.png] };
    }
  },
  {
    name: "cut_skeleton", description: "Gives a character its skeleton: cuts the standing picture into parts with joints, by itself. Then it can walk, stand, attack and die. Again with paint / joints to correct it, with nothing_new to only look. 分骨骼。",
    inputSchema: obj({
      character: WHO, body: { type: "string", enum: ["human", "dragon", "beast", "flyer", "slime", "snake", "spider"], description: "default: what it looks like. human = anything with head, arms and two legs" },
      paint: { type: "array", items: { type: "object" }, description: 'give pixels to another part: [{ "part": "arm_front_lower", "box": [x0, y0, x1, y1] or "pixels": [[x, y], …] }]. front = near side' }, joints: { type: "object", description: '{ "knee_front": [x, y] }' },
      order: { type: "object", description: '{ "arm_back_upper": 3 }: higher = nearer to the viewer' }, parts_sheet: str('people only, when cutting goes wrong: a picture with all parts drawn apart; "draw" = the image service draws it; "order" = show what it must be like'), feet: str('when both feet are turned to the viewer: "draw" = the image service draws one that points forward, used when he moves; or a picture of one; "order" = show what it must be like'), restart: yes("cut by itself again, forget corrections"), job: WORD, nothing_new: yes("only show how it is cut now"), replace_edited: AGREED
    }, ["character"]),
    async run(s, a, signal) {
      if (a.feet || a.job) {
        const r = a.job ? s.saw(await s.pixel("/api/mcp/generated", { body: { job: a.job }, signal })) : await change(s, "feet", a.character, { ...(a.feet === "draw" ? { draw: true } : a.feet === "order" ? {} : { picture: a.feet }), replace_edited: a.replace_edited === true }, signal);
        const state = r.feet?.map(f => `${f.foot}: stands ${f.stands === "out" ? "turned to the viewer" : "pointing forward"}${f.forward_picture ? `, has a forward picture (${f.forward_picture})` : ""}`).join("; ");
        if (r.running) return `It is still being drawn (${r.seconds} seconds so far), it goes on by itself. Call cut_skeleton { "character": "${a.character}", "job": "${r.job}" } to wait.`;
        if (r.feet && r.order) return { text: `"${r.name}", ${state}.${r.missing.length ? "" : " Nothing is missing."}\nA picture of ONE foot from the side, toes to the right, from the ankle down, nothing else. The text for an image model, the reference picture is below:\n${r.order}\nBring it in with import_image, then cut_skeleton with "feet": its name.`, images: [r.ref] };
        if (r.feet) return { text: `${r.made ? `1 picture made (${r.model}, ${r.service}): ${r.picture}. ` : ""}Done, "${r.name}": ${r.text}. ${state}. Standing he keeps his own feet, moving they point forward; single frames: edit_frames.\nThe last picture shows him walking. To take it back: undo_last.`, images: [...(r.sheet ? [r.sheet] : []), ...(r.walk ? [r.walk] : [])] };
        a.was = r;   // (a job of the other kind: a parts sheet)
      }
      if (a.parts_sheet || a.job) {
        const r = a.was ? a.was : a.job ? s.saw(await s.pixel("/api/mcp/generated", { body: { job: a.job }, signal })) : await change(s, "parts", a.character, { ...(a.parts_sheet === "draw" ? { draw: true } : a.parts_sheet === "order" ? {} : { picture: a.parts_sheet }), replace_edited: a.replace_edited === true }, signal);
        if (r.running) return `The parts sheet is still being drawn (${r.seconds} seconds so far), it goes on by itself. Call cut_skeleton { "character": "${a.character}", "job": "${r.job}" } to wait.`;
        if (r.order) return { text: `A parts sheet is one picture (${r.size}) with every part of the figure drawn apart, in this order and these places. The text for an image model, the reference picture is below:\n${r.order}\nDraw it, bring it in with import_image, then cut_skeleton with "parts_sheet": its r… name.`, images: [r.ref] };
        const paid = r.paid ? `1 picture made (${r.model}, ${r.service}). ` : "", warn = r.warnings?.length ? `\n${r.warnings.map(w => `- ${w}`).join("\n")}` : "";
        if (r.rejected) return { text: `${paid}The parts on ${r.picture} don't look like the figure, so they were NOT used; the skeleton is as it was.${warn}`, images: r.sheet ? [r.sheet] : [] };
        return { text: `${paid}Done, "${r.name}": ${r.text}, ${r.match}% like the standing picture. Sheet: ${r.picture}.${warn}\nThe last picture shows it walking. To take it back: undo_last.`, images: [...(r.sheet ? [r.sheet] : []), ...(r.walk ? [r.walk] : [])] };
      }
      const look = a.nothing_new === true, r = look ? s.saw(await s.pixel(`/api/mcp/cut?${q({ who: a.character })}`, { signal })) : await change(s, "cut", a.character, { body: a.body, paint: a.paint, joints: a.joints, order: a.order, restart: a.restart, replace_edited: a.replace_edited === true }, signal);
      if (r.none) return { text: `"${r.name}" has no skeleton yet. Its standing picture is ${r.size.join("x")}; it looks like: ${r.body} (${r.body_name}). Call cut_skeleton without nothing_new.`, images: [r.png] };
      const unsure = r.guessed && !r.guessed.sure ? ` (guessed, not sure: ${r.guessed.why}; another one: "body")` : "";
      return {
        text: `"${r.name}": ${look ? "cut as" : `${r.text}, as`} ${r.body} (${r.body_name})${unsure}.\nFirst picture: the figure, and beside it the same in parts: numbers = parts, white dots = joints, ruler = places.\nParts: ${r.parts.map(p => `${p.n} ${p.id} (${p.name}) [${p.box.join(",")}]${p.z === null ? "" : ` z${p.z}`}`).join("; ")}${r.missing.length ? `\nNot in this picture: ${r.missing.map(p => p.id).join(", ")}` : ""}\nJoints: ${Object.entries(r.joints).map(([k, v]) => `${k} ${v.join(",")}`).join("; ")}${r.problems.length ? `\nPerhaps wrong, look there:\n${r.problems.map(p => `- ${p.text} [${p.box.join(",")}]`).join("\n")}` : "\nThe checker found nothing doubtful. Look yourself all the same."}${r.warnings?.length ? `\n${r.warnings.map(w => `- ${w}`).join("\n")}` : ""}${look ? "" : `\n${r.walk ? "Second picture: walking. " : ""}${r.feet_out?.length ? `The feet are turned to the viewer (${r.feet_out.join(", ")}) and there is no forward one to walk with: cut_skeleton with "feet": "draw" makes it. ` : ""}Something moves with the wrong part: cut_skeleton again with "paint". Actions: ${r.actions.map(x => `${x.id}/${one(x.name)}${x.motion_name ? ` = ${one(x.motion_name)}` : ""}`).join(", ")}. Next: look at the others, set_action for another motion, then export. To take it back: undo_last.`}`,
        images: [r.png, ...(r.walk ? [r.walk] : [])]
      };
    }
  },
  {
    name: "edit_frames", description: "Poses frames of an action one by one, adds, copies, deletes, moves frames, changes speed. Call it without changes first: shows the frames, their angles and how to change them. For a whole new motion: motion_guide. 逐帧改动作。",
    inputSchema: obj({
      character: WHO, action: ACT,
      changes: { type: "array", items: { type: "object" }, description: 'e.g. { "do": "pose", "frame": 3, "turn": { "arm_front_upper": -20 } }; the others are explained when you call it without changes' },
      fps: NUM, loop: ON, replace_edited: AGREED
    }, ["character", "action"]),
    async run(s, a, signal) {
      const r = await change(s, "frames", a.character, { action: a.action, changes: a.changes, fps: a.fps, loop: a.loop, replace_edited: a.replace_edited === true }, signal);
      return { text: `"${r.name}", ${r.action.id} (${r.action.name}): ${r.looked ? "" : `${r.text}. `}${r.action.frames} frames at ${r.action.fps} fps, ${r.action.loop ? "loops" : "plays once"}.${r.edited_by_user ? " The user posed these frames himself." : ""}\nTurning: degrees clockwise: a hanging arm or leg swings FORWARD (right) with minus, back with plus; the head nods down with plus. What hangs on a part turns with it. Pixels: x to the right, y DOWN.\nParts (hang on): ${r.parts.map(p => `${p.id}${p.on ? ` < ${p.on}` : ""}`).join(", ")}\n${r.poses.map((p, i) => `${i + 1}: ${JSON.stringify(p)}`).join("\n")}${r.looked ? `\n${CHANGES}` : "\nLook at the picture. To take it back: undo_last."}`, images: [r.png] };
    }
  },
  {
    name: "directions", description: "Front, back and other views of a character (4 or 8, left is mirrored). Without pictures and draw: shows what there is. draw right: the side view anew from the design, both feet pointing forward. The skeleton moves only the side views, draw_animation the others. 四方向 / 八方向。",
    inputSchema: obj({
      character: WHO, views: { type: "integer", enum: [4, 8] }, pictures: { type: "object", description: '{ "down": "c…" }: your own pictures. down = front, up = back' },
      draw: { type: "array", items: { type: "string" }, description: 'e.g. ["down", "up"] by the image service, one picture each' }, note: WORD, style: WORD, service: WORD, model: WORD,
      dry: yes("only show the prompts, free"), replace_drawn: AGREED, job: WORD
    }, ["character"]),
    async run(s, a, signal) {
      const { character, job, ...rest } = a, r = job ? s.saw(await s.pixel("/api/mcp/generated", { body: { job }, signal })) : await change(s, "directions", character, rest, signal), have = v => v.have.map(x => `${x.n} = ${x.direction}, looks ${x.looks}${x.mirrored ? " (mirrored)" : ""}`).join("; ");
      if (r.running) return `Still being drawn (${r.seconds} seconds so far), it goes on by itself. Call directions { "character": "${character}", "job": "${r.job}" } to wait.`;
      if (r.dry) return `Nothing was ordered. It would be ${r.count} picture${r.count === 1 ? "" : "s"} with ${r.model} of "${r.service}":\n${r.prompts.map(p => `${p.d}: ${p.prompt}`).join("\n\n")}`;
      if (r.looked) return { text: `"${r.name}" has: ${have(r)}.\nFor ${r.views} views still missing: ${r.missing.join(", ") || "nothing"}${r.missing.length ? ` (each is one picture: "draw", or "pictures", your own)` : ""}.`, images: r.png ? [r.png] : [] };
      return { text: `${r.paid ? `${r.paid} picture${r.paid === 1 ? "" : "s"} made (${r.model}, ${r.service}): ${r.got.join(", ")}. ` : ""}Done: ${r.text}.${r.errors?.length ? `\nDidn't work: ${r.errors.join("; ")}` : ""}${notes(r)}\nPicture: ${have(r)}. Check that every view is the same figure and really looks that way. To take it back: undo_last.`, images: [r.png] };
    }
  },
  {
    name: "effect_code", description: "New building blocks for effects as JavaScript: body (a whole drawn thing: beast, portal), texture (look of a slash), trait (what is done to it), element (particles). Only when effect_guide's blocks can't do it. action: guide (first), list, code, try (draws it, saves nothing), save, delete. 用代码写特效素材。",
    inputSchema: obj({ action: { type: "string", enum: ["guide", "list", "code", "try", "save", "delete"] }, kind: { type: "string", enum: ["body", "texture", "trait", "element"] }, id: str("code, delete: which one"), code: str("try: the whole module"), sound: yes("with a sound of its own (audioFx)"), draft: str("save: from try"), replace: yes("save: over the one read with \"code\"") }, ["action"]),
    async run(s, a, signal) {
      const need = (...n) => { for (const k of n) if (!a[k]) throw no(`effect_code: action "${a.action}" needs "${k}"`); }, at = "/api/pp/mcp/assets/";
      if (a.action === "guide") { need("kind"); const r = await s.vfx(`${at}guide?${q({ kind: a.kind, sound: a.sound ? "1" : "" })}`, { signal }); return `${r.text}\n\nNext: effect_code { "action": "try", "kind": "${a.kind}", "code": "…" } with the id ${r.id}.`; }
      if (a.action === "list") { const { items } = await s.vfx(`${at}list`, { signal }); return items.length ? items.map(i => `- ${i.kind} ${i.id}: "${one(i.name)}"${i.description ? `, ${one(i.description)}` : ""}${i.error ? ` (BROKEN: ${one(i.error)})` : ""}`).join("\n") : "There are none written by an AI yet. The built-in ones are in effect_guide."; }
      if (a.action === "code") { need("kind", "id"); const r = await s.vfx(`${at}code?${q({ kind: a.kind, id: a.id })}`, { signal }); s.read.set(`code|${r.kind}|${r.id}`, r.rev); return r.code; }
      if (a.action === "delete") { need("kind", "id"); const r = await s.vfx(`${at}remove`, { body: { kind: a.kind, id: a.id }, signal }); return `Deleted: ${r.kind} ${r.id} ("${one(r.name)}"). Effects that use it lose that part. To take it back: undo_last.`; }
      if (a.action === "try") {
        need("kind", "code");
        const r = await s.vfx(`${at}try`, { body: { kind: a.kind, code: a.code, sound: a.sound === true }, signal }).catch(err => { throw err.status === 422 ? no(`It doesn't pass:\n${err.message}\nCorrect the code and try again. Nothing was saved.`) : err; }), p = effectSheet(r, "body"), d = `code-${s.draft({ code: a.code, kind: r.kind, id: r.id, sound: a.sound === true })}`;
        return { text: `${d}: ${r.kind} ${r.id} "${one(r.name)}" passes all checks, ${r.count} frames at ${r.fps} fps.${r.kind === "body" ? "" : " Shown on a slash."}\nPicture: numbered frames around a grey figure, in white-box grey or its own colours. Not good yet: try again. Good: effect_code { "action": "save", "draft": "${d}" }.`, images: [p.png] };
      }
      need("draft");
      const d = s.drafts.get(String(a.draft).replace(/^code-/, "")), key = d && `code|${d.kind}|${d.id}`;
      if (!d?.code) throw no(`There is no draft "${a.draft}": action "try" gives you one.`);
      if (a.replace && !s.read.has(key)) throw no(`Read it first: effect_code { "action": "code", "kind": "${d.kind}", "id": "${d.id}" }.`);
      const r = await s.vfx(`${at}save`, { body: { kind: d.kind, code: d.code, sound: d.sound, ...(a.replace ? { replace: { id: d.id, rev: s.read.get(key) } } : {}) }, signal });
      s.read.set(`code|${r.kind}|${r.id}`, r.rev);
      return `${a.replace ? "Changed" : "Saved"}: ${r.kind} ${r.id} ("${one(r.name)}"). Use it in an effect: effect_guide lists it now, then try_effect. To take it back: undo_last.`;
    }
  }
];
