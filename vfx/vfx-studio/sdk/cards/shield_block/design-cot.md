# 棱格能量护盾格挡 (Shield Block)
- 核心工艺：复刻 `patch-gg/pixelfx/impacts/shield-block`。以受击点为起点沿半弧穹顶展开菱形像素网格，前段瞬闪亮白、中段由受击点沿曲面扩散高光冲击涟漪并滑弹火花（`P.SPARK`），尾段利用单元哈希阈值让菱形晶格逐块闪烁熄灭。
