/** 快捷键: the window with all of them (top bar, or ?). What is in here has to be true: a key that changes somewhere changes here too */
import { h, modal } from "./util.js";

const KEYS = [
  ["所有列表", [["改名", "F2"], ["改名（双击名字）", "双击"], ["复制一份", "Ctrl+D"], ["删除（能撤销）", "Delete"], ["撤销", "Ctrl+Z"], ["全选", "Ctrl+A"], ["多选一个 / 一串", "Ctrl+点", "Shift+点"], ["在空白处拖：框选", "拖"], ["不选了", "Esc"], ["打开", "Enter"], ["选中 / 放开", "空格"], ["更多操作", "右键"]]],
  ["素材、出图", [["把图片加进来", "拖进来", "Ctrl+V"], ["生成像素图", "Ctrl+Enter"]]],
  ["骨骼与特效", [["播放 / 停", "空格"], ["上一帧 / 下一帧", "←", "→"], ["撤销 / 重做", "Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z"], ["马上保存", "Ctrl+S"], ["复制 / 粘贴帧或特效", "Ctrl+C", "Ctrl+V"], ["再来一份", "Ctrl+D"], ["删掉选中的帧或特效", "Delete"], ["选中全部帧", "Ctrl+A"], ["不选了", "Esc"], ["脚踩到地上", "G"], ["整个人放进画面", "F"], ["特效挪 1 像素", "Shift+方向键"], ["缩放画面", "滚轮"]]],
  ["分部件", [["笔刷、填充、吸管", "B", "G", "I"], ["调关节", "J"], ["关节挪 1 像素", "方向键"], ["笔刷大小", "1", "2", "3"], ["取颜色所在的部件", "Alt+点"], ["部件颜色开 / 关", "C"]]],
  ["手改像素", [["画笔、橡皮、吸管、油漆桶", "B", "E", "I", "G"], ["撤销 / 重做", "Ctrl+Z", "Ctrl+Y"]]]
];
export function openShortcuts() {
  const m = modal("快捷键", { wide: true });
  m.el.style.width = "min(760px, 94vw)";
  m.body.append(h("div", { class: "keys", "data-screen": "keys" }, KEYS.map(([t, l]) => h("section", {}, h("h4", {}, t), l.map(([what, ...k]) => h("div", {}, what, h("span", {}, k.map(x => h("kbd", {}, x)))))))));
}
