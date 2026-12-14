"""Generate speech on this computer only. Never request a cloud voice for practice."""
from pathlib import Path
import base64
import hashlib
import json
from functools import lru_cache
import os
import shutil
import subprocess
import tempfile
import threading

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, lfilter

LOCK = threading.RLock()
PHRASES = [
    "喂，你好，我已经到车站了。你听得清我说话吗？我们在东门见吧。",
    "请帮我确认一下，明天下午三点的会议，还是在原来的房间吗？",
]
ENGLISH = "Hello, I am at the station. Can you hear me clearly? Let's meet at the east entrance."
# All text and filenames travel as data. No scripts, paths or flags from the browser.
SPEAK = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $chinese = $voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
  if ($env:SD_VOICE) { $voice.SelectVoice($env:SD_VOICE) }
  elseif ($chinese) { $voice.SelectVoice($chinese.VoiceInfo.Name) }
  $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
  if (!$chinese -and $env:SD_FALLBACK) { $text = $env:SD_FALLBACK }
  $voice.SetOutputToWaveFile($env:SD_WAV)
  $voice.Speak($text)
} finally { $voice.Dispose() }
"""


def powershell():
    return Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"


@lru_cache(maxsize=1)
def engines():
    if os.name != "nt":
        exe = shutil.which("espeak-ng") or shutil.which("espeak")
        return {"engine":Path(exe).name if exe else "eSpeak NG",
                "voices":[{"name":"zh","culture":"zh-CN"}] if exe else [],"default":"zh" if exe else ""}
    script = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$v = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voices = @($v.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object {
    @{name=$_.VoiceInfo.Name;culture=$_.VoiceInfo.Culture.Name}
  })
  @{voices=$voices; fallback=$v.Voice.Name} | ConvertTo-Json -Depth 4 -Compress
} finally { $v.Dispose() }
"""
    info={"engine":"Windows · System.Speech","voices":[],"default":""}
    try:
        result=subprocess.run([str(powershell()),"-NoProfile","-NonInteractive","-Command",script],
                              check=True,timeout=12,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
        data=json.loads(result.stdout.decode("utf-8-sig"))
        info.update(voices=data["voices"],default=next((v["name"] for v in data["voices"]
                    if v["culture"]=="zh-CN"),data["fallback"]))
    except (OSError,ValueError,subprocess.SubprocessError):
        pass
    return info


def speak(text, target, sample=False, voice=""):
    if voice and voice not in [v["name"] for v in engines()["voices"]]:
        raise RuntimeError("该音色未安装，请重新选择本机音色。")
    path = Path(target)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        raw = Path(tmp).resolve() / "speech.wav"
        if os.name == "nt":
            exe = powershell()
            args = [str(exe), "-NoProfile", "-NonInteractive", "-Command", SPEAK]
            opts = dict(input=base64.b64encode(text.encode())+b"\n", creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            exe = shutil.which("espeak-ng") or shutil.which("espeak")
            if not exe:
                raise RuntimeError("请安装 espeak-ng，或使用自己的 WAV。")
            args = [exe, "-v", "zh", "-w", str(raw), "--stdin"]
            opts = dict(input=text.encode())
        try:
            subprocess.run(args, env={**os.environ,
                "SD_VOICE":voice, "SD_WAV":str(raw), "SD_FALLBACK":ENGLISH if sample else ""},
                check=True, timeout=35, capture_output=True, **opts)
            pcm, rate = sf.read(raw, dtype="float32", always_2d=True)
            x = resample_poly(pcm.mean(axis=1), 16000, rate)
            peak = np.max(np.abs(x))
            if not np.isfinite(peak) or peak < .001:
                raise ValueError()
            temp = Path(tmp) / "mono.wav"
            sf.write(temp, .68*x/peak, 16000)
            os.replace(temp,path)
        except (OSError,ValueError,RuntimeError,subprocess.SubprocessError) as exc:
            raise RuntimeError("本机语音引擎不可用，请安装系统语音包，或在降噪处理页选择 WAV。") from exc
    return path


def mix(root, stem):
    idx = int(stem.endswith("-2"))
    clean = root / f"speech-v2-{idx}.wav"
    if not clean.is_file():
        speak(PHRASES[idx],clean,sample=True)
    x, rate = sf.read(clean, dtype="float32")
    rng = np.random.default_rng(int.from_bytes(hashlib.sha256(stem.encode()).digest()[:4],"big"))
    # Matched noise bed for the two sides. This is illustrative, not a benchmark.
    hiss = rng.normal(size=x.shape)
    noise = lfilter([.28],[1.,-.87],hiss) + .19*hiss
    noise *= np.std(x)/max(np.std(noise),1e-7)
    return x,noise,rate


def clip_path(folder,stem,side):
    root=Path(folder)
    key=hashlib.sha256((stem+"-"+side).encode()).hexdigest()[:24]
    dest=root/("speech-"+key+".wav")
    with LOCK:
        if not dest.is_file():
            x, noise, rate=mix(root,stem)
            if side=="input":
                y=x+.75*noise
            elif side=="baseline":
                y=x+.42*noise
            else:
                y=lfilter([.24,.52,.24],[1],x)+.045*noise
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                stage=Path(tmp)/"out.wav"
                sf.write(stage,np.clip(y,-.99,.99),rate)
                os.replace(stage,dest)
    return dest
