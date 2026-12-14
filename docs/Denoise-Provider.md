# 降噪适配器与自定义版本

新版工作台的「降噪处理」默认选中 GTCRN，首次启动时从[随附模型和 MIT 许可](../third_party/gtcrn/README.md)校验并安装到本机工作区，已有同名文件保持不变。正式 V1–V4 继续使用 noisereduce，原始记录和基准不会因试听或保存候选发生变化。

1. 打开[降噪处理](http://127.0.0.1:8093/#denoise?tour=1)，选择示例或自己的 WAV。支持 0.5–60 秒，单声道或双声道，8–96 kHz，最大 16 MiB。试听记录保存在 `next/.runtime/local/data/studio`，导入的 WAV 保存在同工作区的 `data/matrix`。
2. 选模型，点「开始降噪」，开启「同位置切换」后，在播放时切换原音和输出。神经网络的 100% 是完整输出，降低强度会混回原音。可直接下载处理后的音频。
3. 选择「再选一组设置盲听」，使用同一段原音比较第二个模型或强度。设备会把两份真实输出随机分配给 A、B。在投票前界面隐藏对应关系。投票后可以切换要保存的版本。听感只代表当前录音，正式历史保持不变。降噪在本机后台运行，刷新页面或点击「继续上次试听」可找回录音和结果。关闭服务会中止尚未完成的处理。
4. 如需替换，点「导入 ONNX 模型」。仅加载可信来源的独立模型，最大 64 MiB。支持 GTCRN、DPDFNet2 16 kHz 流式接口和 DeepFilterNet3 单帧接口，输入张量契约见 `modules/05_denoise/denoise.py` 中的 onnx_session。导入会调用本机运行时校验并试算，不提供安全沙箱。成功后以摘要命名，存入 `data/models/denoise/imports`，原模型继续可选。其他结构需实现适配器。
5. 「保存为候选版本」会向工作区 `data/dut_versions.json` 添加配置，随后可以用它配置正式评测。版本名使用 1–24 位英文、数字、短横线或下划线。如已有相同名和不同参数，请换一个名字。

## 添加比较版本

本机创建 `data/dut_versions.json`，例如：

```json
[
  {"id": "my-nr", "model": "noisereduce", "strength": 0.7},
  {"id": "my-dfn", "model": "deepfilternet3", "strength": 1.0, "atten_lim_db": 10}
]
```

每个 id 是名称前缀，不能占用 v1–v4。实际 ID 自动加上配置、实现版本和权重身份的指纹；以 options 返回的 ID 选择 baseline/candidate。改变参数会生成新 ID，而不是改变原版本。正式启动比较时，自定义版本快照保存在 `data/loop/version_specs/`，即使从配置删除，历史基准仍能找到原定义；不要删除这些快照来清理缓存。该 JSON 是本机可信配置，不是远程上传插件入口。

普通两版本比较使用自定义版本；四版本赛马与其 clean/degraded/v1–v4 音频入口仍只针对内置四版本。普通比较的盲听使用已保存的实际输出路径，不依赖 v1–v4 白名单。结果和确认历史保存 version_specs；模型权重改变后，旧定义不能被当成原实现重新运行，需要新版本。

## 添加算法

在 `modules/05_denoise/denoise.py` 的 `PROVIDERS` 显式注册可信本地实例，重启服务。不同 ONNX 输入/状态布局仍需单独适配，不能只扔入任意 ONNX 文件。

实例契约：

- `health()` 返回 ready、名称、strength_mode 及缺项信息，不运行推理。
- `identity()` 返回 provider_version、model_artifact、model_artifact_sha256；实现变更升级版本，权重变化更新 SHA256。不能返回凭据。
- `validate(spec)` 检查该算法全部参数，拒绝不支持/越界参数。
- `process(input_wav, output_wav, spec, session=None)` 写指定输出并返回 status、工作采样率、强度语义等；不能修改输入。不要持有跨任务可变音频状态，ONNX 流式状态每次输入重置。

不必修改 HTTP 或 Loop 的算法分支。示例见 `tests/test_denoise_providers.py` 的 FixtureDut，仅验证契约，不代表降噪效果。内置 noisereduce 使用原生 prop_decrease；两种 ONNX 的 strength 仍是湿/干混合演示参数。

通用包装层要求非空、可解码、有限数值、单声道、输入采样率。外部适配器输出帧数必须与输入一致；内置旧 ONNX 路径允许最多 1024 个输入采样帧的帧边界差异，不自动补零或截断，返回 output_frames 供检查。涉及真实 ONNX 的帧边界仍须用对应权重进一步验收。

只有校验通过才原子发布输出。失败不会覆盖既有文件或写入成功缓存身份。Loop 运行时固定版本字典，处理前后核对实现身份，变更时拒绝发布；这不是支持运行中卸载 Python 插件的运行时。

测试中评分由替身提供，不能用于质量判断。真实 noisereduce 输出经过回归测试；真实 ONNX 和 AudioBox 完整推理需使用实际权重另验。

## 两个新增的 16 kHz 选项

- [FastEnhancer-S](https://github.com/aask1357/fastenhancer/releases/tag/onnx-dns-v1.0.0) 随源码提供。选用 DNS 版波形模型，单声道、每步 256 个样本，补偿一帧延迟。原文件摘要和许可见[随附说明](../third_party/fastenhancer/README.md)。GTCRN 运行后点「再选一组设置盲听」默认与它比较。
- [DPDFNet2](https://github.com/ceva-ip/DPDFNet) 可选。点「怎么选模型 → 导入 DPDFNet2」可下载 [16 kHz 权重](https://huggingface.co/Ceva-IP/DPDFNet/blob/dd6818d00f50c836fed43a6243ebe49116de5964/onnx/dpdfnet2.onnx)，选择文件后校验并导入。此版 SHA-256 为 `4f0ee28935b4a32abecc717d745416976565834d839601acf43031094b4dc94c`。使用 320 点 Vorbis 窗、160 点步长、45424 个状态值和四步延迟补偿。8 和 48 kHz 导出文件的接口不同，当前不能直接导入。

两种模型均在本机 CPU 运行。每条录音重新初始化状态。试听同一录音时可重点比较高噪场景的吞字和轻声尾音。模型耗时与主观音质分别判断。
