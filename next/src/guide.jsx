import {Coach,ListenTip,TipsSwitch} from './coach.jsx';
import React,{useEffect,useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Banner} from '@astryxdesign/core/Banner';
import {Compare} from './compare.jsx';
import {Glyph} from './visuals.jsx';
import {request,useResource,useSession,useJob,historyKey} from './session.js';
import {version,signed,comparison} from './overview.jsx';
import {Distribution} from './voice.jsx';

const labels=['准备评测','运行评测','盲听对比','确认结果'];
export const stages=[['prepare','准备素材'],['dut','降噪处理'],['evaluate','质量评分'],['decision','生成判定'],['review','人工复核']];
const stageName=job=>stages.find(([id])=>id===job.stage)?.[1]||'准备素材';
const verdicts={accept:'晋级候选版本',accept_conditional:'有条件晋级',iterate:'回滚，继续优化',no_solution:'保留当前基准'};
const storageKey='signal-next.first-run.v1';
export function firstVisit(){
  try{return localStorage.getItem(storageKey)!=='done';}catch{return true;}
}
export function rememberVisit(){
  try{localStorage.setItem(storageKey,'done');}catch{}
}
function readReview(id){
  try{return sessionStorage.getItem('guide.review.'+id)||'';}catch{return '';}
}

function Steps({step,view=step,go,busy}){
  return <ol className="guide-steps" aria-label="引导评测">
    {labels.map((name,i)=>{
      const unlocked=go&&!busy&&i<=step&&i!==view&&(i<2||step<4||i===3);
      return <li key={name} aria-current={i===view?'step':undefined} data-finished={i<step&&i!==view}>
        <button type="button" disabled={!unlocked} onClick={()=>go(i)}>
          <i aria-hidden="true">{i<step&&i!==view?<Glyph name="check" size={15}/>:i+1}</i>{name}
        </button>
      </li>;
    })}
  </ol>;
}

function Recap({view,step,go,item,job,sample}){
  const options=useResource(!sample&&view===0?'/api/loop/options':null);
  const events=job?.events||[];
  const progress=stages.map(([id,label])=>[label,events.filter(e=>e.stage===id).at(-1)]).filter(([,event])=>event);
  return <section className="guide-body recap">
    <small className="step-caption" role="status">STEP {view+1} / 4　·　回看{sample?'样例练习':'本轮评测'}</small>
    <h2>{view===0?'本轮用了哪些设置？':'本轮运行记录'}</h2>
    <section className="studio-panel studio-stack">
      <header className="studio-head"><strong>{item?.baseline&&item?.candidate?comparison(item):sample?'两种模拟处理':'本轮配置'}</strong>
        <small>{step===1?'正在运行':step===4?'已归档':'评测完成'}</small></header>
      {view===0&&!sample&&options.data&&<ol className="recap-log">
        {['baseline','candidate'].map(key=>{
          const spec=options.data.versions.find(v=>v.id===item?.[key]);
          return <li key={key}><strong>{key==='baseline'?'基准版本':'候选版本'}</strong><small>{spec?.label||item?.[key]||'准备中'}</small></li>;
        })}
      </ol>}
      {view===0?<p>{sample?'这轮练习使用样例录音和模拟评分。':'基准与候选版本使用相同的输入录音。'}
        {item?.metrics?.paired?'共完成 '+item.metrics.paired+' 组对比。':''}本轮设置已锁定，回看不会重新运行。</p>:
        progress.length?<ol className="recap-log">{progress.map(([label,event])=><li key={label}>
          <strong>{label}</strong><small>{event.message||'已完成'}{event.total>0&&['准备素材','降噪处理','质量评分'].includes(label)?' · '+event.done+' / '+event.total:''}</small>
        </li>)}</ol>:<p>已完成{item?.metrics?.paired||''}组对比，{step===4?'本轮结果已保存。':'可以继续查看本轮结果。'}</p>}
    </section>
    <section className="guide-cta">
      <Button variant="primary" label={'回到'+(labels[step]||'完成页')} onClick={()=>go(step)}/>
      {view===0&&step>1&&<Button variant="secondary" label="查看运行记录" onClick={()=>go(1)}/>}
    </section>
  </section>;
}

export function JobMeter({job,sample=false}){
  const known=job.total>0&&job.stage!=='decision';
  const count=known?(job.done||0)+' / '+job.total+' 项':'';
  return <section className="job-meter">
    <header className="studio-head"><strong>{job.cancel_requested?'正在安全停止':stageName(job)}</strong>
      <small>{sample?'样例模拟':'本环节'}　{count}{known?' · '+(job.progress||0)+'%':''}</small></header>
    <ProgressBar label={stageName(job)} isLabelHidden value={job.progress||0} isIndeterminate={!known}/>
    {job.message&&<p>{job.message}</p>}
  </section>;
}

export function TaskStrip({job,pending,offline,sample,practice}){
  const active=job.state==='running';
  const failed=['error','cancelled'].includes(job.state);
  if(!active&&!pending&&!failed)return null;
  const text=offline?'连接中断，正在重试':active?(job.cancel_requested?'正在安全停止':stageName(job)):
    pending?'评测完成，等待试听确认':job.state==='error'?'评测失败':'评测已停止';
  return <a className="task-strip" href={practice?'#practice':failed?'#progress':'#guide'}>
    <strong role="status">{sample?'样例 · ':''}{text}</strong>
    {active&&!offline&&job.total>0&&job.stage!=='decision'&&<>
      <i><b style={{width:Math.max(0,Math.min(100,job.progress||0))+'%'}}/></i>
      <small>{sample?'':'本环节 '}{job.done||0} / {job.total} · {job.progress||0}%</small>
    </>}
    <em>{pending?'继续复核':'查看进度'}<Glyph name="next" size={14}/></em>
  </a>;
}

export function Welcome({session,enter}){
  const {workspace,action,busy,loading,failure}=session;
  const local=workspace?.profile==='local';
  const prefix=local?'/practice':'';
  const preview=useResource(workspace?prefix+'/api/next/job':null);
  const resume=preview.data?.state==='running'||preview.data?.result?.status==='ok';
  async function begin(){
    const ok=await action(async()=>{
      if(!resume)await request(prefix+'/api/loop/run',{});
    });
    if(ok)enter(local?'practice':'guide');
  }
  return <section className="welcome">
    <Coach step="STEP 1 / 4" target=".first-run .guide-cta button" title="点这里开始">不用准备录音或密钥。约 10 秒后，跟着气泡试听同一句话。</Coach>
    <header className="studio-head"><Heading level={1}>评测概览</Heading>
      <Button variant="ghost" label="跳过引导" onClick={()=>enter('home')}/></header>
    <section className="dashboard-grid first-grid">
      <section className="first-run">
        <Steps step={0}/>
        <section>
          <small className="step-caption">STEP 1 / 4　·　样例练习</small>
          <h2>先跑一轮，听听差别</h2>
          <p>听同一句话的两个版本，选出你更喜欢的一段。人声由本机合成，降噪和评分为模拟，练习单独保存。</p>
        </section>
        <section className="trial-spec">
          <Glyph name="wave" size={24}/><section><strong>V1　→　V2</strong><p>6 个场景 · 12 组模拟对比 · 约 10 秒</p></section>
        </section>
        {preview.error&&<small role="alert">样例暂不可用，请刷新重试。</small>}
        <section className="guide-cta">
          <Button variant="primary" label={resume?'继续样例练习':'开始样例评测'} icon={<Glyph name="progress"/>} onClick={begin}
            isDisabled={busy||loading||Boolean(failure)||!preview.data} isLoading={busy}/>
          {local&&<Button label="用本机素材评测" variant="ghost" onClick={()=>enter('guide')}/>}
        </section>
      </section>
      {local&&<Distribution request={request} overview/>}
    </section>
  </section>;
}

export function PracticeStrip(){
  const {job,connection}=useJob('/practice','practice');
  return job&&(job.state==='running'||job.result?.status==='ok')?
    <TaskStrip job={job} pending={job.result} offline={connection} sample practice/>:null;
}

const tools={denoise:['降噪试听','denoise'],benchmark:['四版本基准','benchmark'],evaluate:['音频评分','evaluate'],
  cohort:['生成音色','voice'],regression:['声线回归','voice']};
export function OtherTasks({job,offline}){
  return job.activities?.map(({kind,progress,done,total,id,message})=>{
    const [name,page]=tools[kind]||[];
    return page&&<a className="task-strip" key={kind} href={'#'+page+(kind==='denoise'?'?tour=1&session='+id:'')}>
      <strong>{name} · {offline?'重新连接中':message||'运行中'}</strong>
      {!offline&&Number.isFinite(progress)&&<>
        <i><b style={{width:Math.min(100,Math.max(0,progress))+'%'}}/></i>
        <small>{total>0&&kind!=='benchmark'?(done||0)+' / '+total+' · ':''}{progress}%</small>
      </>}
      <em>查看进度<Glyph name="next" size={14}/></em>
    </a>;
  });
}

export function LiveRound({job,state,sample}){
  const current=Math.max(0,stages.findIndex(([id])=>id===job.stage));
  return <section className="studio-panel latest live-round">
    <header className="studio-head"><h2>正在评测　{comparison(state)}</h2><a href="#progress">运行记录 <Glyph name="next" size={14}/></a></header>
    <JobMeter job={job} sample={sample}/>
    <ol>{stages.map(([id,label],i)=><li key={id} aria-current={i===current?'step':undefined}>
      <i>{i<current?<Glyph name="check" size={15}/>:i+1}</i>{label}
      <small>{i<current?'已完成':i===current?'进行中':'等待中'}</small>
    </li>)}</ol>
    <p>跑完后，在这里继续盲听和确认结果。切换页面不会中断任务。</p>
    <a className="review-link" href="#guide">返回分步引导 <Glyph name="next" size={14}/></a>
  </section>;
}

export function Practice(){
  const session=useSession({page:'guide'},'/practice');
  return <Guide session={session} prefix="/practice"/>;
}

function Setup({session,prefix,launch}){
  const {state,workspace,refresh,busy,action,loading,failure,job}=session;
  const local=workspace.profile==='local';
  const [revision,setRevision]=useState(0);
  const rig=useResource(local?'/api/next/readiness':null,revision);
  const options=useResource(local?'/api/loop/options':null,revision);
  const [choice,setChoice]=useState('');
  const versions=(options.data?.versions||[]).filter(v=>v.ready);
  const base=state.baseline||versions[0]?.id;
  const candidates=versions.filter(v=>v.id!==base);
  const target=choice|| (candidates.some(v=>v.id===state.candidate)?state.candidate:candidates[0]?.id);
  const benchmarking=session.job.activities?.some(t=>t.kind==='benchmark');
  const valid=!local||(rig.data?.ready&&versions.some(v=>v.id===base)&&candidates.some(v=>v.id===target));
  const problem=rig.error||options.error;
  async function start(){
    const ok=await action(async()=>{
      const data=local?await request('/api/loop/plan',{experiment_id:state.experiment_id??null,
        previous_candidate:state.candidate??null,baseline:base,candidate:target,start:true}):
        await request(prefix+'/api/loop/run',{});
      launch(data.run_id);
    });
    if(!ok)setRevision(v=>v+1);
  }
  return <>
    {valid?<Coach target=".guide-body:not(.recap) > .guide-cta button" step="STEP 1 / 4" title={local?'确认版本后启动':'开始练习'}>
      {local?'先用预选版本比较。等你听过并确认，结果才会写入历史。':'点这里运行样例。听完再看分数，先凭耳朵判断。'}
    </Coach>:local&&!rig.loading&&!options.loading&&<Coach target=".guide-body:not(.recap) > .guide-cta a" step="STEP 1 / 4" title="还没备齐素材？">先用样例跑完流程，或者直接用内置模型听降噪效果。</Coach>}
    <h2>{local?'这次要比较哪两个版本？':'试跑一轮样例'}</h2>
    {['cancelled','error'].includes(job.state)&&<Banner status="warning" title={job.state==='error'?'上次评测失败':'上次评测已停止'} description={job.message||'可以重新开始。'}/>}
    {!local?<p>用 V1 和 V2 跑 12 组模拟对比，约 10 秒后进入盲听。使用离线合成人声、模拟降噪和预设分数，不影响正式实验。</p>:
      rig.loading||options.loading?<p role="status">正在检查音色、噪声、降噪算法和评分模型…</p>:
      problem||!valid?<section className="guide-block">
        <Banner status="warning" title="还需要准备素材或版本" description={problem||(rig.data?.blockers?.length?'正式评测需要固定音色、噪声、降噪和评分模型。可以先练习盲听或单独试降噪。':'请准备两个不同的可用版本。')}/>
        {rig.data?.blockers?.length>0&&<details className="studio-legacy"><summary>查看检查详情</summary><ul>{rig.data.blockers.map((text,i)=><li key={i}>{text}</li>)}</ul></details>}
        <section className="guide-cta"><Button href="#materials" label="查看缺少的素材"/><Button variant="secondary" label="重新检查" onClick={()=>{setChoice('');setRevision(v=>v+1);refresh();}}/></section>
      </section>:<>
        <p>用相同的音色和噪声，对比当前基准与候选版本。已按实验设置选好，直接开始即可。</p>
        <section className="guide-pair">
          <section><small>{state.baseline?'当前基准':'初始基准'}</small><strong>{version(base)}</strong></section>
          <Glyph name="next"/>
          <Selector label="候选版本" value={target} options={candidates.map(v=>({label:v.label,value:v.id}))} onChange={setChoice} isDisabled={busy}/>
        </section>
        <p className="ready-note"><Glyph name="check" size={16}/> 素材已就绪　{rig.data.voice_set} · {options.data.scenes?.length} 个场景</p>
        <small>启动会保存版本选择并使用本机模型评分。确认判定后才会写入正式历史。</small>
      </>}
    {benchmarking&&<p role="status">四版本基准正在运行，完成后即可开始这轮评测。</p>}
    <section className="guide-cta">
      {valid&&<Button label={local?'启动本机评测':'开始样例评测'} variant="primary" icon={<Glyph name="progress"/>}
        isDisabled={busy||loading||Boolean(failure)||benchmarking} isLoading={busy} onClick={start}/>}
      {local?<><Button label="先用样例练习" variant="secondary" href="#practice"/>{!valid&&<Button label="直接试降噪" href="#denoise?tour=1"/>}<Button label="详细配置" variant="ghost" href="#configure"/></>:
        prefix&&<Button label="用本机素材评测" variant="ghost" href="#guide"/>}
    </section>
  </>;
}

function Listening({session,prefix,advance}){
  const {pending,busy,action,failure}=session;
  const [retry,setRetry]=useState(0);
  const {data,error}=useResource(prefix+'/api/next/pending?run='+encodeURIComponent(pending.run_id),retry);
  const [heard,setHeard]=useState(0);
  const pairs=data?.blind_pairs||[];
  const stem=pairs[0]?.stem;
  const row=data?.rows?.find(r=>r.stem===stem);
  async function vote(pick){
    let response;
    const ok=await action(async()=>{response=await request(prefix+'/api/loop/listen',{run_id:pending.run_id,stem,pick});});
    if(ok){
      if(response?.sides)try{sessionStorage.setItem('sample.sides.'+pending.run_id,response.sides.A);}catch{}
      advance(pick);
    }
  }
  return <>
    <h2>哪一段听起来更舒服？</h2>
    {error?<><p role="alert">{error}</p><Button label="重试" onClick={()=>setRetry(v=>v+1)}/></>:!data?<p role="status">正在读取配对音频…</p>:stem?<section className="guide-block">
      <ListenTip context={session.workspace.profile==='sample'?'同一句合成人声，两种模拟处理':[row?.noise_label,row?.voice_name].filter(Boolean).join(' · ')} heard={heard} scope=".guide-block" step="STEP 3 / 4" labels={['音频 A','音频 B']} after={
        <Coach target=".guide-block .guide-cta" step="STEP 3 / 4" title="选出你偏好的声音">差不多就选「听感持平」。这票只记录听感，不会改写评分。</Coach>}/>
      <p>{session.workspace.profile==='sample'?'同一句合成人声，两种模拟处理。留意停顿时的底噪和句尾的清晰度。':<>{row?.noise_label} · {row?.voice_name}　先听 A，再切到 B。留意背景噪声、音色和清晰度。</>}</p>
      <Compare base={prefix+'/api/loop/blind/audio/'+[pending.run_id,stem].map(encodeURIComponent).join('/')} blind onHeard={i=>setHeard(v=>v|(1<<i))}/>
      <small role="status">{['分别播放 A 和 B 后，就能记录听感。','再听一下 B。','再听一下 A。','选一项记录听感，然后查看判定。'][heard]}</small>
      <section className="guide-cta">
        {[['A','A 更好'],['tie','听感持平'],['B','B 更好']].map(([pick,label])=>
          <Button key={pick} label={label} variant="secondary" isDisabled={heard!==3||busy||Boolean(failure)} onClick={()=>vote(pick)}/>)}
      </section>
    </section>:<p>本轮没有配对音频，可以直接核对评分。</p>}
    <section className="guide-cta">
      {data&&<Button label={stem?'跳过试听，查看判定':'查看判定'} variant="ghost" isDisabled={busy} onClick={()=>advance('skip')}/>}
      {!prefix&&<Button label="查看全部样本" variant="ghost" href="#results"/>}
    </section>
  </>;
}

function Decision({session,prefix,review,complete,back}){
  const {pending:item,busy,action,workspace,failure}=session;
  const [confirm,setConfirm]=useState(false);
  const sample=workspace.profile==='sample';
  let first;
  if(sample&&review!=='skip')try{first=sessionStorage.getItem('sample.sides.'+item.run_id);}catch{}
  const decision=item.decision;
  const label=verdicts[decision.action];
  const allowed=Boolean(label)&&(sample||item.evidence_tier==='synthetic_tts');
  const promote=['accept','accept_conditional'].includes(decision.action);
  const effect=sample?'本次只保存到样例记录，正式实验不变。':promote?
    '确认后，'+version(item.candidate)+' 将成为新的基准，本轮会写入实验历史。':
    '确认后会保留基准 '+version(item.baseline)+'，并将本轮写入实验历史。';
  const gate=item.judge?.gate_checks?.find(g=>g.pass===false);
  async function apply(){
    const ok=await action(()=>request(prefix+'/api/loop/apply',{experiment_id:item.experiment_id,run_id:item.run_id,decision}));
    setConfirm(false);
    if(ok)complete(item);
  }
  return <>
    {allowed&&!confirm&&<Coach target=".guide-body:not(.recap) > .guide-cta button" step="STEP 4 / 4" title={sample?'保存这次练习':promote?'核对晋级条件':'注意回退的样本'}>
      {sample?'平均分更高，也可能有些场景变差。保存后可以马上试一次真正的降噪。':effect+' 归档后可以逐条复听。'}
    </Coach>}
    <h2>{sample?'样例建议':'系统建议'} · {label||'请查看完整判定'}</h2>
    {first&&<section className="trial-reveal">
      <strong>刚才你选了{review==='tie'?'听感持平':'音频 '+review}</strong>
      <p>{first==='baseline'?'A':'B'} 保留的环境声更多，{first==='candidate'?'A':'B'} 的底噪更轻。一个场景里的偏好，和整轮评测的结论可以不同。</p>
    </section>}
    <p>{decision.reason||'请检查本轮分数与判定条件。'}</p>
    <section className="review-strip">
      <dl><dt>比较版本</dt><dd>{comparison(item)}</dd></dl>
      <dl><dt>常规平均分差</dt><dd>{signed(item.judge?.regular_delta)}</dd></dl>
      <dl><dt>回退 / 有效</dt><dd>{item.metrics.regressed} / {item.metrics.paired}</dd></dl>
    </section>
    {gate&&!sample&&<p>{gate.label}为 {String(gate.actual)}，未达到 {String(gate.threshold)} 的要求。</p>}
    <small>{review==='skip'?'已跳过试听。':first?'':'已记录听感「'+({A:'A 更好',B:'B 更好',tie:'听感持平'})[review]+'」。'}{effect}</small>
    <section className="guide-cta">
      <Button label={sample?'保存样例结果':'确认判定并归档'} variant="primary" isDisabled={!allowed||busy||Boolean(failure)} onClick={()=>setConfirm(true)}/>
      {!prefix&&<Button label="查看完整结果" variant="secondary" href="#results"/>}
      <Button label="返回试听" variant="ghost" isDisabled={busy} onClick={back}/>
    </section>
    <Dialog isOpen={confirm} onOpenChange={v=>{if(!busy)setConfirm(v);}} aria-labelledby="guide-confirm">
      <section className="desk-card">
        <Heading id="guide-confirm" level={2}>{sample?'保存这轮练习？':'确认'+label+'？'}</Heading>
        <p>{effect}</p>
        <section className="guide-cta"><Button variant="secondary" label="返回" isDisabled={busy} onClick={()=>setConfirm(false)}/>
          <Button variant="primary" label={sample?'确认保存':'确认归档'} isDisabled={Boolean(failure)} isLoading={busy} onClick={apply}/></section>
      </section>
    </Dialog>
  </>;
}

export function Guide({session,prefix=''}){
  const {pending,running,workspace,state,job,busy,action,loading,failure,refresh,error,setError}=session;
  const [launch,setLaunch]=useState('');
  const [finished,setFinished]=useState(null);
  const [choice,setChoice]=useState(null);
  const run=pending?.run_id;
  const reviewKey=prefix?'practice.voice.'+run:run;
  const review=run&&(choice?.run===run?choice.pick:readReview(reviewKey));
  function choose(pick){
    setChoice({run,pick});
    try{sessionStorage.setItem('guide.review.'+reviewKey,pick);}catch{}
  }
  useEffect(()=>{if(job.run_id===launch||job.state==='error')setLaunch('');},[job.run_id,job.state,launch]);
  const sample=Boolean(prefix)||workspace?.profile==='sample';
  const step=finished?4:pending?(review?3:2):running||launch?1:0;
  const [recap,showRecap]=useState(null);
  const view=recap!==null&&recap<step?recap:step;
  useEffect(()=>{showRecap(null);},[run,step]);
  function go(index){
    document.querySelectorAll('.guide audio').forEach(el=>el.pause());
    if(index===2&&step===3)choose('');
    showRecap(index<2&&index<step?index:null);
  }
  const focus=finished?.metrics?.focus;
  const promote=['accept','accept_conditional'].includes(finished?.decision?.action);
  const report=finished?'#results/'+historyKey(finished)+'?tour=1'+(focus?.stem?'&stem='+encodeURIComponent(focus.stem):''):'';
  return <section className="guide">
    <header className="studio-head">
      <Heading level={1}>{sample?'样例练习':'引导评测'}</Heading>
      <section className="desk-actions"><TipsSwitch/><Button label="返回工作台" variant="ghost" href="#home" isDisabled={busy}/></section>
    </header>
    <Steps {...{step,view,go,busy}}/>
    {prefix&&failure&&<section className="guide-cta"><p role="alert">{failure}</p><Button label="重新连接" onClick={refresh}/></section>}
    {prefix&&error&&<Banner status="error" title="操作未完成" description={error} isDismissable onDismiss={()=>setError('')}/>}
    {view!==step&&<Recap {...{view,step,go,sample,job}} item={finished||pending||state}/>}
    <section className="guide-body" hidden={view!==step}>
      <small className="step-caption" role="status">{finished?'4 / 4　全部完成':'STEP '+(step+1)+' / 4　·　'+labels[step]}{sample?'　·　模拟数据':''}</small>
      {finished?<><h2>{sample?'你已经跑完一轮练习':'本轮已归档'}</h2>
        <p>{comparison(finished)} · {finished.metrics.paired} 组对比。{sample?'刚才练习的是判断流程。接下来，用一段带噪人声听听真实模型能去掉什么。':
          (promote?'新基准是 '+version(finished.candidate):'继续保留 '+version(finished.baseline))+'。'+(focus?'先复听回退最大的一条，再决定下一轮改什么。':'复听代表样本，确认人声有没有变薄或断字。')}</p>
        <Coach step="下一步" target=".guide-body:not(.recap) > .guide-cta a" title={prefix?'亲耳验证降噪效果':'复听本轮结果'}>
          {prefix?'已准备好人声和模型，无需 API Key。也可以换成你的录音。':focus?'已帮你定位到回退样本。对比同一位置的人声。':'听过两个版本，再选择要测试的新版本。'}
        </Coach>
        <section className="guide-cta">
          {prefix?<><Button variant="primary" label="用真实模型试降噪" href="#denoise?tour=1"/><Button variant="secondary" label="用本机素材评测" href="#guide"/></>:<Button variant="primary" label="查看本轮结果" href={report}/>}
          <Button label="回到工作台" variant="secondary" href="#home"/>
        </section></>:loading||!workspace||!state?<p role="status">正在读取当前任务…</p>:
      step===0?<Setup session={session} prefix={prefix} launch={setLaunch}/>:step===1?<><Coach target=".guide-body .job-meter" step="STEP 2 / 4" title="这里看实时进度">当前环节完成后会自动继续。可以离开此页，点顶部进度条回来。</Coach><h2>{job.cancel_requested?'正在停止评测':'正在比较两个版本'}</h2>
        {running?<JobMeter job={job} sample={sample}/>:<p role="status">正在连接评测任务…</p>}
        <small>完成后会自动进入盲听。{prefix?'可以从「样例练习」继续。':'切换到其他页面也能查看任务进度。'}</small>
        <section className="guide-cta">
          {!prefix&&<Button label="查看运行记录" href="#progress" variant="secondary"/>}
          <Button label="请求停止" variant="ghost" isDisabled={busy||!running||job.cancel_requested} onClick={()=>action(()=>request(prefix+'/api/loop/cancel',{}))}/>
        </section></>:step===2?<Listening key={run} session={session} prefix={prefix} advance={choose}/>:
      <Decision key={run} session={session} prefix={prefix} review={review} complete={setFinished} back={()=>choose('')}/>}
    </section>
  </section>;
}
