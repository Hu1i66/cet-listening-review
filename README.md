# 四六级听力与阅读复盘

**做完一套，回到原文和原声，找出答案究竟落在哪一句。**

## 在线练习 · 已发布

**[打开四六级真题练习站](https://cet4-listening-review.azure-swift-8125.chatgpt.site/)** · [直达四级](https://cet4-listening-review.azure-swift-8125.chatgpt.site/?level=4) · [直达六级](https://cet4-listening-review.azure-swift-8125.chatgpt.site/?level=6)

打开链接即可练习。页面顶部可以切换四级和六级，各有 8 套真题。首次打开会显示加载进度，再次进入会复用本地缓存。进度和答案草稿保存在当前浏览器。

在纸上做题，回网页输一串选项，就能看到估分和错题号。点错题，从答案依据的上一句开始听，听完这题的最后一处依据自动停。想独立重做就先收起解析，想查漏听了哪个词，再打开逐词高亮。

听力和阅读页面都支持划词翻译。单词可查释义和音标，整句和连续多段可译为中文，每次最多 4000 个字符。阅读原文优先使用懒笔记配套的中英对照，其他句段在线翻译。

顶部「听力」「阅读」可直接切换。**[六级阅读](https://cet4-listening-review.azure-swift-8125.chatgpt.site/reading/)**。这里覆盖 4 个考次共 12 套、360 道阅读题。做完后按 26–55 题顺序输入 30 个答案，就能按 Section A 5%、Section B 10%、Section C 20% 按权重折算到 249 分制练习估分，并只列出错题号。

**4 个考次 · 四级与六级各 8 套 · 400 道逐题复盘**

## 六级阅读怎么复盘

- **选词填空（26–35）**　点「看选词解析」，先看空格两侧判词形，再从本套词库筛候选，最后用搭配或句意取舍。展开「把词填回原句，看易混词」可以比较候选词，原文会标出本题空号。
- **长篇匹配（36–45）**　先一起看十条陈述，记住划线的人名、动作或限定词。按原文从 A 段往下读，想到题号时点段首「核对」，看哪些陈述匹配这一段，以及原文怎样改写了题干。
- **仔细阅读（46–55）**　先扫本篇的五个题干，再逐题读四个选项。「四项差在哪」提示要找什么。自己回文定位后点「看定位句」，想好选项再点「核对我的判断」，对照原句和最容易误选的那一项。「下一道错题」会收起上一题的依据和答案。

整套判分支持大小写与空格。Section B 依据实际套卷自动识别 A–O、A–P 或 A–R 段落范围。答案草稿、当前套卷和当前题号按设备保存在浏览器中。真题结构化数据位于 `public/reading/data/`，正文定位与答案校验使用 `../cet6-reading-recent2years/validator.py`。

电脑宽屏使用铺满窗口的复盘布局。判分、解析和题号收在左侧，文章与题目从页面顶部并排显示；打开解析后，当前题型的依据和选项辨析直接铺在题目栏内，减少纵向滚动。正文旁的 `A−`、`A+` 可在 88%–116% 间调整阅读字号，选择会保存在当前浏览器。

题库、脚本和样式使用长期缓存，相邻套卷在空闲时预取。划词翻译先查站内 10,671 条 CET 词条，单词未命中时查询云端词典。句段优先按完整选区翻译，备用服务按句和词边界分批处理。

## 四级真题

2024 年 12 月至 2026 年 6 月共八套，每套 25 题。目录列出配对的 PDF 和整卷录音出处，做完可以按题号展开四项讲解。[打开四级真题目录](docs/四级真题.md)

## 六级真题

先打开试卷和原声，做完再点对应的复盘笔记。原声入口为来源网站的分段播放器。

| 考次与套次 | 听力试卷 | 在线原声 | 做完再看 |
| --- | --- | --- | --- |
| 2026 年 6 月 · 第 1 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2026-06-1/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72026%E5%B9%B46%E6%9C%88%E7%AC%AC1%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/145/listening) | [25 题复盘](docs/review/2026-06-1.md) |
| 2026 年 6 月 · 第 2 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2026-06-2/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72026%E5%B9%B46%E6%9C%88%E7%AC%AC2%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/146/listening) | [25 题复盘](docs/review/2026-06-2.md) |
| 2025 年 12 月 · 第 1 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2025-12-1/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72025%E5%B9%B412%E6%9C%88%E7%AC%AC1%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/142/listening) | [25 题复盘](docs/review/2025-12-1.md) |
| 2025 年 12 月 · 第 2 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2025-12-2/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72025%E5%B9%B412%E6%9C%88%E7%AC%AC2%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/143/listening) | [25 题复盘](docs/review/2025-12-2.md) |
| 2025 年 6 月 · 第 1 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2025-06-1/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72025%E5%B9%B46%E6%9C%88%E7%AC%AC1%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/139/listening) | [25 题复盘](docs/review/2025-06-1.md) |
| 2025 年 6 月 · 第 2 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2025-06-2/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72025%E5%B9%B46%E6%9C%88%E7%AC%AC2%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/140/listening) | [25 题复盘](docs/review/2025-06-2.md) |
| 2024 年 12 月 · 第 1 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2024-12-1/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72024%E5%B9%B412%E6%9C%88%E7%AC%AC1%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/136/listening) | [25 题复盘](docs/review/2024-12-1.md) |
| 2024 年 12 月 · 第 2 套 | [打开 PDF](https://downloads.lazynote.cn/cet6/2024-12-2/%E8%8B%B1%E8%AF%AD%E5%85%AD%E7%BA%A72024%E5%B9%B412%E6%9C%88%E7%AC%AC2%E5%A5%97%E5%90%AC%E5%8A%9B%E7%9C%9F%E9%A2%98.pdf) | [听原声](https://www.yingyuzhenti.com/cet-6/papers/137/listening) | [25 题复盘](docs/review/2024-12-2.md) |

试卷来自「懒笔记」，分段原声来自「英语真题」。想按整套练习，可到[每日英语听力的整套综合目录](https://ai.eudic.net/ting/article?id=88c8460d-0b5c-11ea-89b8-00505686c5e6)按考次查找，播放前先核对套卷和对话开场。逐套出处及原站解析见[真题资料与出处](docs/真题资料.md)。

## 先看选项，边听边判断

比如四项都像职场话题。开场先报了一个节目名，可以轻轻划一下，继续等主持人说嘉宾到底来聊什么。最后核对四项时，就能看出选择是从哪一句开始变得明确的。用做题时的顺序回看这道题，见[2026 年 6 月第 1 套第 1 题](docs/review/2026-06-1.md#第-1-题)。

## 在本机运行

安装 Python 3 后，打开终端，运行以下命令下载并启动项目。

```sh
git clone https://github.com/Hu1i66/cet-listening-review.git
cd cet-listening-review
python3 server.py
```

在浏览器打开终端显示的本机地址，即可用随附的 25 题原创演示卷和配套合成录音体验。

有本地真题资料的版本可以通过右上角切换四级和六级。链接末尾加 `?level=4` 可直达四级。公开仓库的真题目录可以直接使用原站试卷与录音，逐题复盘笔记在 GitHub 上就能打开。

### 网页怎么用

1. 点「打开练习卷」，在纸上或 PDF 上作答。可以播放整套，也可以选一段单独练。
2. 点「整套判分」，按题序输入 25 个选项字母，例如 `aabda…`。支持空格、换行和大小写。
3. 点错题号回听，网页会显示这道题的英文题干和四个选项。正确答案和解析默认收起，方便先独立重做。
4. 想核对时再展开解析。先看每个选项的中文，再点 A–D 查看它为什么会让人误听、完整判断和对应原句。正确项给出确认依据，错误项标出「熟词误导」「原声没提」「方向相反」等问题。播音员最后念的题目收在「确认题意」里。
5. 只标记真正参与本题选项判断的内容：琥珀色是本题判断句里直接重复的关键词，紫色是选项与原声之间的对应替换。原文、逐项解析和依据句沿用相同颜色，普通背景词不再高亮。
6. 回到判分页，修改单题或替换整串，再点「重新判分」。

估分按题型加权。第 1–15 题每题权重为 1，第 16–25 题每题权重为 2，结果折算到 249 分。正式成绩采用[中国教育考试网公布的换算方式](https://cet.neea.edu.cn/html1/folder/19081/5124-1.htm)。

## 使用自己的听力材料

- 将有权使用的录音放在 `public/audio/`，为每套题在 `public/data/<id>.json` 准备答案、选项和时间点。参考 `public/data/demo.json` 的结构。
- 套卷列表分别读取 `public/data/index.json` 和 `public/data/index-cet4.json`，每项提供 `id` 和 `title`。在四级的目录项与套卷中设置 `"level": 4`。`audio`、`paper`、`source` 和可选的 `audioSource` 均在单套 JSON 中配置。
- `review` 控制单题回听的起止时间，`passagePractice` 控制整段播放。`transcripts` 可填写句子及逐词时间戳，`reviewNotes.steps` 用 `line` 指向同段原文的下标，从 0 开始。
- 网页运行只依赖 Python 标准库。Python 3.10 及以上的整理脚本用于从自备资料生成和校对时间点，按用途另需 `pypdf`、`requests`、`rapidfuzz`。音频转写需 FFmpeg、`numpy` 和 Apple Silicon 上的 `mlx-whisper`。如需指定校对脚本用的 FFmpeg 或已下载模型，可设置 `CET_FFMPEG` 或 `CET_WHISPER_MODEL`。

## 许可证

程序源码、原创演示材料及项目复盘笔记采用 [MIT 许可证](LICENSE)。真题、原声和第三方解析的权利归相应权利人，仓库提供原站入口。
