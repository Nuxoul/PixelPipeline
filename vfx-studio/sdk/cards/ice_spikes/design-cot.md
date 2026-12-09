# 寒霜地裂冰刺浪 (Ice Spikes Wave)
- 核心工艺：复刻 `patch-gg/pixelfx/ice/ice-spikes`。水平推进式冰刺波：霜线先沿地面（`y=102`）疾驰，5 簇递升高度的 3D 分面冰刃（`drawCrystalSpike`）依次带过冲弹性（`outBack`）破土冲起，全数立起后同步闪白并爆散成翻滚碎冰块（`B.SHARD`）与低空寒雾。
