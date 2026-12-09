# 游走球形雷球 (Ball Lightning)
- 核心工艺：复刻 `patch-gg/pixelfx/lightning/ball-lightning`。球核在 8 字轨迹平稳游走，采用多层脉动圆核（`lv=6->5->3`），表面高频刷出 4–6 道外射短弧（`generateBolt`），波谷靠近地面（`y > 76`）时触发接地电击与弹跳火花。
