# 自动分部件用的小网络（shared/seer.js）怎么重新训练

工作台只加载 `shared/seer.js` 和 `shared/seer-weights.js`（约 370 KB 的数字，纯 JS 算，不联网；切图、打开切好的人物时才加载）。
`seer-weights.js` 没有或者坏了，就退回老规则 `shared/slice-rules.js`，页面上会提醒。

| 文件 | 是什么 |
|---|---|
| `base-weights.js` | 起点：只看过程序画的假人（`test/cast-figures.mjs`），没看过真图 |
| `tune.mjs` | 训练，纯 Node，没有依赖：从起点接着练，一半真图（每次随机换颜色、比例、大小），一半假人 |
| `pictures.mjs` | 读真图和标准答案（文件夹里放什么、怎么写，见它开头） |
| `pack.mjs` | 数字 ↔ `seer-weights.js`（里面写着给哪种体型、哪些部件练的，对不上就不用） |
| `kinds.mjs` | 按 `--body` 找到一种体型要的东西：部件、关节、网络来自 `shared/bodies/<id>.js` 的 `net`，其余来自 `kinds/<id>.mjs` |
| `kinds/<id>.mjs` | 一种体型：谁来画假图、真图可以怎么变、手写答案的字母。现在只有 `human` |

装在工作台里的 `shared/seer-weights.js` 可以是起点那份，也可以是用真图练过的那份；测试两份都要过。

## 改好了一个人物，想让它学会

1. 准备一个文件夹（不要放进仓库），每个人物：`<名字>.png`（这个人物的 `char/dir_right.png`），加上他在工作台里改好、保存过的
   `<名字>.labels.png`（`char/rig/labels.png`）和 `<名字>.rig.json`（`char/rig/rig.json`）；「披风 / 长发」那块其实是头发的，再放一个空文件 `<名字>.hair`。
   手写的 `<名字>.txt` 也行。
2. 练（只用 2 个线程；Windows 上前面加 `start /b /low /wait` 就不会卡别的事）：

```
cd pixel\tools\seer
node tune.mjs <文件夹> ..\..\shared\seer-weights.js --steps 200 --workers 2 --seed 1
```

参数、线程数、图都一样，出来的数字就一样。

3. 看有没有用，要拿**没练过的**人物打分：`--without 名字` 练一份不看他的，再用那份给他打分（练过的人物分数高不说明问题）。
4. `node pixel/test/cast.test.mjs`、`slice.test.mjs`、`robe.test.mjs`、`seer.test.mjs`。

## 别的体型（四条腿……）

命令一样，多一个 `--body <id>`，数字写到那种体型自己的文件里；不写就是人，和以前一样。先要有 `shared/bodies/<id>.js`（`net: seerOf(…)`，不用登记）和 `kinds/<id>.mjs`，
怎么写见 `docs/体型-接口约定.md` 第 7 节。

```
node tune.mjs - ..\..\shared\bodies\beast-weights.js --body beast --steps 3000 --workers 2 --rate 0.001
```

- 从哪里开始：`kinds/<id>-base.js`（有的话），没有就从人的起点接着练：认线条、认颜色的那些层都留着，只有最后一层（哪个部件、哪个关节）从零开始。`--from human`、`--from new` 可以自己定。
- 练好的、只看过假图的那份另存成 `kinds/<id>-base.js`，以后用真图微调就从它开始：`node tune.mjs <文件夹> ..\..\shared\bodies\<id>-weights.js --body <id> --steps 200`。
- 真图文件夹里放的东西一样；`<名字>.rig.json` 的体型要对得上，`.hair` 只有人有。

## 让它认得新的样子，从头练

在 `test/cast-figures.mjs` 里加画法，然后 `node tune.mjs - new-base.js --from base-weights.js --steps 3000 --rate 0.001`（`-` = 只用假人；`--from new` = 从零开始，
要多得多的步数）。种子 1–49999 留给测试，训练用的是 400000 以后的。
`castFigure(种子, { hero: true })` 画的是图像模型爱画的那种主角：搭在肩上的披风、敞开的大衣、宽裤子、拔出来的刀；`kinds/human.mjs` 里八个假人有五个是这种。

起点这一份是用同样算法的 C 程序（快十几倍）练的：先是 4 万个假人，种子 300000–339999，每步 96 张，一共约 5000 步；加了近侧手里的东西和披风前片以后，从那份接着练 1400 步，每步 64 张，4.6 万个假人（种子 2000000 以后）。C 程序不在仓库里，
所以起点的数字不能用这里的 Node 脚本一模一样地重做出来，只能练出差不多的；从起点往后的每一步都可以重做。
