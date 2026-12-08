/**
 * New characters from nothing (routes: pixel/lib/mcp-make.mjs): a picture from the user's image service or one the other AI drew itself → real pixels → a character →
 * its skeleton. Every answer shows the picture. The long explanations are in character_guide, the list of tools is paid for in every conversation.
 */
import fs from "node:fs";
import path from "node:path";
import { no, change, q, one, str, WHO, obj, READ, parsed } from "./common.mjs";

const MINUTES = 11 * 60000, yes = description => ({ type: "boolean", description }), num = description => ({ type: "number", description }), PICTURE = str("name of a picture: r… (as it came) or c… (cleaned)");
const list = a => a.map(x => `${x.id} (${x.name})`).join(", "), notes = r => (r.notes?.length ? `\n${r.notes.map(n => `- ${n}`).join("\n")}` : "");

/** one picture file of his: only real pictures, nothing else is ever read */
function file(p) {
  const full = String(p).replace(/^file:\/\/\/?(?=[A-Za-z]:|\/)/, m => (m.endsWith("///") && process.platform !== "win32" ? "/" : "")).trim();
  if (!path.isAbsolute(full) || /^[\\/]{2}/.test(full)) throw no("Give the full path of a file on this computer, like D:\\pictures\\hero.png.");
  if (!/\.(png|jpe?g|webp)$/i.test(full)) throw no("Only picture files can be read: .png or .jpg.");
  let buf;
  try { const st = fs.statSync(full); if (!st.isFile()) throw no("That isn't a file."); if (st.size > 40 * 1024 * 1024) throw no("The file is bigger than 40 MB."); buf = fs.readFileSync(full); } catch (err) { throw err.expected ? err : no(`This file can't be read: ${full} (${err.code || err.message})`); }
  const type = buf.length > 12 && buf.readUInt32BE(0) === 0x89504e47 ? "png" : buf[0] === 0xff && buf[1] === 0xd8 ? "jpeg" : buf.toString("latin1", 8, 12) === "WEBP" ? "webp" : null;
  if (!type) throw no("The file is called a picture but isn't one.");
  if (type === "webp") throw no("This is a WebP picture. Only PNG and JPEG can be read here: convert it to PNG first.");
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
  if (r.running) return `The image service is still drawing (${r.seconds} seconds so far). It is paid for and goes on by itself. Call generate_image { "job": "${r.job}" } to wait for it: that costs nothing. Do NOT order it again.`;
  const images = r.images.flatMap(i => (i.png ? [i.png] : [])), few = r.got < r.asked ? ` Only ${r.got} of ${r.asked} came.` : "";
  return { text: `Used: ${r.asked} paid picture${r.asked === 1 ? "" : "s"} (${r.model}, ${r.service}, ${r.seconds} s).${few}\n${r.images.map(i => `- ${i.picture}${i.w ? `: ${i.w}x${i.h}` : ""}${i.unreadable ? " (kept, but can't be read here)" : ""}`).join("\n")}${r.errors.length ? `\nErrors: ${r.errors.join("; ")}` : ""}${r.note ? `\n${r.note}` : ""}\n${r.cleaned ? `${cleanedText(r.cleaned)} (second picture, with a ruler)\n${next(r.character)}` : r.cleaned_error ? `It couldn't be cleaned by itself: ${r.cleaned_error}` : "Pick the best one and call cleanup_image with its name."}`, images: [...images, ...(r.cleaned ? [r.cleaned.png] : [])] };
}

export const CHARACTER_TOOLS = [
  {
    name: "character_guide", annotations: READ, description: "How to make a new character from nothing, what picture is needed, what can be chosen (kinds, styles, image services, palettes, bodies), and how to draw one yourself. Read it before the first new character. 新人物怎么做。", inputSchema: obj({}),
    async run(s, _, signal) {
      const m = await s.pixel("/api/mcp/making", { signal }), chars = m.kinds.filter(k => k.character);
      return `A NEW CHARACTER, step by step
1. A picture of it, one of two ways:
   a) generate_image: the user's own image service draws it. EVERY PICTURE COSTS HIM MONEY: tell him first how many you are going to make (1 is normal). ${m.usual ? `It would use ${m.usual.model} of "${m.usual.service}".` : "He has no working image service at the moment: use b), or ask him to add one in the workbench (设置)."}
   b) import_image: you draw it yourself (free): with your own image tool (give the file path or base64), or in letters, one row of text per row of pixels (below). Or a picture the user has.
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
    name: "generate_image", description: "Draws a new picture with the user's own image service. EVERY PICTURE COSTS THE USER MONEY: tell him first how many you will make; 1 unless he wants more. For a character only describe who it is: side view, pixel look and background are added. Shows the picture and its cleaned version. 出图（花钱）。",
    inputSchema: obj({
      subject: str("what to draw, e.g. 拿双刀的兔子刺客，黑色兜帽"), kind: str('from character_guide, default "character"'), style: str("one of the user's styles"), count: { type: "integer", description: "1 to 4, default 1. Each one is paid" },
      references: { type: "array", items: { type: "string" }, description: "up to 4: picture names, names of assets, or file paths, to look similar" }, view: str("default: side for characters"), width: num("pixels of the finished sprite"), height: num("same"), colors: num("about how many"), outline: yes("dark outline"),
      prompt: str("the whole prompt in your own words instead of the built one"), service: str("default: the one he used last"), model: str("same"), dry: yes("true = only show the prompt, the service and the count, costs nothing"), job: str("wait for a picture that was still being drawn; nothing else is needed then")
    }),
    async run(s, a, signal) {
      if (a.job) return made(await s.pixel("/api/mcp/generated", { body: { job: a.job }, signal }));
      if (!a.subject && !a.prompt) throw no('generate_image: say in "subject" what to draw.');
      const { job: _, references, ...rest } = a, refs = references?.map(r => (/^[rc]\d{8}_/.test(r) || !/[\\/]|^data:/.test(r) ? r : given(r)));
      const r = await s.pixel("/api/mcp/generate", { body: { ...rest, ...(refs ? { references: refs } : {}) }, signal, ms: MINUTES });
      if (a.dry) return `Nothing was ordered. It would make ${r.count} picture${r.count === 1 ? "" : "s"} (paid) with ${r.model} of "${r.service}", ${r.size}, ${r.references} reference pictures. The prompt:\n${r.prompt}`;
      return made(r);
    }
  },
  {
    name: "import_image", description: "Brings in a picture you drew yourself or one the user has, free of charge: a PNG or JPEG file (full path), base64, or pixel art written in letters. Small pictures (up to 160 pixels) are taken as real pixels, unchanged; bigger ones are cleaned. 自己画的图、现成的图。",
    inputSchema: obj({ image: str("full path of a .png or .jpg on this computer, or base64"), pixels: { type: "object", description: '{ "colors": { "k": "#1a1c2c" }, "rows": ["..kk..", …] }, "." = transparent' }, subject: str("what it is"), kind: str('default "character"'), style: str("take the colors of this style") }),
    async run(s, a, signal) {
      if (!a.image === !a.pixels) throw no('import_image: give either "image" (file path or base64) or "pixels" (drawn in letters).');
      const r = await s.pixel("/api/mcp/import", { body: { ...(a.pixels ? { pixels: parsed(a.pixels) } : { png: given(a.image) }), subject: a.subject, kind: a.kind, style: a.style }, signal });
      return { text: `Taken in as ${r.picture} (${r.w}x${r.h}${r.real_pixels ? ", real pixels, unchanged" : ""}).\n${r.cleaned ? `${r.real_pixels ? `Ready as "${r.cleaned.picture}": ${r.cleaned.w}x${r.cleaned.h}, ${r.cleaned.colors} colors.${notes(r.cleaned)}` : cleanedText(r.cleaned)}\n${next(r.character)}` : `It couldn't be cleaned by itself: ${r.cleaned_error}`}`, images: [...(r.png ? [r.png] : []), ...(r.cleaned ? [r.cleaned.png] : [])] };
    }
  },
  {
    name: "cleanup_image", description: "Turns a drawn picture into real pixels, with the settings you give (the rest as before), or changes pixels of a cleaned one (paint, mirror). Free, as often as you like; each try gives a new name. Shows the result with a ruler. 整理成真像素。",
    inputSchema: obj({
      picture: PICTURE, height: num("how many pixels high the figure is to be"), pixel_size: { type: ["number", "string"], description: '"auto" or the width of one pixel in the original' }, colors: num("at most so many, 0 = all"), merge: num("0 to 80: join similar colors"), palette: { type: ["string", "array"], description: 'palette id, "auto" or hex colors' },
      background: { type: "string", enum: ["remove", "keep"] }, background_tolerance: num("5 to 120, default 40: higher removes more"), remove_single_pixels: yes("default true"), outline: { type: ["boolean", "string"], description: "true or a color: add a 1 pixel outline" }, trim: yes("cut off the empty border"), canvas: { type: "array", items: { type: "number" }, description: "[width, height]" }, align: { type: "string", enum: ["center", "bottom"] },
      mirror: yes("turn left and right around"), paint: { type: "array", items: { type: "object" }, description: 'pixels by the ruler: [{ "color": "#rrggbb" ("" erases), "box": [x0, y0, x1, y1] or "pixels": [[x, y], …] }]' }
    }, ["picture"]),
    async run(s, a, signal) { const r = await s.pixel("/api/mcp/cleanup", { body: a, signal }); return { text: `${cleanedText(r)}\nColors: ${r.palette.map(c => `#${c}`).join(" ")}\nNext: save_character with "${r.picture}", or change more.`, images: [r.png] }; }
  },
  {
    name: "save_character", description: "Saves a cleaned picture in the user's library as a new character (next: cut_skeleton), or with another kind as a prop, weapon, icon … 存成人物 / 素材。",
    inputSchema: obj({ picture: PICTURE, name: str("what the user will call it"), faces: { type: "string", enum: ["right", "left"], description: "where the figure looks in the picture; left is turned around" }, kind: str("default: as it was made"), tags: { type: "array", items: { type: "string" } } }, ["picture", "name"]),
    async run(s, a, signal) {
      const r = await s.pixel("/api/mcp/save", { body: a, signal });
      return { text: `Saved: "${r.name}" (id ${r.id}), ${r.w}x${r.h}.${r.twins ? ` There ${r.twins === 1 ? "is another one" : `are ${r.twins} others`} with this name: use the id from now on.` : ""} ${r.character ? `Next: cut_skeleton { "character": "${r.id}" }.` : "It is in the library."} To take it back: undo_last.`, images: [r.png] };
    }
  },
  {
    name: "cut_skeleton", description: "Gives a character its skeleton: cuts the standing picture into parts and sets the joints, by itself. Then it can walk, stand, attack and die. Call it again with paint / joints to correct what is wrong, or with nothing_new to only look. Shows the parts (numbered, with joints and a ruler) and how it walks. 分骨骼。",
    inputSchema: obj({
      character: WHO, body: { type: "string", enum: ["human", "dragon", "beast", "flyer", "slime", "snake", "spider"], description: "default: what it looks like. human = anything with head, arms and two legs" },
      paint: { type: "array", items: { type: "object" }, description: 'give pixels to another part: [{ "part": "arm_front_lower", "box": [x0, y0, x1, y1] or "pixels": [[x, y], …] }]. front = near side' }, joints: { type: "object", description: '{ "knee_front": [x, y] }' },
      restart: yes("cut by itself again, forget corrections"), nothing_new: yes("only show how it is cut now"), replace_edited: yes("only after the user agreed to lose what he corrected himself")
    }, ["character"]),
    async run(s, a, signal) {
      const look = a.nothing_new === true, r = look ? s.saw(await s.pixel(`/api/mcp/cut?${q({ who: a.character })}`, { signal })) : await change(s, "cut", a.character, { body: a.body, paint: a.paint, joints: a.joints, restart: a.restart, replace_edited: a.replace_edited === true }, signal);
      if (r.none) return { text: `"${r.name}" has no skeleton yet. Its standing picture is ${r.size.join("x")}; it looks like: ${r.body} (${r.body_name}). Call cut_skeleton without nothing_new.`, images: [r.png] };
      const unsure = r.guessed && !r.guessed.sure ? ` (guessed, not sure: ${r.guessed.why}; another one: "body")` : "";
      return {
        text: `"${r.name}": ${look ? "cut as" : `${r.text}, as`} ${r.body} (${r.body_name})${unsure}.\nFirst picture: the figure, and beside it the same in parts: numbers = parts, white dots = joints, ruler = places.\nParts: ${r.parts.map(p => `${p.n} ${p.id} (${p.name}) [${p.box.join(",")}]`).join("; ")}${r.missing.length ? `\nNot in this picture: ${r.missing.map(p => p.id).join(", ")}` : ""}\nJoints: ${Object.entries(r.joints).map(([k, v]) => `${k} ${v.join(",")}`).join("; ")}${r.problems.length ? `\nPerhaps wrong, look there:\n${r.problems.map(p => `- ${p.text} [${p.box.join(",")}]`).join("\n")}` : "\nThe checker found nothing doubtful. Look yourself all the same."}${r.warnings?.length ? `\n${r.warnings.map(w => `- ${w}`).join("\n")}` : ""}${look ? "" : `\n${r.walk ? "Second picture: walking. " : ""}Something moves with the wrong part: cut_skeleton again with "paint". Actions: ${r.actions.map(x => `${x.id}/${one(x.name)}${x.motion_name ? ` = ${one(x.motion_name)}` : ""}`).join(", ")}. Next: look at the others, set_action for another motion, then export. To take it back: undo_last.`}`,
        images: [r.png, ...(r.walk ? [r.walk] : [])]
      };
    }
  }
];
