import React,{useEffect,useRef,useState} from 'react';
import {Glyph} from './visuals.jsx';
import {Button} from '@astryxdesign/core/Button';

export const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');

export function Waveform({url,label}){
  const canvas=useRef(null);
  const [message,setMessage]=useState('正在读取波形…');
  useEffect(()=>{
    const ctrl=new AbortController();
    let watcher;
    async function draw(){
      try{
        const response=await fetch(url,{signal:ctrl.signal});
        if(!response.ok)throw Error();
        const bytes=await response.arrayBuffer();
        if(ctrl.signal.aborted)return;
        const audio=await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes);
        if(ctrl.signal.aborted)return;
        const chart=canvas.current,ctx=chart.getContext('2d'),{width,height}=chart;
        const samples=audio.getChannelData(0);
        const bars=[];
        // Identical vertical scale on both channels preserves loudness differences.
        for(let x=0;x<width;x+=3){
          let peak=0;
          const end=Math.floor((x+3)*samples.length/width);
          for(let i=Math.floor(x*samples.length/width);i<Math.min(end,samples.length);i++)peak=Math.max(peak,Math.abs(samples[i]));
          const size=Math.max(1.5,Math.sqrt(peak)*(height-2));
          bars.push([x,(height-size)/2,2,size]);
        }
        function paint(){
          ctx.clearRect(0,0,width,height);
          ctx.fillStyle=getComputedStyle(chart).color;
          for(const bar of bars)ctx.fillRect(...bar);
        }
        paint();
        const theme=document.querySelector('[data-desk-theme]');
        if(theme){
          watcher=new MutationObserver(paint);
          watcher.observe(theme,{attributes:true,attributeFilter:['data-desk-theme']});
          const deck=chart.closest('.mix-deck');
          if(deck)watcher.observe(deck,{attributes:true,attributeFilter:['style']});
        }
        setMessage('');
      }catch{if(!ctrl.signal.aborted)setMessage('波形不可用');}
    }
    draw();
    return ()=>{ctrl.abort();watcher?.disconnect();};
  },[url]);
  return <section className="audio-waveform">
    <canvas ref={canvas} width={440} height={52} role="img" aria-label={label+'振幅波形'}/>
    {message&&<small>{message}</small>}
  </section>;
}

// Use the same recording and playback clock for the waveform and native controls.
export function VoicePreview({url,label="音色"}){
  const audio=useRef(null);
  const [playing,setPlaying]=useState(false),[more,setMore]=useState(false);
  const [position,setPosition]=useState(0),[duration,setDuration]=useState(0);
  const [error,setError]=useState(false);
  async function toggle(){
    const el=audio.current;
    if(!el.paused){el.pause();return;}
    try{await el.play();}catch(e){if(e.name!=='AbortError')setMore(true);}
  }
  return <section className="voice-preview">
    <button className="preview-play" type="button" disabled={error} onClick={toggle} aria-label={(playing?'暂停':'播放')+label}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d={playing?'M3 2h4v12H3zm6 0h4v12H9z':'M5 2 14 8 5 14z'}/>
      </svg>
    </button>
    {error?<small>无法播放录音</small>:<section className="wave-lane" style={{'--elapsed':(duration?100*position/duration:0)+'%'}}>
      <Waveform url={url} label={label}/>
      <input aria-label={label+"播放位置"} aria-valuetext={clock(position)} type="range" min={0} max={duration} step=".01"
        value={position} onChange={e=>{const t=Number(e.target.value);audio.current.currentTime=t;setPosition(t);}}/>
    </section>}
    <time>{clock(position)} / {clock(duration)}</time>
    <button type="button" className="rail-icon" onClick={()=>setMore(v=>!v)} title="音量、倍速与下载" aria-label="更多播放选项" aria-expanded={more}>
      <Glyph name="tts" size={16}/>
    </button>
    <audio ref={audio} controls={more} preload="metadata" src={url} aria-label={label==="音色"?"声线音频":label}
      onLoadedMetadata={e=>{if(Number.isFinite(e.currentTarget.duration))setDuration(e.currentTarget.duration);}}
      onTimeUpdate={e=>setPosition(e.currentTarget.currentTime)} onPlay={()=>setPlaying(true)}
      onPause={()=>setPlaying(false)} onError={()=>setError(true)}/>
  </section>;
}

// Each track owns its media clock. A matched switch copies the position once, never on timeupdate.
function Track({url,label,players,index,match,onHeard,onIssue}){
  const [duration,setDuration]=useState(0);
  const [position,setPosition]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  function seek(seconds){
    const audio=players.current[index];
    if(!audio||!Number.isFinite(audio.duration))return;
    audio.currentTime=Math.min(seconds,audio.duration);
    setPosition(audio.currentTime);
  }
  async function toggle(){
    const audio=players.current[index];
    if(!audio.paused){audio.pause();return;}
    const other=players.current[1-index];
    if(other&&!other.paused){
      if(match)seek(other.currentTime<audio.duration?other.currentTime:0);
      other.pause();
    }
    onIssue('');
    try{await audio.play();}
    catch(e){if(e.name!=='AbortError')onIssue('播放失败，请检查本地音频。');}
  }
  return <section className="track" data-on={playing}>
    <audio ref={el=>{players.current[index]=el;}} aria-label={label} preload="metadata" src={url}
      onLoadedMetadata={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d))setDuration(d);}}
      onPlay={e=>{if(!e.currentTarget.paused){players.current[1-index]?.pause();setPlaying(true);}}}
      onTimeUpdate={e=>setPosition(e.currentTarget.currentTime)}
      onPlaying={()=>onHeard?.(index)}
      onPause={e=>{setPosition(e.currentTarget.currentTime);setPlaying(false);}}
      onEnded={()=>seek(0)} onError={()=>setUnavailable(true)}/>
    <button type="button" disabled={unavailable} onClick={toggle} aria-label={(playing?'暂停':'播放')+label}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d={playing?'M3 2h4v12H3zm6 0h4v12H9z':'M4 2 14 8 4 14z'}/></svg>
      {label}
    </button>
    {unavailable?<small>缺少音频或无法解码</small>:<>
      <section className="wave-lane" style={{'--elapsed':(duration?Math.min(position/duration*100,100):0)+'%'}}>
        <Waveform url={url} label={label}/>
        <input type="range" aria-label={label+'定位'} aria-valuetext={clock(position)} min={0} max={duration} step=".01"
          value={Math.min(position,duration)} onChange={e=>seek(Number(e.target.value))}/>
      </section>
      <time>{clock(position)} / {clock(duration)}</time>
    </>}
  </section>;
}

// Blind playback keeps the assignment out of both media labels and URLs.
export function Compare({base,blind,onHeard,captions,revealed}){
  const players=useRef([]);
  const [match,setMatch]=useState(()=>{try{return localStorage.getItem('desk.matchPosition')==='on';}catch{return false;}});
  function toggleMatch(){
    try{localStorage.setItem('desk.matchPosition',match?'off':'on');}catch{}
    setMatch(!match);
  }
  const [expanded,setExpanded]=useState(false);
  const [issue,setIssue]=useState('');
  const labels=blind&&!revealed?['音频 A','音频 B']:captions||['基准版本','候选版本'];
  const tracks=blind?['A','B']:['baseline','candidate'];
  return <section className="compare" data-expanded={expanded}>
    <header className="studio-head">
      <strong>{revealed?'盲听揭晓':blind?'盲听对比':'音频对比'}</strong>
      <Button size="sm" variant="ghost" label={expanded?'缩小波形':'放大波形'} onClick={()=>setExpanded(v=>!v)}/>
    </header>
    <section className="decks">
      {tracks.map((track,i)=><Track key={base+'/'+track} url={base+'/'+track} label={labels[i]}
        players={players} index={i} match={match} onHeard={onHeard} onIssue={setIssue}/>)}
    </section>
    <footer className="studio-head"><small>{match?'播放中切换时，从同一句接着听':'点击波形定位，两段音频各自记住播放位置'}</small>
      <button className="match-mode" type="button" aria-pressed={match} onClick={toggleMatch}>同位置切换</button></footer>
    {issue&&<p role="status">{issue}</p>}
  </section>;
}
