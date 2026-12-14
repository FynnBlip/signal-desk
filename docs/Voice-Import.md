# 无 Key 导入固定合成音色

已有合法的合成语音资源时，可直接导入本地 Cohort，不需要 MiniMax Key，也不会调用任何 TTS 服务。导入只复制音频和来源声明，不自动聚类、激活或晋级。

当前入口是本地 CLI，不提供网页文件上传或压缩包解包。后端函数为 `modules/02_voice/cohort_import.py` 的 `import_cohort(manifest_path, project_root, dry_run=False, cohort_id=None)`；CLI 与服务端使用同一套校验。

## 准备资源包

复制 [完整 26 条 manifest 模板](voice_import.example.json) 到自己的资源文件夹，命名为 `manifest.json`。将 26 段 WAV 放到该文件夹下，逐条填写 `items`。模板中的路径、来源、音色名、探针和全零哈希都是占位符，不能直接导入。

每段 WAV 必须来自不同的合成音色，朗读同一段普通话探针。不要把同一音色的 26 次生成当成 26 个音色。建议沿用 TTS 页的固定探针和约 8–12 秒长度；导入的技术底线是可解码、非空且非全静音、有限数值、单声道、8–48 kHz、至少 0.25 秒。不自动裁剪、重采样、混成单声道或修改音频。

- `schema` 固定为 `signal-desk.voice-import.v1`。
- `evidence_tier` 必须明确为 `synthetic_tts`。真人录音 `real_device` 仅作旁证，本入口拒绝；未知来源也拒绝，不自动改标签。声明合成来源不等于算法能够识别真人或合成音。
- `version_label` 是资源名称，`language_scope` 为 `mandarin`。
- 顶层 `probe_text` 与每条 `probe_text` 必须完全一致。
- `source.description/provider/model/rights` 分别说明来源、生成引擎、模型和使用权限依据。`same_probe_text` 与 `distinct_voices` 必须是 JSON 布尔值 `true`，不能写字符串。
- 每条 `voice_id` 必须唯一，`voice_name` 可选；`path` 必须为包内相对 `.wav` 路径。绝对路径、`..`、Windows 数据流及指向包外的链接均拒绝。
- `sha256` 是对应原始 WAV 的 SHA-256。既检查原文件重复，也检查解码后内容重复，避免仅修改 WAV 头绕过重复检测。

在 PowerShell 中计算文件哈希（把结果填入该条 `sha256`）：

```powershell
(Get-FileHash -Algorithm SHA256 -LiteralPath "D:\我的音色包\audio\voice-01.wav").Hash.ToLower()
```

程序只核验声明、结构、字节与可解码性。**不会自动证明实际念了同一句话、确实为不同声线、语言正确或拥有授权**；这些责任仍由资源提供者核对。来源保存为 `source_verified: false`，不是认证结果。

## 预检，再导入

在能看到 `启动.bat` 的项目文件夹打开 PowerShell，依赖安装完成后运行：

```powershell
# 只预检，不创建 Cohort、不改变当前参考集
& ".\.venv\Scripts\python.exe" scripts/import_voice_cohort.py "D:\我的音色包\manifest.json" --check
# 预检通过后导入；ID 可省略，自动生成唯一 ID
& ".\.venv\Scripts\python.exe" scripts/import_voice_cohort.py "D:\我的音色包\manifest.json" --id my-mandarin-v1
```

成功返回 `status: ok`、`cohort_id`、保存路径和下一步提示；失败退出码为 1，并列出错误代码与从 1 开始的条目编号。缺文件、重复音色、重复内容、损坏 WAV、路径越界、哈希错误和声明不足分开报告。

每次导入重新预检。验证时读取的音频字节就是最终保存的字节，避免预检后源文件被修改造成错配。全部通过后才发布目录；写入失败清理临时目录，已存在的 Cohort 始终拒绝覆盖，当前激活指针不改。失败时修正资源包后重试；已有同名资源请使用新的 ID。

## 在工作台使用

导入完成后，重新进入 **TTS 合成**，在已有缓存中选择新资源 → **声线聚类** → **四簇聚类** → 检查后手动 **锁为声线参考集**。也可从声线页的资源下拉选择。完整导入资源不需要生成 Key。

必须实际得到 26 个有效且不同的音色，并覆盖 C1–C4；仅导入成功不等于可以激活。当前参考集存在时，页面沿用已有的锚定聚类规则；不自动重新定义四簇。

激活和 Loop 读取时再次核对来源、音频哈希、重复内容，以及聚类结果和音色清单的对应关系。导入后改文件会阻止正式使用，需准备新资源包并重新导入/聚类。导入保留原音频，不包含可执行模型、pickle 或来源目录的其他文件。

旧缓存若没有 `evidence_tier` 来源声明，保留浏览，但不能直接进入正式基准。确认其真实来源后，用原始音频和完整 manifest 导入为一个新资源，重新聚类再手动锁定；不要把真人或未知来源直接改成 `synthetic_tts`。旧结果仍保留，不自动迁移或覆盖。

音色准备完仍需要六场景噪声、降噪依赖与 AudioBox 权重；无 Key 导入不代表免去评测模型。真人录音的旁证采集接入属于阶段 F，本入口不接管该流程。
