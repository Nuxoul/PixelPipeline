# 透视符文法阵咏唱 (Magic Circle Cast · PixelFX Craft)
- 核心工艺：复刻 `patch-gg/pixelfx/arcane/magic-circle-cast`。绝对地面坐标（`[64, 92]`，`sy=0.34`）按时间依次绘制外双环、刻度线与内接六芒星边，8 枚像素符文逐一弹起亮白并伴星芒闪烁，外环双流光追逐加速，中后段中心冲出带缠绕细流与攀升光环的奥术光柱，尾段经 `fbm2` 向上碎散成光屑。
