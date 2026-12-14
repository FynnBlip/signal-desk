"""Workspace-only controls for offline speech, small audio trials and model registration."""
from pathlib import Path
import hashlib
import json
import secrets
import shutil
import io
import os
import re
import tempfile
import threading
import uuid

from fastapi import APIRouter, HTTPException, Request, Depends
from starlette.responses import FileResponse
from starlette.concurrency import run_in_threadpool
import numpy as np
import soundfile as sf

from speech import speak, clip_path, engines
from cloud_speech import register_speech
from workbench import matrix_source

GT_HASH = "b4718df6228e7bdf1a8a435cf98f838636eb2fd331acabf86ba87c5192ebcb87"
WRITE = threading.RLock()


def install_builtin(folder):
    _install_weight(folder, "gtcrn", "gtcrn_simple.onnx", GT_HASH)
    _install_weight(folder, "fastenhancer", "fastenhancer_s.onnx",
                    "d7c937d6b475dbe89a6e6a69853b685fe62d629f4c96077559c556ac6f8aaa2d")


def _install_weight(folder, provider, filename, digest):
    target = folder / filename
    if target.exists():
        return
    source = Path(__file__).resolve().parents[1] / "third_party" / provider / filename
    if not source.is_file():
        return
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise RuntimeError(f"内置 {provider} 校验失败，请重新获取完整源码包")
    folder.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        stage = Path(tmp)/target.name
        stage.write_bytes(data)
        try:
            os.link(stage,target)
        except FileExistsError:
            pass


def trusted(req: Request):
    # This UI runs on loopback only. Prevent browser form posts from other sites.
    host = req.url.hostname
    origin = req.headers.get("origin")
    if (host not in {"127.0.0.1","localhost","::1","testserver"} or
            (origin and origin.rstrip("/") != str(req.base_url).rstrip("/")) or
            req.headers.get("sec-fetch-site","same-origin") not in {"same-origin","none"}):
        raise HTTPException(403,"仅允许本机工作台访问")
    if req.method=="POST" and req.headers.get("x-signal-desk")!="studio":
        raise HTTPException(403,"请从工作台提交")


async def bounded(req,limit):
    data=bytearray()
    async for chunk in req.stream():
        if len(data)+len(chunk)>limit:
            raise HTTPException(413,"文件超过大小限制")
        data.extend(chunk)
    return bytes(data)


def save_key(root, key):
    if not isinstance(key,str) or not re.fullmatch(r"[A-Za-z0-9._~+/=-]{8,1024}",key):
        raise HTTPException(422,"密钥格式不正确，请检查内容和空格。")
    path=root/".env"
    with WRITE:
        if path.is_symlink():
            raise HTTPException(400,"不支持链接形式的配置文件")
        text=path.read_text(encoding="utf-8-sig") if path.exists() else ""
        lines=[row for row in text.splitlines() if row.partition("=")[0].strip()!="MINIMAX_API_KEY"]
        lines.append("MINIMAX_API_KEY="+key)
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            stage=Path(tmp)/".env"
            stage.write_text("\n".join(lines)+"\n",encoding="utf-8")
            stage.chmod(0o600)
            os.replace(stage,path)
    return {"status":"ok"}


def import_model(dut,adapter,data):
    adapters={"gtcrn":("gt-",dut._denoise_gtcrn),"deepfilternet3":("df-",dut._denoise_deepfilternet3),
              "dpdfnet2":("dp-",dut._denoise_dpdfnet2)}
    if adapter not in adapters:
        raise HTTPException(400,"请选择匹配的 ONNX 适配器")
    digest=hashlib.sha256(data).hexdigest()
    prefix,process=adapters[adapter]
    model=prefix+digest[:12]
    try:
        session=dut.onnx_session(data,adapter)
        test=np.random.default_rng(3).normal(0,.03,4800).astype("float32")
        result=process(test,session)
        if result.ndim!=1 or abs(len(result)-len(test))>512 or not np.isfinite(result).all():
            raise ValueError()
    except Exception:
        raise HTTPException(422,"模型无法通过接口和试运行检查。请选择与适配器匹配的独立 ONNX 文件。") from None
    folder=dut.MODEL_DIR/"imports"
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/(model+".onnx")
    with WRITE:
        if not target.exists():
            with tempfile.TemporaryDirectory(dir=folder) as tmp:
                stage=Path(tmp)/"model.onnx"
                stage.write_bytes(data)
                os.replace(stage,target)
        if dut._sha256_file(target)!=digest:
            raise HTTPException(409,"已有同名文件且校验不一致，未覆盖。")
    return {"status":"ok","model":model,"sha256":digest}


def studio_router(backend,root):
    router=APIRouter(prefix="/api/next/studio",dependencies=[Depends(trusted)])
    register_speech(router,root,WRITE,bounded)

    @router.get("/engine")
    def engine():
        return engines()

    dut=backend.denoise
    loop=backend.loop
    install_builtin(dut.MODEL_DIR)
    trials=root/"data"/"studio"
    trials.mkdir(parents=True,exist_ok=True)

    @router.post("/minimax")
    async def minimax(req:Request):
        # No request model containing a secret: validation responses must never echo it.
        try:
            key=(await bounded(req,1200)).decode("ascii").strip()
        except UnicodeError:
            raise HTTPException(422,"密钥包含无效字符") from None
        return save_key(root,key)

    @router.post("/speak")
    def local_speak(payload:dict):
        text=payload.get("text")
        if not isinstance(text,str) or not 1<=len(text.strip())<=320:
            raise HTTPException(422,"请输入 1 到 320 个字符")
        if not isinstance(payload.get("voice",""),str):
            raise HTTPException(422,"请选择本机音色")
        name="offline-"+uuid.uuid4().hex[:12]+".wav"
        try:
            speak(text,root/"data"/"exam"/name,voice=payload.get("voice",""))
        except RuntimeError as exc:
            raise HTTPException(422,str(exc)) from exc
        return {"status":"ok","filename":name}

    @router.post("/import/{adapter}")
    async def register(adapter:str,req:Request):
        data=await bounded(req,64*1024*1024)
        return await run_in_threadpool(import_model,dut,adapter,data)

    @router.post("/version")
    @loop.serialized_status_write
    def version(payload:dict):
        if conflict:=backend._round_conflict():
            return conflict
        name=payload.get("name","")
        model=payload.get("model")
        if not isinstance(name,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,24}",name) or name.lower() in {"v1","v2","v3","v4"}:
            raise HTTPException(422,"名称需为 1–24 位英文字母、数字、短横线或下划线，不能占用 V1–V4。")
        if not isinstance(model,str):
            raise HTTPException(422,"请选择降噪模型")
        spec={"model":model,"strength":payload.get("strength",1.)}
        try:
            provider=loop.denoise.get_provider(model)
            provider.validate(spec)
            if not provider.health()["ready"]:
                raise ValueError("模型未就绪")
            identity=loop._dut_identity(spec)
        except (TypeError,ValueError) as exc:
            raise HTTPException(422,str(exc)) from exc
        path=root/"data"/"dut_versions.json"
        rows=json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        existing=next((r for r in rows if r.get("id")==name),None)
        item={"id":name,**spec}
        if existing and existing!=item:
            raise HTTPException(409,"这个名字已有其他参数，请另取一个版本名。")
        if not existing:
            loop._write_json_atomic(path,[*rows,item])
        return {"status":"ok","id":name+"-"+identity["fingerprint"]}

    @router.post("/wav")
    async def wav(req:Request):
        raw=await bounded(req,16*1024*1024)
        try:
            with sf.SoundFile(io.BytesIO(raw)) as f:
                if (f.format not in {"WAV","WAVEX"} or f.channels not in (1,2) or
                    not 8000<=f.samplerate<=96000 or not .5<=f.frames/f.samplerate<=60):
                    raise ValueError()
                x=f.read(dtype="float32",always_2d=True).mean(axis=1)
                rate=f.samplerate
            if not np.isfinite(x).all() or np.max(np.abs(x))<1e-6:
                raise ValueError()
        except (ValueError,RuntimeError):
            raise HTTPException(422,"请选择 0.5–60 秒非静音 WAV，单声道或双声道，8–96 kHz。") from None
        name="clip-"+uuid.uuid4().hex[:12]+".wav"
        dut.MATRIX_DIR.mkdir(exist_ok=True,parents=True)
        sf.write(dut.MATRIX_DIR/name,x,rate)
        return {"status":"ok","name":name}

    # Trial data is separate from the formal ledger. Keep the random assignment
    # server-side until the first choice, including across refreshes.
    active = {}
    backend.studio_task = active
    allowed_sides = {"baseline","candidate","A","B"}

    def folder_for(token):
        if not isinstance(token,str) or not re.fullmatch("[0-9a-f]{32}",token):
            raise HTTPException(404,"试听记录不存在")
        folder = trials/token
        if not folder.resolve().is_relative_to(trials.resolve()):
            raise HTTPException(404,"试听记录不存在")
        return folder

    def read_trial(token):
        file = folder_for(token)/"trial.json"
        if not file.is_file():
            raise HTTPException(404,"找不到试听记录，请重新处理")
        return json.loads(file.read_text(encoding="utf8"))

    def public(item):
        view={k:v for k,v in item.items() if k not in ("order","signatures")}
        if item.get("choice"):
            view["sides"]={s:item["order"][s] for s in ("A","B")}
        if item["state"]=="running" and item["id"]!=active.get("id"):
            view.update(state="failed",message="上次处理被中断，可以重新运行。")
        return view

    def source_for(payload):
        name=payload.get("input")
        if payload.get("replay"):
            source=matrix_source((root/"data").resolve(),payload["replay"])
            if not source:
                raise HTTPException(404,"本轮原始录音已不可用，请换一段录音。")
        elif name:
            if not isinstance(name,str) or Path(name).name!=name or not name.lower().endswith(".wav"):
                raise HTTPException(400,"请重新选择输入")
            source=dut.MATRIX_DIR/name
            if not source.is_file() or not source.resolve().is_relative_to(dut.MATRIX_DIR.resolve()):
                raise HTTPException(404,"找不到输入文件")
        else:
            try:
                source=clip_path(trials,"NPARK-1","input")
            except RuntimeError as exc:
                raise HTTPException(422,str(exc)) from exc
        return source

    def spec_for(payload):
        spec={"model":payload.get("model","gtcrn"),"strength":payload.get("strength",1.)}
        if not isinstance(spec["model"],str):
            raise HTTPException(422,"请选择可用模型")
        try:
            provider=dut.get_provider(spec["model"])
            provider.validate(spec)
            if not provider.health()["ready"]:
                raise ValueError()
        except (TypeError,ValueError,KeyError):
            raise HTTPException(422,"请选择可用模型和有效强度。") from None
        return spec

    def prepare(payload):
        spec=spec_for(payload)
        previous=payload.get("previous")
        token=uuid.uuid4().hex
        item={"id":token,"state":"running","done":0,"total":2,"message":"准备原音",
              "input":payload.get("input",""),"replay":payload.get("replay"),**spec}
        if previous:
            last=read_trial(previous)
            if last["state"]!="done" or last.get("previous"):
                raise HTTPException(409,"请先完成一次降噪")
            reference={"model":last["model"],"strength":last["strength"]}
            if reference==spec:
                raise HTTPException(422,"请换一个模型或调整强度，让两段声音使用不同的设置。")
            pair=[reference,spec]
            if secrets.randbelow(2):
                pair.reverse()
            item.update(previous=previous,reference=reference,order=dict(zip(("A","B"),pair)),
                        input=last["input"],replay=last.get("replay"),message="准备同一条录音")
        return item

    def perform(item):
        folder=folder_for(item["id"])
        def stage(**values):
            with WRITE:
                item.update(values)
                loop._write_json_atomic(folder/"trial.json",item)
                if active.get("id")==item["id"]:
                    active.update(done=item["done"],message=item["message"])
        try:
            spec={key:item[key] for key in ("model","strength")}
            previous=item.get("previous")
            source=folder_for(previous)/"baseline.wav" if previous else source_for(item)
            shutil.copyfile(source,folder/"baseline.wav")
            stage(done=1,message="运行第二套降噪设置" if previous else "运行降噪模型")
            dut.process(folder/"baseline.wav",folder/"candidate.wav",spec)
            if previous:
                # The old output is reused as-is. Match frame count and sample
                # format so the length of the file cannot reveal the assignment.
                first,rate=sf.read(folder_for(previous)/"candidate.wav",dtype="float32")
                second,other=sf.read(folder/"candidate.wav",dtype="float32")
                if rate!=other:
                    raise ValueError("采样率不同")
                n=min(len(first),len(second))
                for side in ("A","B"):
                    pcm=second if item["order"][side]==spec else first
                    sf.write(folder/(side+".wav"),pcm[:n],rate)
            stage(state="done",done=2,message="已准备好两段声音")
        except Exception as exc:
            problem=exc.detail if isinstance(exc,HTTPException) else "处理失败，请检查模型、强度与录音后重试。"
            stage(state="failed",message=problem)
        finally:
            with WRITE:
                if active.get("id")==item["id"]:
                    active.clear()

    @router.post("/run")
    def start(payload:dict):
        with WRITE:
            if active:
                raise HTTPException(409,"本机正在处理另一段录音，请稍候。")
            item=prepare(payload)
            token=item["id"]
            folder=folder_for(token)
            folder.mkdir()
            loop._write_json_atomic(folder/"trial.json",item)
            active.update(id=token,done=0,total=2,message=item["message"])
            worker=threading.Thread(target=perform,args=(item,),daemon=True)
            worker.start()
            return {"status":"ok","id":token}

    @router.get("/tasks/{token}")
    def task(token:str):
        with WRITE:
            return public(read_trial(token))

    @router.post("/choose")
    def choose(payload:dict):
        token=payload.get("id")
        choice=payload.get("choice")
        if choice not in ("A","B","tie"):
            raise HTTPException(422,"请选择 A、B 或听感持平")
        with WRITE:
            item=read_trial(token)
            if item["state"]!="done" or "order" not in item:
                raise HTTPException(409,"该记录没有可揭晓的盲听结果")
            if not item.get("choice"):
                item["choice"]=choice
                loop._write_json_atomic(folder_for(token)/"trial.json",item)
            return {"status":"ok",**public(item)}

    @router.get("/audio/{token}/{side}")
    def audio(token:str,side:str):
        if side not in allowed_sides:
            raise HTTPException(404)
        folder=folder_for(token)
        if (folder/"trial.json").is_file():
            item=read_trial(token)
            if item["state"]!="done" or (item.get("order") and not item.get("choice") and side not in ("A","B")):
                raise HTTPException(404)
        path=folder/(side+".wav")
        if not path.is_file() or not path.resolve().is_relative_to(trials.resolve()):
            raise HTTPException(404)
        return FileResponse(path,media_type="audio/wav")

    return router
