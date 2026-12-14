# 模型下载指引（权重不入仓库）

评测引擎：Meta Audiobox-Aesthetics

- 下载：打开 [Meta 官方模型页](https://huggingface.co/facebook/audiobox-aesthetics)，进入 Files 获取项目所需的 checkpoint，并遵循模型许可。
- 放入 `models/audiobox-aesthetics/checkpoint.pt`
- 纯 CPU 即可推理，无需 GPU

未配置或留空 `AUDIOBOX_CHECKPOINT` 时，程序自动检查上述默认位置。显式配置优先；相对路径按项目根目录解析，不随启动终端的目录变化。配置指向不存在的文件、目录或空文件时会显示缺项及解析后的路径，不会悄悄改用默认文件。修改 `.env` 后需重启服务。非空文件检测不验证权重格式，是否能推理仍需实际加载模型。

模型权重不随项目下载。放好文件或修改 `.env` 中的 `AUDIOBOX_CHECKPOINT` 路径后，重启服务并在总览点“重新检查”。检测到文件表示可以进一步尝试评测，不代表已经完成真实推理。

TTS：首次生成参考音色使用 MiniMax 商用 API，密钥写入自己的 `.env`。已有完整缓存时可复用，无需再次生成。

**普通 WAV 的独立模块分析，与固定基准的版本比较是两条路径。** 对应独立模块可以使用自己的 WAV，但完整 Baseline → Candidate → 人工确认主流程还需要 26 个不同音色、四簇覆盖的已锁定参考集、六场景真实噪声及可用评测模型。任意 WAV 文件夹不能直接替代该参考集。没有可直接运行的离线质量评测 Demo；`bootstrap_demo.py` 的合成素材也不能用于正式比较。

从 [README 的 Windows 首次使用步骤](../README.md) 开始；服务启动后，打开工作台的“准备指南”查看逐项操作。尚未准备模型时，可以在“操作演示”中用预设案例练习决策；演示不会生成真实分数，也不改变正式基准。
