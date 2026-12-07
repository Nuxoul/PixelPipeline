---
name: craft-pixel-vfx-body
description: V6.3 子 Skill（离体/受击白模主体设计）—— 锻造可脱离角色或挂接在任意命中坐标播放的白模程序化像素主体（如次元斩、黑洞、核爆蘑菇云、十字受击爆发），只写 IndexSurface 7 阶白模与速度场，零颜色/特性/元素耦合。
---

# 子 Skill：离体 / 受击白模主体设计（V6.3）

> **职责边界**：你只负责技能的**物理几何形态、时空演化、7 阶白模明度层级、2D 速度场与遥测**。严禁硬编码任何 RGB 颜色，严禁把残影/电弧/侵蚀/冲击帧等特性逻辑写进主体，严禁耦合火/雷/冰等具体元素。

---

## 一、标准插件契约（写入 `sdk/assets/bodies/index.js` 并加入末尾 `export default [...]` 数组）

```js
export const myBody = {
  id: "hit_burst",
  type: "body",
  name: "十字受击爆发",
  archetype: "impact",      // "detached"（离体大招/投掷物） | "impact"（命中受击）
  durationSec: 0.5,
  description: "命中瞬间触发的锐利十字光刺、冲击环与高速飞溅火花",
  audio: { material: "steel" }, // 对应 sdk/audio/clip-audio.js 的 MATERIALS；命中强度由 draw() 遥测驱动
  draw(surf, t) {
    // t ∈ [0, durationSec]；所有几何以画布中心 (surf.w/2, surf.h/2) 为基准绘制
    // 外层管线会按图层的 offsetX / offsetY / scale 自动做空间定位与缩放
    // 返回标准遥测：{ impact, energy, headX, headY, maxWidth }
  }
};
```

---

## 二、高质感白模绘制铁律

1. **以中心为基准绘制（空间与运动路径解耦）**：主体内部始终以 `(cx, cy) = (w * 0.5, h * 0.5)` 为原点绘制；落点偏移 `(offsetX, offsetY)`、缩放 `scale`、触发起始帧 `frameStart` 以及内置运动曲线 `data.motion`（启用后沿 4 点贝塞尔路径自动平滑移动）统一交由 `sdk/core/pipeline.js` 处理，保证同一主体资产可复用于定点爆发或路径位移。
2. **必须用足 7 阶明度与暗影锚点**：
   - `lv = 1`：外轮廓暗影收边或核心暗核（可用 `surf.addDarkRim(3)` 自动补暗边），避免贴在亮背景上发灰糊成一团。
   - `lv = 2..4`：主体体积、翻卷烟雾、裂隙主体与冲击波环。
   - `lv = 5..6`：仅限爆发核心、斩击刃口与高速尖端（`lv=6` 占比控制在 `8%–15%`）。
3. **写实速度场 `flowXY` 与光源 `light`**：
   - 径向爆发写入向外速度向量 `(cos θ * v, sin θ * v)`，旋涡/黑洞写入切向+向心速度向量，供下游 `afterimage` / `edge_crackle` / `fbm_erosion` 自动顺流演化。
   - 高能区通过 `surf.addLight(x, y, radius, intensity)`（4 参数，如 `surf.addLight(cx, cy, 6, 0.45)`）注入局部辉光，由 `compositor.js` 自动转为分色槽 Bayer 4×4 像素辉光（零模糊脏边）。
4. **首尾帧干净透明 + 准确遥测**：
   - `t ≈ 0` 起势干净、`t ≥ durationSec` 彻底消散无残像素。
   - 必须返回 `{ impact: 0..1, energy: 0..1, headX, headY, maxWidth }` 驱动三层音效引擎自动对齐重击峰值与声像定位。
5. **代码片段锚点备注（强制）**：每个顶层辅助函数及 `draw(surf, t)` 内各视觉阶段上方加 1 行 `// @section <id> | <简略中文描述>`（如 `// @section helper:drawArray | 底部旋转法阵（椭圆与符文）`、`// @section draw:strike | 爆发斩落（0.15-0.55s）`），便于 AI 编辑精准定位局部修改。

---

## 三、同步声纹与校验

新增或修改主体时，必须联读 [../audio-design/SKILL.md](../audio-design/SKILL.md)，确保 `audio.material` 指向贴合物理质感的材质声纹（必要时在 `sdk/audio/clip-audio.js` 的 `MATERIALS` 中新增材质），然后运行：
```bash
node sdk/cli/vfx.mjs validate
```
