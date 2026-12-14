import {ChannelStudio} from './channel.jsx';
import {DenoiseStudio,SpeechStudio} from './studio.jsx';
import React, {useEffect,useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Evaluate} from './evaluate.jsx';

export const tools = {
  corpus:'语料', tts:'语音合成', channel:'信道仿真', denoise:'降噪处理', evaluate:'音频评分',
};
const versionOptions = items => items.map(item=>({label:item.name||item.label||item.id,value:item.path||item.id}));
const audioUrl = (path,name) => path+'/'+encodeURIComponent(name);

export function ToolPage({kind,workspace,request,tour,file,channelFile,trialId}){
  if(!workspace)return <p>正在连接工作区…</p>;
  if(workspace.profile==='sample')return <Card className="desk-card">
    <Heading level={1}>{tools[kind]}</Heading>
    <p>音频工具使用本机隔离工作区的素材和模型。当前工作区提供样例评测。</p>
    <Button label="打开本机工作区" href={`http://127.0.0.1:8093/#${kind}`}/>
  </Card>;
  return <>
    <div className="page-title"><Heading level={1}>{tools[kind]}</Heading></div>
    {kind==='corpus'?<Corpus request={request}/>:kind==='evaluate'?<Evaluate request={request}/>:
      kind==='tts'?<SpeechStudio><Process kind={kind} request={request}/></SpeechStudio>:
      kind==='denoise'?<DenoiseStudio channelFile={channelFile} trialId={trialId} tour={tour} file={file}><Process kind={kind} request={request}/></DenoiseStudio>:
      <ChannelStudio file={file} request={request}/>}
  </>;
}

function useData(request, paths){
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    Promise.all(paths.map(path=>request(path))).then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[request,paths.join()]);
  return {data,error};
}

function Operation({error,busy,disabled=false,action,onSubmit,children}){
  return <Card className="desk-card">
    {error&&<Banner status="error" title="操作未完成" description={error}/>}
    <form className="tool-form" onSubmit={onSubmit}>
      <FormLayout>{children}</FormLayout>
      <Button label={action} type="submit" isLoading={busy} isDisabled={busy||disabled}/>
    </form>
  </Card>;
}

function useOperation(request){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [output,setOutput]=useState(null);
  async function run(path,body){
    if(busy)return;
    setBusy(true);setError('');setOutput(null);
    try{setOutput(await request(path,body));}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return {busy,error,output,run};
}

function Corpus({request}){
  const {data,error:loadError}=useData(request,['/api/corpus/templates']);
  const {busy,error,output,run}=useOperation(request);
  const [text,setText]=useState(null);
  const templates=data?.[0].templates||[];
  const content=text??templates.map(t=>t.text).join('\n');
  return <>
    <Operation error={error||loadError} busy={busy} action="保存语料" onSubmit={e=>{
      e.preventDefault();
      const items=content.split('\n').map(s=>s.trim()).filter(Boolean);
      if(items.length)run('/api/corpus/generate',{items:text===null?templates:items.map((value,i)=>({id:`line-${i+1}`,scene:'自定义',text:value}))});
    }}>
      <TextArea label="测试文本，每行一句" value={content} onChange={setText}/>
    </Operation>
    {output&&<Banner status="success" title="语料已保存" description={output.file||''}/>}
  </>;
}

const resources={
  tts:['/api/providers'],
  denoise:['/api/denoise/inputs','/api/denoise/models'],
};

function Process({kind,request}){
  const {data,error:loadError}=useData(request,resources[kind]);
  const {busy,error,output,run}=useOperation(request);
  const [input,setInput]=useState('');
  const [providerId,setProvider]=useState('');
  const [model,setModel]=useState('');
  const [text,setText]=useState('');
  const voice=kind==='tts';
  const providers=voice?(data?.[0]?.providers||[]).filter(p=>p.slot_id==='03_tts'):[];
  const provider=providers.find(p=>p.id===providerId)||providers.find(p=>p.default)||providers[0];
  const {data:voices,error:catalogError}=useData(request,provider?[
    '/api/tts/voices?'+new URLSearchParams({provider_id:provider.id,model:provider.identity?.model||''}),
  ]:[]);
  const options=voice?(voices?.[0]?.voices||[]).map(v=>({label:v.name||v.voice_id,value:v.voice_id})):
    versionOptions(data?.[0].inputs||[]);
  const models=versionOptions((data?.[1]?.models||[]).filter(m=>m.ready!==false));
  const selectedInput=options.some(option=>option.value===input);
  const valid=selectedInput&&(voice?Boolean(provider?.ready&&text.trim()):
    models.some(option=>option.value===model));
  function synthesize(content){
    return run('/api/tts/synthesize',{voice_id:input,text:content,provider_id:provider.id,
      model:provider.identity?.model,parameters:provider.identity?.parameters});
  }
  function start(e){
    e.preventDefault();
    if(!valid)return;
    if(voice)synthesize(text);
    else run('/api/denoise/run',{input_wav:input,model});
  }
  const clips=output?(output.runs||[output]).filter(r=>r.filename).map(r=>({
    title:r.noise_label||r.filename,url:audioUrl(voice?'/api/tts/audio':`/api/denoise/audio/${encodeURIComponent(r.model||model)}`,r.filename)
  })):[];
  return <>
    <Operation error={error||loadError||catalogError} busy={busy} disabled={!valid} action={voice?'合成语音':'运行降噪'} onSubmit={start}>
      {voice&&voices?.[0]?.catalog?.warning&&<Banner status="warning" title="未能加载云端音色" description={voices[0].catalog.warning}/>}
      {voice&&<Selector label="合成服务" options={versionOptions(providers)} value={provider?.id}
        onChange={value=>{setProvider(value);setInput('');}}/>}
      <Selector label={voice?'音色':'输入音频'} options={options} value={input||undefined} onChange={setInput}/>
      {data&&!options.length&&<p>独立数据目录暂无可用输入。</p>}
      {voice?<><TextArea label="要合成的文本" value={text} onChange={setText}/><p>{provider?.ready?'合成与声音试听会调用所选服务。':'请在隔离工作目录配置 TTS 服务。'}</p>
        <Button variant="secondary" label="试听所选音色" isDisabled={busy||!provider?.ready||!selectedInput}
          onClick={()=>synthesize('你好，这是音色试听。')}/><Button variant="secondary" label="准备固定音色集" href="#voice"/></>:
<Selector label="降噪模型" options={models} value={model||undefined} onChange={setModel}/>}
    </Operation>
    {!voice&&input&&<Card className="desk-card"><Heading level={2}>输入试听</Heading>
      <audio controls preload="none" aria-label="输入音频" src={audioUrl('/api/channel/audio',options.find(o=>o.value===input)?.label||'')}/>
    </Card>}
    {voice&&output?.filename&&<Button label="去模拟通话环境" href={'#channel?file='+encodeURIComponent(output.filename)}/>}
    {output?.runs?.filter(r=>r.status==='error').map((r,i)=><Banner key={i} status="warning" title={r.noise_scene||'场景处理失败'} description={r.message}/>)}
    {output&&<Card className="desk-card"><Heading level={2}>输出音频</Heading>{clips.length?clips.map(c=><div className="audio-clip" key={c.url}>
      <span>{c.title}</span><audio controls preload="none" src={c.url}/></div>):<p>处理已结束，服务未返回可播放文件。</p>}</Card>}
  </>;
}

