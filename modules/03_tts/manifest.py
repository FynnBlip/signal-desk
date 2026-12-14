# -*- coding: utf-8 -*-
"""03 TTS 合成 —— 插件清单。"""

MANIFEST = {
    "id": "03_tts",
    "name": "TTS 合成",
    "version": "0.2.0",
    "status": "wip",
    "summary": "注册式 TTS 执行适配器；当前生产实现为 MiniMax",
    "routes": ["/api/tts/voices", "/api/tts/synthesize"],
    "providers": [
        {"id": "minimax-speech-2.8-turbo", "name": "MiniMax Speech 2.8 Turbo", "kind": "remote-api", "default": True, "requires": ["MINIMAX_API_KEY", "MINIMAX_GROUP_ID"], "capabilities": ["voices", "synthesize", "cohort"]},
    ],
    "tools": ["list_voices", "synthesize", "generate_cohort"],
}
