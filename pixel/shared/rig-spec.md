# 2D 骨骼（rig）数据格式 — 侧面样品

人物拆成部件，每个部件挂在父部件的关节上；动画只记每帧各关节转多少度，在工具里用像素专用的旋转
烘成一帧帧（分「身后层 / 前手层」，武器夹在中间）。这份是代码之间共用的约定，改了要同时改
`pixel/shared/rig.js`（骨骼、姿势、烘帧）、`pixel/shared/slice.js`（站立图切开 → rig，平时用这个）和
`pixel/shared/parts.js`（AI 部件图 → rig，备用）。

坐标：像素，左上角为原点，y 向下；角度：度，屏幕上顺时针为正（和 `hands.js` 一样）。侧面样品朝右。
点的坐标是连续的：像素 (i, j) 占 i..i+1，它的中心是 i + 0.5（和 `hands.js` 的握点一样）。`pivot` / `at` / `grip` 都按这个算；
整数（落在像素角上）和 .5（像素中心）都行，同一个 rig 里统一用一种，转 90° 的整数倍才一个像素都不差。

## Rig

```js
{
  version: 1,
  view: "right",             // 只做朝右；朝左 = 整个烘好的帧左右翻
  height: 54,                // 站立时的高度（艺术像素），动画模板按它定步子大小
  parts: [Part, ...],        // 画的顺序看 z
  weaponZ: 8.5,              // 武器画在 z 小于它的部件之上、大于它的部件之下
  grip: { part: "arm_front_lower", x, y }   // 手握的点（在这个部件自己的像素里）
}
```

## Part

```js
{
  id: "arm_front_lower",     // 标准名，见下表
  rgba, w, h,                // 部件自己的像素图（Uint8ClampedArray，透明背景，已裁到内容）
  pivot: { x, y },           // 这个部件绕着转的点（关节），在自己的像素里
  parent: "arm_front_upper", // 根部件为 null
  at: { x, y },              // 站立时，pivot 落在父部件像素里的哪一点
  z: 9                       // 画的先后，大的在前
}
```

## 标准部件（侧面朝右的人形）

| id | 父 | z | 说明 |
| --- | --- | --- | --- |
| `cape` | `torso` | 0 | 披风（没有就不放），关节在肩后 |
| `arm_back_upper` | `torso` | 1 | 远侧上臂，关节在肩 |
| `arm_back_lower` | `arm_back_upper` | 2 | 远侧前臂连手，关节在肘 |
| `leg_back_upper` | `torso` | 3 | 远侧大腿，关节在胯 |
| `leg_back_lower` | `leg_back_upper` | 4 | 远侧小腿连脚，关节在膝 |
| `torso` | null | 5 | 躯干（根），关节在腰 / 胯中间 |
| `leg_front_upper` | `torso` | 6 | 近侧大腿 |
| `leg_front_lower` | `leg_front_upper` | 7 | 近侧小腿连脚 |
| `head` | `torso` | 8 | 头，关节在脖子 |
| *武器* | — | 8.5 | `weaponZ` |
| `arm_front_upper` | `torso` | 9 | 近侧上臂 |
| `arm_front_lower` | `arm_front_upper` | 10 | 近侧前臂连手，握武器 |

| `skirt` | `torso` | 7.5 | 裙摆 / 战袍 / 大衣下摆（没有就不放），关节在上沿中间；只有站立图切出来的骨骼有 |

（`skirt` 一行的 7.5 只是没写 z 时的默认值；站立图切出来的骨骼用自己的一套 z，见下面。）

少了哪个部件就不画（比如没有披风）；父部件不在的部件没地方挂，也不画（比如没有近侧上臂，近侧前臂也不画）。远侧（back）部件通常比近侧暗一点。
根部件（parent 为 null）的 `at` = 站着时它的关节在整张站立图里的位置（世界坐标就是站立图的坐标）；没写就当作和 pivot 一样。

## 从站立图切开（slice.js）

站立图（`char/dir_right.png` 裁到内容）的每个像素正好属于一个部件，所以站着的姿势 = 站立图，一个像素都不差。不用 AI。
- `labels`：一个像素一个数，0 = 空，i + 1 = `SLICE_PARTS[i]`（parts.js 的 11 个部件 + `skirt`）。
  `joints`：`neck waist shoulder_front elbow_front hand_front shoulder_back elbow_back hand_back hip_front knee_front hip_back knee_back cape`，
  每个 `{ x, y }`（裁过的站立图里的坐标，像素中心是 .5）或 null（没有这个）。部件就绕着给的点转，`hand_front` = 握点。
- 自动划分（`guessJoints` / `guessLabels`）：先沿深色描边把图分成一块块，再找脖子、脚、近侧胳膊，其余关节按它们放；整块归到它所在的骨头，
  披风、裙摆看颜色和位置，描边归前面的部件。没有描边的图只能按位置分，会提醒自己涂。
- 这种骨骼的 z 和上表不一样：`cape 0，arm_back 1 / 2，leg_back_lower 3，leg_back_upper 3.5，leg_front_lower 4，leg_front_upper 4.5，
  skirt 4.8，torso 5，head 8，arm_front 9 / 10`——大腿伸进腰带和裙摆下面，小腿伸进大腿下面，弯的时候关节一直盖着。
- 被挡住的像素只补在「画在它前面的部件」底下：胳膊腿是两头圆的一段，躯干补到近侧肩后面，披风补到肩；颜色取自己露出来的、外圈描边。
  远侧的胳膊腿露得太少就用近侧的（调暗、转到同样方向）；一点都看不见但关节点有，就整条藏在近侧的后面。
- 有像素没关节点：自己找一个；上臂没画、前臂画了：前臂直接挂在躯干上；躯干没画：放一个空的躯干。像素一个都不丢。

## Pose（一帧）

```js
{
  x: 0, y: 0,                // 根（torso 的 pivot）相对站立位置的位移，像素（走路上下颠、倒地往下）
  rot: { torso: 0, head: 0, arm_front_upper: -30, ... },  // 每个关节相对父部件转多少度，没写 = 0
  // 可选：
  //   rot.weapon：手腕，武器相对「顺着前臂」再转多少度（没写 = 0 = 顺着前臂）
  //   shift: { leg_front_upper: { x: 0, y: -1 }, ... }：把这个关节挂的点在父部件里挪几像素（待机喘气时上身往下 1 像素、腿不动）
  //   weaponBehind: true：这一帧武器压在整个身体下面（挥砍蓄力时剑举在头后面）
}
```

身体往前倾是正角（躯干关节在胯，转正角 = 上身往前）；往下垂的四肢转正角 = 往后摆。

## 动画

```js
{ id: "walk", fps: 8, loop: true, frames: [Pose, ...] }
```

动画模板（walk / idle / swing / death）是按 rig 的标准部件名写的函数，按 `height` 定幅度（`rig.js`：`walk(rig)` 等，
或 `animationFor(rig, "walk")`），缺部件照样能用：

| id | 帧 | fps | 循环 | 内容 |
| --- | --- | --- | --- | --- |
| `walk` | 8 | 10 | 是 | 着地、下沉、交错、上升 ×2；腿前后摆、膝盖弯，胳膊反着摆，身体颠 1–2 像素，披风往后飘、慢半拍 |
| `idle` | 4 | 4 | 是 | 喘气：上身往下 1 像素再回来（`height` ≥ 81 时 2 像素），脚不动 |
| `swing` | 6 | 12 | 否 | 单手过头劈砍：预备、蓄力（手举到头后，剑在身后）、挥下、砍中（手在前、剑朝前下）、收势（剑扫到身后朝后下）、回位；身体前后倾 |
| `death` | 6 | 8 | 否 | 被打得往后仰、膝盖一软、往后倒 ×2、着地、平躺（最后一帧全部正好 −90°）；武器由游戏藏起来 |

站立图切出来的骨骼（近侧大腿的 z 小于躯干的）走自己的一套，id、帧数、fps、循环都一样：
- 照着站姿来：腿给的是「脚在身体前 / 后多远」，不是从竖直转多少度，所以本来就叉开站的也会两条腿轮流迈；步子 = 身高的 10–14%。
- 走路身体高低一样地颠 1 像素，两只脚分别对到脚底线（`shift` 在胯那里挪几像素，藏在腰带下面）；头不转，踩着地的脚不转。
- 挥砍时远侧腿在前、近侧腿在后；收势那帧剑在身前扫过，不在身后。拿着武器走路、待机时近侧胳膊弯着，剑不挡脸。
- 倒地后腿放平，披风多转一点压在身下，不把人垫起来。

模板的第二个参数是选项：`walk(rig, { weapon })`。`weapon` 给武器图 `{ rgba, w, h, grip, aim? }`（最准），
或者 `{ aim, reach }`（reach = 握点到最远端的像素数）；不给就当作常见的斜放武器（aim −45，长约 0.6 × height）。
- 武器方向用 `cleanWeaponDir(方向, aim)` 挑：武器图要转的角度（`hands.js` 的 `weaponTurn`）离 90° 的倍数 25° 以内就取它
  （像素原样搬，不毛），否则取 45° 的倍数。常见斜放的剑：走路、待机不转，挥砍六帧转 0 / −90 / 0 / 90 / 180 / 0。
- 武器不能低于脚底线：哪一帧低了，先把近侧胳膊每次往上抬 5°（最多 60°），还不够就把武器往水平转 45°。
- 挥砍的蓄力帧和收势帧 `weaponBehind: true`（剑在身后）。

模板里每帧都把最低的像素对到脚底线（`groundPose`），所以脚不会陷进地里或飘起来。小腿连着脚、没有脚踝，
脚在膝盖前面伸得越长，小腿往后转时脚尖越往下扎，所以模板里落地的小腿都保持接近竖直。

## 烘帧（render）

`renderPose(rig, pose, { canvas, snap, aim })` → `{ back, front, all, hand }`（不给 canvas 就按这一帧裁）
- `back` / `front` / `all`：和 `character.js` 的帧一样的 `{ rgba, w, h, ax, by }`，三张同样大小、同一个锚点
  （ax = 站立时躯干关节的列，by = 站立时脚底那一行）；`back` = z < weaponZ 的部件，`front` = z > weaponZ 的部件
  （正好等于 weaponZ 的算 front）。`pose.weaponBehind` 的帧：back 是空的，所有部件都在 front，`hand.behind = true`
  ——照「back → 武器 → front」画，武器就压在整个身体下面；只看 `behind` 的画法（先画武器再画 all）也对。
- `hand`：`hands.js` 的挂点 `{ dx, dy, angle, flip: false, behind: false }`：握点的位置，`angle` = 前臂的方向
  （站着时从前臂关节指向握点的方向 + 前臂转的角度 + `rot.weapon`；武器顺着手），游戏里：先画 back，再画武器，再画 front。
  rig 没有 `grip` 或握点所在的部件不在时为 null。`handFor(rig, pose, opts)` 只算挂点、不画。
- 可选吸附：`snap`（度数，`true` = 12）和 `aim`（武器图的 aim）：武器要转的角度离 45° 的倍数在 snap 以内，
  `hand.angle` 就吸过去（武器像素更干净）；手的位置不动，胳膊照样平滑地动。`bakeAnimation(rig, anim, { snap, aim })` 同样能用。
- 旋转用像素专用的办法（RotSprite 之类：先放大、转、再按众数缩回），不能糊、不能出现原图没有的颜色。
  `rig.js` 的做法：Scale2x 放大 3 次（×8）→ 最近邻转 → 每 8×8 块取出现最多的颜色（透明也算一种，平票取块中心的）；
  转 90° 的整数倍直接搬像素。每个部件按（部件, 角度）缓存。子部件挂在父部件**画出来的**关节上（对齐到格子后），关节不会裂开。

一整段动画用一张画布：`canvasForAnimation(rig, frames)` → `{ x0, y0, w, h, ax, by, cx, base }`
（x0 / y0 = 画布左上角的世界坐标；cx = ax、base = by，所以也能当 `character.js` 的画布用：
`stripFromFrames(frames.map(f => f.all), canvas)`、`handToFrame(hand, canvas)`）。

`bakeAnimation(rig, anim)` → `{ id, fps, loop, frames: [{ back, front, all }], hands: [hand, ...], canvas }`。
画布只按身体算，武器不算在内（武器是游戏另外画的）；要在预览里连武器一起画，自己把画布放大。
