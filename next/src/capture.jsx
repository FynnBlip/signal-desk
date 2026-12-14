import React, {useEffect, useRef, useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Step, Stepper} from '@astryxdesign/core/Stepper';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Recording} from './recording.js';

const routes = [
  ['unknown','尚未确认'], ['phone_internal','手机内置麦克风'], ['wired_headset','有线耳机'],
  ['bluetooth_hfp','蓝牙 HFP（用户声明）'], ['bluetooth_le','蓝牙 LE（用户声明）'], ['usb_mic','USB 麦克风'],
].map(([value,label])=>({value,label}));

export function Capture({local, loading}){
  const recorder=useRef(null), alive=useRef(true), objectUrl=useRef('');
  const [fields,setFields]=useState({token:'',speaker:'SPK-01',route:'unknown',consent:false});
  const [script,setScript]=useState('');
  const [capture,setCapture]=useState({phase:'setup',segments:[],peak:0});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const update = patch => {if(alive.current)setCapture(previous=>({...previous,...patch}));};
  const field = key => value => setFields(previous=>({...previous,[key]:value}));
  useEffect(()=>{
    alive.current=true;
    const close=()=>{recorder.current?.release().catch(()=>{});};
    window.addEventListener('pagehide',close);
    return ()=>{
      alive.current=false;
      close();
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      window.removeEventListener('pagehide',close);
    };
  },[]);
  async function perform(action){
    if(busy)return;
    setBusy(true);setError('');
    try{await action();}
    catch(e){if(alive.current)setError(e.message);}
    finally{if(alive.current)setBusy(false);}
  }
  async function open(){
    const controller=new Recording(fields.token,update);
    recorder.current=controller;
    const info=await controller.open();
    if(!alive.current){await controller.release();return;}
    setScript(info.scripts[0]?.id||'');
    update({...info,phase:'ready',message:'请说一句话检查电平。开始录制后才保存音频。'});
  }
  async function close(){
    const controller=recorder.current;
    await controller.stop();
    await controller.release();
    update({phase:controller.session?'closed':'setup',peak:0,message:controller.session?'麦克风已关闭，可封存已有分片。':'麦克风已关闭。'});
  }
  async function seal(){
    update({phase:'closed'});
    const controller=recorder.current;
    const result=await controller.seal();
    update({phase:'sealed',result,message:'采集已封存。'});
    if(result.wav){
      const url=await controller.audio();
      if(alive.current){objectUrl.current=url;update({url});}
      else URL.revokeObjectURL(url);
    }
  }
  function reset(){
    if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
    objectUrl.current='';
    recorder.current=null;
    setCapture({phase:'setup',segments:[],peak:0});
  }
  const setup=capture.phase==='setup', recording=capture.phase==='recording';
  const ready=capture.phase==='ready'&&!capture.disconnected;
  const phase=setup?0:capture.phase==='sealed'?2:1;
  const selected=capture.scripts?.find(row=>row.id===script);
  return <>
    <header className="page-title"><Heading level={1}>真机采集</Heading><p>逐段录音，保存设备设置和分片完整性，供结果复核时参考。</p></header>
    {!local?<Card className="desk-card"><p>{loading?'正在连接本机工作区…':'请在本机工作区连接麦克风。'}</p>
      {!loading&&<Button href="http://127.0.0.1:8093/#capture" label="打开本机真机采集"/>}</Card>:<>
      <Stepper activeStep={phase} label="采集进度" density="compact" horizontalOptions={{minimumStepWidth:108,collapsedVariant:'withLabel'}}>
        <Step step={0} label="检查设备"/><Step step={1} label="逐段录制"/><Step step={2} label="封存与试听"/>
      </Stepper>
      {error&&<Banner status="error" title="采集操作未完成" description={error}/>}
      {setup&&<Card className="desk-card">
        <Heading level={2}>设备与录音同意</Heading>
        <FormLayout>
          <TextInput label="匿名说话人代号" value={fields.speaker} onChange={field('speaker')} maxLength={32}/>
          <Selector label="输入链路" options={routes} value={fields.route} onChange={field('route')}/>
          <TextInput label="配对 token（可选）" type="password" value={fields.token} onChange={field('token')} autoComplete="off"/>
          <CheckboxInput label="录音者已知情，同意录音并保存在本机" value={fields.consent} onChange={field('consent')}/>
        </FormLayout>
        <Button label="打开麦克风，检查电平" isDisabled={busy||!fields.consent||!fields.speaker.trim()} onClick={()=>perform(open)}/>
      </Card>}
      {(ready||recording||capture.disconnected&&capture.phase==='ready')&&<Card className="desk-card">
        <Heading level={2}>逐段录制</Heading>
        <p>{capture.sampleRate} Hz · AEC / NS / AGC：{Object.values(capture.processing||{}).map(x=>x===null?'未知':x?'开启':'关闭').join(' / ')}</p>
        <ProgressBar label="麦克风输入峰值" max={100} value={Math.round(capture.peak*100)}/>
        {capture.peak>=.999&&<p>输入削波，请调低输入电平。</p>}
        <Selector label="录音脚本" options={(capture.scripts||[]).map(s=>({value:s.id,label:`${s.id} · ${s.kind}`}))}
          value={script||undefined} onChange={setScript} isDisabled={recording||busy}/>
        <p>{selected?.text}</p>
        <section className="desk-actions">
          <Button label={recording?'停止这一段':'开始这一段'} isDisabled={busy||!script||(!recording&&!ready)}
            onClick={()=>perform(()=>recording?recorder.current.stop():recorder.current.start({...fields,script}))}/>
          <Button variant="secondary" label="关闭麦克风" isDisabled={busy} onClick={()=>perform(close)}/>
        </section>
      </Card>}
      <Card className="desk-card">
        <Heading level={2}>封存与试听</Heading>
        <p role="status">{capture.message||'等待录音。'}</p>
        {capture.segments.length>0&&<ol>{capture.segments.map(s=><li key={s.start_frame}>{s.script_id} · {s.start_frame}–{s.end_frame} 帧</li>)}</ol>}
        {capture.phase==='sealed'?<>
          <p>{capture.result.capture_grade} · 收到 {capture.result.integrity.received_frames} 帧。{capture.result.wav?'连续 WAV 已封存。':'已保留分片，连续 WAV 不可用。'}</p>
          {capture.url&&<audio controls src={capture.url} aria-label="已封存录音"/>}
          <details><summary>来源与完整性记录</summary><pre className="capture-inspection">{JSON.stringify(capture.result,null,2)}</pre></details>
          <Button variant="secondary" label="开始新会话" isDisabled={busy} onClick={reset}/>
        </>:<Button label="封存本次采集" variant="secondary" isDisabled={busy||recording||!recorder.current?.session} onClick={()=>perform(seal)}/>}
      </Card>
    </>}
  </>;
}
