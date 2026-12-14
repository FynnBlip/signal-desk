import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button} from '@astryxdesign/core/Button';

const key='desk.tips.v2';
let enabled=true;
try{enabled=sessionStorage.getItem(key)!=='off';}catch{}
function toggle(value){
  enabled=value;
  try{sessionStorage.setItem(key,value?'on':'off');}catch{}
  window.dispatchEvent(new Event(key));
}
function useTips(){
  const [on,setOn]=useState(enabled);
  useEffect(()=>{
    const update=()=>setOn(enabled);
    window.addEventListener(key,update);
    return ()=>window.removeEventListener(key,update);
  },[]);
  return on;
}
export function TipsSwitch({start}){
  const on=useTips();
  if(start)return <Button variant="ghost" size="sm" label="开启气泡" onClick={()=>{toggle(true);start();}}/>;
  return <Button variant="ghost" size="sm" label={on?'关闭气泡':'开启气泡'} onClick={()=>toggle(!on)}/>;
}

// The live control remains the only way to advance. Reposition on layout changes,
// including asynchronous audio, a collapsed sidebar and narrow screens.
export function Coach({target,step,title,children}){
  const ref=useRef(null);
  const on=useTips();
  useLayoutEffect(()=>{
    const tip=ref.current;
    if(!tip||!target)return;
    let anchor,frame;
    function place(){
      const next=[...document.querySelectorAll(target)].find(el=>el.getClientRects().length);
      if(next!==anchor){
        if(anchor){anchor.removeAttribute('data-guided');observer.unobserve(anchor);}
        anchor=next;
        if(anchor){
          anchor.setAttribute('data-guided','');
          observer.observe(anchor);
          const r=anchor.getBoundingClientRect();
          if(r.top<65||r.bottom>innerHeight-12)anchor.scrollIntoView({block:'center',behavior:'instant'});
        }
      }
      tip.hidden=!anchor||(!anchor.closest('dialog, [role="dialog"]')&&!!document.querySelector('dialog[open], [role="dialog"]:not([aria-hidden="true"])'));
      if(tip.hidden)return;
      const r=anchor.getBoundingClientRect();
      const w=tip.offsetWidth,h=tip.offsetHeight;
      const center=(r.left+r.right)/2;
      const right=anchor.closest('.demo-tour')&&r.right+w+36<innerWidth;
      const left=right?r.right+18:Math.min(innerWidth-w-12,Math.max(12,center-w/2));
      const above=(anchor.closest('.track:first-child')||r.bottom+h+28>innerHeight)&&r.top>h+28;
      const top=right?(r.top+r.bottom-h)/2:above?r.top-h-16:r.bottom+16;
      tip.style.visibility=top<0||top+h>innerHeight||r.bottom<0||r.top>innerHeight?'hidden':'visible';
      tip.dataset.side=right?'right':above?'above':'below';
      const unit=parseFloat(getComputedStyle(document.documentElement).fontSize);
      tip.style.left=left/unit+'rem';
      tip.style.top=top/unit+'rem';
      tip.style.setProperty('--pointer',Math.min(w-21,Math.max(21,center-left))/unit+'rem');
    }
    function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(place);}
    function escape(e){if(e.key==='Escape'&&!tip.hidden)toggle(false);}
    const observer=new ResizeObserver(schedule);
    observer.observe(tip);
    observer.observe(document.body);
    const mutations=new MutationObserver(schedule);
    mutations.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','aria-hidden']});
    window.addEventListener('keydown',escape);
    window.addEventListener('resize',schedule);
    window.addEventListener('scroll',schedule,true);
    place();
    return ()=>{
      observer.disconnect();mutations.disconnect();cancelAnimationFrame(frame);
      anchor?.removeAttribute('data-guided');
      window.removeEventListener('keydown',escape);
      window.removeEventListener('resize',schedule);
      window.removeEventListener('scroll',schedule,true);
    };
  },[target,on,step]);
  if(!on||!target)return null;
  return <aside className="next-tip" ref={ref} role="status">
    <header><small>{step}</small><strong>{title}</strong>
      <button type="button" aria-label="退出气泡引导" title="退出气泡引导 (Esc)" onClick={()=>toggle(false)}>×</button>
    </header>
    <p>{children}</p>
  </aside>;
}

export function ListenTip({heard,scope,step,labels,after,context}){
  if(heard===3)return after;
  const i=heard===1?1:0;
  return <Coach target={scope+' .track:nth-child('+(i+1)+') button'} step={step} title={'播放'+labels[i]}>
    {heard?'边播边切，留意尾音是否清楚。开启「同位置切换」可从同一句接着听。':(context?context+'。':'先听一句话。')+'停顿时注意底噪，开口时留意人声是否自然。'}
  </Coach>;
}
