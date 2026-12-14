import {Coach} from './coach.jsx';
import React,{useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Banner} from '@astryxdesign/core/Banner';
import {Glyph} from './visuals.jsx';
import {request,useResource} from './session.js';
import {version} from './overview.jsx';

const resources=[
  ['voice','参考音色','voice'],['noise','场景噪声','channel'],
  ['dut','降噪算法','denoise'],['evaluator','评分模型','evaluate'],
];

function Model({label,model}){
  return <section className="model">
    <small>{label}</small><strong>{version(model?.id)}</strong>
    <p>{model?.model||model?.label||'请选择版本'}</p>
    {Number.isFinite(model?.strength)&&<>
      <meter min={0} max={1} value={model.strength} aria-label={label+'降噪强度'}/>
      <small>降噪强度 {model.strength}</small>
    </>}
  </section>;
}

export function Configure({initialCandidate,state,local,pending,active,busy,action,refresh}){
  const [baseline,setBaseline]=useState(null),[candidate,setCandidate]=useState(initialCandidate);
  const [newExperiment,setNewExperiment]=useState(false),[saved,setSaved]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const {data,error}=useResource('/api/loop/options',attempt);
  const versions=data?.versions||[],scenes=data?.scenes||[];
  const target=candidate??state?.candidate;
  const base=state?.baseline||baseline||(initialCandidate&&versions.find(v=>v.ready&&v.id!==target)?.id);
  const options=versions.map(v=>({label:v.label||v.id,value:v.id,isDisabled:v.ready===false}));
  const available=id=>options.some(o=>o.value===id&&!o.isDisabled);
  const valid=Boolean(state)&&!active&&!busy&&base!==target&&available(base)&&available(target);
  const rig=state?.benchmark;
  async function submit(start){
    if(!valid||(start&&!rig?.ready))return;
    setSaved(false);
    const ok=await action(async()=>{
      if(local){
        await request('/api/loop/plan',{experiment_id:state.experiment_id??null,
          previous_candidate:state.candidate??null,baseline:base,candidate:target,start});
      }else{
        await request('/api/loop/config',{candidate:target});
        if(start)await request('/api/loop/run',{});
      }
    });
    if(ok&&start)location.hash='progress';
    else if(ok)setSaved(true);
  }
  return <>
    <header className="studio-head"><Heading level={1}>配置评测</Heading>
      {local&&<Button label="归档并新建实验" variant="secondary" onClick={()=>setNewExperiment(true)} isDisabled={busy||active}/>}
    </header>
    {active&&state&&<section className="desk-actions">
      <Button label={pending?'复核本轮结果':'查看当前任务'} href={pending?'#results':'#progress'}/>
    </section>}
    {initialCandidate&&rig&&!active&&valid&&!newExperiment&&<Coach target={rig.ready?'.plan button[type=submit]':'.resource-checks a:has([data-tone=loss])'} step="下一轮" title={rig.ready?'已带入候选版本':'先补齐缺少的素材'}>
      {rig.ready?'检查左侧两个版本。启动后，会用相同的声音和场景评测它们。':'点击这里准备第一项。候选版本已经保存，以后也能从下拉列表里选到。'}
    </Coach>}
    <section className="plan-layout">
      <form className="studio-panel plan" onSubmit={e=>{e.preventDefault();submit(true);}}>
        <Heading level={2}>比较版本</Heading>
        {error&&<Banner status="error" title="版本无法读取" description={error}/>}
        <section className="model-pair">
          <Model label="当前基准" model={versions.find(v=>v.id===base)}/>
          <Model label="候选版本" model={versions.find(v=>v.id===target&&target!==base)}/>
        </section>
        <Selector label="当前基准" placeholder="选择基准版本" options={options} value={base||undefined} onChange={id=>{setBaseline(id);setSaved(false);}} isDisabled={Boolean(state?.baseline)||active||busy}/>
        <Selector label="候选版本" options={options.filter(o=>o.value!==base)} value={target===base?undefined:target||undefined}
          onChange={id=>{setCandidate(id);setSaved(false);}} placeholder="选择候选版本" isDisabled={active||busy}/>
        <p>{local?'两个版本共用同一批输入。跑完后可盲听复核，确认判定后才会更新实验记录。':'样例仅使用本地合成人声和预设分数。'}</p>
        <section className="desk-actions">
          <Button label="启动评测" type="submit" variant="primary" icon={<Glyph name="progress"/>} isLoading={busy} isDisabled={!valid||!rig?.ready}/>
          <Button label="保存版本选择" type="button" variant="secondary" isDisabled={!valid} onClick={()=>submit(false)}/>
          {saved&&<small role="status">已保存版本选择</small>}
        </section>
      </form>
      <section className="studio-panel plan">
        <header className="studio-head"><Heading level={2}>评测素材</Heading>
          <Button label="重新检测" size="sm" variant="ghost" icon={<Glyph name="reset" size={15}/>} onClick={()=>{setAttempt(v=>v+1);refresh();}}/></header>
        <section className="resource-checks">
          {resources.map(([id,label,page])=>{
            const ready=rig?.readiness?.[id];
            return <a key={id} href={'#'+page}><Glyph name={page}/>{label}
              <strong data-tone={!rig?'flat':ready?'gain':'loss'}>{!rig?'检测中':ready?'已就绪':'待准备'}</strong>
              <Glyph name="next" size={14}/></a>;
          })}
        </section>
        {rig?.blockers?.length>0&&<><details className="studio-legacy"><summary>查看缺项详情</summary><ul>{rig.blockers.map((text,i)=><li key={i}>{text}</li>)}</ul></details><a href="#materials">查看素材路径</a></>}
        {local&&<>
          <strong>固定矩阵 · {scenes.length||'—'} 个场景</strong>
          <p>{[rig?.voice_set,rig?.evaluator].filter(Boolean).join(' · ')}</p>
          <section className="snr-list">{scenes.map(s=><section key={s.id}><small>{s.label}</small><b>{s.snr_db} dB</b></section>)}</section>
          {rig?.noise_note&&<small>{rig.noise_note}</small>}
        </>}
      </section>
    </section>
      <Dialog isOpen={newExperiment} onOpenChange={setNewExperiment} aria-labelledby="new-experiment-title">
        <section className="desk-card">
          <Heading level={2} id="new-experiment-title">新建实验？</Heading>
          <p>当前实验的已确认轮次将移到历史归档。新实验会重新选择基准版本。</p>
          <section className="desk-actions"><Button variant="secondary" label="返回" onClick={()=>setNewExperiment(false)}/>
            <Button label="确认新建" isLoading={busy} onClick={async()=>{
              if(await action(()=>request('/api/loop/new',{}))){setNewExperiment(false);setBaseline(null);setCandidate(null);setSaved(false);}
            }}/></section>
        </section>
      </Dialog>
  </>;
}
