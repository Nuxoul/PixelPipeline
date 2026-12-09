# 深渊暗影触须 (Shadow Tendrils)
- 核心工艺：复刻 `patch-gg/pixelfx/shadow/shadow-tendrils`。地面铺开黑曜椭圆暗池，5 条独立正弦蛇形弯曲的暗影触须错峰暴冲而出，内部用 `putOverwrite(..., 1..2)` 保持深沉黑影、背脊外沿勾勒锐利苍白边缘光（`lv=5..6`）并带钩刺尖端，冲出时飞溅暗影水花，尾段顺滑缩回闭合。
