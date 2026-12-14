import React,{useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {Dialog} from '@astryxdesign/core/Dialog';
import {VoicePreview} from './compare.jsx';
import {useResource} from './session.js';

const services={
  minimax:{title:'MiniMax',url:'https://api.minimax.cn/v1/t2a_v2',site:'https://platform.minimax.cn/'},
  openai:{title:'OpenAI',url:'https://api.openai.com/v1/audio/speech',site:'https://platform.openai.com/api-keys'},
  custom:{title:'自定义 URL',url:''}
};
const api='/api/next/studio/cloud';

export function CloudSpeech({post,useAction,text,children}){
  const [revision,refresh]=useState(0);
  const [kind,setKind]=useState(()=>{
    try{const saved=localStorage.getItem('desk.speech.service');if(Object.hasOwn(services,saved))return saved;}catch{}
    return 'minimax';
  });
  const catalog=useResource('/api/providers',revision);
  const accounts=useResource(api,revision);
  const native=catalog.data?.providers?.find(p=>p.slot_id==='03_tts'&&p.id.startsWith('minimax'));
  const account=kind==='minimax'?(native?.ready?{model:native.identity?.model,url:services.minimax.url}:null):accounts.data?.[kind];
  function change(id){
    setKind(id);
    try{localStorage.setItem('desk.speech.service',id);}catch{}
  }
  return <section className="studio-panel studio-stack">
    <header className="studio-head"><h2>接入语音服务</h2><small>可选 · 按服务单独配置</small></header>
    <section className="provider-tabs" role="group" aria-label="选择语音服务">
      {Object.entries(services).map(([id,info])=><button type="button" key={id} style={{'--hue':'var(--'+id+')'}}
        aria-pressed={id===kind} onClick={()=>change(id)}><i/>{info.title}</button>)}
    </section>
    {(kind==='minimax'?catalog.error:accounts.error)?<p role="alert">无法读取本机服务配置，请重新连接工作台。</p>:
      <Provider key={kind} {...{kind,account,text,post,useAction}} refresh={()=>refresh(v=>v+1)}>{children}</Provider>}
  </section>;
}

function Provider({kind,account,text,post,useAction,refresh,children}){
  const [dialog,show]=useState(false),[loaded,setLoaded]=useState(false);
  const [clip,setClip]=useState(''),[draft,setDraft]=useState(null);
  const {busy,warning,run,clear}=useAction();
  const service=services[kind],native=kind==='minimax',value=draft??text;
  return <>
    <section className="provider-item">
      <section><strong>{account?account.model||service.title:kind==='custom'?'兼容 OpenAI 语音合成接口':'使用 '+service.title+' 合成'}</strong>
        <small>{account?.url||service.url||'先填写合成地址，再配置模型、音色和密钥。'}</small>
        {account&&<small>{account.voice&&'音色 '+account.voice+' · '}已保存配置，未验证连接</small>}
      </section>
      <Button label={account?(native?'更新 API Key':'编辑配置'):'配置 '+service.title} variant="secondary"
        isDisabled={!!busy} onClick={()=>{clear();setLoaded(false);show(true);}}/>
    </section>
    {account&&<>
      <p>合成会向上方地址发送输入文本，可能产生费用。{native?'加载音色会连接 MiniMax。':''}</p>
      {native?<><Button label={loaded?'收起云端合成':'加载云端音色'} onClick={()=>setLoaded(!loaded)}/>{loaded&&children}</>:<>
        <TextArea label="发送给服务的文本" value={value} onChange={v=>{setDraft(v);setClip('');}} isDisabled={!!busy}/>
        <section className="guide-cta"><Button label="使用此服务合成" variant="primary" isDisabled={!!busy||!value.trim()||value.length>320} isLoading={!!busy}
          onClick={()=>run('cloud',async()=>{setClip('');const out=await post('cloud/'+kind+'/speak',{text:value,revision:account.revision});setClip(out.filename);})}/>
          <small>{value.length} / 320</small></section>
        {clip&&<><VoicePreview key={clip} url={'/api/tts/audio/'+encodeURIComponent(clip)} label="合成结果"/>
          <Button label="去模拟通话环境" href={'#channel?file='+encodeURIComponent(clip)}/></>}
      </>}
    </>}
    {warning}
    {dialog&&<Setup {...{kind,account,post,useAction}} close={()=>show(false)} saved={()=>{setClip('');show(false);refresh();}}/>}
  </>;
}

function Setup({kind,account,post,useAction,close,saved}){
  const service=services[kind],custom=kind==='custom',native=kind==='minimax';
  const [address,setAddress]=useState(account?.url||service.url);
  const [model,setModel]=useState(account?.model||(custom?'':'gpt-4o-mini-tts'));
  const [voice,setVoice]=useState(account?.voice||(custom?'':'coral'));
  const [secret,setSecret]=useState(''),[anonymous,setAnonymous]=useState(!!account&&!account.has_key&&custom);
  const {busy,run,warning,clear}=useAction();
  const reuse=!native&&account?.has_key&&account.url===address.trim()&&!secret.trim()&&!anonymous;
  const valid=address.trim()&&(native||model.trim()&&voice.trim())&&(anonymous||secret.trim()||reuse);
  function save(){
    run('save',async()=>{
      if(native)await post('minimax',secret.trim());
      else await post('cloud/'+kind+'/setup',{url:address.trim(),model,voice,key:secret.trim(),reuse,anonymous,revision:account?.revision});
      saved();
    });
  }
  return <Dialog isOpen onOpenChange={open=>{if(!open&&!busy)close();}} aria-labelledby="voice-provider">
    <section className="desk-card studio-stack service-setup">
      <Heading level={2} id="voice-provider">配置 {service.title}</Heading>
      {custom?<><TextInput label="合成 URL" placeholder="https://example.com/v1/audio/speech" value={address}
        onChange={v=>{setAddress(v);setSecret('');clear();}} isDisabled={!!busy}/>
        <small>支持 OpenAI 格式的 POST 接口，需返回 WAV。仅使用可信地址。可填 HTTPS 或本机 http://127.0.0.1:端口。根地址会补全 /v1/audio/speech。</small></>:
        <p>{service.url}　<a href={service.site} target="_blank" rel="noopener noreferrer">到服务商获取密钥</a></p>}
      {!native&&<section className="form-fields">
        <TextInput label="模型 ID" value={model} onChange={setModel} isDisabled={!!busy}/>
        <TextInput label="音色 ID" value={voice} onChange={setVoice} isDisabled={!!busy}/>
      </section>}
      {custom&&<CheckboxInput label="服务无需密钥" value={anonymous} onChange={v=>{setAnonymous(v);setSecret('');}} isDisabled={!!busy}/>}
      {!anonymous&&<TextInput type="password" label="API Key" value={secret} autoComplete="off" onChange={setSecret}
        placeholder={reuse?'留空沿用当前服务的密钥':''} isDisabled={!!busy||!address.trim()}/>}
      <small>仅保存到本机工作区的 {native?'.env':'.speech-accounts.json'} 明文文件，保存时不联网。请勿分享配置文件。</small>
      {warning}
      <section className="guide-cta"><Button label="取消" variant="ghost" onClick={close} isDisabled={!!busy}/>
        <Button label="保存到本机" variant="primary" isDisabled={!valid||!!busy} isLoading={!!busy} onClick={save}/></section>
    </section>
  </Dialog>;
}
