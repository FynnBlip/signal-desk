import React,{useEffect,useRef,useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Banner} from '@astryxdesign/core/Banner';
import {useResource} from './session.js';
import {VoicePreview,Waveform,clock} from './compare.jsx';
import {SceneMixer} from './mixer.js';

const symbols={
  NPARK:['park','M20 3C18 7 5 3 5 13a7 7 0 0 0 7 7c8 0 9-9 8-17ZM3 22 15 10'],
  OOFFICE:['office','M4 21V3h11v18M2 21h20M15 10h5v11M8 7h3m-3 4h3m-3 4h3m-2 6v-3'],
  PCAFETER:['cafe','M3 9h14v4a7 7 0 0 1-7 7 7 7 0 0 1-7-7ZM17 10h2a3 3 0 0 1 0 6h-2M7 3v2m4-3v3m4-2v2'],
  PRESTO:['canteen','M2 11h20a10 9 0 0 1-20 0ZM8 21h8M6 8l13-6M11 8l11-3'],
  STRAFFIC:['street','M3 11l3-6h12l3 6v7H3ZM3 11h18M6 14h2m8 0h2M5 18v2m14-2v2'],
  TMETRO:['metro','M5 15V6Q5 3 8 3h8q3 0 3 3v9q0 3-3 3H8q-3 0-3-3ZM5 11h14M12 3v8M8 14h1m6 0h1M9 18l-3 3m9-3 3 3']
};
const hue=id=>({'--hue':'var(--'+(symbols[id]?.[0]||'office')+')'});
const modes=[['dry','原声'],['mix','人声＋环境'],['noise','只听环境']];
const noiseUrl=scene=>'/api/channel/noise/preview/'+encodeURIComponent(scene.preview);

export function ChannelStudio({file,request}){
  const inputs=useResource('/api/channel/inputs'),presets=useResource('/api/channel/presets'),catalog=useResource('/api/channel/noise/scenes');
  const [name,select]=useState('');
  const error=inputs.error||presets.error||catalog.error;
  if(error)return <Banner status="error" title="无法加载通话素材" description={error}/>;
  if(!inputs.data||!presets.data||!catalog.data)return <p role="status">正在读取通话素材…</p>;
  const files=inputs.data.inputs;
  const item=files.find(f=>f.name===(name||file))||(!file&&files[0]);
  return <section className="studio-flow">
    <section className="studio-panel studio-stack">
      {files.length>0&&<Selector label="输入音频" value={item?.name} options={files.map(f=>({label:f.name,value:f.name}))} onChange={select}/>}
      {!item&&<section className="guide-cta"><p>{file?'找不到这条录音。':'可以先听环境声，加一段人声就能模拟通话。'}</p><Button href="#tts" label="去合成语音"/></section>}
      <Console key={item?.name} {...{item,request}} scenes={catalog.data.scenes} presets={presets.data.presets}/>
    </section>
  </section>;
}

function Console({item,scenes,presets,request}){
  const available=scenes.filter(s=>s.mix_ready??s.preview_ready).map(s=>s.id);
  const first=scenes.find(s=>s.preview_ready);
  const [selected,setSelected]=useState(available);
  const [player,setPlayer]=useState({time:0,duration:0,playing:false,scene:first?.id,mode:!item?'noise':first?'mix':'dry'});
  const [loop,setLoop]=useState(true),[busy,setBusy]=useState(false),[result,setResult]=useState(null),[error,setError]=useState('');
  const [band,setBand]=useState('wideband'),[rate,setRate]=useState('16'),[seed,setSeed]=useState('42'),[cbr,setCbr]=useState(false);
  const mixer=useRef(),root=useRef();
  useEffect(()=>{
    const engine=new SceneMixer(update=>setPlayer(p=>({...p,...update})));
    mixer.current=engine;
    return ()=>engine.dispose();
  },[]);
  const scene=scenes.find(s=>s.id===player.scene);
  const voice=item?'/api/tts/audio/'+encodeURIComponent(item.name):'';
  const waveform=player.mode==='noise'?(scene?noiseUrl(scene):''):voice;
  const preset=presets.find(p=>p.id===band);
  const valid=Number.isInteger(+rate)&&+rate>=6&&+rate<=128&&seed.trim()!==''&&Number.isSafeInteger(+seed)&&+seed>=0;
  function listen(next=scene,mode=player.mode){
    root.current.querySelectorAll('audio').forEach(a=>a.pause());
    mixer.current.play(voice,next,mode);
  }
  async function render(){
    if(!valid||!item||busy)return;
    setBusy(true);setResult(null);setError('');
    try{
      const out=await request('/api/channel/run',{input_wav:item.path,noise_scenes:selected,bandwidth:band,bitrate_kbps:+rate,seed:+seed,cbr});
      setResult(out.runs||[out]);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="studio-stack channel-desk" ref={root} onPlayCapture={e=>{
    mixer.current.pause();
    root.current.querySelectorAll('audio').forEach(a=>{if(a!==e.target)a.pause();});
  }}>
    <section className="mix-deck" style={hue(player.mode==='dry'?'':scene?.id)}>
      <header className="studio-head">
        <strong>{player.mode==='dry'?'原始人声':scene?.label||'暂无试听片段'}</strong>
        <section className="listen-modes" aria-label="试听模式" role="group">
          {modes.map(([mode,label])=><button key={mode} type="button" aria-pressed={player.mode===mode}
            disabled={(!item&&mode!=='noise')||(!scene&&mode!=='dry')} onClick={()=>listen(scene,mode)}>{label}</button>)}
        </section>
      </header>
      {waveform&&<section className="voice-preview mix-transport">
        <button className="preview-play" type="button" aria-label={player.pending?'停止加载':player.playing?'暂停试听':'播放试听'}
          onClick={()=>player.playing||player.pending?mixer.current.pause():listen()}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d={player.playing||player.pending?'M3 2h4v12H3zm6 0h4v12H9z':'M4 2 14 8 4 14z'}/></svg>
        </button>
        <section className="wave-lane" style={{'--elapsed':(player.duration?player.time/player.duration*100:0)+'%'}}>
          <Waveform url={waveform} label="试听"/>
          <input aria-label="试听定位" type="range" min={0} max={player.duration} step=".01" value={player.time} disabled={!player.duration} onChange={e=>mixer.current.seek(+e.target.value)}/>
        </section>
        <time>{player.pending?'加载中…':clock(player.time)+(player.duration?' / '+clock(player.duration):'')}</time>
        <button className="loop-switch" type="button" aria-pressed={loop} aria-label="循环试听" title="循环试听" onClick={()=>{mixer.current.setLoop(!loop);setLoop(!loop);}}>
          <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none" strokeWidth="2"><path d="m13 2 4 4-4 4M17 6H7a4 4 0 0 0-4 4v3m8 9-4-4 4-4m-4 4h10a4 4 0 0 0 4-4v-3"/></svg>
        </button>
      </section>}
      {player.error&&<small role="alert">{player.error}</small>}
    </section>
    <section className="sound-list">
      <header className="studio-head"><h2>噪声场景</h2><small>点色条试听 · 勾选后生成</small>
        <button className="pick-scenes" type="button" disabled={!available.length||busy} onClick={()=>setSelected(selected.length===available.length?[]:available)}>{selected.length===available.length?'清空勾选':'全选'}</button>
      </header>
      {scenes.map(s=>{
        const active=player.mode!=='dry'&&s.id===player.scene,enabled=available.includes(s.id);
        return <section key={s.id} className="scene-row" style={hue(s.id)} data-active={active}>
          <button type="button" className="audition" aria-label={'试听'+s.label} aria-pressed={active} disabled={!s.preview_ready}
            onClick={()=>listen(s,player.mode==='dry'?'mix':player.mode)}>
            <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[s.id]?.[1]}/></svg>
            <strong>{s.label}</strong>
            <small>{s.level_db} dB</small>
            <small>{!s.preview_ready?'无试听':!enabled?'仅试听':'SNR '+s.snr_db+' dB'}</small>
            {active&&player.playing?<b className="sound-bars" aria-hidden="true"><i/><i/><i/><i/></b>:<b aria-hidden="true">▷</b>}
          </button>
          <input type="checkbox" aria-label={'生成'+s.label} disabled={!enabled||busy} checked={selected.includes(s.id)}
            onChange={e=>setSelected(e.target.checked?[...selected,s.id]:selected.filter(id=>id!==s.id))}/>
        </section>;
      })}
      <small>分贝为场景参考值。混音按信噪比（SNR），数值越低，噪声越突出。试听使用片段，未经过 Opus。</small>
    </section>
    {item&&<>
      <details className="studio-legacy"><summary>Opus 设置 · {preset?.label} · {rate} kbps{cbr?' · CBR':''}</summary>
        <section className="studio-stack">
          <Selector label="Opus 带宽" options={presets.map(p=>({value:p.id,label:p.label}))} value={band} onChange={v=>{setBand(v);setRate(String(presets.find(p=>p.id===v).default_bitrate));}} isDisabled={busy}/>
          <section className="form-fields"><TextInput label="码率（kbps）" type="number" value={rate} onChange={setRate} isDisabled={busy}/>
            <TextInput label="随机种子" type="number" value={seed} onChange={setSeed} isDisabled={busy}/></section>
          <CheckboxInput label="固定码率（CBR）" value={cbr} onChange={setCbr} isDisabled={busy}/>
        </section>
      </details>
      {!valid&&<small role="alert">码率需为 6–128 的整数，种子需为非负整数。</small>}
      <section className="guide-cta"><Button label="应用信道" variant="primary" onClick={render} isDisabled={busy||!valid} isLoading={busy}/>
        <small>{selected.length?'生成 '+selected.length+' 条通话录音':'仅做 Opus 编解码，不加噪声'}</small></section>
    </>}
    {error&&<Banner status="error" title="信道处理失败" description={error}/>}
    {result&&<section className="studio-stack"><h2>输出音频</h2>
      {result.map((r,i)=>r.filename?<section key={r.filename} className="mix-result">
        <header className="studio-head"><strong>{r.noise_label||'纯信道'}</strong>
          {Number.isFinite(r.snr_measured_db)&&<small>实际 SNR {r.snr_measured_db.toFixed(1)} dB</small>}
          <Button label="去降噪" size="sm" href={'#denoise?tour=1&input='+encodeURIComponent(r.filename)}/></header>
        <VoicePreview label={r.noise_label||'输出'} url={'/api/channel/audio/'+encodeURIComponent(r.filename)}/>
      </section>:<Banner key={i} status="warning" title={r.noise_scene||'场景处理失败'} description={r.message||'未生成文件'}/>)}
    </section>}
  </section>;
}
