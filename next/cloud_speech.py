"""OpenAI speech and compatible services for single clips in the local workspace."""
import io
import ipaddress
import json
import os
import re
import socket
import tempfile
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
import soundfile as sf
import urllib3
from fastapi import Request, HTTPException

OFFICIAL = "https://api.openai.com/v1/audio/speech"
MAX_AUDIO = 24 * 1024 * 1024


def endpoint(address):
    error = HTTPException(422,"请填写完整的 HTTPS 合成地址，不含账号、查询参数或片段。本机服务可用 http://127.0.0.1:端口/路径。")
    if not isinstance(address,str) or not 1 <= len(address) <= 512 or not re.fullmatch(r"[!-~]+",address):
        raise error
    try:
        url=urlsplit(address)
        host=url.hostname
        port=url.port
    except ValueError:
        raise error from None
    if (not host or url.username is not None or any(c in address for c in ("?","#","\\","%"))
            or url.scheme not in ("http","https") or port==0
            or not re.fullmatch(r"[A-Za-z0-9.-]+|::1",host)
            or (url.scheme=="http" and host not in {"localhost","127.0.0.1","::1"})):
        raise error
    path=url.path.rstrip("/")
    if path in ("","/v1"):
        path="/v1/audio/speech"
    return f"{url.scheme}://{url.netloc.lower()}{path}"


def send(config,text):
    url=urlsplit(endpoint(config["url"]))
    host=url.hostname
    secure=url.scheme=="https"
    port=url.port or (443 if secure else 80)
    pool=None
    response=None
    try:
        # Pin one checked IP for the actual connection. Preserve TLS hostname
        # verification and never forward Authorization through redirects.
        if host in ("localhost","127.0.0.1","::1"):
            address="::1" if host=="::1" else "127.0.0.1"
        else:
            addresses=[ipaddress.ip_address(r[4][0]) for r in socket.getaddrinfo(host,port,type=socket.SOCK_STREAM)]
            if not addresses or not all(ip.is_global and not ip.is_multicast for ip in addresses):
                raise HTTPException(422,"请选择公网 HTTPS 接口或明确指定本机回环地址。")
            address=str(next((ip for ip in addresses if ip.version==4),addresses[0]))
        headers={"Content-Type":"application/json","Host":url.netloc,"Accept":"audio/wav"}
        if config["key"]:
            headers["Authorization"]="Bearer "+config["key"]
        body={"model":config["model"],"voice":config["voice"],"input":text,"response_format":"wav"}
        pool=(urllib3.HTTPSConnectionPool(address,port,server_hostname=host,assert_hostname=host,cert_reqs="CERT_REQUIRED")
              if secure else urllib3.HTTPConnectionPool(address,port))
        response=pool.urlopen("POST",url.path,headers=headers,body=json.dumps(body).encode(),
            redirect=False,retries=False,preload_content=False,timeout=urllib3.Timeout(connect=10,read=80))
        if response.status!=200:
            reason={401:"密钥验证失败",403:"请检查账号权限",404:"请检查接口完整路径",
                    400:"请确认模型、音色和 WAV 格式受支持",429:"额度或请求频率受限"}.get(response.status,"请检查服务地址与配置")
            raise HTTPException(502,f"合成服务返回 {response.status}，{reason}。")
        raw=response.read(MAX_AUDIO+1,decode_content=False)
        if len(raw)>MAX_AUDIO:
            raise HTTPException(422,"返回的音频超过 24 MiB。")
        return raw
    except (OSError,ValueError,urllib3.exceptions.HTTPError):
        raise HTTPException(502,"连接合成服务失败，请检查网络、服务地址和证书。") from None
    finally:
        if response:
            response.close()
        if pool:
            pool.close()


def publish(raw,folder):
    try:
        with sf.SoundFile(io.BytesIO(raw)) as f:
            if (f.format not in ("WAV","WAVEX") or not 8000<=f.samplerate<=96000
                    or f.channels not in (1,2) or not 0 < f.frames <= 120*f.samplerate):
                raise ValueError()
            pcm=f.read(dtype="float32",always_2d=True).mean(axis=1)
            rate=f.samplerate
        if not np.isfinite(pcm).all() or np.max(abs(pcm))<1e-6:
            raise ValueError()
    except (RuntimeError,ValueError):
        raise HTTPException(422,"未收到可播放的语音。该接口需直接返回 WAV 音频，最长 120 秒。") from None
    name="speech-"+uuid.uuid4().hex[:12]+".wav"
    folder.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        stage=Path(tmp)/name
        sf.write(stage,pcm,rate)
        os.replace(stage,folder/name)
    return name


def register_speech(router,root,lock,bounded):
    path=root/".speech-accounts.json"

    def accounts():
        if path.is_symlink():
            raise HTTPException(400,"不支持链接形式的配置文件。")
        return json.loads(path.read_text(encoding="utf8")) if path.exists() else {}

    def summary(config):
        return {k:config[k] for k in ("url","model","voice","revision")}

    @router.get("/cloud")
    def services():
        with lock:
            return {k:{**summary(v),"has_key":bool(v["key"])} for k,v in accounts().items()}

    @router.post("/cloud/{kind}/setup")
    async def setup(kind:str,req:Request):
        if kind not in ("openai","custom"):
            raise HTTPException(404)
        # Read a bounded body without reflecting fields or keys in validation errors.
        try:
            data=json.loads(await bounded(req,8192))
            if not isinstance(data,dict) or not all(isinstance(data.get(k),str) for k in ("model","voice","key")):
                raise ValueError()
        except (ValueError,UnicodeError):
            raise HTTPException(422,"请检查合成设置。") from None
        url=OFFICIAL if kind=="openai" else endpoint(data.get("url"))
        model,voice,key=(data[k].strip() for k in ("model","voice","key"))
        if not all(0<len(v)<=160 and v.isprintable() for v in (model,voice)):
            raise HTTPException(422,"请填写模型和音色 ID，各不超过 160 个字符。")
        if key and not re.fullmatch(r"[!-~]{1,2048}",key):
            raise HTTPException(422,"请检查 API Key 是否包含空格或无效字符。")
        with lock:
            saved=accounts()
            old=saved.get(kind,{})
            if data.get("reuse") is True:
                if old.get("url")!=url or old.get("revision")!=data.get("revision") or not old.get("key"):
                    raise HTTPException(409,"服务地址或配置已改变，请重新输入密钥。")
                key=old["key"]
            if not key and (kind=="openai" or data.get("anonymous") is not True):
                raise HTTPException(422,"请填写这个服务的 API Key。")
            saved[kind]=dict(url=url,model=model,voice=voice,key=key,revision=uuid.uuid4().hex)
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                stage=Path(tmp)/"accounts.json"
                stage.write_text(json.dumps(saved,ensure_ascii=False),encoding="utf8")
                stage.chmod(0o600)
                os.replace(stage,path)
        return {"status":"ok"}

    @router.post("/cloud/{kind}/speak")
    def synthesize(kind:str,payload:dict):
        with lock:
            config=accounts().get(kind)
        if not config or config.get("revision")!=payload.get("revision"):
            raise HTTPException(409,"服务配置已变化，请刷新并确认合成地址。")
        text=payload.get("text")
        if not isinstance(text,str) or not 1<=len(text.strip())<=320:
            raise HTTPException(422,"请输入 1 到 320 个字符。")
        return {"status":"ok","filename":publish(send(config,text),root/"data"/"exam")}
