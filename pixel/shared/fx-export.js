/**
 * Effects fired from keyframes (shared/fx.js) in the engine exports: used by sprite-export.js and atlas.js, only when an animation has some.
 * Contract: docs/动画特效-接口约定.md, section 4. Pure ESM, browser + Node.
 *
 * prepareFx(anims, effects) → { effects, anims: Map animation → [fire], warnings } | null
 *   anims    [{ id, fps, loop, count, fx: [baked entry, its points in frame pixels { x, y, angle, flip }] }]
 *   effects  Map key → { clip, front: rgba strip, back: rgba strip | null, wav: bytes | null }
 *   effect   { id, key, name, w, h, count, fps, loop, hit, path, speed, angle, sec, front, back, wav }   each effect once, however often it is used
 *            Played faster, cut or several times (fx-play.js) it is an effect of its own, with its own fps and count: nobody who plays it has to know.
 *            order = which picture of front / back is shown when, pics = how many there are (only when they are shown again: else every one once, count of them)
 *   fire     { id, effect: id, start (frames), hit (frames), follow, loop, scale, sound, ox, oy, points }
 *            scale may be a fraction (0.25 … 8); mirrored by him or by the side he looks to: all of it is in angle and flip of the points
 *            ox, oy = the point of the cell (its own pixels) that goes onto the point of the figure
 * The rest makes the files of one engine from that. How a cell is drawn is the same everywhere (and the same as in the editor):
 *   translate(point + flight) · rotate(angle) · scale(flip ? −scale : scale, scale) · translate(−ox, −oy)
 * back pictures behind everything of the figure, front pictures over everything. Several at once: in the order of the list, later ones over earlier ones
 * (whenever they were fired), of the same one the newest on top.
 */
import { timeFx, layerStrips, fxOrigin, fxPlay, fxWav } from "./fx.js";
import { asciiId, hash128, unityTextureMeta, mirrorRgba, patchText } from "./sprite-export.js";

const num = v => +(+v).toFixed(6) || 0;
/** names go into scripts of four languages: nothing in them may end a string or a line */
const plain = s => String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029"\\]/g, " ").trim();
const metaFor = (guid, importer) => `fileFormatVersion: 2\nguid: ${guid}\n${importer}:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`;

export function prepareFx(anims, effects) {
  const used = new Map(), ids = new Set(), out = new Map(), gone = new Map();
  const idFor = (key, layer, p) => {
    const base = (asciiId(key.replace(/^.*[:/]/, "").replace(/\.vfx\.json$/, ""), "").toLowerCase().slice(0, 40) || `fx_${hash128(key).slice(0, 6)}`) + (layer ? `_${layer === "front" ? "over" : "behind"}` : "") + (p.played ? `${p.pace === 1 ? "" : `_x${String(p.pace).replace(".", "_")}`}${p.long < p.clipCount ? "_cut" : ""}${p.count > p.long ? "_again" : ""}` : "");
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}_${n}`;
    ids.add(id);
    return id;
  };
  for (const a of anims) {
    const fires = [];
    for (const e of a.fx || []) {
      const fx = effects?.get(e.effect);
      if (!fx) { gone.set(e.effect, e.name || e.effect); continue; }
      const made = fx.clip, c = fxPlay(made, e, { fps: a.fps }), t = timeFx(e, made, { fps: a.fps }), m = c.marks[e.mark] || c.marks.part, s = e.scale;
      // (all of it in front or behind: other pictures, so an effect of its own)
      const as = `${e.layer ? `${e.effect}#${e.layer}` : e.effect}${c.played ? `#${c.from}|${c.long}|${c.fps}|${c.count}|${c.loop}` : ""}`, part = strip => (strip && c.played && c.long < c.clipCount ? cutStrip(strip, made, c.from, c.long) : strip), pics = layerStrips(fx.back, fx.front, e.layer);
      if (!used.has(as)) used.set(as, {
        id: idFor(e.effect, e.layer, c), key: e.effect, name: plain(c.name), w: c.w, h: c.h, count: c.count, fps: c.fps, loop: Boolean(c.loop), hit: c.hitFrame, wav: null,
        path: c.travel ? c.travel.path : null, speed: c.travel?.speed || 0, angle: c.travel?.angle || 0, sec: c.travel?.sec || 0, front: part(pics.front) || new Uint8ClampedArray(part(pics.back).length), back: part(pics.back),
        ...(c.played && c.count !== c.long ? { pics: c.long, order: c.order.map(i => i - c.from) } : {})
      });
      const eff = used.get(as);
      if (e.sound && fx.wav) eff.wav ||= fxWav(fx.wav, made, e, { fps: a.fps });
      fires.push({
        id: e.id, effect: eff.id, start: t.start, hit: t.hit, follow: e.follow && e.points.length === a.count, loop: eff.loop, scale: s, sound: Boolean(e.sound && fx.wav),
        ox: num(fxOrigin(m.x, s)), oy: num(fxOrigin(m.y, s)), points: e.points.map(p => ({ x: num(p.x), y: num(p.y), angle: num(p.angle), flip: Boolean(p.flip) }))
      });
    }
    if (fires.length) out.set(a.id, fires);
  }
  const warnings = [...gone.values()].map(n => `特效「${n}」的画面拿不到，没有导出来。打开特效工作台（还在不在也看一眼）再导一次就好。`);
  return used.size || warnings.length ? { effects: [...used.values()], anims: out, warnings } : null;
}

/** some pictures of a strip */
function cutStrip(strip, clip, from, count) {
  const out = new Uint8ClampedArray(clip.w * count * clip.h * 4), row = clip.w * count * 4;
  for (let y = 0; y < clip.h; y++) { const s = (y * clip.w * clip.count + from * clip.w) * 4; out.set(strip.subarray(s, s + row), y * row); }
  return out;
}
/** how many pictures an effect has, and which one is shown as number i */
const picsOf = e => e.pics || e.count, picAt = (e, i) => (e.order ? e.order[i] : i);

/** the cells of a strip in a grid that is about square: { w, h, cols, at(i) → [x, y], draw(strip) → rgba } */
function gridOf(e, gap) {
  const n = picsOf(e), cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * (e.h + gap) / (e.w + gap))))), rows = Math.ceil(n / cols), w = cols * (e.w + gap) - gap, h = rows * (e.h + gap) - gap;
  const at = i => [(i % cols) * (e.w + gap), Math.floor(i / cols) * (e.h + gap)];
  return { w, h, cols, at, draw: strip => { const out = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < n; i++) copyCell(strip, e, i, out, w, ...at(i)); return out; } };
}
function copyCell(strip, e, i, out, w, x, y) {
  for (let r = 0; r < e.h; r++) { const s = (r * e.w * picsOf(e) + i * e.w) * 4; out.set(strip.subarray(s, s + e.w * 4), ((y + r) * w + x) * 4); }
}
const layersOf = e => (e.back ? ["front", "back"] : ["front"]);

/** what it says about the effects in every README, after the line that introduces them */
export function fxReadme(fx) {
  const by = new Map(fx.effects.map(e => [e.id, e]));
  return [...fx.anims].map(([anim, fires]) => `  ${anim}：${fires.map(f => { const e = by.get(f.effect); return `第 ${Math.floor(f.start + 1e-3) + 1} 帧发「${e.name}」${e.path ? "（会飞）" : ""}${f.loop ? "（一直转，动作结束就停）" : ""}${f.follow ? "（跟着走）" : ""}${f.hit === null || f.loop ? "" : `，第 ${Math.floor(f.hit + 1e-3) + 1} 帧打中`}`; }).join("；")}`);
}

// ─── generic ───────────────────────────────────────────────────────────────────

export const FX_SPACE = "fx (effects fired by an animation): start / startTime = when it starts (frames, may be between two / seconds from the start of the animation), hit / hitTime = when it hits; points: where, frame pixels from the frame's top-left corner, y down: one point = it stays where it was fired, one per animation frame = it follows the figure. Show cell floor((time - startTime) * effect.fps) of the effect. Draw a cell: translate(x + fly.x, y + fly.y) · rotate(angle, degrees clockwise) · scale(flip ? -scale : scale, scale) · translate(-origin.x, -origin.y), the back picture behind the whole figure, the front picture over it. Effects with loop = true go round until the animation ends (only one at a time); the others play to their end, also when the animation is over, and a looping animation fires them again every round. Flying effects (path): every cell has the head on the origin, fly = path[cell], scaled, mirrored and turned like the cell, then rounded to whole pixels (halves away from zero); direction and speed (pixels per second, for the effect drawn facing right) are there for a game that moves it itself";

/** → { files, anims: name of the animation → what goes into its json, effects: … } */
export function genericFx(fx, anims, { dir, gap, scale, upscale }) {
  const files = [], list = {};
  for (const e of fx.effects) {
    const g = gridOf(e, gap), name = `fx_${e.id}`, pics = {};
    for (const L of layersOf(e)) {
      pics[L] = `${name}_${L}.png`;
      const rgba = g.draw(e[L]);
      files.push({ path: `${dir}/fx/${pics[L]}`, kind: "image", width: g.w, height: g.h, rgba });
      if (scale > 1) files.push({ path: `${dir}/fx/${name}_${L}_x${scale}.png`, kind: "image", width: g.w * scale, height: g.h * scale, rgba: upscale(rgba, g.w, g.h, scale) });
    }
    if (e.wav) files.push({ path: `${dir}/fx/${name}.wav`, kind: "audio", data: e.wav });
    const pixelEffect = {
      name: e.name, fps: e.fps, frames: e.count, loop: e.loop, cell: { w: e.w, h: e.h }, layers: { back: pics.back || null, front: pics.front }, hitFrame: e.hit, sound: e.wav ? `${name}.wav` : null,
      ...(e.path ? { path: e.path.map(([x, y]) => ({ x, y })), speed: e.speed, direction: e.angle, flySeconds: e.sec } : {})
    };
    files.push({
      path: `${dir}/fx/${name}.json`, kind: "text", text: JSON.stringify({
        frames: Array.from({ length: e.count }, (_, i) => { const [x, y] = g.at(picAt(e, i)); return { filename: `${name}_${i}`, frame: { x, y, w: e.w, h: e.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: e.w, h: e.h }, sourceSize: { w: e.w, h: e.h }, duration: Math.round(1000 / e.fps) }; }),
        meta: { app: "PixelPipeline", image: pics.front, format: "RGBA8888", size: { w: g.w, h: g.h }, scale: "1", pixelEffect }
      }, null, 2)
    });
    list[e.id] = { name: e.name, file: `fx/${name}.json` };
  }
  const of = a => fx.anims.get(a.id)?.map(f => ({ id: f.id, effect: f.effect, start: f.start, startTime: num(f.start / a.fps), hit: f.hit, hitTime: f.hit === null ? null : num(f.hit / a.fps), follow: f.follow, loop: f.loop, scale: f.scale, sound: f.sound, origin: { x: f.ox, y: f.oy }, points: f.points }));
  return { files, fxOf: of, effects: list };
}

// ─── Godot 4 ───────────────────────────────────────────────────────────────────

const gd = v => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** the script of the node "Fx" and the pictures beside it. anims: names as in the SpriteFrames */
export function godotFx(fx, { dir, stem, title, gap }) {
  // (only an effect that shows its pictures more than once needs to say which one comes when)
  const files = [], again = fx.effects.some(e => e.order);
  const effects = fx.effects.map(e => {
    const g = gridOf(e, gap), name = `${stem}_${e.id}`;
    for (const L of layersOf(e)) files.push({ path: `${dir}/${name}_${L}.png`, kind: "image", width: g.w, height: g.h, rgba: g.draw(e[L]) });
    if (e.wav) files.push({ path: `${dir}/${name}.wav`, kind: "audio", data: e.wav });
    return `\t"${e.id}": {"title": ${JSON.stringify(e.name)}, "front": preload("${name}_front.png"), "back": ${e.back ? `preload("${name}_back.png")` : "null"}, "sound": ${e.wav ? `preload("${name}.wav")` : "null"},
\t\t"cell": Vector2(${e.w}, ${e.h}), "step": Vector2(${e.w + gap}, ${e.h + gap}), "columns": ${g.cols}, "count": ${e.count}, "fps": ${gd(num(e.fps))}, "loop": ${e.loop}, "hit": ${e.hit},${again ? ` "order": [${(e.order || []).join(", ")}],` : ""}
\t\t"path": [${(e.path || []).map(p => `Vector2(${p.join(", ")})`).join(", ")}], "speed": ${gd(e.speed)}, "direction": ${gd(e.angle)}},`;
  });
  const fires = [...fx.anims].map(([anim, list]) => `\t"${anim}": [\n${list.map(f => `\t\t{"id": "${f.id}", "effect": "${f.effect}", "start": ${gd(f.start)}, "follow": ${f.follow}, "scale": ${gd(f.scale)}, "sound": ${f.sound}, "origin": Vector2(${f.ox}, ${f.oy}),\n\t\t\t"points": [${f.points.map(p => `[${gd(p.x)}, ${gd(p.y)}, ${gd(p.angle)}, ${p.flip}]`).join(", ")}]},`).join("\n")}\n\t],`);
  files.push({
    path: `${dir}/${stem}.gd`, kind: "text", text: `extends Node2D
## Effects of ${title}, fired by its animations — generated by PixelPipeline.
## Scene: AnimatedSprite2D (the body) → FxBack (Node2D, first, show_behind_parent: what is drawn behind the figure) → Hand → Front →
## Fx (this node, last: what is drawn over the figure). Nothing to call: it watches the body and shows the effects at the right moment,
## in the right place, also with flip_h, a scaled body or another speed_scale.
## fx_started / fx_hit / fx_ended tell the game what happens. info = {id, effect, title, animation, position (global), direction (Vector2, the way
## it flies or points), speed (pixels per second, 0 = it doesn't fly), node (the Sprite2D in front, null while fly is off)}.

signal fx_started(info: Dictionary)
signal fx_hit(info: Dictionary)
signal fx_ended(info: Dictionary)

## off: flying effects are not drawn, the game makes its own projectile in fx_started (position, direction, speed)
@export var fly := true
@export var sounds := true

const EFFECTS := {
${effects.join("\n")}
}

# animation → what it fires. start: frames from its beginning; points: [x, y, angle, flip], frame pixels from the top-left corner, y down
# (one point: it stays where it was fired; one per frame: it follows)
const FIRES := {
${fires.join("\n")}
}

var _shots: Array[Dictionary] = []
var _back: Node2D = null
var _anim := ""
var _pos := -1.0
var _looped := false


func _ready() -> void:
\tvar body := get_parent() as AnimatedSprite2D
\tif body == null:
\t\treturn
\tbody.animation_looped.connect(func() -> void: _looped = true)
\t_back = body.get_node_or_null("FxBack") as Node2D
\tif _back == null:
\t\t_back = Node2D.new()
\t\t_back.name = "FxBack"
\t\t_back.show_behind_parent = true
\t\tbody.add_child.call_deferred(_back)
\t\tbody.move_child.call_deferred(_back, 0)


func _exit_tree() -> void:
\tfor s in _shots:
\t\t_remove(s)
\t_shots.clear()


func _process(delta: float) -> void:
\tvar body := get_parent() as AnimatedSprite2D
\tif body == null or body.sprite_frames == null or _back == null:
\t\treturn
\tfor s in _shots:
\t\ts.age += delta * s.pace
\t_watch(body)
\tfor s in _shots.duplicate():
\t\t_show(body, s)


# how far the body's animation is, and what starts between the last look and now
func _watch(body: AnimatedSprite2D) -> void:
\tvar anim := String(body.animation)
\tvar pos := body.frame + body.frame_progress
\tvar looped := _looped
\t_looped = false
\tif not body.sprite_frames.has_animation(body.animation):
\t\treturn
\tvar count := float(body.sprite_frames.get_frame_count(body.animation))
\tvar from := _pos
\tif not body.is_playing() and (anim != _anim or pos < from):
\t\t# stopped: the next play() starts it anew
\t\t_end_loops()
\t\t_anim = ""
\t\treturn
\tif anim != _anim:
\t\t_end_loops()
\t\tfrom = -1.0
\telif pos < from:
\t\tif looped:
\t\t\t_fire(body, anim, from, count, count + pos)
\t\telse:
\t\t\t_end_loops()
\t\tfrom = -1.0
\t_anim = anim
\t_pos = pos
\tif body.get_playing_speed() >= 0.0:
\t\t_fire(body, anim, from, pos + 0.001, pos)
\tif not body.sprite_frames.get_animation_loop(body.animation) and pos >= count - 0.001 and not body.is_playing():
\t\t_end_loops()


func _fire(body: AnimatedSprite2D, anim: String, from: float, to: float, now: float) -> void:
\tvar order := -1
\tfor f in FIRES.get(anim, []):
\t\torder += 1
\t\tif f.start <= from + (0.001 if from >= 0.0 else 0.0) or f.start > to:
\t\t\tcontinue
\t\tvar e: Dictionary = EFFECTS[f.effect]
\t\tif e.loop and _shots.any(func(s: Dictionary) -> bool: return s.fire == f and not s.over):
\t\t\tcontinue
\t\tvar flies: bool = not e.path.is_empty()
\t\tvar pace := absf(body.get_playing_speed())
\t\tvar s := {
\t\t\t"fire": f, "effect": e, "anim": anim, "age": maxf(0.0, now - f.start) / maxf(0.001, body.sprite_frames.get_animation_speed(anim)),
\t\t\t"pace": pace if pace > 0.0 else 1.0, "over": false, "hit": e.hit < 0, "round": 0, "world": body.global_transform, "front": null, "back": null, "info": {},
\t\t}
\t\ts.point = _point(body, f, body.frame)
\t\tvar dir := Vector2.from_angle(deg_to_rad(e.direction))
\t\tif s.point[2]:
\t\t\tdir.x = -dir.x
\t\tif fly or not flies:
\t\t\ts.front = _sprite(e.front, f, self, order)
\t\t\tif e.back != null:
\t\t\t\ts.back = _sprite(e.back, f, _back, order)
\t\ts.info = {
\t\t\t"id": f.id, "effect": f.effect, "title": e.title, "animation": anim, "position": s.world * (s.point[0] as Vector2),
\t\t\t"direction": s.world.basis_xform(dir.rotated(s.point[1])).normalized(), "speed": e.speed * f.scale * s.world.get_scale().y, "node": s.front,
\t\t}
\t\t_shots.append(s)
\t\t_sound(s)
\t\tfx_started.emit(s.info)


# order: where it is in the list. Later ones lie over earlier ones, whenever they were fired
func _sprite(tex: Texture2D, f: Dictionary, parent: Node2D, order: int) -> Sprite2D:
\tvar n := Sprite2D.new()
\tn.texture = tex
\tn.centered = false
\tn.offset = -f.origin
\tn.region_enabled = true
\tn.set_meta("order", order)
\tparent.add_child(n)
\tfor c in parent.get_children():
\t\tif c.get_meta("order", -1) > order:
\t\t\tparent.move_child(n, c.get_index())
\t\t\tbreak
\treturn n


func _sound(s: Dictionary) -> void:
\tif not sounds or not s.fire.sound or s.effect.sound == null:
\t\treturn
\tvar p := AudioStreamPlayer2D.new()
\tp.stream = s.effect.sound
\tp.finished.connect(p.queue_free)
\tadd_child(p)
\tp.global_position = s.info.position
\tp.play()


# a point of the body's frame → [position, angle (radians), flip] in the body's own space (like the Hand script)
func _point(body: AnimatedSprite2D, f: Dictionary, frame: int) -> Array:
\tvar p: Array = f.points[clampi(frame, 0, f.points.size() - 1) if f.follow else 0]
\tvar tex := body.sprite_frames.get_frame_texture(body.animation, body.frame)
\tvar size: Vector2 = tex.get_size() if tex != null else Vector2.ZERO
\tvar x: float = p[0]
\tvar angle: float = p[2]
\tvar flip: bool = p[3]
\tif body.flip_h:
\t\tx = size.x - x
\t\tangle = -angle
\t\tflip = not flip
\tvar ofs: Vector2 = body.offset
\tif body.centered:
\t\tofs -= size / 2
\tif body.get_viewport() != null and body.get_viewport().is_snap_2d_transforms_to_pixel_enabled():
\t\tofs = (ofs + Vector2(0.5, 0.5)).floor()
\treturn [ofs + Vector2(x, p[1]), deg_to_rad(angle), flip]


func _show(body: AnimatedSprite2D, s: Dictionary) -> void:
\tvar e: Dictionary = s.effect
\tvar f: Dictionary = s.fire
\tvar i := int(floor(s.age * e.fps + 0.001))
\tif not s.hit and i >= e.hit:
\t\ts.hit = true
\t\tfx_hit.emit(s.info)
\tif s.over or (not e.loop and i >= e.count):
\t\t_shots.erase(s)
\t\t_remove(s)
\t\tfx_ended.emit(s.info)
\t\treturn
\tvar turn: int = i / int(e.count)
\tif turn != s.round:
\t\ts.round = turn
\t\t_sound(s)
\ti = i % int(e.count)
\t# following: on the body, on the point of its frame; otherwise it stays where it was fired, wherever the body goes
\tif f.follow:
\t\ts.world = body.global_transform
\t\tif String(body.animation) == s.anim:
\t\t\ts.point = _point(body, f, body.frame)
\tvar at: Vector2 = s.point[0]
\tvar flip: float = -1.0 if s.point[2] else 1.0
\tif not e.path.is_empty():
\t\tvar d: Vector2 = e.path[i] * f.scale
\t\tat += Vector2(d.x * flip, d.y).rotated(s.point[1]).round()
\tvar t := Transform2D(s.point[1], Vector2(flip * f.scale, f.scale), 0.0, at)
\ts.info.position = s.world * at
${again ? "\tvar c: int = i if e.order.is_empty() else int(e.order[i])\n" : ""}\tfor n in [s.front, s.back]:
\t\tif n != null:
\t\t\tn.region_rect = Rect2(Vector2(${again ? "c % int(e.columns), c / int(e.columns)" : "i % int(e.columns), i / int(e.columns)"}) * e.step, e.cell)
\t\t\tn.global_transform = s.world * t


func _end_loops() -> void:
\tfor s in _shots:
\t\tif s.effect.loop:
\t\t\ts.over = true


func _remove(s: Dictionary) -> void:
\tfor n in [s.front, s.back]:
\t\tif n != null and is_instance_valid(n):
\t\t\tn.queue_free()
`
  });
  return files;
}

/** the scene nodes: FxBack goes before Hand and Front, Fx after them */
export const GODOT_FX_BACK = `\n[node name="FxBack" type="Node2D" parent="."]\nshow_behind_parent = true\n`;
export const godotFxNode = ext => `\n[node name="Fx" type="Node2D" parent="."]\nscript = ExtResource("${ext}")\n`;

export const godotFxReadme = (fx, scene, script) => [
  ``, `特效：${scene} 里已经搭好了，播动画就会在那一帧自己放出来，位置、前后、朝左朝右都对，有声音的带声音。什么都不用写。`, ...fxReadme(fx),
  `  人物下面多了两个节点：FxBack（排第一个，画在人物后面的部分）、Fx（排最后，挂着 ${script}，画在人物前面的部分）。自己做的 AnimatedSprite2D 也能用：加一个 Node2D 叫 Fx，排在最后，挂上 ${script} 就行。`,
  `  会飞的特效自己会飞出去。想让游戏自己管子弹：把 Fx 的 fly 关掉，连 fx_started 信号，里面有位置 position、方向 direction、速度 speed（像素/秒）。`,
  `  打中的那一刻发 fx_hit 信号（掉血、震屏放这里），放完发 fx_ended。不要声音就把 sounds 关掉。`
];

// ─── Unity ─────────────────────────────────────────────────────────────────────

/** a C# class name of its own for every export: two characters in one project don't clash */
export const unityFxClass = id => `${/^[A-Za-z]/.test(id) ? "" : "Fx_"}${id}Fx`;

/** the events of a clip written by unityAnim / atlas unityClip. first: number of its first fire in the component's list */
export function addUnityFxEvents(clip, fires, fps, first) {
  const from = "  m_Events: []\n";
  if (!clip.includes(from)) throw new Error("Unity 动画模板里找不到「m_Events」");
  const ev = fires.map((f, i) => ({ f, i: first + i })).sort((a, b) => a.f.start - b.f.start || a.i - b.i);
  return clip.replace(from, () => `  m_Events:\n${ev.map(({ f, i }) => `  - time: ${num(f.start / fps)}\n    functionName: PixelFx\n    data: ${f.effect}\n    objectReferenceParameter: {fileID: 0}\n    floatParameter: 0\n    intParameter: ${i}\n    messageOptions: 1\n`).join("")}`);
}

/**
 * Pictures, sound and the script. → { files, script: guid, component(body) → text of the MonoBehaviour for a prefab }
 * seed: something of this export only (ids stay the same when it is exported again).
 */
export function unityFx(fx, { dir, id, ppu, gap, seed }) {
  const files = [], cls = unityFxClass(id), script = hash128(`pixelpipeline:fx-script:${seed}`), refs = new Map();
  for (const e of fx.effects) {
    const g = gridOf(e, gap), pics = {};
    for (const L of layersOf(e)) {
      const stem = `${id}_fx_${e.id}_${L}`, guid = hash128(`pixelpipeline:fx-tex:${seed}:${e.id}:${L}`);
      // (the pivot is the top-left corner: where it goes is worked out in pixels from there)
      const sprites = Array.from({ length: picsOf(e) }, (_, i) => { const [x, y] = g.at(i); return { name: `${stem}_${i}`, x, y: g.h - y - e.h, w: e.w, h: e.h, internalId: 21300000 + i * 2, spriteId: hash128(`pixelpipeline:fx:${seed}:${e.id}:${L}:${i}`), pivot: { x: 0, y: 1 } }; });
      files.push({ path: `${dir}/fx/${stem}.png`, kind: "image", width: g.w, height: g.h, rgba: g.draw(e[L]) });
      files.push({ path: `${dir}/fx/${stem}.png.meta`, kind: "text", text: unityTextureMeta({ guid, sprites, single: false, ppu, texW: g.w, texH: g.h, pivot: "center" }) });
      pics[L] = Array.from({ length: e.count }, (_, i) => `{fileID: ${sprites[picAt(e, i)].internalId}, guid: ${guid}, type: 3}`);
    }
    let sound = "{fileID: 0}";
    if (e.wav) {
      const guid = hash128(`pixelpipeline:fx-wav:${seed}:${e.id}`);
      files.push({ path: `${dir}/fx/${id}_fx_${e.id}.wav`, kind: "audio", data: e.wav });
      files.push({ path: `${dir}/fx/${id}_fx_${e.id}.wav.meta`, kind: "text", text: metaFor(guid, "AudioImporter").replace("  userData", "  serializedVersion: 6\n  defaultSettings:\n    loadType: 0\n    sampleRateSetting: 0\n    sampleRateOverride: 44100\n    compressionFormat: 1\n    quality: 1\n    conversionMode: 0\n  platformSettingOverrides: {}\n  forceToMono: 0\n  normalize: 1\n  preloadAudioData: 1\n  loadInBackground: 0\n  ambisonic: 0\n  3D: 1\n  userData") });
      sound = `{fileID: 8300000, guid: ${guid}, type: 3}`;
    }
    refs.set(e.id, { pics, sound });
  }
  files.push({ path: `${dir}/${cls}.cs`, kind: "text", text: unityFxScript(cls) });
  files.push({ path: `${dir}/${cls}.cs.meta`, kind: "text", text: metaFor(script, "MonoImporter").replace("  userData", "  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n  userData") });
  const str = s => JSON.stringify(String(s)), list = (pad, items) => (items.length ? "\n" + items.map(v => `${pad}- ${v}`).join("\n") : " []");
  /** anims: [{ id, fps, loop, count, w, h, pivot: { x, y } }] in the order the events count their fires */
  const component = (compId, go, anims) => {
    const used = new Set(anims.flatMap(a => (fx.anims.get(a.id) || []).map(f => f.effect)));
    const effects = fx.effects.filter(e => used.has(e.id)).map(e => `  - id: ${e.id}
    title: ${str(e.name)}
    front:${list("    ", refs.get(e.id).pics.front)}
    back:${list("    ", refs.get(e.id).pics.back || [])}
    sound: ${refs.get(e.id).sound}
    fps: ${num(e.fps)}
    loop: ${e.loop ? 1 : 0}
    hit: ${e.hit}
    path:${list("    ", (e.path || []).map(([x, y]) => `{x: ${num(x)}, y: ${num(-y)}}`))}
    speed: ${num(e.speed / ppu)}
    direction: ${num(-e.angle)}`);
    const fires = anims.flatMap(a => (fx.anims.get(a.id) || []).map(f => `  - id: ${f.id}
    effect: ${f.effect}
    animation: ${a.id}
    fps: ${num(a.fps)}
    loops: ${a.loop ? 1 : 0}
    follow: ${f.follow ? 1 : 0}
    sound: ${f.sound ? 1 : 0}
    scale: ${f.scale}
    origin: {x: ${num(-f.ox / ppu)}, y: ${num(f.oy / ppu)}}
    points:${list("    ", f.points.map(p => `{x: ${num((p.x - a.w * a.pivot.x) / ppu)}, y: ${num((a.h - p.y - a.h * a.pivot.y) / ppu)}, z: ${num(-p.angle)}, w: ${p.flip ? -1 : 1}}`))}`));
    return `--- !u!114 &${compId}
MonoBehaviour:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_GameObject: {fileID: ${go}}
  m_Enabled: 1
  m_EditorHideFlags: 0
  m_Script: {fileID: 11500000, guid: ${script}, type: 3}
  m_Name:
  m_EditorClassIdentifier:
  fly: 1
  sounds: 1
  pixelsPerUnit: ${num(ppu)}
  effects:
${effects.join("\n")}
  fires:
${fires.join("\n")}
`;
  };
  return { files, cls, component };
}

const unityFxScript = cls => `// Effects fired by the animations — generated by PixelPipeline.
// It sits on the object with the SpriteRenderer + Animator (the ready prefab has it, filled in). The clips call PixelFx(...) at the right moment
// (animation events), this shows the effect: in the right place, in front of and behind the figure, mirrored with it, following when it should.
//   fx.Started += shot => ...   fx.Hit += shot => ...   fx.Ended += shot => ...
// A figure that looks the other way: scale x = -1 on the whole object (not Flip X), like for the weapon.
using System;
using System.Collections.Generic;
using UnityEngine;

[DisallowMultipleComponent]
public class ${cls} : MonoBehaviour
{
    [Serializable]
    public class Effect
    {
        public string id, title;
        public Sprite[] front, back;
        public AudioClip sound;
        public float fps = 24;
        public bool loop;
        public int hit = -1;          // the picture on which it hits, -1 = none
        public Vector2[] path;        // flying: how far it is on every picture (pixels, y up)
        public float speed, direction; // flying: units per second, degrees counter-clockwise (0 = right)
    }

    [Serializable]
    public class Fire
    {
        public string id, effect, animation;
        public float fps = 12;        // of the animation
        public bool loops;            // the animation goes round
        public bool follow, sound;
        public float scale = 1;
        public Vector2 origin;        // where its picture's top-left corner is, seen from the point
        public Vector4[] points;      // x, y, angle, mirrored (-1): one = it stays there, one per frame = it follows
    }

    /// <summary>An effect that is playing</summary>
    public class Shot
    {
        public Fire fire;
        public Effect effect;
        /// <summary>world position; direction it flies (or points); speed in units per second, 0 = it doesn't fly</summary>
        public Vector3 position, direction;
        public float speed;
        /// <summary>the object with its pictures, null while fly is off</summary>
        public Transform node;
        internal SpriteRenderer front, back;
        internal float age, pace = 1;
        internal bool fresh = true, over, hit, gone;
        internal int round, state, layer = -1, frame;
        internal Matrix4x4 world;
    }

    [Tooltip("off: flying effects are not drawn, the game makes its own projectile in Started (position, direction, speed)")]
    public bool fly = true;
    public bool sounds = true;
    public float pixelsPerUnit = 16;
    public Effect[] effects = new Effect[0];
    public Fire[] fires = new Fire[0];

    public event Action<Shot> Started, Hit, Ended;

    readonly List<Shot> shots = new List<Shot>();
    Animator animator;
    SpriteRenderer body;
    AudioSource speaker;

    void Awake()
    {
        animator = GetComponent<Animator>();
        body = GetComponent<SpriteRenderer>();
    }

    /// <summary>called by the animation clips</summary>
    public void PixelFx(AnimationEvent e)
    {
        if (e.intParameter < 0 || e.intParameter >= fires.Length) return;
        if (animator == null) animator = GetComponent<Animator>();
        Fire f = fires[e.intParameter];
        Effect fx = Array.Find(effects, x => x.id == f.effect);
        if (fx == null || f.points.Length == 0) return;
        if (fx.loop && shots.Exists(s => s.fire == f && !s.over)) return;
        var shot = new Shot { fire = f, effect = fx, hit = fx.hit < 0, world = transform.localToWorldMatrix, frame = Mathf.FloorToInt(e.time * f.fps + 0.001f) };
        if (e.isFiredByAnimator && e.animatorClipInfo.clip != null)
        {
            // the event is noticed a little late: the effect is already that old
            AnimatorStateInfo info = e.animatorStateInfo;
            float length = e.animatorClipInfo.clip.length, now = ClipTime(info, length, f.loops), late = now - e.time;
            if (late < -length / 2) late += length;
            shot.age = Mathf.Clamp(late, 0, 0.25f);
            shot.pace = Mathf.Max(0.01f, Mathf.Abs(info.speed * info.speedMultiplier * animator.speed));
            shot.state = info.fullPathHash;
            for (int l = 0; l < animator.layerCount; l++)
                if (animator.GetCurrentAnimatorStateInfo(l).fullPathHash == shot.state || animator.GetNextAnimatorStateInfo(l).fullPathHash == shot.state) { shot.layer = l; break; }
        }
        bool flies = fx.path.Length > 0;
        if (fly || !flies)
        {
            shot.node = new GameObject("Fx_" + f.id).transform;
            shot.node.SetParent(transform, false);
            // several at once: later ones of the list lie over earlier ones
            float over = 0.0001f * Array.FindAll(fires, x => x.animation == f.animation).Length, mine = 0;
            foreach (Fire x in fires) { if (x == f) break; if (x.animation == f.animation) mine += 0.0001f; }
            shot.front = Picture(shot, "Front", -0.03f - mine);
            if (fx.back.Length > 0) shot.back = Picture(shot, "Back", 0.02f + over - mine);
        }
        Vector4 p = Point(shot);
        Vector3 dir = Quaternion.Euler(0, 0, p.z) * Vector3.Scale(Quaternion.Euler(0, 0, fx.direction) * Vector3.right, new Vector3(p.w, 1, 1));
        shot.position = shot.world.MultiplyPoint3x4(new Vector3(p.x, p.y, 0));
        shot.direction = shot.world.MultiplyVector(dir).normalized;
        shot.speed = fx.speed * f.scale * Mathf.Abs(transform.lossyScale.y);
        shots.Add(shot);
        Sound(shot);
        Started?.Invoke(shot);
    }

    SpriteRenderer Picture(Shot s, string title, float z)
    {
        var r = new GameObject(title).AddComponent<SpriteRenderer>();
        r.transform.SetParent(s.node, false);
        r.transform.localPosition = new Vector3(s.fire.origin.x, s.fire.origin.y, z);
        if (body != null)
        {
            r.sortingLayerID = body.sortingLayerID;
            r.sortingOrder = body.sortingOrder;
            r.sharedMaterial = body.sharedMaterial;
        }
        r.gameObject.layer = gameObject.layer;
        return r;
    }

    void Sound(Shot s)
    {
        if (!sounds || !s.fire.sound || s.effect.sound == null) return;
        if (speaker == null && (speaker = GetComponent<AudioSource>()) == null)
        {
            speaker = gameObject.AddComponent<AudioSource>();
            speaker.playOnAwake = false;
        }
        speaker.PlayOneShot(s.effect.sound);
    }

    static float ClipTime(AnimatorStateInfo info, float length, bool loops)
    {
        return (loops ? Mathf.Repeat(info.normalizedTime, 1) : Mathf.Clamp01(info.normalizedTime)) * length;
    }

    // the picture the clip shows at this time, never one ahead of it: they stand at i / fps, written with six digits
    static float KeyTime(int i, float fps) { return (float)Math.Round(i / (double)fps, 6); }

    static int FrameAt(float time, float fps, int count)
    {
        int i = Mathf.Clamp(Mathf.FloorToInt(time * fps + 0.01f), 0, count - 1);
        return i > 0 && time < KeyTime(i, fps) ? i - 1 : i;
    }

    // to whole pixels, halves away from zero (Mathf.Round takes the even one)
    static float Whole(float v) { return Mathf.Sign(v) * Mathf.Floor(Mathf.Abs(v) + 0.5f); }

    Vector4 Point(Shot s)
    {
        return s.fire.points[s.fire.follow ? Mathf.Clamp(s.frame, 0, s.fire.points.Length - 1) : 0];
    }

    // after the Animator has set this frame's picture
    void LateUpdate()
    {
        for (int k = 0; k < shots.Count; k++)
        {
            Shot s = shots[k];
            if (!s.fresh) s.age += Time.deltaTime * s.pace;
            s.fresh = false;
            Show(s);
        }
        shots.RemoveAll(s => s.gone);
    }

    void Show(Shot s)
    {
        Effect fx = s.effect;
        // where its animation is now; is it over, or did another one start?
        if (s.layer >= 0 && animator != null && animator.isActiveAndEnabled)
        {
            AnimatorStateInfo info = animator.GetCurrentAnimatorStateInfo(s.layer), next = animator.GetNextAnimatorStateInfo(s.layer);
            bool mine = info.fullPathHash == s.state;
            if (!mine && next.fullPathHash == s.state) { info = next; mine = true; }
            if (mine)
            {
                // frames of the animation = the points when it follows; its length otherwise doesn't matter
                int n = s.fire.points.Length;
                if (s.fire.follow) s.frame = FrameAt(ClipTime(info, KeyTime(n, s.fire.fps), s.fire.loops), s.fire.fps, n);
                if (fx.loop && !s.fire.loops && info.normalizedTime >= 1) s.over = true;
            }
            else if (fx.loop) s.over = true;
        }
        int i = Mathf.FloorToInt(s.age * fx.fps + 0.001f), count = fx.front.Length;
        if (!s.hit && i >= fx.hit) { s.hit = true; Hit?.Invoke(s); }
        if (s.over || count == 0 || (!fx.loop && i >= count))
        {
            s.gone = true;
            if (s.node != null) { s.node.gameObject.SetActive(false); Destroy(s.node.gameObject); }
            Ended?.Invoke(s);
            return;
        }
        if (i / count != s.round) { s.round = i / count; Sound(s); }
        i %= count;
        // following: on the figure; otherwise it stays where it was fired, wherever the figure goes
        if (s.fire.follow) s.world = transform.localToWorldMatrix;
        Vector4 p = Point(s);
        Vector3 at = new Vector3(p.x, p.y, 0);
        if (i < fx.path.Length)
        {
            Vector3 d = Quaternion.Euler(0, 0, p.z) * new Vector3(fx.path[i].x * p.w, fx.path[i].y, 0) * s.fire.scale;
            at += new Vector3(Whole(d.x), Whole(d.y), 0) / pixelsPerUnit;
        }
        s.position = s.world.MultiplyPoint3x4(at);
        if (s.node == null) return;
        // the place in the world, seen from the figure as it stands now
        Matrix4x4 m = transform.worldToLocalMatrix * s.world * Matrix4x4.TRS(at, Quaternion.Euler(0, 0, p.z), new Vector3(p.w * s.fire.scale, s.fire.scale, 1));
        bool mirrored = m.m00 * m.m11 - m.m01 * m.m10 < 0;
        s.node.localPosition = new Vector3(m.m03, m.m13, m.m23);
        s.node.localRotation = Quaternion.Euler(0, 0, Mathf.Atan2(-m.m01, m.m11) * Mathf.Rad2Deg);
        s.node.localScale = new Vector3((mirrored ? -1 : 1) * new Vector2(m.m00, m.m10).magnitude, new Vector2(m.m01, m.m11).magnitude, 1);
        s.front.sprite = fx.front[i];
        if (s.back != null) s.back.sprite = fx.back[i];
    }

    void OnDisable()
    {
        foreach (Shot s in shots) if (s.node != null) Destroy(s.node.gameObject);
        shots.Clear();
    }
}
`;

export const unityFxReadme = (fx, prefab, cls) => [
  ``, `特效：用 ${prefab}（把它拖进场景，再把 .anim 拖上去），播动画就会在那一帧自己放出来，位置、前后、朝左朝右都对，有声音的带声音。`, ...fxReadme(fx),
  `  预制体上挂着脚本 ${cls}，图、位置都填好了；动画里有事件（Animation Event）去叫它。已经有自己的人物物体：在预制体上右键 ${cls} → Copy Component，到自己的物体上（有 SpriteRenderer 和 Animator 的那个）Paste Component As New。`,
  `  会飞的特效自己会飞出去。想让游戏自己管子弹：把 fly 勾掉，用脚本接 Started 事件，里面有位置 position、方向 direction、速度 speed（单位/秒）。`,
  `  打中的那一刻有 Hit 事件（掉血、震屏放这里），放完有 Ended。不要声音就把 sounds 勾掉。`,
  `  前后靠 z 分：特效的前面部分 z = -0.03，后面部分 z = +0.02（武器是 ±0.01，Front 是 -0.02）。人物转身把整个物体的 x 缩放设成 -1。`
];

// ─── Roblox ────────────────────────────────────────────────────────────────────

/**
 * Every cell of every effect on as few pictures as fit (≤ max), mirrored copies only of the ones that are fired mirrored (an ImageLabel can't mirror).
 * → { files, sheets: [file names], effects: text of the Lua table, fires(anim id) → text of its fx list | null }
 */
export function robloxFx(fx, { dir, base, gap, max }) {
  const flipped = new Set(), plain = new Set(), files = [], sheets = [];
  for (const list of fx.anims.values()) for (const f of list) for (const p of f.points) (p.flip ? flipped : plain).add(f.effect);
  const jobs = [];
  for (const e of fx.effects) for (const L of layersOf(e)) for (const [set, mirrored] of [[plain, false], [flipped, true]]) if (set.has(e.id)) jobs.push({ e, L, mirrored, at: [] });
  // rows of equal height, the highest first
  const pages = [];
  let page = null, x = 0, y = 0, rowH = 0;
  for (const j of jobs.sort((a, b) => b.e.h - a.e.h)) for (let i = 0; i < picsOf(j.e); i++) {
    const { w, h } = j.e;
    if (page && x + w > max) { x = 0; y += rowH + gap; rowH = 0; }
    if (!page || y + h > max) { page = { cells: [], w: 0, h: 0 }; pages.push(page); x = y = rowH = 0; }
    page.cells.push({ j, i, x, y });
    j.at.push([pages.length, x, y]);
    page.w = Math.max(page.w, x + w); page.h = Math.max(page.h, y + h); rowH = Math.max(rowH, h); x += w + gap;
  }
  pages.forEach((p, k) => {
    const rgba = new Uint8ClampedArray(p.w * p.h * 4), file = pages.length > 1 ? `${base}_fx_${k + 1}.png` : `${base}_fx.png`;
    for (const { j, i, x: X, y: Y } of p.cells) {
      const one = new Uint8ClampedArray(j.e.w * j.e.h * 4);
      copyCell(j.e[j.L], j.e, i, one, j.e.w, 0, 0);
      const pic = j.mirrored ? mirrorRgba(one, j.e.w, j.e.h) : one;
      for (let r = 0; r < j.e.h; r++) rgba.set(pic.subarray(r * j.e.w * 4, (r + 1) * j.e.w * 4), ((Y + r) * p.w + X) * 4);
    }
    files.push({ path: `${dir}/${file}`, kind: "image", width: p.w, height: p.h, rgba });
    sheets.push(file);
  });
  for (const e of fx.effects) if (e.wav) files.push({ path: `${dir}/${base}_fx_${e.id}.wav`, kind: "audio", data: e.wav });
  const cells = (e, L, mirrored) => { const j = jobs.find(q => q.e === e && q.L === L && q.mirrored === mirrored); return j ? `{ ${Array.from({ length: e.count }, (_, i) => `{ ${j.at[picAt(e, i)].join(", ")} }`).join(", ")} }` : "nil"; };
  const effects = fx.effects.map(e => `		["${e.id}"] = {
			title = ${JSON.stringify(e.name)}, size = { ${e.w}, ${e.h} }, count = ${e.count}, fps = ${num(e.fps)}, loop = ${e.loop}, hit = ${e.hit},
			sound = ${e.wav ? `"rbxassetid://0", -- upload ${base}_fx_${e.id}.wav and put its id here (0 = silent)` : "nil,"}
			-- pictures { sheet, x, y }: in front of the figure / behind it, and the mirrored copies
			front = ${cells(e, "front", false)},
			back = ${e.back ? cells(e, "back", false) : "nil"},
			frontFlip = ${cells(e, "front", true)},
			backFlip = ${e.back ? cells(e, "back", true) : "nil"},${e.path ? `
			path = { ${e.path.map(p => `{ ${p.join(", ")} }`).join(", ")} }, speed = ${e.speed}, direction = ${e.angle}, -- flying: how far it is on every picture; pixels per second, degrees` : ""}
		},`).join("\n");
  const table = `	-- effects fired by the animations (fx): start / hit in seconds is start / fps; points { x, y, angle, flip } in frame pixels, one = it stays there, one per frame = it follows
	fxSheets = {
${sheets.map(f => `		"rbxassetid://0", -- ${f}`).join("\n")}
	},
	effects = {
${effects}
	},
`;
  const fires = anim => fx.anims.has(anim) ? `{ ${fx.anims.get(anim).map(f => `{ id = "${f.id}", effect = "${f.effect}", start = ${f.start}, follow = ${f.follow}, scale = ${f.scale}, sound = ${f.sound}, origin = { ${f.ox}, ${f.oy} }, points = { ${f.points.map(p => `{ ${p.x}, ${p.y}, ${p.angle}, ${p.flip} }`).join(", ")} } }`).join(", ")} }` : null;
  return { files, sheets, table, fires };
}

/** Lua, shared by PixelSprite and PixelAtlas */
const ROBLOX_RUN_FX = `-- Effects fired by the animation (data.effects, anim.fx): ImageLabels next to the body (same Parent), made and removed here.
-- What is behind the figure has ZIndex - 2, what is in front + 3 (the weapon is -1 / +1, the near hand +2).
local function runFx(body: any, data: any, name: string, anim: any, count: number, frameW: number, frameH: number, handle: any)
	local fires = anim.fx
	local shots: { [string]: any } = {}
	local t, over = 0, math.huge -- over: when the animation was stopped
	local round = count / anim.fps
	local conn: RBXScriptConnection
	local function remove(key: string)
		local s = shots[key]
		shots[key] = nil
		for _, l in { s.front, s.back } do
			l:Destroy()
		end
	end
	local function label(z: number): ImageLabel
		local l = Instance.new("ImageLabel")
		l.Name = body.Name .. "_Fx"
		l.BackgroundTransparency = 1
		l.BorderSizePixel = 0
		l.ResampleMode = Enum.ResamplerMode.Pixelated
		l.ZIndex = body.ZIndex + z
		l.Parent = body.Parent
		return l
	end
	local function play(s: any)
		local id = s.effect.sound
		if s.fire.sound and id and id ~= "rbxassetid://0" and handle.sounds ~= false then
			local snd = Instance.new("Sound")
			snd.SoundId = id
			snd.Parent = body
			snd.Ended:Connect(function()
				snd:Destroy()
			end)
			snd:Play()
		end
	end
	local function show(l: ImageLabel, cells: any, i: number, s: any, p: any)
		local c = cells and cells[i + 1]
		if c == nil then
			l.Visible = false
			return
		end
		local e, scale = s.effect, s.fire.scale
		local bw, bh = bodySize(body)
		local sx, sy = bw / frameW, bh / frameH -- screen pixels per art pixel
		local w, h = e.size[1] * scale, e.size[2] * scale
		local ox, oy = s.fire.origin[1] * scale, s.fire.origin[2] * scale
		if p[4] then
			ox = w - ox
		end
		local a = p[3] % 360
		local r = math.rad(a)
		local cos, sin = math.cos(r), math.sin(r)
		if a % 90 == 0 then
			cos, sin = math.round(cos), math.round(sin)
		end
		local x, y = p[1], p[2]
		if e.path then
			local fx, fy = e.path[i + 1][1] * scale * (if p[4] then -1 else 1), e.path[i + 1][2] * scale
			x += math.round(cos * fx - sin * fy)
			y += math.round(sin * fx + cos * fy)
		end
		-- Roblox turns a GuiObject around its centre: where is the centre when the origin is on the point?
		local mx, my = w / 2 - ox, h / 2 - oy
		local cx, cy = x + cos * mx - sin * my, y + sin * mx + cos * my
		local image = data.fxSheets[c[1]]
		if l.Image ~= image then
			l.Image = image
		end
		l.ImageRectOffset = Vector2.new(c[2], c[3])
		l.ImageRectSize = Vector2.new(e.size[1], e.size[2])
		l.Size = UDim2.fromOffset(w * sx, h * sy)
		l.Rotation = p[3]
		-- following: where the body is now; otherwise where it was when the effect was fired
		local bp = if s.fire.follow then body.Position else s.at
		l.Position = UDim2.new(bp.X.Scale, bp.X.Offset - body.AnchorPoint.X * bw + (cx - w / 2) * sx, bp.Y.Scale, bp.Y.Offset - body.AnchorPoint.Y * bh + (cy - h / 2) * sy)
		l.Visible = body.Visible
	end
	local function step(tell: boolean)
		local alive = {}
		local now = math.min(t, over)
		local frame = math.floor(now * anim.fps) -- (as the body's pictures go)
		frame = if anim.loop then frame % count else math.min(frame, count - 1)
		for k, f in fires do
			local e = data.effects[f.effect]
			local t0, long = f.start / anim.fps, e.count / e.fps
			local first, last = 0, 0
			if e.loop then
				-- one that goes round: there once, until the animation is over
				if t < t0 or t >= (if anim.loop then over else math.min(over, round)) then
					last = -1
				end
			elseif anim.loop then
				first = math.max(0, math.ceil((t - t0 - long) / round - 0.001))
				last = math.floor((now - t0) / round + 0.0001)
			elseif t0 > over then
				last = -1
			end
			for n = first, last do
				local age = t - t0 - n * round
				local i = math.floor(age * e.fps + 0.001)
				if i >= 0 and (e.loop or i < e.count) then
					local key = k .. "|" .. n
					alive[key] = true
					local s = shots[key]
					if s == nil then
						s = { fire = f, effect = e, at = body.Position, front = label(3), back = label(-2), turn = 0, told = false, hit = e.hit < 0 }
						shots[key] = s
						-- several at once: later ones of the list lie over earlier ones (same ZIndex = the order in which they got their Parent)
						for k2 = k + 1, #fires do
							for other, o in shots do
								if o.fire == fires[k2] then
									for _, l in { o.front, o.back } do
										l.Parent = nil
										l.Parent = body.Parent
									end
								end
							end
						end
						play(s)
					end
					local p = f.points[if f.follow then frame + 1 else 1]
					local turn = i // e.count
					if turn ~= s.turn then
						s.turn = turn
						play(s)
					end
					i %= e.count
					if e.path and handle.fly == false then
						s.front.Visible, s.back.Visible = false, false
					else
						show(s.front, if p[4] then e.frontFlip else e.front, i, s, p)
						show(s.back, if p[4] then e.backFlip else e.back, i, s, p)
					end
					if tell then
						-- info: x, y in frame pixels; direction in degrees clockwise (0 = right), speed in art pixels per second (0 = it doesn't fly)
						local info = { id = f.id, effect = f.effect, title = e.title, animation = name, x = p[1], y = p[2], flip = p[4], direction = (if p[4] then 180 - (e.direction or 0) else (e.direction or 0)) + p[3], speed = (e.speed or 0) * f.scale, label = s.front }
						if not s.told then
							s.told = true
							if handle.onFx then
								task.spawn(handle.onFx, info)
							end
						end
						if not s.hit and i >= e.hit then
							s.hit = true
							if handle.onHit then
								task.spawn(handle.onHit, info)
							end
						end
					end
				end
			end
		end
		for key in shots do
			if not alive[key] then
				remove(key)
			end
		end
	end
	step(false)
	conn = RunService.Heartbeat:Connect(function(dt)
		t += dt
		if body.Parent == nil then
			conn:Disconnect()
			for key in shots do
				remove(key)
			end
			return
		end
		step(true)
		-- nothing left to show and nothing left to come
		if next(shots) == nil and (t >= over or (not anim.loop and t >= round)) then
			conn:Disconnect()
		end
	end)
	return function()
		over = math.min(over, t)
	end
end
`;

/** a player with hands (it has bodySize) grown to fire effects. count / size: Lua for the number of frames and the size of a frame */
export const withRobloxFx = (player, moduleName, size) => patchText(player, [
  [`export type Handle = {`, `${ROBLOX_RUN_FX}
export type Handle = {
	-- effects: called when one starts / when it hits (info: see runFx); fly = false: flying ones are not shown, make your own in onFx; sounds = false: silent
	onFx: ((info: any) -> ())?,
	onHit: ((info: any) -> ())?,
	fly: boolean?,
	sounds: boolean?,`],
  [`	local handle = {} :: any
	function handle:Stop()
		alive = false
`, `	local handle = {} :: any
	local endFx = if anim.fx and data.effects then runFx(label, data, animName, anim, #frames, ${size}, handle) else nil
	function handle:Stop()
		alive = false
		if endFx then
			endFx()
		end
`]
]);

export const robloxFxReadme = (fx, { base, sheets, player, data }) => [
  ``, `特效：播动画就会在那一帧自己放出来，位置、前后、朝左朝右都对。`, ...fxReadme(fx),
  `  1. 把 ${sheets.join("、")} 也上传，按顺序把编号填进 ${data} 的 fxSheets。`,
  ...(fx.effects.some(e => e.wav) ? [`  2. 要声音：上传 ${fx.effects.filter(e => e.wav).map(e => `${base}_fx_${e.id}.wav`).join("、")}，编号填进 effects 里的 sound（不填就没有声音）。`] : []),
  `  特效是 ${player} 在身体旁边（同一个 Parent）自动建的 ImageLabel，放完自己删掉；后面的部分 ZIndex 比身体小 2，前面的部分大 3。不跟着走的留在发出来的地方，人物走开了它也不动。`,
  `  local h = ${player}.play(...)；h.onFx = function(info) ... end 发出来的时候叫你，h.onHit = function(info) ... end 打中的时候叫你（掉血、震屏放这里）。`,
  `  会飞的自己会飞出去。想让游戏自己管子弹：h.fly = false，在 onFx 里拿 info.x、info.y（帧里的像素）、info.direction（度，顺时针，0 = 右）、info.speed（像素/秒）。不要声音：h.sounds = false。`
];
