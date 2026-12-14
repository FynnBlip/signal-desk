import React,{useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Glyph} from './visuals.jsx';
import {Distribution} from './voice.jsx';
import {historyKey,request} from './session.js';

export const version=v=>v?(/^v[1-4]$/i.test(v)?v.toUpperCase():v.replace(/-[0-9a-f]{12}$/,'')):'—';
export const signed=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(3):'—';
export const comparison=r=>version(r.baseline)+' → '+version(r.candidate);
const actionLabels={accept:'晋级',accept_conditional:'条件晋级',iterate:'回滚',no_solution:'保留基准'};
export const outcome=r=>r.judge?.verdict||actionLabels[r.decision?.action]||'已归档';
const roundLink=r=>'#results/'+historyKey(r);
const tone=v=>!Number.isFinite(v)||v===0?'flat':v>0?'gain':'loss';

export function SceneChart({scenes=[],onSelect,active}){
  const extent=Math.max(.001,...scenes.map(scene=>Math.abs(scene.mean||0)));
  return <section className="scene-chart" aria-label="各场景平均分差">
    {scenes.map(s=><button key={s.id} type="button" onClick={()=>onSelect(s.id)}
      data-tone={tone(s.mean)} aria-pressed={active===s.id} aria-label={s.label+'，平均分差 '+signed(s.mean)+'，查看样本'}>
      <strong>{s.label}</strong>
      <i><b style={{width:Math.abs(s.mean||0)/extent*49+'%'}}/></i>
      <em>{signed(s.mean)}</em>
    </button>)}
  </section>;
}

function Latest({item,pending}){
  const metrics=item.metrics||{}, focus=metrics.focus;
  const failed=item.judge?.gate_checks?.find(g=>g.pass===false);
  const open=filter=>{location.hash=(pending?'#results/':roundLink(item))+'?'+new URLSearchParams(filter);};
  return <section className="studio-panel latest">
    <header className="studio-head">
      <h2>{pending?'待复核':'第 '+item.round+' 轮'}　{comparison(item)}</h2>
      <a href={pending?'#results':roundLink(item)}>查看结果 <Glyph name="next" size={14}/></a>
    </header>
    <section className="review-strip">
      <dl><dt>常规 ΔPQ</dt><dd data-tone={tone(item.judge?.regular_delta)}>{signed(item.judge?.regular_delta)}</dd></dl>
      <dl><dt>回退 / 有效</dt><dd>{metrics.regressed??'—'} <small>/ {metrics.paired??'—'}</small></dd></dl>
      <dl><dt>{pending?'建议':'判定'}</dt><dd>{pending?actionLabels[item.decision?.action]||'待复核':outcome(item).split('（')[0]}</dd></dl>
    </section>
    <header className="studio-head"><strong>场景平均分差</strong><small>候选 − 基准</small></header>
    <SceneChart scenes={item.scenes} onSelect={scene=>open({scene})}/>
    {failed&&<p className="failed-gate">{failed.label} {failed.actual}，要求 {failed.threshold}</p>}
    {focus?.stem&&<button type="button" className="jump-sample" onClick={()=>open({stem:focus.stem})}>
      <Glyph name="wave" size={22}/>
      <section><small>{focus.regular?'常规场景最大回退':'最大回退'}</small>
        <strong>{focus.noise_label||focus.scene_id} · {focus.voice_name||focus.voice_id||focus.stem}</strong></section>
      <b data-tone="loss">{signed(focus.delta)}</b><Glyph name="next" size={15}/>
    </button>}
  </section>;
}

export function RoundList({items,compact=false}){
  const [filter,setFilter]=useState(''),[query,setQuery]=useState('');
  const matches=items.filter(r=>(!filter||r.decision?.action===filter)&&
    [comparison(r),r.experiment_id,r.time,outcome(r),'第 '+r.round+' 轮'].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="studio-panel ledger">
    <header className="studio-head">
      {compact?<><Heading level={2}>最近归档</Heading><a href="#history">全部历史 <Glyph name="next" size={15}/></a></>:
      <><Heading level={2}>评测记录 · {matches.length}</Heading><section className="desk-actions">
        <TextInput label="搜索历史" isLabelHidden placeholder="版本、日期或实验编号" value={query} onChange={setQuery}/>
        <Selector label="判定筛选" isLabelHidden value={filter} onChange={setFilter} options={[{value:'',label:'全部判定'},...Object.entries(actionLabels).map(([value,label])=>({value,label}))]}/>
      </section></>}
    </header>
    <section className="ledger-head"><small>轮次与版本</small><small>评测时间</small><small>样本</small><small>常规 ΔPQ</small><small>判定</small></section>
    {matches.map(r=><section key={historyKey(r)} className="history-row">
      <strong>第 {r.round} 轮　{comparison(r)}</strong>
      <time>{r.time?.replace('T',' ').slice(0,16)||'—'}</time>
      <small>{r.metrics?.count??'—'} 组</small>
      <b data-tone={tone(r.judge?.regular_delta)}>{signed(r.judge?.regular_delta)}</b>
      <small>{outcome(r)}</small>
      <a href={roundLink(r)}>打开结果 <Glyph name="next" size={14}/></a>
    </section>)}
    {!matches.length&&<p>{items.length?'没有符合筛选条件的记录。':'确认后的评测结果会显示在这里。'}</p>}
  </section>;
}

export function Home({live,workspace,state,pending,running,rounds,job}){
  const latest=pending||rounds[0];
  const local=workspace?.profile==='local';
  return <>
    <header className="studio-head dashboard-title">
      <section><Heading level={1}>评测概览</Heading>
        <p>{state?(running?'评测运行中':job.activities?.length?'后台任务运行中':pending?'等待复核':job.state==='error'?'上轮失败':job.state==='cancelled'?'已停止':'当前空闲')+'　·　基准 '+(state.baseline?version(state.baseline):'待选')+'　·　已归档 '+(state.round_count||0)+' 轮':'正在读取评测记录…'}</p>
      </section>
      <section className="desk-actions">
        {!running&&!pending&&<Button label="带我跑一轮" variant="secondary" icon={<Glyph name="guide"/>} href="#guide"/>}
        <Button label={running?'继续引导':pending?'复核本轮结果':'配置新评测'} variant="primary" icon={<Glyph name={running?'progress':pending?'results':'plus'}/>} href={running||pending?'#guide':'#configure'}/>
      </section>
    </header>

    <section className="dashboard-grid">
      {local?<Distribution request={request} overview/>:<section className="studio-panel desk-card">
        <Heading level={2}>{workspace?'体验样例评测':'正在连接工作区…'}</Heading>
        {workspace&&<><p>这里使用本机生成的合成人声和示例分数。真实音色与评测记录保存在本机工作区。</p>
        <Button href="http://127.0.0.1:8093/#voice" label="打开本机声线资源"/></>}
      </section>}
      {live||(latest?<Latest item={latest} pending={Boolean(pending)}/>:<section className="studio-panel desk-card">
        <Heading level={2}>{state?'开始第一轮评测':'正在读取评测状态…'}</Heading>
        {state&&<><p>准备参考音色、噪声和模型，再选择基准与候选版本进行对比。</p>
        <Button href="#materials" label="检查评测素材"/></>}
      </section>)}
    </section>
    {state&&rounds.length>0&&<RoundList items={rounds.slice(0,3)} compact/>}
  </>;
}
