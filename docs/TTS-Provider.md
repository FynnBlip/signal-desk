# TTS 执行适配器

## 本机合成

打开新版工作台的「语音合成」，输入 1–320 个字符，再点「生成本机语音」。页面显示当前引擎、音色和语言。Windows 调用已安装的 System.Speech 语音，建议安装普通话语音包。没有中文语音时，样例会使用英文。非 Windows 系统需安装 espeak-ng 并提供中文语音。输出文件在 `next/.runtime/local/data/exam/`，可用于试听和信道仿真。单句本机音频不能替代正式 26 音色集。已有合成资源可按[导入指南](Voice-Import.md)无密钥导入。

## 可选的云端合成

在「接入语音服务」中先选厂商或自定义地址。保存不会调用语音服务。使用云端合成时，文本会发送给选中的服务，可能产生费用。请先检查地址与发送内容。

- OpenAI 使用[语音合成接口](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create/)，可修改预填的模型和音色 ID。
- 自定义 URL 仅支持兼容该接口的 HTTP POST 服务。填写公网 HTTPS 完整路径或本机服务地址，例如 `http://127.0.0.1:8880/v1/audio/speech`。根地址与 `/v1` 会补全路径。不支持重定向和 URL 中的凭据。发送 JSON 字段 `model`、`voice`、`input` 与 `response_format=wav`，需直接返回 WAV。免密服务请勾选「服务无需密钥」。
- OpenAI 和自定义地址各保存一份配置，密钥明文保存在 `next/.runtime/local/.speech-accounts.json`，请勿分享。更换服务地址需重新填写密钥。两者用于单条合成，固定 26 音色集沿用原先的服务流程。

### MiniMax 与固定音色集

从 [MiniMax 开放平台](https://platform.minimax.cn/) 获取自己的 API Key。在「语音合成 → 配置 MiniMax」里保存。保存仅写入本机 `next/.runtime/local/.env` 的 MINIMAX_API_KEY，其他配置保留。该文件为明文，请勿分享或提交。更新时输入框保持空白，不会读取并回显已保存的值。也可以手动编辑该文件，旧版 8090 服务使用项目根目录的 .env。

点击「加载云端音色」时访问音色目录，合成时文本将发送给 MiniMax，可能收费。保存成功只表示配置已写入，未验证余额或远端授权。参看[语音合成](https://platform.minimax.cn/docs/api-reference/speech-t2a-http)与[获取音色](https://platform.minimax.cn/docs/api-reference/voice-management-get)。已有 MINIMAX_GROUP_ID 继续兼容。TTS_PROVIDER 可选择已注册实现，TTS_MODEL 可选择模型。

GET `/api/providers/03_tts` 返回注册实现的配置就绪状态、缺项和公开 identity。GET `/api/tts/voices?provider_id=...&model=...` 读取音色。POST `/api/tts/synthesize` 和 `/api/voice/cohorts/plan`、`/api/voice/cohorts/run` 支持可选 `provider_id`、`model`、`parameters`。不指定则用本地默认。未知实现明确失败。现有版本标签、调用量预览、生成确认和取消流程保持不变。

MiniMax parameters 当前支持 speed、vol、pitch，固定输出 32 kHz 单声道 WAV。有效值及默认值由 MiniMaxProvider 校验。合成请求不能覆盖服务地址、导入路径或凭据。

## 新增本地实现

在 `modules/03_tts/tts.py` 的 PROVIDER_FACTORIES 注册可信本地工厂：`PROVIDER_FACTORIES["my-engine"] = MyProvider`。重启服务后生效。不需要修改单条合成、Cohort 或 HTTP 的分支。

工厂签名为 `(env, model=None, parameters=None)`，返回一个任务实例：

- `health()`：返回 ready、message、connection_verified；不发送付费请求。
- `identity()`：返回 schema_version、provider_id、model、adapter_version、parameters 和可用的输出规格。只允许非敏感 JSON 值，不含 env、Key 或账号标识。有效默认参数应归一化。
- `list_voices()`：返回 voice_id、name、kind、language、provider_id。普通话为 zh-CN 或 cmn；不要依赖音色名称格式推断其它提供商的语言。
- `synthesize(text, voice_id, output_dir, output_name)`：写入指定 WAV，返回 status、file、filename、bytes；失败返回 error 和已去除秘密信息的 message。适配器负责自己的格式、重试与错误清洗。包装入口额外校验音频可解码且非空、数值有限。

可运行示例见 `tests/test_tts_providers.py` 的 FixtureProvider，仅在测试中注册，输出静音，不是可用语音资源。添加真实实现后须单独验证账号/权重与真实语音生成，不能把契约测试当真实引擎验收。

## 缓存与任务

Cohort 计划保存公开 identity；指纹包含提供商、模型、适配器版本、有效参数、文本和音色。生成开始时核对 identity，固定一个执行实例，后续修改 .env 不改变这一批的模型和凭据。凭据不进入内容指纹。

旧来源未知缓存仍可从声线页查看，不自动匹配新请求。显式续跑的目录必须与请求指纹一致，否则拒绝写入。取消会留下 partial；缺失或哈希变化的已生成文件会重新生成对应样本。不会删除历史文件或自动付费迁移旧缓存。

## 旧资源的来源声明

新生成的 Cohort 会明确记录 `evidence_tier: synthetic_tts`。历史缓存若缺少来源声明，不自动认定为合成基准；核对来源后按 [无 Key 导入指南](Voice-Import.md) 用原音频导入一个新资源，再聚类并手动锁定。已有结果保留。

