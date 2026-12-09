/** PixelPipeline: the words of our own parts of the page (files, lists, bin, shortcuts, look), under "ppf." next to the two big files of upstream. say(key, values) → the text now */
import i18n from "@ui/i18n";

const zh = {
  newEffect: "新建特效", newHere: "在这里新建特效", newFolder: "新建文件夹", importFile: "导入特效文件", bin: "回收站", refresh: "重新读一遍", search: "搜特效…",
  blank: "空白特效", slash: "刀光", burst: "爆开", flying: "飞行的弹", loop: "一直循环的", starts: "从头开始", templates: "用自带的模板", fromCard: "用参考卡新建…", effectName: "新特效", folderName: "新文件夹",
  rename: "改名", copy: "复制一份", move: "挪到…", remove: "删除", open: "打开", undo: "撤销", cancel: "取消", ok: "好", close: "关闭", copyPath: "复制文件位置", copiedPath: "复制好了：{{path}}", more: "更多操作", edit: "改", hide: "不显示",
  closeOthers: "关掉别的", closeTab: "关掉（会先存好）", newTab: "新建特效", picked: "选了 {{n}} 个", pickHint: "点一下打开，Ctrl 或 Shift 加点击能选几个", noFiles: "还没有特效。点上面的「新建特效」做第一个。", notFound: "没找到「{{q}}」",
  copySuffix: "副本", made: "新建了「{{name}}」", renamed: "改名叫「{{name}}」了", copied: "复制好了：「{{name}}」", copiedN: "复制了 {{n}} 个", moved: "挪到了「{{folder}}」", top: "最外面", removed: "删掉了「{{name}}」", removedN: "删掉了 {{n}} 个", undone: "撤销了", backIn: "「{{name}}」回来了", savedNow: "「{{name}}」存好了", saveBad: "没存上", saving: "正在存", saveOk: "存好了", saveWait: "马上就存", imported: "导入了「{{name}}」", hidden: "「{{name}}」不在节点库里显示了", shown: "全部都显示了",
  failed: "没做成：{{why}}", notSaved: "最后的改动没存上，先不动它：{{why}}", notClosed: "「{{name}}」没存上，先不关：{{why}}", badName: "这个名字不能用", notEffect: "「{{name}}」不是特效文件", noServer: "连不上工作台，看看它还开着没有", dropped3d: "这个特效里有 {{n}} 个我的世界 3D 节点，已经不支持了，去掉了",
  moveTitle: "挪到哪个文件夹？", moveHere: "挪到这里",
  binTitle: "回收站", binAbout: "删掉的东西都在这里，拿回来会放回原来的地方", binEmpty: "回收站是空的", restore: "拿回来", emptyBin: "清空回收站", emptyAsk: "清空回收站？", emptyText: "里面的 {{n}} 个会从硬盘上删掉，再也拿不回来。", emptyYes: "清空", emptied: "回收站清空了", stuck: "有 {{n}} 个正被别的程序占着，没删掉", wasIn: "原来在「{{folder}}」", all: "全部",
  type: { effect: "特效", folder: "文件夹", shape: "形状", palette: "色板", asset: "AI 做的", card: "参考卡" },
  tabFiles: "我的特效", tabNodes: "节点库", searchNodes: "搜节点…", add: "加到画布", added: "「{{name}}」加到画布了", needFile: "先打开或新建一个特效", addHint: "点 + 加到画布，也可以拖过去",
  shapes: "形状", traits: "动态修饰", elements: "元素", palettes: "色板", textures: "笔触", mine: "我的", builtin: "自带的", drawShape: "画一个形状", aiTrait: "让 AI 做一个修饰", aiElement: "让 AI 做一个元素", newPalette: "做一个色板", toCard: "存成参考卡", aiEdit: "让 AI 改", aiMade: "AI 做的", fromCardBadge: "参考卡里的", curves: "{{n}} 条线", showAll: "把不显示的 {{n}} 个放回来",
  useCard: "加进特效", useCardHint: "把它加进现在打开的特效，自己配好颜色", newFromCard: "用它新建特效", askAi: "写进给 AI 的话", askAiHint: "在给 AI 的话里写上 @{{name}}，让 AI 照着做", cardAdded: "「{{name}}」加进「{{file}}」了", cardBusy: "正在准备…",
  toPixel: "像素工作台", toPixelShort: "像素\n工作台", toPixelHint: "回到像素工作台（人物、骨骼、素材）", keys: "快捷键", keysHint: "所有快捷键（?）", toLight: "换成浅色", toDark: "换成深色", light: "浅色", dark: "深色", title: "特效工作台",
  undoHint: "撤销（Ctrl+Z）", redoHint: "重做（Ctrl+Y）", tidy: "整理", tidyHint: "把节点排整齐（Shift+L）", fitAll: "看全部", fitHint: "让所有节点都看得见（Shift+F）", greyHint: "灰度：先不看颜色，只看明暗", noFileTitle: "没有打开的特效", noFileText: "从左边点一个打开，或者新建一个。",
  node: { body: "主体", ribbon: "刀光", curve: "刀光", custom_shape: "我画的形状", projectile: "飞行的弹", beam: "光束", emitter: "循环", composite: "组合", palette: "色板", element: "元素", trait: "修饰", texture: "笔触" },
  nodeName: "节点叫什么？", sketchLeave: "画好的不要了？", sketchLeaveText: "还没存，关掉就没有了。", sketchLeaveYes: "不要了", copyCurve: "复制这条线", shapeSaved: "形状「{{name}}」存好了", paletteSaved: "色板「{{name}}」存好了",
  k: {
    everywhere: "整个页面", canvas: "画布", lists: "我的特效（先点一下左边的列表）", sketch: "画形状的窗口", words: "写给 AI 的话",
    save: "马上存", undo: "撤销", redo: "重做", keys: "打开这个窗口", play: "播放 / 停", close: "关掉窗口、菜单", copyNode: "复制选中的节点", delNode: "删掉选中的节点", hideNode: "隐藏 / 显示选中的节点", tidy: "排整齐", focus: "看选中的节点", fit: "看全部节点", all: "全选", box: "框选", addPick: "多选一个", pan: "挪画布", zoom: "放大缩小", composer: "显示 / 收起给 AI 写话的地方", renameNode: "给选中的节点改名",
    rename: "改名", copy: "复制一份", del: "删除（能撤销）", undoList: "撤销上一次改名、删除、挪动", up: "上一个 / 下一个", fold: "收起 / 展开文件夹", open: "打开", several: "选几个", none: "不选了", drag: "挪到文件夹里", closeTab: "关掉标签", renameTab: "给标签改名", copyCurve: "复制选中的线", delCurve: "删掉选中的线", send: "生成", line: "换行",
    key: { drag: "拖", click: "点", wheel: "滚轮", space: "空格", empty: "空白处拖", rightEmpty: "空白处右键", rightDrag: "右键拖", dbl: "双击", middle: "中键点", dblName: "双击名字" }
  }
};
const en: typeof zh = {
  newEffect: "New effect", newHere: "New effect here", newFolder: "New folder", importFile: "Import effect files", bin: "Recycle bin", refresh: "Read again", search: "Search effects…",
  blank: "Empty effect", slash: "Slash", burst: "Burst", flying: "Projectile", loop: "Looping", starts: "From scratch", templates: "From a template", fromCard: "From a reference card…", effectName: "New effect", folderName: "New folder",
  rename: "Rename", copy: "Duplicate", move: "Move to…", remove: "Delete", open: "Open", undo: "Undo", cancel: "Cancel", ok: "OK", close: "Close", copyPath: "Copy path", copiedPath: "Copied: {{path}}", more: "More", edit: "Edit", hide: "Hide",
  closeOthers: "Close the others", closeTab: "Close (saves first)", newTab: "New effect", picked: "{{n}} selected", pickHint: "Click to open, Ctrl or Shift + click to select several", noFiles: "No effects yet. Use “New effect” above to make the first one.", notFound: "Nothing found for “{{q}}”",
  copySuffix: "copy", made: "Created “{{name}}”", renamed: "Renamed to “{{name}}”", copied: "Duplicated: “{{name}}”", copiedN: "Duplicated {{n}} items", moved: "Moved to “{{folder}}”", top: "top level", removed: "Deleted “{{name}}”", removedN: "Deleted {{n}} items", undone: "Undone", backIn: "“{{name}}” is back", savedNow: "Saved “{{name}}”", saveBad: "Not saved", saving: "Saving", saveOk: "Saved", saveWait: "Saving soon", imported: "Imported “{{name}}”", hidden: "“{{name}}” is hidden from the library", shown: "Everything is shown again",
  failed: "That didn't work: {{why}}", notSaved: "The last changes couldn't be saved, so nothing was done: {{why}}", notClosed: "“{{name}}” couldn't be saved and stays open: {{why}}", badName: "This name can't be used", notEffect: "“{{name}}” is not an effect file", noServer: "The workbench doesn't answer. Is it still running?", dropped3d: "Removed {{n}} Minecraft 3D nodes from this effect, they are no longer supported",
  moveTitle: "Move to which folder?", moveHere: "Move here",
  binTitle: "Recycle bin", binAbout: "Everything you deleted. Restored things go back where they were", binEmpty: "The recycle bin is empty", restore: "Restore", emptyBin: "Empty the bin", emptyAsk: "Empty the recycle bin?", emptyText: "{{n}} items will be deleted from the disk for good.", emptyYes: "Empty it", emptied: "The recycle bin is empty now", stuck: "{{n}} items are in use by another program and are still there", wasIn: "was in “{{folder}}”", all: "All",
  type: { effect: "Effect", folder: "Folder", shape: "Shape", palette: "Palette", asset: "Made by AI", card: "Reference card" },
  tabFiles: "My effects", tabNodes: "Library", searchNodes: "Search nodes…", add: "Add to the canvas", added: "Added “{{name}}”", needFile: "Open or create an effect first", addHint: "Click + to add, or drag it onto the canvas",
  shapes: "Shapes", traits: "Modifiers", elements: "Elements", palettes: "Palettes", textures: "Strokes", mine: "Mine", builtin: "Built in", drawShape: "Draw a shape", aiTrait: "Let the AI make a modifier", aiElement: "Let the AI make an element", newPalette: "Make a palette", toCard: "Save as reference card", aiEdit: "Change with AI", aiMade: "Made by AI", fromCardBadge: "From a reference card", curves: "{{n}} curves", showAll: "Show the {{n}} hidden ones again",
  useCard: "Add to effect", useCardHint: "Adds it to the open effect, with its colours", newFromCard: "New effect from it", askAi: "Mention to the AI", askAiHint: "Writes @{{name}} into the prompt, so that the AI works after it", cardAdded: "Added “{{name}}” to “{{file}}”", cardBusy: "One moment…",
  toPixel: "Pixel workbench", toPixelShort: "Pixel\nbench", toPixelHint: "Back to the pixel workbench (characters, skeletons, assets)", keys: "Shortcuts", keysHint: "All shortcuts (?)", toLight: "Light theme", toDark: "Dark theme", light: "Light", dark: "Dark", title: "Effects workbench",
  undoHint: "Undo (Ctrl+Z)", redoHint: "Redo (Ctrl+Y)", tidy: "Tidy up", tidyHint: "Arrange the nodes (Shift+L)", fitAll: "Show all", fitHint: "Bring all nodes into view (Shift+F)", greyHint: "Greyscale: light and dark only, without colours", noFileTitle: "No effect is open", noFileText: "Open one at the left, or create a new one.",
  node: { body: "Body", ribbon: "Slash", curve: "Slash", custom_shape: "My shape", projectile: "Projectile", beam: "Beam", emitter: "Loop", composite: "Group", palette: "Palette", element: "Element", trait: "Modifier", texture: "Stroke" },
  nodeName: "Name of the node", sketchLeave: "Throw away the drawing?", sketchLeaveText: "It isn't saved yet.", sketchLeaveYes: "Throw away", copyCurve: "Duplicate this curve", shapeSaved: "Saved the shape “{{name}}”", paletteSaved: "Saved the palette “{{name}}”",
  k: {
    everywhere: "Everywhere", canvas: "Canvas", lists: "My effects (click the list first)", sketch: "Shape window", words: "Prompt for the AI",
    save: "Save now", undo: "Undo", redo: "Redo", keys: "Open this window", play: "Play / stop", close: "Close windows and menus", copyNode: "Duplicate the selected nodes", delNode: "Delete the selected nodes", hideNode: "Hide / show the selected nodes", tidy: "Arrange the nodes", focus: "Look at the selected nodes", fit: "Show all nodes", all: "Select all", box: "Select with a frame", addPick: "Select one more", pan: "Move the canvas", zoom: "Zoom", composer: "Show / hide the AI prompt", renameNode: "Rename the selected node",
    rename: "Rename", copy: "Duplicate", del: "Delete (can be undone)", undoList: "Undo the last rename, delete or move", up: "Previous / next", fold: "Close / open a folder", open: "Open", several: "Select several", none: "Select nothing", drag: "Move into a folder", closeTab: "Close a tab", renameTab: "Rename a tab", copyCurve: "Duplicate the selected curve", delCurve: "Delete the selected curve", send: "Generate", line: "New line",
    key: { drag: "Drag", click: "click", wheel: "Wheel", space: "Space", empty: "Drag on empty space", rightEmpty: "Right click on empty space", rightDrag: "Right drag", dbl: "Double click", middle: "Middle click", dblName: "Double click the name" }
  }
};
i18n.addResourceBundle("zh-CN", "translation", { ppf: zh }, true, true);
i18n.addResourceBundle("en-US", "translation", { ppf: en }, true, true);
/** what a node is, by its type */
export const typeName = (type: string): string => String(i18n.t(`ppf.node.${type}`, { defaultValue: type }));
export const say = (key: string, values: Record<string, unknown> = {}): string => String(i18n.t(`ppf.${key}`, values));
