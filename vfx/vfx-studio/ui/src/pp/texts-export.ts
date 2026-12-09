/**
 * PixelPipeline: the words of our export and AI parts, Chinese and English (upstream's two files stay upstream's). t("ppx.…"); importing this file is enough.
 */
import i18n from "@ui/i18n";

const zh = {
  engine: "导出到引擎", engineHint: "给 Unity、Godot、Roblox 或者别的引擎用：图、动画、声音、说明都在里面",
  more: "图片 / 视频", moreHint: "单独要一张图、一段视频或者声音",
  png: "PNG 图片…", pngAbout: "所有帧排成一张图，大小、裁边、几列自己定",
  mp4: "MP4 视频", mp4About: "发给别人看的，带声音，黑色背景（苹果电脑上是透明的）",
  wav: "WAV 声音", wavAbout: "只要声音", wavNone: "这个特效没有声音",
  openExports: "打开导出的文件夹", notForEngine: "要放进游戏引擎，用左边的「导出到引擎」",
  needFile: "先打开一个特效", close: "关闭", gotIt: "知道了", openFolder: "打开文件夹", folderGone: "文件夹打不开：{{why}}",
  saved: "{{label}} 存好了", making: "正在做 MP4…", writeFailed: "没存进导出文件夹：{{why}}", mp4Black: "这台电脑做不了透明的视频，背景是黑色的",
  noFfmpeg: "这台电脑上没有 ffmpeg，做不了 MP4",
  noFfmpeg1: "MP4 要靠一个叫 ffmpeg 的免费小程序来做。别的导出（引擎、PNG、声音）都不用它。",
  noFfmpeg2: "Windows 上装它：按 Win 键，输入 powershell 打开，粘贴下面这一行，回车。装完重启工作台再导一次。",
  mp4Failed: "MP4 没做成", pngInstead: "改成导出 PNG", copy: "复制", copied: "已复制",
  name: "导出名", nameHint: "英文名，Unity / Godot / Roblox 里用它", targets: "目标", generic: "通用（PNG + JSON）",
  layers: "前后层", layersAuto: "自动（Roblox 有后层时分开，其它合并）", layersMerged: "合并成一层", layersSplit: "前层、后层分开",
  trim: "四周空白", trimCenter: "裁掉（以中心为准，挂点不偏）", trimNone: "不裁，留着整个画布",
  empty: "首尾空帧", emptyCut: "去掉（时间从第一帧有画面算起，音效一起挪）", emptyKeep: "保留",
  scale: "放大倍数", maxFrames: "最多帧数（0 = 全部）", gap: "帧间空隙（像素）", scaleNote: "放大倍数和帧数只管通用 / Unity / Godot，Roblox 会自己按格子挑。",
  grid: "格子", gridAuto: "自动", grid2: "2×2（4 格）", grid4: "4×4（16 格）", grid8: "8×8（64 格）", gridCustom: "自定义格子（正好放下所有帧，要新版 Roblox）",
  maxTex: "贴图最大边长", perStud: "多少像素 = 1 格", ppu: "Unity 每单位像素", godotDir: "Godot 放在哪（res://）",
  go: "导出", going: "导出中…", needTarget: "至少选一个目标", failed: "没导出来",
  done: "导出好了，{{n}} 个文件", rbx: "Roblox：{{layout}}，{{w}}×{{h}}，每格 {{cell}} 像素，{{size}}，{{cells}} 格 {{frames}} 帧，约 {{studs}} 格大（{{layers}}）", rbxUp: "放大 {{n}} 倍", rbxDown: "缩到 1/{{n}}",
  unity: "Unity：{{frames}} 帧，{{fps}} 帧/秒，每单位 {{ppu}} 像素", godot: "Godot：{{frames}} 帧，{{fps}} 帧/秒，放到 {{dir}}", genericDone: "通用：{{list}}",
  trimmed: "去掉了开头 {{a}} 帧、结尾 {{b}} 帧空帧（{{from}} → {{to}} 帧）", hit: "命中时间：{{t}} 秒（顿帧、震屏用，已经写进配置）", noHit: "命中时间：没有（循环的，或者没有打中的那一下）",
  readme: "每个目标的文件夹里都有 README.txt，写了怎么用。", again: "再导一次会换掉同名文件夹里的旧文件。",
  missing: "这几样素材找不到了，导出来会少这几层：{{list}}", aiLayers: "用到了 AI 做的素材：{{list}}。画面由工作台画好再导出，引擎里只有图，没有 AI 的代码。",

  folderSaved: "以后存到 {{dir}}", folderDefault: "以后存到工作台自己的文件夹",
  aiTitle: "AI 通道", aiAbout: "生成特效和骨骼编辑器里「让 AI 做一个动作」用的都是这一个。", now: "现在用的：{{what}}", nowNone: "还没配好",
  cli: "本机 CLI", openai: "OpenAI 兼容", anthropic: "Anthropic 兼容",
  cliFound: "这台电脑上找到 {{n}} 个", cliNone: "这台电脑上没有 claude / codex / gemini。改用旁边两种，填接口地址和密钥。", rescan: "重新找", scanning: "正在找…", there: "可用", notThere: "没装", notFound: "没找到 {{cmd}}",
  cliModel: "用哪个模型", sonnet: "sonnet（均衡）", haiku: "haiku（快）", dflt: "跟着本机的设置", codexProvider: "Codex 的 provider（可以不填）", codexNote: "Codex 连不上（WebSocket 超时）时，填你 Codex 配置里 model_provider 的名字，比如 custom。",
  claudeDirect: "会用 Claude Code 自己的设置直接连：{{label}} {{endpoint}}",
  presets: "常用的：", url: "接口地址", urlHint: "会请求 {{path}}", api: "接口类型", apiChat: "Chat Completions（/chat/completions，大多数站用这个）", apiResponses: "Responses（/responses，给 Codex 用的中转常常只收这个）",
  key: "密钥", keySaved: "已经存了密钥，不改就空着", keyShow: "显示 / 隐藏", keyOther: "换了网站，用的还是原来那个密钥。那个网站有自己的密钥就填在这里。", model: "模型", version: "API 版本",
  getModels: "获取模型列表", gettingModels: "获取中…", modelsFailed: "没拿到：{{why}}", searchModel: "搜索模型…", noModel: "没有对得上的模型",
  kinds: { image: "出图", video: "视频", voice: "语音", vector: "向量", check: "审核" }, wrongKind: "「{{id}}」看起来是{{kind}}模型。这里是让 AI 写特效用的，要选文字聊天模型（gpt、claude、deepseek、qwen、glm、gemini 之类）。出图模型在像素工作台里用。",
  test: "测试连通性", testing: "测试中…", testNote: "测试会真的问模型一句话（1 次请求）", testOk: "连上了，{{ms}} 毫秒", testReply: "{{model}} 回答：{{reply}}", testFailed: "没连上", useResponses: "换成 Responses 再测一次", save: "保存并启用", saving: "保存中…", saveOk: "AI 通道换成了 {{what}}", saveFailed: "没存上：{{why}}", unsaved: "改了还没保存",
  chipNone: "AI · 没配好", chipCliNone: "AI · 没找到 {{cli}}", chipNoKey: "AI · 没填密钥", chipHint: "打开 AI 设置。现在：{{what}}",

  kindsMore: "还能生成", projectile: "飞行物", projectileHint: "例如：高速穿透的寒冰晶刺、拖着弧线尾巴的暗影火球", emitter: "循环状态", emitterHint: "例如：旋转的金色护盾、往上飘的翠绿毒雾", texture: "条带笔触", textureHint: "例如：锯齿雷电裂纹刀光、水墨晕染剑气", palette: "色板", paletteHint: "例如：赛博霓虹青粉、幽冥鬼火青绿（7 级颜色）",
  cost: "一次大约 {{n}} 次请求", costMost: "，检查没过会自动重写，最多约 {{most}} 次", costPlan: "先规划 1 次，再给 2～4 个部件各写 1 次。每次请求都算你那个 AI 通道的用量；回答太长被截断、网络断了会再多一两次。", costOne: "写 1 次。每次请求都算你那个 AI 通道的用量；回答太长被截断、网络断了会再多一两次。", costEdit: "先找要改的地方（代码长的时候 1 次），再改 1 次。", used: "已经用了 {{n}} 次请求", usedAll: "这次用了 {{n}} 次请求",
  retry: "「{{name}}」第 {{n}} 次没过：{{why}}，重写", partFailed: "「{{name}}」没做成：{{why}}", wholeThing: "这个特效",
  builtIn: "这是自带的，AI 改不了。写一句想要什么，会做一个新的", brush: "笔触", aiEdit: "AI 修改", aiUndo: "撤销上次 AI 修改", aiUndone: "已经回到上一版",
  clear: "清空思路", goSettings: "去 AI 设置", raw: "原话", details: "详情", hide: "收起", handoff: "立即出代码", handingOff: "切换中…", resume: "按已有的思路继续", thinking: "思考过程", code: "代码", log: "过程", waiting: "还没有内容",
  madePalette: "做好了色板「{{name}}」，已经放进画布和节点库", madeProjectile: "做好了飞行物「{{name}}」", madeEmitter: "做好了循环状态「{{name}}」", madeTexture: "做好了笔触「{{name}}」，放在一条新的条带上", badAnswer: "AI 的回答用不了，再试一次",
  lookNote: "注意：{{what}}（最后一次也没改好，先放进来了，可以叫 AI 再改）",

  why: {
    cancelled: "已经停了", noKey: "还没填密钥。", noCli: "这台电脑上找不到 {{cli}}。装好它，或者换一种通道。",
    coding: "这个站只让 Codex、Claude Code 这类编程客户端用，别的程序直接连会被拒绝，换密钥也没用。要用它：先在你的 Codex 里配好这个站，再到「本机 CLI」选 Codex CLI。",
    responses: "这个站不收 Chat Completions，只收 Responses。把接口类型换成 Responses 就行。", notChat: "这个模型不能聊天，写不了特效（多半是出图、语音、向量模型）。点「获取模型列表」换一个文字聊天模型。",
    key: "密钥不对，或者过期了。", forbidden: "那个站拒绝了：密钥没有权限用这个模型，或者这个站不让这样用。", money: "那个站说余额不够了。", notFound: "地址或者模型名不对。OpenAI 兼容的地址一般以 /v1 结尾，例如 https://api.example.com/v1。", busy: "请求太多了，那个站让等一会儿再来。", theirs: "那个站自己出错了（{{code}}），过一会儿再试。", offline: "连不上那个站。看看地址、网络或者代理。", slow: "等太久没有回答。再试一次，或者换个快一点的模型。", bad: "那个站不接受这个请求，看看模型名和接口类型。", cut: "回答太长被截断了。把要求说简单一点，或者换个能写更长的模型。", ended: "说到一半断了，再试一次。",
    cliFailed: "本机的 {{cli}} 没能回答。在命令行里打开它，看看是不是要登录。", notAllowed: "AI 写的代码里有不许用的东西，所以没有运行它。再试一次。", json: "AI 的回答不是要的格式。再试一次。", patch: "AI 给的改法和原来的代码对不上，什么都没改。再试一次，或者说得具体一点。",
    looks: "AI 写了几次都没过检查：{{what}}。换个说法再试一次，或者用「深度思考」。",
    look: { big: "太大了，比人物高太多", empty: "大半时间是空的", dark: "太暗，糊成一团", lone: "零碎的小点太多", still: "几乎不动", few: "几乎看不见", place: "画的位置不对", sound: "声音没做好", slow: "画得太慢", craft: "层次不够", card: "没照参考卡来画", banned: "用了不许用的东西", broken: "代码跑不起来" }
  }
};

const en: typeof zh = {
  engine: "Export to engine", engineHint: "For Unity, Godot, Roblox or any other engine: pictures, animation, sound and a readme",
  more: "Picture / video", moreHint: "Just a picture, a video or the sound",
  png: "PNG picture…", pngAbout: "All frames on one picture; you choose size, cropping and columns",
  mp4: "MP4 video", mp4About: "To show to somebody: with sound, on black (transparent on a Mac)",
  wav: "WAV sound", wavAbout: "Only the sound", wavNone: "This effect has no sound",
  openExports: "Open the export folder", notForEngine: "For a game engine use \"Export to engine\" on the left",
  needFile: "Open an effect first", close: "Close", gotIt: "OK", openFolder: "Open folder", folderGone: "The folder can't be opened: {{why}}",
  saved: "{{label}} saved", making: "Making the MP4…", writeFailed: "Not saved in the export folder: {{why}}", mp4Black: "This computer can't make a transparent video: the background is black",
  noFfmpeg: "There is no ffmpeg on this computer, so no MP4",
  noFfmpeg1: "An MP4 is made by a small free program called ffmpeg. The other exports (engine, PNG, sound) don't need it.",
  noFfmpeg2: "On Windows: press the Win key, type powershell and open it, paste this line and press Enter. Then restart the workbench and export again.",
  mp4Failed: "The MP4 didn't work", pngInstead: "Export a PNG instead", copy: "Copy", copied: "Copied",
  name: "Export name", nameHint: "English letters: Unity / Godot / Roblox use it", targets: "For", generic: "Any engine (PNG + JSON)",
  layers: "Front and back", layersAuto: "Automatic (apart for Roblox when there is a back, else one)", layersMerged: "One layer", layersSplit: "Front and back apart",
  trim: "Empty border", trimCenter: "Cut off (evenly, the anchor stays in the middle)", trimNone: "Keep the whole canvas",
  empty: "Empty frames", emptyCut: "Drop them at the start and end (the sound moves along)", emptyKeep: "Keep",
  scale: "Enlarge", maxFrames: "Most frames (0 = all)", gap: "Gap between frames (pixels)", scaleNote: "Enlarging and the number of frames are for any engine / Unity / Godot; Roblox picks what fits its grid.",
  grid: "Grid", gridAuto: "Automatic", grid2: "2×2 (4 cells)", grid4: "4×4 (16 cells)", grid8: "8×8 (64 cells)", gridCustom: "Custom (exactly as many cells as frames, needs a new Roblox)",
  maxTex: "Biggest texture", perStud: "Pixels per stud", ppu: "Unity pixels per unit", godotDir: "Folder in Godot (res://)",
  go: "Export", going: "Exporting…", needTarget: "Choose at least one target", failed: "The export didn't work",
  done: "Exported, {{n}} files", rbx: "Roblox: {{layout}}, {{w}}×{{h}}, {{cell}} pixels a cell, {{size}}, {{cells}} cells for {{frames}} frames, about {{studs}} studs ({{layers}})", rbxUp: "{{n}} times as big", rbxDown: "made 1/{{n}} as big",
  unity: "Unity: {{frames}} frames, {{fps}} fps, {{ppu}} pixels per unit", godot: "Godot: {{frames}} frames, {{fps}} fps, into {{dir}}", genericDone: "Any engine: {{list}}",
  trimmed: "Dropped {{a}} empty frames at the start and {{b}} at the end ({{from}} → {{to}})", hit: "Hits after {{t}} seconds (for hit stop and camera shake, written into the config)", noHit: "No moment of impact (it loops, or nothing hits)",
  readme: "Every target's folder has a README.txt that says how to use it.", again: "Exporting again replaces the old files in the folder of the same name.",
  missing: "These are gone, their layers will be missing: {{list}}", aiLayers: "Uses things made by an AI: {{list}}. The workbench draws them; the engine gets pictures, none of the AI's code.",

  folderSaved: "From now on into {{dir}}", folderDefault: "From now on into the workbench's own folder",
  aiTitle: "AI channel", aiAbout: "Used for making effects and for \"let the AI make a motion\" in the skeleton editor.", now: "In use: {{what}}", nowNone: "Not set up yet",
  cli: "Program on this computer", openai: "OpenAI compatible", anthropic: "Anthropic compatible",
  cliFound: "{{n}} found on this computer", cliNone: "No claude / codex / gemini on this computer. Use one of the other two with an address and a key.", rescan: "Look again", scanning: "Looking…", there: "Ready", notThere: "Not installed", notFound: "{{cmd}} not found",
  cliModel: "Which model", sonnet: "sonnet (balanced)", haiku: "haiku (fast)", dflt: "As set in the program", codexProvider: "Codex provider (optional)", codexNote: "When Codex can't connect (WebSocket timeout): the name of model_provider in your Codex config, e.g. custom.",
  claudeDirect: "Connects directly with Claude Code's own settings: {{label}} {{endpoint}}",
  presets: "Common ones:", url: "Address", urlHint: "asks {{path}}", api: "Interface", apiChat: "Chat Completions (/chat/completions, most sites)", apiResponses: "Responses (/responses, often the only one on relays for Codex)",
  key: "Key", keySaved: "A key is saved; leave empty to keep it", keyShow: "Show / hide", keyOther: "Another site, still the old key. If that site has its own key, put it here.", model: "Model", version: "API version",
  getModels: "Get the list of models", gettingModels: "Getting…", modelsFailed: "No list: {{why}}", searchModel: "Search…", noModel: "No model fits",
  kinds: { image: "picture", video: "video", voice: "voice", vector: "embedding", check: "moderation" }, wrongKind: "\"{{id}}\" looks like a {{kind}} model. Here the AI writes effects, so it has to be a text model (gpt, claude, deepseek, qwen, glm, gemini …). Picture models are for the pixel workbench.",
  test: "Test the connection", testing: "Testing…", testNote: "The test really asks the model something (1 request)", testOk: "Connected, {{ms}} ms", testReply: "{{model}} answers: {{reply}}", testFailed: "Not connected", useResponses: "Change to Responses and test again", save: "Save and use", saving: "Saving…", saveOk: "The AI channel is now {{what}}", saveFailed: "Not saved: {{why}}", unsaved: "Changed, not saved yet",
  chipNone: "AI · not set up", chipCliNone: "AI · no {{cli}}", chipNoKey: "AI · no key", chipHint: "Open the AI settings. Now: {{what}}",

  kindsMore: "Also", projectile: "Projectile", projectileHint: "e.g. a fast piercing ice shard, a shadow fireball with a curved tail", emitter: "Looping state", emitterHint: "e.g. a turning golden shield, rising green poison mist", texture: "Brush", textureHint: "e.g. a jagged lightning blade, an ink wash slash", palette: "Palette", paletteHint: "e.g. cyber neon teal and pink (7 steps)",
  cost: "About {{n}} requests each time", costMost: ", what fails the checks is written again: at most about {{most}}", costPlan: "One for the plan, then one for each of 2 to 4 parts. Every request counts on your AI channel; an answer that is cut off or a broken connection adds one or two.", costOne: "One. Every request counts on your AI channel; an answer that is cut off or a broken connection adds one or two.", costEdit: "One to find the place (when the code is long), one to change it.", used: "{{n}} requests so far", usedAll: "{{n}} requests this time",
  retry: "\"{{name}}\" failed try {{n}}: {{why}}. Written again", partFailed: "\"{{name}}\" didn't work: {{why}}", wholeThing: "the effect",
  builtIn: "This one is built in, the AI can't change it. Say what you want, it makes a new one", brush: "Brush", aiEdit: "Change with AI", aiUndo: "Take back the last AI change", aiUndone: "Back to the version before",
  clear: "Clear the notes", goSettings: "AI settings", raw: "Original message", details: "Details", hide: "Hide", handoff: "Write the code now", handingOff: "Changing over…", resume: "Go on from these notes", thinking: "Thinking", code: "Code", log: "Steps", waiting: "Nothing yet",
  madePalette: "Palette \"{{name}}\" is on the canvas and in the library", madeProjectile: "Projectile \"{{name}}\" is ready", madeEmitter: "Looping state \"{{name}}\" is ready", madeTexture: "Brush \"{{name}}\" is ready, on a new ribbon", badAnswer: "The AI's answer can't be used, try again",
  lookNote: "Note: {{what}} (the last try didn't fix it either; it was put in, the AI can change it again)",

  why: {
    cancelled: "Stopped", noKey: "There is no key yet.", noCli: "{{cli}} isn't on this computer. Install it, or use another channel.",
    coding: "This site only serves coding clients like Codex and Claude Code. Other programs are refused, another key doesn't help. To use it: set the site up in your Codex, then choose Codex CLI under \"Program on this computer\".",
    responses: "This site doesn't take Chat Completions, only Responses. Change the interface to Responses.", notChat: "This model can't chat, so it can't write effects (probably a picture, voice or embedding model). Get the list of models and choose a text model.",
    key: "The key is wrong or has expired.", forbidden: "The site refused: the key may not use this model, or the site doesn't allow this.", money: "The site says there is no credit left.", notFound: "The address or the model's name is wrong. OpenAI compatible addresses usually end in /v1, e.g. https://api.example.com/v1.", busy: "Too many requests, the site wants you to wait a moment.", theirs: "The site itself has a problem ({{code}}), try again later.", offline: "The site can't be reached. Look at the address, the network or the proxy.", slow: "No answer for too long. Try again, or use a faster model.", bad: "The site doesn't accept this request: look at the model's name and the interface.", cut: "The answer was too long and cut off. Ask for something simpler, or use a model that can write more.", ended: "It broke off in the middle, try again.",
    cliFailed: "{{cli}} on this computer couldn't answer. Open it in a terminal and see whether it wants you to sign in.", notAllowed: "The AI's code used something that isn't allowed, so it wasn't run. Try again.", json: "The AI's answer didn't have the right form. Try again.", patch: "The AI's change doesn't fit the code that is there, so nothing was changed. Try again, or be more specific.",
    looks: "The AI tried several times and didn't pass the checks: {{what}}. Say it differently, or use \"Deep\".",
    look: { big: "too big next to a character", empty: "empty most of the time", dark: "too dark, a muddy blob", lone: "too many single dots", still: "hardly moves", few: "hardly visible", place: "drawn in the wrong place", sound: "the sound isn't right", slow: "too slow to draw", craft: "too flat", card: "doesn't follow the reference card", banned: "uses something that isn't allowed", broken: "the code doesn't run" }
  }
};

// (the folder of the settings: a whole path, and nothing about Minecraft)
i18n.addResourceBundle("zh-CN", "translation", { ppx: zh, settings: { exportDesc: "「图片 / 视频」里的 PNG、MP4、WAV 存到这里。「导出到引擎」的文件在工作台的 projects/exports 里。", exportDirLabel: "文件夹（写完整路径，空着就用工作台自己的 projects/_exports）", exportDirPlaceholder: "例如 D:\\导出" } }, true, true);
i18n.addResourceBundle("en-US", "translation", { ppx: en, settings: { exportDesc: "PNG, MP4 and WAV from \"Picture / video\" go here. \"Export to engine\" writes into the workbench's projects/exports.", exportDirLabel: "Folder (the whole path; empty = the workbench's own projects/_exports)", exportDirPlaceholder: "e.g. D:\\exports" } }, true, true);

/** outside of a component */
export const tx = (key: string, vars?: Record<string, unknown>): string => String(i18n.t(`ppx.${key}`, vars as any));
