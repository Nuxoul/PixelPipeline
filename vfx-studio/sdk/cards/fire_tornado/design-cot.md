# 烈焰螺旋龙卷 (Fire Tornado)
- 核心工艺：复刻 `patch-gg/pixelfx/fire/fire-tornado`。自地面（`y=102`）向上逐行展开倾斜锥形漏斗，叠加 3 条不同相位的对数螺旋炽亮带与外甩火舌，底部铺设压扁旋转火环，并以 3D 前后遮挡逻辑（`sin(ang) < 0` 入后景）公转升腾火星。
