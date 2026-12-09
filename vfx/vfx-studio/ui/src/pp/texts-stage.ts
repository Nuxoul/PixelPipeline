/** PixelPipeline: the words of the stage, the restart and the changes of an AI (ui/src/pp/stage-*). tr("key", { … }) anywhere, t(`ppStage.${key}`) in components */
import i18n from "@ui/i18n";

const zh = {
  title: "预览", gameView: "游戏画面", gameViewHint: "场景里站一个人，看大小和打中的时机",
  plainView: "透明底", plainViewHint: "只看特效，放到最大",
  figure: "人物", figureHint: "按游戏里的身高站一个参考人物，只在预览里，不会导出", figureHeight: "参考人物的身高（像素）",
  zoom: "放大", more: "更多预览设置",
  scene: "场景", scenes: { cathedral: "暮色圣殿", plains: "黄昏原野", dungeon: "幽暗地牢", dark: "纯黑" },
  mode: "预览模式", modeHint: "这个特效用在哪：参考人物站的地方、打中时的反应都跟着变，导出时也认它",
  modes: { weapon: "纯特效", target: "目标受击", ground: "地面爆发", caster_to_target: "弹道命中", body: "循环环绕" },
  trigger: "触发帧", triggerFrame: "第 {{n}} 帧", triggerHint: "打中的是哪一帧：人物在这一帧闪白、往后退，地面震一下",
  rigWait: "正在拿人物…", rigNone: "人物没拿到，点「这个人物」再试", rigElsewhere: "「{{name}}」在另一个特效的标签里", rigFrame: "{{name}} · {{action}} · 第 {{n}} 帧", rigNoFrame: "{{name}} · {{action}}",
  rigHint: "预览里是骨骼页的「{{name}}」在放「{{action}}」，特效的位置和时间就是关键帧上的。改了会自动存，回到骨骼页就能看到",
  rigFigure: "这个人物", rigFigureHint: "骨骼页里的人物和动作", rigPlain: "普通小人", rigPlainHint: "原来的参考小人",
  rigFailed: "人物没拿到，先用普通小人：{{error}}", openFailed: "打不开这个特效：{{error}}",
  aiNotRead: "AI 素材没读到：{{error}}", aiNotDrawn: "AI 素材画不出来（{{status}}）", drawing: "正在画…",
  aiBin: "AI 把「{{name}}」挪进了回收站，你这边还有没存完的改动，先留着",
  aiToo: "AI 也改了「{{name}}」，你正在改的留着", aiDid: "AI 刚{{text}}", aiBack: "撤回了：{{text}}",
  handWindow: "有一个窗口还开着", handText: "输入框里还有字", handSettings: "设置页还开着", handSaving: "特效还在自动保存", notNow: "先不"
};

const en: typeof zh = {
  title: "Preview", gameView: "In game", gameViewHint: "A scene with somebody in it: how big it is, and when it hits",
  plainView: "Transparent", plainViewHint: "Only the effect, as big as it fits",
  figure: "Figure", figureHint: "A reference figure as tall as your characters. Only in the preview, never exported", figureHeight: "Height of the reference figure (pixels)",
  zoom: "Zoom", more: "More preview settings",
  scene: "Scene", scenes: { cathedral: "Cathedral", plains: "Plains", dungeon: "Dungeon", dark: "Black" },
  mode: "Used as", modeHint: "Where this effect is used: where the figure stands and how it reacts. Exports use it, too",
  modes: { weapon: "Effect only", target: "Hits a target", ground: "Ground burst", caster_to_target: "Projectile", body: "Loop around a body" },
  trigger: "Hit frame", triggerFrame: "Frame {{n}}", triggerHint: "The frame that hits: the figure flashes and is pushed back, the ground shakes",
  rigWait: "Getting the character…", rigNone: "No character. “This character” tries again", rigElsewhere: "“{{name}}” belongs to another effect's tab", rigFrame: "{{name}} · {{action}} · frame {{n}}", rigNoFrame: "{{name}} · {{action}}",
  rigHint: "“{{name}}” from the bones page plays “{{action}}”; the effect is where and when the keyframe says. Changes are saved by themselves and show up there",
  rigFigure: "This character", rigFigureHint: "The character and action of the bones page", rigPlain: "Plain figure", rigPlainHint: "The usual reference figure",
  rigFailed: "Couldn't get the character, using the plain figure: {{error}}", openFailed: "Can't open this effect: {{error}}",
  aiNotRead: "AI assets couldn't be read: {{error}}", aiNotDrawn: "An AI asset can't be drawn ({{status}})", drawing: "Drawing…",
  aiBin: "An AI moved “{{name}}” to the bin. You have changes that aren't saved yet, so it stays open",
  aiToo: "An AI changed “{{name}}”, too. What you are doing stays", aiDid: "AI: {{text}}", aiBack: "Taken back: {{text}}",
  handWindow: "A window is still open", handText: "There is text in an input box", handSettings: "The settings are open", handSaving: "Effects are still being saved", notNow: "Not now"
};

i18n.addResourceBundle("zh-CN", "translation", { ppStage: zh }, true, true);
i18n.addResourceBundle("en-US", "translation", { ppStage: en }, true, true);

export const tr = (key: string, vars?: Record<string, unknown>): string => i18n.t(`ppStage.${key}`, vars as any) as unknown as string;
