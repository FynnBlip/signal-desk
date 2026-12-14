import React, {useEffect,useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow} from '@astryxdesign/core/Table';

import {useResource} from './session.js';
import {Selector} from '@astryxdesign/core/Selector';
import {signed} from './overview.jsx';
const versions=['v1','v2','v3','v4'];
const format=value=>Number.isFinite(value)?value.toFixed(3):'—';

export function Benchmark({ready,local,request,action,busy,blocked}){
  const [job,setJob]=useState(null);
  const [problem,setProblem]=useState('');
  const board=useResource(local?'/api/next/benchmark':null,job?.result?.completed_at);
  const summary=board.data?.version_summary,hasAudio=board.data?.benchmark_run;
  useEffect(()=>{
    if(!local)return;
    let active=true,timer;
    async function poll(){
      try{const next=await request('/api/loop/benchmark/job');if(active){setJob(next);setProblem('');}}
      catch(e){if(active)setProblem(e.message);}
      if(active)timer=setTimeout(poll,document.hidden?30000:job?.state==='running'?2000:15000);
    }
    poll();
    return ()=>{active=false;clearTimeout(timer);};
  },[local,request,job?.state]);
  const [scene,setScene]=useState('');
  const running=job?.state==='running';
  const percent=job?.progress||0;
  const stage=percent<25?'准备共用素材':percent<65?'生成四版本降噪音频':'AudioBox 评分';
  return <>
    <header className="studio-head"><section><Heading level={1}>四版本基准</Heading>
      <p>用相同输入比较 V1–V4。加权排名用于选候选版本，晋级还需通过单轮判定并由人工确认。</p></section>
      {local&&<Button label="运行四版本基准" variant="primary" isDisabled={!ready||running||busy||blocked} isLoading={busy}
        onClick={()=>action(async()=>{await request('/api/loop/benchmark/run',{});setJob(await request('/api/loop/benchmark/job'));})}/>}
    </header>
    {(!local||problem||board.error||blocked||board.loading||running||job?.message||ready===false)&&<Card className="desk-card">
      {(problem||board.error)&&<Banner status="error" title="基准状态读取失败" description={problem||board.error}/>}
      {blocked&&<p>请先完成当前评测并处理待复核结果。</p>}
      {board.loading&&<p>正在校验固定基准与音频证据…</p>}
      {!local?<p>四版本基准使用本机工作区的固定素材和模型。</p>:<>
        {running&&<>
          <ProgressBar label={stage} value={percent} hasValueLabel/>
          {job.total>0&&<p>{job.done??0} / {job.total} 条</p>}
        </>}
        {job?.message&&<p role="status">{job.message}</p>}
        {!ready&&<Button label="查看素材准备" variant="secondary" href="#materials"/>}
      </>}
    </Card>}
    {summary&&<section className="board-grid">
    <Card className="desk-card">
      <Heading level={2}>场景评分</Heading>
      {summary.status==='historical'?<><Banner status="warning" title="历史榜单" description={summary.message}/>
        <Button label="下载历史排名" variant="secondary" href="/api/loop/benchmark/history/latest"/></>:
        <p>{summary.shared_samples||0} 个共同样本 {summary.status!=='ready'&&'· 覆盖不足，暂不推荐版本'}</p>}
      <Heatmap summary={summary} selected={scene} onSelect={label=>setScene(scene===label?'':label)}/>
    </Card>
    {summary.weighted_versions?.length>0&&<WeightedSummary summary={summary}/>}
    </section>}
    {summary?.raw_evidence?.length>0&&<SampleEvidence key={scene} scene={scene} clear={()=>setScene('')} rows={summary.raw_evidence} hasAudio={hasAudio}/>}
  </>;
}

function Heatmap({summary,selected,onSelect}){
  const [reference,setReference]=useState('');
  const rows=summary.scenes||[];
  return <>
    <Selector label="分数显示" isLabelHidden value={reference} onChange={setReference} options={[
      {value:'',label:'原始 PQ'},...versions.map(v=>({value:v,label:'相对 '+v.toUpperCase()+' 的分差'}))
    ]}/>
    <section className="table-scroll heatmap"><Table aria-label="四版本场景评分">
      <TableHeader><TableRow isHeaderRow><TableHeaderCell>场景</TableHeaderCell>
        {versions.map(v=><TableHeaderCell key={v}>{v.toUpperCase()}</TableHeaderCell>)}
      </TableRow></TableHeader>
      <TableBody>{rows.map(s=>{
        const finite=versions.map(v=>s.scores?.[v]).filter(Number.isFinite);
        const high=Math.max(...finite),low=Math.min(...finite);
        return <TableRow key={s.noise_label} className={selected===s.noise_label?'selected-sample':''}>
          <TableCell><button type="button" disabled={!summary.raw_evidence?.length} aria-pressed={selected===s.noise_label}
            onClick={()=>onSelect(s.noise_label)}>{s.noise_label}</button></TableCell>
          {versions.map(v=>{
            const value=s.scores?.[v],base=s.scores?.[reference];
            const diff=Number.isFinite(value)&&Number.isFinite(base)?value-base:null;
            const intensity=high>low&&Number.isFinite(value)?(value-low)/(high-low):0;
            return <TableCell key={v}><b style={{'--intensity':Math.round(intensity*22)+'%'}}
              data-tone={reference?(diff>0?'gain':diff<0?'loss':'flat'):'raw'}>
              {reference?signed(diff):format(value)}</b></TableCell>;
          })}
        </TableRow>;
      })}</TableBody>
    </Table></section>
    <small className="muted">{reference?'正值表示高于所选版本，负值表示低于。':'同一场景内，蓝色越深表示 PQ 越高。'}{summary.raw_evidence?.length>0&&'点击场景筛选下方样本。'}</small>
  </>;
}

function WeightedSummary({summary}){
  return <Card className="desk-card">
    <Heading level={2}>加权比较</Heading>
    {summary.recommendation?.version&&summary.status==='ready'&&<section className="winner">
      <small>加权推荐</small><strong>{summary.recommendation.version.toUpperCase()}</strong>
    </section>}
    {summary.recommendation?.reason&&<p>{summary.recommendation.reason}</p>}
    <section className="table-scroll"><Table aria-label="版本加权评分">
      <TableHeader><TableRow isHeaderRow>
        <TableHeaderCell>版本</TableHeaderCell><TableHeaderCell>加权 PQ</TableHeaderCell><TableHeaderCell>相对 {summary.reference_version?.toUpperCase()}</TableHeaderCell>
      </TableRow></TableHeader>
      <TableBody>{summary.weighted_versions.map(v=><TableRow key={v.version}>
        <TableCell>{v.version.toUpperCase()}</TableCell><TableCell>{format(v.score)}</TableCell><TableCell>{signed(v.delta)}</TableCell>
      </TableRow>)}</TableBody>
    </Table></section>
    <details><summary>场景与声线簇覆盖</summary>
      <p>已映射音色 {summary.cluster_coverage?.mapped_voices??0} / {summary.cluster_coverage?.total_voices??0}</p>
      <ul>{(summary.scene_weights||[]).map(w=><li key={w.scene_id}>{w.scene_id} · 有效权重 {format(w.effective_weight)}</li>)}</ul>
      <ul>{(summary.clusters||[]).map(c=><li key={c.cluster}>{c.cluster} · {c.voice_count} 个音色 · {c.sample_count} 个样本</li>)}</ul>
    </details>
  </Card>;
}

function SampleEvidence({rows,hasAudio,scene,clear}){
  const [query,setQuery]=useState(''), [selection,setSelection]=useState('');
  const filtered=rows.filter(r=>(!scene||r.noise_label===scene)&&[r.noise_label,r.voice_name,r.stem].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const sample=filtered.find(r=>r.stem===selection)||filtered[0];
  return <section className="home-grid benchmark-evidence">
    <Card className="desk-card">
      <header className="studio-head"><Heading level={2}>逐样本证据</Heading>
        {scene&&<Button label={scene+' · 清除筛选'} size="sm" onClick={clear}/>}</header>
      <TextInput label="搜索场景或音色" value={query} onChange={setQuery}/>
      <section className="table-scroll"><Table aria-label="四版本证据样本">
        <TableHeader><TableRow isHeaderRow><TableHeaderCell>场景 / 音色</TableHeaderCell>
          {versions.map(v=><TableHeaderCell key={v}>{v.toUpperCase()}</TableHeaderCell>)}
        </TableRow></TableHeader>
        <TableBody>{filtered.map(r=><TableRow key={r.stem} className={sample?.stem===r.stem?'selected-sample':''}>
          <TableCell><Button variant="secondary" label={r.noise_label||r.scene_id||'选择样本'} onClick={()=>setSelection(r.stem)} aria-pressed={sample?.stem===r.stem}/>
            <small className="voice-label">{r.voice_name||r.clean_file||r.stem}</small></TableCell>
          {versions.map(v=><TableCell key={v}>{format(r.scores?.[v])}</TableCell>)}
        </TableRow>)}</TableBody>
      </Table></section>
      {!filtered.length&&<p>没有符合关键词的样本。</p>}
    </Card>
    <Card className="desk-card">
      <Heading level={2}>同一样本试听</Heading>
      {sample&&<p>{sample.noise_label} · {sample.voice_name||sample.clean_file||sample.stem}</p>}
      {sample&&hasAudio?Object.entries({clean:'干净语音',degraded:'退化输入',v1:'V1',v2:'V2',v3:'V3',v4:'V4'}).map(([kind,label])=>
        <BenchmarkAudio key={`${sample.stem}-${kind}`} kind={kind} label={label} stem={sample.stem}/>):
        <p>{sample?'这一组评分来自历史比较汇总。完成当前固定基准评测后，可以在此试听六段配对证据。':'请选择样本。'}</p>}
    </Card>
  </section>;
}

function BenchmarkAudio({kind,label,stem}){
  const [unavailable,setUnavailable]=useState(false);
  return <section className="audio-clip">
    <p>{label}</p>
    {unavailable?<p>当前样本音频缺失。</p>:<audio controls preload="none" aria-label={label}
      src={`/api/loop/benchmark/audio/${kind}/${encodeURIComponent(stem)}`}
      onError={()=>setUnavailable(true)} onPlay={e=>document.querySelectorAll('audio').forEach(a=>{if(a!==e.currentTarget)a.pause();})}/>}
  </section>;
}
