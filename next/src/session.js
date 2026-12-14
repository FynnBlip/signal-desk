import {useCallback,useEffect,useRef,useState} from 'react';

export async function request(path,body,signal){
  const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
  const timeout=AbortSignal.timeout(body===undefined?30000:120000);
  const response=await fetch(path,{...options,signal:signal?AbortSignal.any([timeout,signal]):timeout});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data||data.status==='error'){
    const detail=Array.isArray(data?.detail)?data.detail.map(e=>e.msg).join(' · '):data?.detail;
    throw Error(detail||data?.message||('工作区请求失败（'+response.status+'）'));
  }
  return data;
}

export const historyKey=item=>encodeURIComponent(JSON.stringify([
  item.experiment_id||'legacy',item.run_id||('round-'+item.round+'-'+(item.time||'')),
]));

function detailURL(key){
  try{
    const [experiment,run]=JSON.parse(decodeURIComponent(key));
    if(typeof experiment==='string'&&typeof run==='string')return '/api/next/round?'+new URLSearchParams({experiment,run});
  }catch{}
  return null;
}

// Resources retain the current value during a background update, never across identities.
export function useResource(url,revision=0){
  const [entry,setEntry]=useState({});
  useEffect(()=>{
    if(!url)return;
    const ctrl=new AbortController();
    request(url,undefined,ctrl.signal).then(data=>{
      if(!ctrl.signal.aborted)setEntry({url,data});
    }).catch(error=>{if(!ctrl.signal.aborted)setEntry({url,error:error.message});});
    return ()=>ctrl.abort();
  },[url,revision]);
  return url&&entry.url===url?entry:{loading:Boolean(url)};
}

export function useJob(prefix,page,revision,refresh){
  const [job,setJob]=useState(null);
  const [connection,setConnection]=useState('');
  const previousJob=useRef('');
  useEffect(()=>{
    let timer,controller,closed=false;
    async function poll(){
      clearTimeout(timer);
      controller?.abort();
      if(document.hidden||closed)return;
      const ctrl=controller=new AbortController();
      let delay=5000;
      try{
        const value=await request(prefix+'/api/next/job',undefined,ctrl.signal);
        if(ctrl.signal.aborted)return;
        const id=value.state+'/'+value.run_id;
        if(previousJob.current&&previousJob.current!==id&&value.state!=='running')refresh?.();
        previousJob.current=id;
        setJob(value);
        setConnection('');
        delay=value.state==='running'||value.activities?.length?950:page==='home'||page==='guide'||page==='progress'?4000:12000;
      }catch(e){if(!ctrl.signal.aborted)setConnection(e.message);}
      if(!ctrl.signal.aborted&&!closed)timer=setTimeout(poll,delay);
    }
    poll();
    document.addEventListener('visibilitychange',poll);
    return ()=>{closed=true;clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',poll);};
  },[revision,refresh,page,prefix]);
  return {job,connection};
}

export function useSession(route,prefix=''){
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const refresh=useCallback(()=>setRevision(n=>n+1),[]);
  const workspace=useResource(prefix+'/api/next/workspace',revision);
  const overview=useResource(prefix+'/api/next/overview'+(route.page==='history'?'?history=true':''),revision);
  const readiness=useResource(['configure','materials','benchmark'].includes(route.page)?'/api/next/readiness':null,revision);
  const {job,connection}=useJob(prefix,route.page,revision,refresh);
  const action=useCallback(async fn=>{
    if(lock.current)return false;
    lock.current=true;setBusy(true);setError('');
    try{await fn();return true;}
    catch(e){setError(e.message);return false;}
    finally{lock.current=false;setBusy(false);refresh();}
  },[refresh]);
  const state=overview.data&&{...overview.data,benchmark:readiness.data};
  const rounds=state?.rounds||[];
  const pending=job?.result?.status==='ok'&&(!job.result.experiment_id||job.result.experiment_id===state?.experiment_id)?job.result:null;
  const review=Boolean(pending&&!route.key);
  const key=route.key||(rounds[0]&&historyKey(rounds[0]));
  const url=route.page!=='results'||!job||!state?null:review?
    '/api/next/pending?run='+encodeURIComponent(pending.run_id):key?detailURL(key):null;
  const selected=useResource(url,revision);
  const failure=connection||workspace.error||overview.error||readiness.error||selected.error||
    (route.page==='results'&&route.key&&!detailURL(route.key)?'评测链接无效，请从实验历史重新选择。':'');
  return {connection,workspace:workspace.data,job:job||{},running:job?.state==='running',pending,state,rounds,
    selected:selected.data,review,loading:!job||!state||selected.loading,failure,refresh,
    action,busy,error,setError};
}
