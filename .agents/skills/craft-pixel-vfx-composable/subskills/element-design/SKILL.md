---
name: element-design
description: V6 元素原子设计子 Skill。用于设计带有亮度单调 7 阶色带、连续物理参数、微观伴生粒子与独立声学材质包的原子元素。
---

# 元素原子设计规范（Element Design · V6）

## 1. 资产接口契约（写入 `sdk/assets/elements/index.js` 并加入末尾 `export default [...]` 数组）

```js
export const myElement = {
  id: "wind",
  type: "element",
  name: "风",
  audioKit: "wind", // 对应 sdk/audio/element_kits.js 中的独立声学包
  description: "青岚色阶 · 轻盈侧掠 · 气旋细丝微粒",
  palette: ["#061412", "#10332d", "#1c5e52", "#2fa189", "#69dfb9", "#c4fae5", "#f5fffb"],
  motion: {
    rise: -0.6,        // 垂直漂移偏置 (<0 上升, >0 下坠, 0 凝滞)
    jitter: 1.6,       // 横向湍流抖动幅度
    breakup: 0.45,     // 拖尾碎裂速率 (0.1..0.8)
    hollowCore: false  // 是否启用空洞暗核+亮缘反差（如虚空元素）
  },
  decorate(surf, pts, ctx) {
    // 仅在边界热点 pts 上生成元素专属微观像素粒子 + 局部 addLight()
  }
};
```

## 2. 4 条硬标准（V9 纯物理微粒契约）

1. **着色权 100% 归属色板，元素只负责物理微粒与声纹**：管线不再使用元素的 `palette` 隐式覆盖主体颜色（元素节点在画布上可接收上游 `色板` 独立分色，未接色板则继承主体色板）。`palette` 字段保留用于亮度单调性校验以及提取到 `sdk/assets/palettes/index.js` 作为标准色板。
2. **连绵像素质感，拒绝廉价散点**：`decorate(surf, pts, ctx)` 应优先结合 `surf.edgeDist`（管线已预先 `computeFields(10)`）与顺流向平流 FBM 湍流场，或具备鲜明物理辨识度的微粒造型（如连绵流火外衣、菱形冰刺、折线电弧、下滴毒珠、空洞暗核、十字圣辉），外溢火焰/微粒使用 `putBehind` 避免抢夺主体锋刃高光。
3. **零枚举依赖**：禁止要求特性层写 `if (el.id === ...)`；一切物理差异必须通过 `motion` 数值参数与 `decorate()` 表达。
4. **声学包零主体耦合（强制联读）**：必须联读 [../audio-design/SKILL.md](../audio-design/SKILL.md) 在 `sdk/audio/element_kits.js` 中实现 `colorAudio` + 高通 `>320Hz` 无缝底噪 `loop` + 3 个 `0.25–0.35s` 瞬态 `hits`，并通过 `node sdk/cli/vfx.mjs validate --all` 校验。
5. **代码片段锚点备注**：辅助函数与 `decorate()` 内各物理微粒块（如边缘平流 / 飞溅火星 / 残留余烬）上方加 1 行 `// @section <id> | <简略中文描述>`，便于后续 AI 局部编辑定位。
