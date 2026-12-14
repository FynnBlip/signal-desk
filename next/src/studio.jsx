import React,{useEffect,useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {Banner} from '@astryxdesign/core/Banner';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Compare,VoicePreview} from './compare.jsx';
import {request,useResource} from './session.js';
import {Coach,ListenTip,TipsSwitch} from './coach.jsx';
import {CloudSpeech} from './cloud.jsx';
import {Glyph} from './visuals.jsx';

const studio='/api/next/studio/';
async function post(path,value){
  const raw=value instanceof File||typeof value==='string';
  const headers={'X-Signal-Desk':'studio'};
  if(!raw)headers['Content-Type']='application/json';
  const res=await fetch(studio+path,{method:'POST',headers,body:raw?value:JSON.stringify(value),signal:AbortSignal.timeout(120000)});
  const data=await res.json().catch(()=>null);
  if(!res.ok||data?.status!=='ok')throw Error(data?.detail||data?.message||'本机服务暂时不可用，请重试。');
  return data;
}

function useAction(){
  const [busy,busyNow]=useState('');
  const [error,fail]=useState('');
  async function run(label,callback){
    if(busy)return;
    busyNow(label);fail('');
    try{await callback();}catch(e){fail(e.message);}finally{busyNow('');}
  }
  return {busy,run,clear:()=>fail(''),warning:error?<Banner status="error" title="操作未完成" description={error}/>:null};
}

export function SpeechStudio({children}){
  const [text,setText]=useState('你好，明天下午三点我们在车站东门见，路上注意安全。');
  const [clip,setClip]=useState('');
  const [voice,setVoice]=useState('');
  const engine=useResource(studio+'engine');
  const {busy,run,warning}=useAction();
  const selected=voice||engine.data?.default||'';
  return <section className="studio-flow">
    <section className="studio-panel studio-stack">
      <header className="studio-head"><h2>本机合成</h2><small>离线 · 不需要 API Key</small></header>
      <section className="voice-engine">
        <section><small>合成引擎</small><strong>{engine.data?.engine||'正在检测本机引擎…'}</strong></section>
        {engine.data?.voices?.length?<Selector label="本机音色" value={selected} isDisabled={!!busy}
          options={engine.data.voices.map(v=>({value:v.name,label:v.name+' · '+v.culture}))}
          onChange={v=>{setVoice(v);setClip('');}}/>:<small>{engine.error||(engine.data?'未检测到可用系统音色，请检查语音包。':'读取已安装音色…')}</small>}
      </section>
      <TextArea label="要读出的内容" value={text} onChange={v=>{setText(v);setClip('');}} isDisabled={!!busy}/>
      <section className="guide-cta">
        <Button label="生成本机语音" variant="primary" isDisabled={!text.trim()||text.length>320||!!busy} isLoading={busy==='speech'}
          onClick={()=>run('speech',async()=>{setClip('');setClip((await post('speak',{text,voice:selected})).filename);})}/>
        <small>{text.length} / 320　使用系统语音包，音频保存在本机。</small>
      </section>
      {warning}
      {clip&&<><VoicePreview key={clip} url={'/api/tts/audio/'+encodeURIComponent(clip)}/>
        <section className="guide-cta"><Button label="去模拟通话环境" href={'#channel?file='+encodeURIComponent(clip)}/><small>{clip}</small></section></>}
    </section>
    <CloudSpeech post={post} useAction={useAction} text={text}>{children}</CloudSpeech>
  </section>;
}

const adapters=[{value:'dpdfnet2',label:'DPDFNet2 · 流式 16 kHz'},{value:'gtcrn',label:'GTCRN · 流式 16 kHz'},{value:'deepfilternet3',label:'DeepFilterNet3 · 48 kHz'}];
const shortName=id=>id?.startsWith("dp-")?"DPDFNet2":({fastenhancer_s:'FastEnhancer-S',gtcrn:'GTCRN',deepfilternet3:'DeepFilterNet3',noisereduce:'NoiseReduce'})[id]||id;
const setting=spec=>shortName(spec.model)+' · '+Math.round(spec.strength*100)+'%';
const trialKey='signal.studio.last';
function recentTrial(){
  try{return localStorage.getItem(trialKey);}catch{return null;}
}
function trialUrl(id,guided){
  return '#denoise?session='+id+(guided?'&tour=1':'');
}

export function DenoiseStudio({tour,file:initialFile,trialId,channelFile,children}){
  const [guided,setGuided]=useState(tour);
  const [revision,refresh]=useState(0);
  const models=useResource('/api/denoise/models',revision);
  const inputs=useResource('/api/denoise/inputs',revision);
  const [replay,setReplay]=useState(initialFile);
  const [model,setModel]=useState('gtcrn'),[input,setInput]=useState(initialFile?'record':channelFile||'sample');
  const [strength,setStrength]=useState(1);
  const [job,setJob]=useState(trialId?{id:trialId,state:'running'}:null);
  const [issue,setIssue]=useState('');
  const [heard,setHeard]=useState(0);
  const [second,setSecond]=useState(''),[level,setLevel]=useState(1);
  const [selected,select]=useState('A');
  const taskId=job?.id, running=job?.state==='running';
  const result=job?.state==='done'?job:null;
  const duel=!!result?.previous;
  const blind=duel&&!result.choice;
  const picked=result?.sides?result.sides[selected]:result;
  useEffect(()=>{
    if(!taskId||!running)return;
    let closed=false,timer;
    const ctrl=new AbortController();
    async function update(){
      try{
        const data=await request(studio+'tasks/'+taskId,undefined,ctrl.signal);
        if(closed)return;
        setJob(data);setIssue('');
        setInput(data.replay?'record':data.input||'sample');setReplay(data.replay);
        setModel(data.model);setStrength(data.strength);
        if(data.choice)select(data.choice==='B'?'B':'A');
        if(data.state==='running')timer=setTimeout(update,600);
      }catch(e){
        if(closed)return;
        setIssue(e.message);
        if(e.message.includes('找不到试听')||e.message.includes('记录不存在')){
          setJob(null);
          try{if(recentTrial()===taskId)localStorage.removeItem(trialKey);}catch{}
        }else timer=setTimeout(update,3200);
      }
    }
    update();
    return ()=>{closed=true;clearTimeout(timer);ctrl.abort();};
  },[taskId,running]);
  const [dialog,setDialog]=useState(''),[adapter,setAdapter]=useState('gtcrn');
  const [file,setFile]=useState(null),[name,setName]=useState('');
  const [version,setVersion]=useState(''),[legacy,setLegacy]=useState(false);
  const {busy,run,warning,clear}=useAction();
  const ready=(models.data?.models||[]).filter(m=>m.ready);
  const dp=ready.find(m=>m.id==='dp-4f0ee28935b4')||ready.find(m=>m.id.startsWith('dp-'));
  const current=ready.find(m=>m.id===model);
  const choices=ready.map(m=>({value:m.id,label:m.id==='dp-4f0ee28935b4'?'DPDFNet2 · 16 kHz 流式':m.id==='noisereduce'?'NoiseReduce · 谱门控':m.name}));
  const files=[...(replay?[{value:'record',label:'复听原音 · '+replay.split('/').pop()}]:[]),{value:'sample',label:'示例 · 车站通话（本机合成）'},...(inputs.data?.inputs||[]).map(i=>({value:i.name,label:i.name}))];
  const locked=!!busy||running;
  const last=recentTrial();
  function reset(){
    setJob(null);setHeard(0);setVersion('');clear();setIssue('');
    if(taskId)history.replaceState(null,'','#denoise'+(guided?'?tour=1':''));
  }
  function open(type){clear();setDialog(type);setFile(null);}
  function trial(compare=false){
    run('try',async()=>{
      const data=await post('run',compare?{previous:result.id,model:second,strength:level}:
        {input:input==='sample'?'':input,replay:input==='record'?replay:undefined,model,strength});
      try{localStorage.setItem(trialKey,data.id);}catch{}
      open('');setVersion('');setHeard(0);setIssue('');
      setJob({id:data.id,state:'running'});
      history.replaceState(null,'',trialUrl(data.id,guided));
    });
  }
  function vote(choice){
    run('choose',async()=>{
      const data=await post('choose',{id:result.id,choice});
      select(data.choice==='B'?'B':'A');
      setJob(data);
    });
  }
  function challenge(){
    const partner=result.model==='gtcrn'?'fastenhancer_s':'gtcrn';
    const other=ready.find(m=>m.id===partner)||ready.find(m=>m.id!==result.model);
    setSecond(other?.id||result.model);setLevel(other?1:result.strength>.65 ? .5 : 1);
    open('compare');
  }
  function save(){
    run(dialog,async()=>{
      if(dialog==='version'){
        const saved=await post('version',{name,model:picked.model,strength:picked.strength});
        setVersion(saved.id);
      }else{
        if(dialog==='import'){
          const item=await post('import/'+adapter,file);
          setModel(item.model);
        }else{
          const item=await post('wav',file);
          setInput(item.name);
        }
        reset();
        refresh(n=>n+1);
      }
      open('');
    });
  }
  const comparing=dialog==='compare';
  const importing=dialog==='import';
  const registering=dialog==='version';
  return <section className="studio-flow">
    {duel?<header className="studio-head">
      <section className="guide-cta">
        <Button label="重新设置降噪" variant="ghost" isDisabled={locked} onClick={()=>{
          if(result.sides){setModel(picked.model);setStrength(picked.strength);}
          reset();
        }}/>
        <small>{input==='sample'?'示例 · 车站通话':input==='record'?'复听原音':input}</small>
      </section>
      {guided?<TipsSwitch/>:<TipsSwitch start={()=>setGuided(true)}/>}
    </header>:<section className="studio-panel studio-stack">
      <header className="studio-head"><h2>听听降噪前后</h2><section className="guide-cta"><small>本机处理</small>{guided?<TipsSwitch/>:<TipsSwitch start={()=>setGuided(true)}/>}</section></header>
      <section className="studio-picks">
        <section><Selector label="录音" value={input} options={files} isDisabled={locked} onChange={v=>{reset();setInput(v);}}/>
          <button type="button" disabled={locked} onClick={()=>open('wav')}>＋ 选自己的 WAV</button></section>
        <section><Selector label="降噪模型" value={model} options={choices} isDisabled={locked}
          onChange={v=>{reset();setModel(v);}}/>
          <button type="button" disabled={locked} onClick={()=>open('import')}>＋ 导入 ONNX 模型</button></section>
      </section>
      <details className="model-notes">
        <summary>怎么选模型？　推荐试试 FastEnhancer-S</summary>
        <section>
          <p><a href="https://github.com/aask1357/fastenhancer/releases/tag/onnx-dns-v1.0.0" target="_blank" rel="noreferrer">FastEnhancer-S ↗</a>　16 kHz 流式降噪。适合宽带通话，建议用同一段录音和 GTCRN 盲听，留意尾音、呼吸和停顿。</p>
          <p><strong>GTCRN</strong>　保留原有的 16 kHz 轻量模型，方便复现历史结果。</p>
          <p><a href="https://github.com/ceva-ip/DPDFNet" target="_blank" rel="noreferrer">DPDFNet2 ↗</a>　较大的流式模型。这里支持 16 kHz 版，建议在地铁、路口听人声有没有被压掉。</p>
          <section className="guide-cta">
          {ready.some(m=>m.id==='fastenhancer_s')&&<Button label={model==='fastenhancer_s'?'已选 FastEnhancer-S':'选用 FastEnhancer-S'} variant="secondary"
            isDisabled={locked||model==='fastenhancer_s'} onClick={()=>{reset();setModel('fastenhancer_s');}}/>}
          <Button label={dp?(model===dp.id?'已选 DPDFNet2':'选用 DPDFNet2'):'导入 DPDFNet2'} variant="secondary"
            isDisabled={locked||!!dp&&model===dp.id} onClick={()=>{if(dp){reset();setModel(dp.id);}else{setAdapter('dpdfnet2');open('import');}}}/>
          </section>
        </section>
      </details>
      <label className="studio-strength">降噪强度
        <input type="range" min="0" max="1" step=".05" value={strength} disabled={locked} onChange={e=>{reset();setStrength(+e.target.value);}}/>
        <output>{Math.round(strength*100)}%</output>
      </label>
      {models.data&&!current&&<p role="alert">当前模型不可用，请选择已安装的模型或导入权重。</p>}
      {(models.error||inputs.error)&&<p role="alert">{models.error||inputs.error}</p>}
      <section className="guide-cta try-model">
        <Button variant="primary" label={locked&&busy==='try'?'正在处理…':'开始降噪'} icon={<Glyph name="wave"/>} isLoading={busy==='try'||running} isDisabled={!current||locked} onClick={()=>trial()}/>
        <small>{running||busy==='try'?'可以切换页面，稍后回来继续。':current?.strength_mode==='wet_dry_demo'?'100% 为模型输出，调低可混回部分原音。':'调低强度可保留更多环境声。'}</small>
      </section>
      {running&&<section className="job-meter" role="status">
        <header className="studio-head"><strong>{job.message||'正在准备录音'}</strong><small>第 {(job.done||0)+1} / 2 步</small></header>
        <progress aria-label="降噪试听进度" max={2} value={job.done||undefined}/>
      </section>}
      {!job&&last&&!initialFile&&!channelFile&&<a className="recent-trial" href={trialUrl(last,true)} onClick={e=>{
        if(location.hash===trialUrl(last,true)){e.preventDefault();setJob({id:last,state:'running'});setGuided(true);}
      }}>继续上次试听 <Glyph name="next" size={14}/></a>}
      {(job?.state==='failed'||issue)&&<p role="alert">{issue||job.message}</p>}
      {!dialog&&warning}
      {!job&&!busy&&!dialog&&current&&guided&&<Coach target=".try-model button" step="1 / 3" title="先用默认设置跑一次">{input==='record'?'已带入刚才那条录音的带噪原音。点这里试试另一种处理。':'点这里，用所选模型处理一段带噪人声。录音留在本机，不需要密钥。'}</Coach>}
    </section>}
    {result&&<section className="studio-panel studio-stack trial-output">
      {duel&&warning}
      {duel&&<h2>{blind?'两种设置，哪一段人声更自然？':result.choice==='tie'?'你觉得两段听感相近':'你选了 '+result.choice+' · '+setting(result.sides[result.choice])}</h2>}
      <Compare key={result.id} base={studio+'audio/'+result.id} blind={duel} revealed={!!result.choice}
        captions={duel?['音频 A','音频 B']:['原音','降噪后']} onHeard={i=>setHeard(v=>v|(1<<i))}/>
      {blind?<><section className="guide-cta blind-vote">
          {['A','tie','B'].map(pick=><Button key={pick} label={pick==='tie'?'听感持平':pick+' 更好'} variant="secondary"
            isDisabled={heard!==3||locked} onClick={()=>vote(pick)}/>)}
        </section>
        <small>{heard===3?'选出偏好，即可揭晓模型和强度。':'A、B 来自同一条录音，顺序随机。分别播放后就能选择。'}</small></>:<>
        {duel&&<section className="studio-stack">
          <small>刚才只比较了一条录音。选择想留下的设置，用更多场景验证它。</small>
          <section className="reveal-pair" aria-label="选择保留的设置">
            {['A','B'].map(side=><button key={side} type="button" disabled={locked} aria-pressed={selected===side}
              onClick={()=>{select(side);setVersion('');}}>
              <strong>{side}　{setting(result.sides[side])}</strong>{selected===side&&<Glyph name="check"/>}
            </button>)}
          </section>
        </section>}
        <section className="guide-cta save-model">
          {!duel&&!version&&<Button label="再选一组设置盲听" variant="primary" onClick={challenge}/>}
          {version?<Button label="用此版本配置评测" href={'#configure?candidate='+encodeURIComponent(version)}/>:
            <Button label="保存为候选版本" variant={duel?'primary':'secondary'} onClick={()=>{setName('');open('version');}}/>}
          <a href={studio+'audio/'+result.id+'/'+(duel?selected:'candidate')} download="denoised.wav">{duel?'下载 '+selected:'下载降噪音频'}</a>
        </section>
        {version?<p>已保存 {version}。正式评测还需要固定音色、噪声和评分模型。</p>:!duel&&<p>盲听时会保留这次的输出，再对同一段原音重新降噪。选完再揭晓答案。</p>}
      </>}
      {guided&&!dialog&&<ListenTip scope=".trial-output" step={duel?'盲听':'2 / 3'} heard={heard} labels={duel?['音频 A','音频 B']:['原音','降噪后']} after={
        blind?<Coach target=".blind-vote" step="盲听" title="选出你的偏好">这次没有预设分数。选一项后，就能看到 A、B 分别用了什么模型。</Coach>:
        <Coach target={version?'.save-model a':'.save-model button'} step={duel?'揭晓':'3 / 3'} title={version?'带入下一轮':duel?'保存选中的设置':'和另一组设置比一比'}>
          {version?'核对评测素材和基准。你确认启动前，不会运行正式任务。':duel?'把你想验证的版本保存下来，也可以在上面切换 A 和 B。':'换个模型或调低强度，先凭听感选一段。也可以直接保存当前设置。'}
        </Coach>}/>}
    </section>}
    {!duel&&<details className="studio-legacy" onToggle={e=>setLegacy(e.currentTarget.open)}>
      <summary>高级操作 · 处理信道文件并写入降噪记录</summary>{legacy&&children}
    </details>}
    <Dialog isOpen={!!dialog} onOpenChange={v=>{if(!v&&!locked)open('');}} aria-labelledby="model-heading">
      <section className="desk-card studio-stack">
        <Heading level={2} id="model-heading">{comparing?'选择另一组设置':registering?'保存候选版本':importing?'导入降噪模型':'选自己的录音'}</Heading>
        {comparing?<><p>第一组使用 {setting(result)}。第二组可以换模型，也可以只调强度。</p>
          <Selector label="第二组模型" options={choices} value={second} onChange={setSecond} isDisabled={locked}/>
          <label className="studio-strength">降噪强度
            <input type="range" min="0" max="1" step=".05" value={level} disabled={locked} onChange={e=>setLevel(+e.target.value)}/>
            <output>{Math.round(level*100)}%</output>
          </label>
          {second===result.model&&level===result.strength&&<p>两组参数一样，请调整其中一项。</p>}
        </>:registering?<><p>{setting(picked)}。仅保存配置，不会替换基准或启动评测。</p>
          <TextInput label="版本名（1–24 位英文、数字、短横线或下划线）" value={name} onChange={setName} isDisabled={locked}/></>:
          <>{importing?<><p>仅使用可信来源的独立 ONNX 文件，最大 64 MiB。会在本机加载并试运行，校验通过后作为新选项保留。</p>
            <Selector label="模型接口" options={adapters} value={adapter} onChange={setAdapter} isDisabled={locked}/>
            {adapter==='dpdfnet2'&&<p><a href="https://huggingface.co/Ceva-IP/DPDFNet/resolve/dd6818d00f50c836fed43a6243ebe49116de5964/onnx/dpdfnet2.onnx" target="_blank" rel="noreferrer">下载官方 dpdfnet2.onnx ↗</a>　约 10 MB。下载后在下方选择文件。此接口仅适配 16 kHz 版。</p>}</>:
            <p>0.5–60 秒 WAV，最大 16 MiB。以新文件保存在本机，不覆盖已有录音。</p>}
            <input aria-label={importing?'选择 ONNX':'选择 WAV'} disabled={locked} type="file" accept={importing?'.onnx':'.wav'} onChange={e=>setFile(e.target.files[0])}/></>}
        {warning}
        <section className="guide-cta">
          <Button label="取消" variant="ghost" isDisabled={locked} onClick={()=>open('')}/>
          <Button label={comparing?'生成盲听对比':registering?'保存版本':importing?'校验并导入':'使用这段录音'} variant="primary" isDisabled={locked||(comparing?second===result.model&&level===result.strength:registering?!name:!file)} isLoading={locked} onClick={comparing?()=>trial(true):save}/>
        </section>
      </section>
    </Dialog>
  </section>;
}
