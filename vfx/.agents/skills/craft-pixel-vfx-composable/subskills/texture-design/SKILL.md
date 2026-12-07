---
name: texture-design
description: V6 曲线驱动白模纹理设计子 Skill。用于设计可沿任意贝塞尔双轨路径铺展的像素特效纹理（刀光、水墨、电弧、焰带、碎晶等），严格输出 0..6 语义白模层级与出现/消散动力学。
---

# 预设笔触白模纹理设计规范（Texture / Brush Design · V9）

> 注：在 V9 统一对象体系中，笔触不再作为画布上的独立节点，而是作为 **条带斩击（`ribbon`）** 与 **自定义多曲线形态（`custom_shape`）** 的内置「预设笔触」下拉选项。

## 1. 资产接口契约（`sdk/assets/textures/<id>.js`，并在 `sdk/assets/registry.js` 的 `BUILTIN.texture` 注册）

```js
import { fbm2, hash2 } from "../../core/math.js";
import { standardTimeline } from "../../core/timeline.js";

export default {
  id: "my_slash_tex",
  type: "texture",
  name: "中文名",
  description: "一句话说明形态特征与消散特征",
  darkRim: true, // 是否在光栅化后自动补充 1px lv=1 暗轮廓锚点
  audio: { material: "steel" }, // "steel" | "air" | "arc" | "flame" | "glass"
  timeline: (life, revealFrac) => standardTimeline(life, revealFrac, { headPow: 2.6, hold: 0.10, thinOut: 0.50 }),
  sample({ s, v, rel, cross, life, erode, reveal, seed }) {
    // s ∈ [0,1]: 起点 -> 终点路径方向
    // v ∈ [0,1]: 0 = 内缘(拖尾后缘), 1 = 外刃(切割前沿)
    // rel ∈ [0,1]: 当前活跃段内的相对位置 (0=活尾, 1=刀头前沿)
    // 返回语义白模层级: 0(透明) | 1(暗边) | 2(暗体) | 3(中调) | 4(亮体) | 5(高光刃) | 6(白热锋)
    return 0;
  }
};
```

## 2. 杜绝“廉价彩虹香蕉条”的 5 条硬工艺法则

1. **严禁纯线性分层**：禁止直接写 `v > 0.8 ? 6 : v > 0.6 ? 5 : ...` 这种平滑平行色带；必须用 `fbm2` 沿着路径方向 `s` 刻画**流速刻槽（grooves）**、**锯齿刃口扰动（tooth）**或**断笔飞白留白**。
2. **强制非对称内外边框**：
   - 外刃（`v → 1`）：锐利、连续、高对比度（`lv = 5..6`）；
   - 内缘（`v → 0`）：暗影收边（`lv = 1..2`）并叠加噪声撕裂缺口，呈现速度拖尾感。
3. **几何啃蚀消散，绝不整体淡出**：`erode > 0` 时必须通过 `fbm2(s * 14, v * 6 - life * 4) < erode * ...` 或整片晶块/电弧分段脱落来制造真实缺口，且尾部（`rel → 0`）优先啃碎。
4. **控制 `lv = 6` 白芯预算**：白芯只允许出现在 `v > 0.88` 的锯齿刃口或 `rel > 0.92` 的刀头冲击锋，且在 `erode > 0.5` 后自动冷却回 `lv = 5`。
5. **材质与声学一致（强制联读）**：必须联读 [../audio-design/SKILL.md](../audio-design/SKILL.md)，根据纹理物理材质选对 `audio.material`（`steel` / `air` / `arc` / `flame` / `glass`，或在 `sdk/audio/clip-audio.js` 的 `MATERIALS` 中新增贴合材质），并通过 `node sdk/cli/vfx.mjs validate` 校验。
6. **代码片段锚点备注**：辅助函数与 `sample()` 内各纹理逻辑块（刃口高光 / 内部噪点 / 消散啃蚀）上方加 1 行 `// @section <id> | <简略中文描述>`，便于后续 AI 局部编辑定位。
