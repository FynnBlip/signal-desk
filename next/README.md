# Signal Desk · Astryx 新版

## 用同一句话比较不同环境和模型

1. 在「语音合成」选本机音色，生成一句话，点「去模拟通话环境」。
2. 点「信道仿真」里的场景色条，播放时可以在公园、咖啡厅等环境之间连续切换。分贝数是参考环境级别，实际混音按照信噪比（SNR）。浏览器试听使用短片段，不含 Opus 编解码。
3. 右侧只勾选要生成文件的环境。全部取消可单独测试 Opus。输出用本机素材和选定种子生成。新工作区没有环境录音时，需先准备噪声素材。
4. 输出旁点「去降噪」，先运行 GTCRN，再点「再选一组设置盲听」。默认第二组为 FastEnhancer-S。要测试 DPDFNet2，请先从「怎么选模型」导入 16 kHz 权重。

## 第一次使用

气泡会指向当前操作，播放后才进入下一项。按 Esc 或点关闭按钮暂停提示，在引导页点「开启气泡」即可恢复。待复核练习在服务重启后仍能继续。

- [本机音色、MiniMax、OpenAI 与自定义 URL](../docs/TTS-Provider.md)支持在本机生成语音，再带入信道仿真。
- [真实降噪试听与候选版本](../docs/Denoise-Provider.md)可从练习结束页进入，也可以直接打开[带引导的降噪处理](http://127.0.0.1:8093/#denoise?tour=1)。正式评测完成后，按「查看本轮结果」复听，原始矩阵仍在时可直接用该条录音试新模型。
- 在 next 目录执行 `python -B verify-isolated.py --studio` 可使用全新临时工作区验收离线链路和密钥设置。需要 Playwright 和 Edge。

[工作台](http://127.0.0.1:8093/#home) 首次进入会收起高级工具。点击「开始样例评测」直接试跑约 10 秒，也可以跳过引导。浏览器记住这次选择。以后可以通过「带我跑一轮」再次进入。

| 步骤 | 操作 |
| --- | --- |
| 1 · 准备 | [样例练习](http://127.0.0.1:8093/#practice) 使用同一句本机合成人声，两种模拟处理随机分配给 A、B，分数预设。本机运行时，练习音频、听感和记录保存在 `next/.runtime/local/practice`，不进入正式账本。[本机引导评测](http://127.0.0.1:8093/#guide) 会先检查素材，沿用实验版本或预选可用版本，点击「启动本机评测」才会保存选择和开始任务。 |
| 2 · 运行 | 可以切换页面或刷新。工作台显示当前环节和处理数量。不同环节和版本可能有不同的任务量，百分比随环节重置。运行中的页面约每秒查询一次。后台标签暂停查询，回到前台自动同步。 |
| 3 · 盲听 | 完成后进入试听。A 和 B 分别显示播放时间。点击波形只定位当前一段，切换时另一段暂停并保留进度。开启「同位置切换」可从另一段正在播放的位置接着听。点顶部已完成的第 1、2 步可回看配置与运行记录，返回后继续试听。先播放 A 和 B，再选择听感，也可以跳过。听感不会替代判定。 |
| 4 · 确认 | 核对判定和影响，再确认保存。正式归档有二次确认。需要查看所有样本或放弃正式结果时，进入「完整结果」。 |

四版本基准、音频评分、音色生成和声线回归在运行时也会在顶部提供进度入口。临时样例服务的进行中任务仅保存在内存中，重启服务会中止尚未保存的练习。

## 工作台快捷操作

默认暖白主题采用暖灰侧栏和浅色三维图。点击顶部侧栏图标可收起导航，当前浏览器会记住折叠状态。用 `Ctrl+K` 或侧栏搜索按钮查找页面、历史轮次、版本或日期。用上下键选中，回车打开，Esc 关闭。

在首页拖动三维图可以旋转视角。选择点位后，播放按钮和真实波形对应当前音色，点击波形可以定位。点击小喇叭展开浏览器自带的播放控制。侧栏最近实验可以直接打开归档结果。

## 启动

项目根目录的 [启动.bat](../启动.bat) 现已默认打开新版。也可以在 Windows 中双击 [Start Signal Desk.cmd](Start%20Signal%20Desk.cmd)。它会启动或复用本机隔离实例，并用默认浏览器打开 `http://127.0.0.1:8093/`。

在本目录安装并构建前端。

```powershell
npm ci
npm run build
npm run astryx -- doctor --built public
```

使用装有项目根目录 `requirements.txt` 的 Python 环境运行。两个命令各占用一个终端。

```powershell
python -B start.py --profile sample
python -B start.py --profile local --copy-history --copy-resources
```

本机验收使用 `.runtime/venv/Scripts/python.exe`。该环境保留在本目录下，可用它代替上面命令中的 `python`。

| 入口 | 数据 | 验证用途 |
| --- | --- | --- |
| [8092 · 样例](http://127.0.0.1:8092/) | `next/.runtime/sample/data` | 独立样例接口，启动、进度、样本筛选、盲听、判定、归档。人声由本机合成，分数与判定为样例。 |
| [8093 · 本机工作区](http://127.0.0.1:8093/#history) | `next/.runtime/local/data` | 复用 FastAPI 与音频模块。已复制历史 JSON 和对应的可用 WAV。可检查真实历史结果。 |
| 8090 · 原工作台 | 项目根目录 `data` | 使用 [启动旧版.bat](../启动旧版.bat) 单独打开。两个工作区不持续同步。 |

`--copy-history` 将原项目的历史和被引用的 WAV 复制到独立目录，并重写音频路径。已有本机副本不会被覆盖。两个新版端口各自持有浏览器存储，其中 `signal-next.theme` 保存主题。

`--copy-resources` 复制旧项目已有音色、噪声、工具输入与评分记录，保留隔离目录中的既有文件。已有外置 AudioBox 权重可用 `--checkpoint <文件>` 复制到 `next/.runtime/local/models/audiobox-aesthetics/checkpoint.pt`。本机验收实例从现有模型目录复制了权重，并校验了两份文件的 SHA-256。六场景噪声和 AudioBox 已检测通过，目录评分已实际完成一条 WAV 的模型推理。

本机验收实例使用了已保存在项目中的 MiniMax 系统音色。原生成清单记录了统一探针、服务和模型、26 个独立音色 ID、生成完成时间及字节大小。验收时对源文件与副本分别计算 SHA-256，通过现有导入校验并单独拟合四簇，隔离基线 ID 为 `local-verification-20261126`。新来源清单位于 `next/.runtime/local/_verification/voice-import/manifest.json`。新资源可使用 `python -B import_voice.py <manifest.json> --check` 预检，确认资源真实来源后使用同一命令去掉 `--check` 导入，再在声线资源页聚类与激活。来源清单填写规则见 [音色导入说明](../docs/Voice-Import.md)。合成服务读取独立工作目录 `next/.runtime/local/.env` 中的配置。

## 前后端如何协作

- [首页](src/overview.jsx)把最新轮次、场景分差和可试听的[三维声线图](src/space.jsx)放在一起。三维图使用同一批次的 21 维声学特征做标准化和 PCA，沿用 CSV 中的簇编号。坐标反映本批次内的相对位置，跨批次不能直接比较坐标。只为展示图表时无需反序列化聚类模型。
- [客户端会话](src/session.js)按页面请求概览、任务和当前轮次。隐藏标签页暂停轮询。[工作台接口](workbench.py)提供轻量摘要和按需明细。盲听界面只拿到试听所需字段，历史音频按实验、轮次和样本定位。
- [评测配置](src/configure.jsx)先检查素材。提交到 `/api/loop/plan` 时，服务端在同一任务锁内重新校验实验与版本，已完成但待复核的结果会阻止下一轮覆盖。配置或版本过期时请刷新再确认。
- [样本复核](src/results.jsx)可按场景、回退情况和音色筛选。[波形播放器](src/compare.jsx)切换两段音频时保持播放位置。四版本榜单按其指标排名，单轮判定另行检查最差常规样本等门槛。
- 新版服务直接加载项目的 `server` 与 `modules`，通过 `SIGNAL_DESK_WORKSPACE` 指定独立数据目录。修改 Python 源码后需重启进程。修改前端后重建 `public` 并刷新页面。评分公式仅支持受限数学表达式。评分缓存按音频内容和评测器身份校验。

## 功能对照

| 旧版入口或功能 | 新版页面和采用的 Astryx 组件或模板 | 代码及验收状态 |
| --- | --- | --- |
| 总览与继续任务 | Shell Side Nav 模式，SideNav、Card、Badge、Button | [overview.jsx](src/overview.jsx) 和 [session.js](src/session.js)，已运行 |
| 评测流程说明 | Inline Wizard 的步骤顺序，Heading、Card、Button | [main.jsx](src/main.jsx) 的 Workflow，逐步打开对应工具。 |
| 配置版本、素材准备 | Selector、Banner、Card、Dialog | [configure.jsx](src/configure.jsx)，已用样例和隔离工作区的正式素材启动评测。 |
| 当前环节、样本进度、停止 | Stepper、ProgressBar、Button | [main.jsx](src/main.jsx)，已在样例与正式运行中观察进度。 |
| 逐样本筛选与结果详情 | Incident Console 模式，TextInput、SegmentedControl、Table、ResizeHandle、BottomSheet | [results.jsx](src/results.jsx)，已验证正式结果的回退筛选和样例的手机证据面板。 |
| A/B、判定、归档 | 音频播放器、Badge、Dialog | [compare.jsx](src/compare.jsx) 和 [results.jsx](src/results.jsx)，样例与正式结果均验证了试听、判定、归档和重开。 |
| 实验历史与报告 | Card、Button、Dialog | [main.jsx](src/main.jsx)，历史结果、报告预览和 Excel / Markdown 接口 |
| 语料、TTS、信道、降噪 | FormLayout、TextArea、Selector、CheckboxInput | [tools.jsx](src/tools.jsx)，已验证真实本地 Opus、噪声叠加、降噪输出和回放。外部 TTS 等待独立凭据。 |
| 独立评分、历史任务、评分设置 | FormLayout、Selector、ProgressBar、Table | [evaluate.jsx](src/evaluate.jsx)，已用真实 AudioBox 权重完成 WAV 目录评分并在浏览器查看四项分数。 |
| 固定音色集、声线分布与回归 | Incident Console 的筛选与证据布局，Selector、SegmentedControl、Table、Dialog | [voice.jsx](src/voice.jsx)，已验证历史音色试听、可旋转三维分布、回归账本及新固定基线拟合与锁定。生成预览使用浏览器接口样例验证。 |
| 四版本基准与历史榜单 | Table、ProgressBar、Banner、Button | [benchmark.jsx](src/benchmark.jsx)，已从浏览器启动四版本基准并生成 156 组结果，可筛选、查看加权详情及播放六段配对证据。历史榜单提供下载入口。 |
| 真机采集 | Inline Wizard 的三段操作，Stepper、Selector、ProgressBar、Card | [capture.jsx](src/capture.jsx)，Chromium 模拟麦克风已走通两段分片、完整性校验、封存与 WAV 回听。实际手机和蓝牙设备还需验证。 |
| 预设演练 | SegmentedControl、Table、Dialog、Banner | [demo.jsx](src/demo.jsx)，复用旧演练规则，已验证回退案例、人工确认与 Markdown 下载。 |
| 环节日志与录音完整性 | Card、Stepper、ProgressBar、音频播放器 | [main.jsx](src/main.jsx) 和 [recording.js](src/recording.js)。录音分片保存在 `next/.runtime/local/data/real_capture`。 |

暖白和深色分别使用 Neutral 和 Gothic 主题，右上角通过日月按钮切换，并保留 Signal Desk 的中文字体顺序。组件 API 核对使用 `npm run astryx -- component <Name>`，模板骨架使用 `npm run astryx -- template incident-console --skeleton`。

## 回归检查

日常验证建议在本目录使用以下命令。浏览器脚本需要 Node、Playwright、Chromium 和已启动的 8093 本机实例。真实数据断言以本机第 8 轮、已有的 26 音色和四版本榜单为前提。

```powershell
python -B verify-browser.py
python -B verify-isolated.py
python -B verify-isolated.py --browser
```

第一条命令临时启动样例服务，所有写入操作在样例中进行，本机工作区只读。第二条需要本机权重、音色、噪声和完整的历史评分缓存。它在临时副本中强制重算一个文件，复用其余校验通过的缓存，验证 156 对样本的判定、投票、归档、重复提交拦截及重播。第三条命令在临时副本中通过真实浏览器执行样例和本机两套引导，检查实时进度、试听、确认和账本隔离。命令结束后清理副本。在项目根目录执行 `python -B -m unittest discover -s tests -v` 和 `python -B scripts/check_release_tree.py` 检查后端和发布文件。

以下为单独调试脚本，部分脚本会写入所连接的工作区。浏览器验收脚本为 [verify.cjs](verify.cjs)。在两个实例启动后，用装有 Playwright 的 Node 环境执行 `node verify.cjs`。截图输出到 `next/.runtime/screenshots`。

[verify-tools.cjs](verify-tools.cjs) 需要以 `--copy-resources` 启动本机实例，使用 Chromium 模拟麦克风，覆盖声线试听、回归账本、四版本历史证据、报告、演练和评分设置。已验证的真实目录评分记录编号为 `20261126-230044-396b68ca`，保存在 `next/.runtime/local/data/runs/evaluate`。

[verify-themes.cjs](verify-themes.cjs) 核对 390px 下的导航、18 个页面、两套主题与五个旧入口的路由兼容。[verify-real.cjs](verify-real.cjs) 用 `SIGNAL_DESK_REAL_RUN_ID` 指定本机隔离工作区中待复核的轮次，执行筛选、试听、确认和归档验收。脚本会在该隔离工作区写入一次人工复核与归档。

## 本机验收记录

- [第 8 轮 V2 → V3](http://127.0.0.1:8093/#results/%5B%22exp-20260909-222700%22%2C%22loop-20261126-231238-e9792c52%22%5D) 使用已有 MiniMax 音色、噪声素材、Opus、实际降噪链和 AudioBox 模型。模型评分覆盖 494 个音频文件，生成 156 组 A/B 结果，其中 57 组回退。地铁样本的 PQ 从 4.9684 降到 4.8244。最差常规样本降幅超过门槛，归档决定为保留 V2 基准并继续优化。
- [V1–V4 固定基准](http://127.0.0.1:8093/#benchmark) 使用同一个 26 音色、6 场景队列，复用相同输入上的已有评分，并新增 312 个 AudioBox 评分。结果保存在 `.runtime/local/data/loop/benchmarks/golden-v1-51e3d9d1ddbc7068/`。重启后 156 组结果可重新打开，已在浏览器实播干净语音、退化输入与 V1–V4 对应的六段音频。
- 为了在 Windows 上重启后继续读取新音色集，导入暂存目录现在继承工作区权限。验收从带校验和的同一批素材恢复了原音色集，并比对四簇分配和已保存的基准结果。
- 固定基准采用合成语音进行实际音频处理与推理。项目中的场景噪声原文件来源未声明。在线 TTS 使用预览样例，采集链路使用 Chromium 模拟麦克风。
