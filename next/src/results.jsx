import {Coach,ListenTip,TipsSwitch} from './coach.jsx';
import React, {useEffect,useRef,useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow} from '@astryxdesign/core/Table';

import {Compare} from './compare.jsx';
import {outcome,comparison} from './overview.jsx';
import {Glyph} from './visuals.jsx';

const difference=row=>Number.isFinite(row.baseline_pq)&&Number.isFinite(row.candidate_pq)?row.candidate_pq-row.baseline_pq:null;
const format=(v,signed=false)=>Number.isFinite(v)?(signed&&v>0?'+':'')+v.toFixed(3):'—';
const verdict={accept:'建议晋级',accept_conditional:'建议条件晋级',iterate:'建议继续迭代',no_solution:'建议保留基准'};
const encode = parts => parts.map(encodeURIComponent).join('/');
const sceneKey = row => row.scene_id || row.noise_label || 'unknown';

function buildScenes(rows){
  const scenes=new Map();
  for(const row of rows){
    const id=sceneKey(row);
    if(!scenes.has(id))scenes.set(id,{label:row.noise_label||row.scene_id||'未标注场景',rows:[]});
    scenes.get(id).rows.push(row);
  }
  return scenes;
}

function recommendSamples(scenes,pairs){
  const playable=new Set(pairs.map(pair=>pair.stem)), selected=new Set();
  for(const scene of scenes.values()){
    const rows=scene.rows.filter(row=>playable.has(row.stem));
    if(!rows.length)continue;
    const scored=rows.filter(row=>difference(row)!==null).sort((a,b)=>difference(a)-difference(b));
    const typical=scored[Math.floor((scored.length-1)/2)]||rows[0];
    selected.add(typical.stem);
    const regression=scored.find(row=>row!==typical&&difference(row)<0);
    const median=difference(typical)??0;
    const distance=row=>Math.abs((difference(row)??median)-median);
    const other=regression||rows.filter(row=>row!==typical).sort((a,b)=>distance(b)-distance(a))[0];
    if(other)selected.add(other.stem);
  }
  return selected;
}

export function Results({result,pending,sample,action,request,busy,loading,filters}){
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('all');
  const [heard,setHeard]=useState({});
  const tour=!pending&&filters.has('tour');
  const [scene,setScene]=useState(filters.get('scene')||'');
  const [selection,setSelection]=useState(filters.get('stem')||'');
  const [order,setOrder]=useState(filters.has('scene')||filters.has('stem')?'worst':'original');
  const list=useRef(null);
  useEffect(()=>{
    const box=list.current,active=box?.querySelector('.selected-sample');
    if(active&&selection){
      const a=active.getBoundingClientRect(),b=box.getBoundingClientRect();
      if(a.top<b.top+40||a.bottom>b.bottom)box.scrollTop+=a.top-b.top-b.height/3;
    }else if(box)box.scrollTop=0;
  },[selection,order,scene,filter,query]);
  const [confirm,setConfirm]=useState(null);
  const [vote,setVote]=useState(null);
  const [sheet,setSheet]=useState(()=>filters.has('stem')&&matchMedia('(max-width: 780px)').matches);
  const pane=useResizable({defaultSize:470,minSize:290,maxSize:670});
  if(!result)return <Card className="desk-card"><Heading level={1}>结果分析</Heading><p>{loading?'正在定位评测记录…':'完成一次评测后，可在此查看结果和音频。'}</p>
    <Button label="配置评测" href="#configure"/></Card>;
  const rows=result.rows||[], declines=rows.filter(r=>difference(r)<0).length;
  const scenes=buildScenes(rows), recommended=pending?recommendSamples(scenes,result.blind_pairs||[]):new Set();
  const sceneOptions=[{label:'全部场景',value:''},...Array.from(scenes,([value,{label}])=>({value,label}))];
  const visible=rows.filter(row=>{
    const delta=difference(row);
    const matchesFilter=filter==='all'||(filter==='regression'&&delta!==null&&delta<0)||
      (filter==='missing'&&delta===null)||(filter==='recommended'&&recommended.has(row.stem));
    return (!scene||sceneKey(row)===scene)&&matchesFilter&&
      [row.noise_label,row.scene_id,row.voice_name,row.voice_id,row.stem].some(v=>String(v||'').toLowerCase().includes(query.trim().toLowerCase()));
  });
  if(order!=='original')visible.sort((a,b)=>{
    const x=difference(a),y=difference(b);
    return x===null?Number(y!==null):y===null?-1:order==='worst'?x-y:y-x;
  });
  const row=visible.find(r=>r.stem===selection)||visible[0];
  const index=visible.indexOf(row);
  const showRow=stem=>{
    setSelection(stem);
    if(matchMedia('(max-width: 780px)').matches)setSheet(true);
  };
  async function apply(){
    const ok=await action(()=>request('/api/loop/apply',{experiment_id:result.experiment_id,run_id:result.run_id,
      decision:confirm==='reject'?{action:'reject'}:result.decision}));
    if(ok)location.hash=confirm==='reject'?'home':'history';
    setConfirm(null);
  }
  const canArchive=sample||result.evidence_tier==='synthetic_tts';
  const canVote=pending&&result.blind_pairs?.some(p=>p.stem===row?.stem);
  const audioBase=pending?`/api/loop/blind/audio/${encode([result.run_id,row?.stem])}`:
    `/api/next/history-audio/${encode([result.experiment_id||'legacy',result.run_id||`round-${result.round}-${result.time||''}`,row?.stem])}`;
  const detail=row&&(<section className="studio-panel evidence-detail">
          <header className="studio-head">
            <section><Heading level={2}>{row.noise_label||row.scene_id||row.stem}</Heading>
            <p>{row.voice_name||row.voice_id||row.stem}{row.cluster_id!=null&&' · C'+row.cluster_id}
              {Number.isFinite(row.snr_db)&&' · SNR '+row.snr_db+' dB'}</p></section>
            <section className="step-sample">
              <Button label="上一条" isIconOnly variant="ghost" icon={<Glyph name="next"/>} isDisabled={index<=0} onClick={()=>showRow(visible[index-1].stem)}/>
              <small>{index+1} / {visible.length}</small>
              <Button label="下一条" isIconOnly variant="ghost" icon={<Glyph name="next"/>} isDisabled={index+1>=visible.length} onClick={()=>showRow(visible[index+1].stem)}/>
            </section>
          </header>
          <section className="sample-measure">
            <dl><dt>基准 PQ</dt><dd>{format(row.baseline_pq)}</dd></dl>
            <dl><dt>候选 PQ</dt><dd>{format(row.candidate_pq)}</dd></dl>
            <dl><dt>ΔPQ</dt><dd data-tone={difference(row)<0?'loss':difference(row)>0?'gain':'flat'}>{format(difference(row),true)}</dd></dl>
          </section>
          {pending&&!canVote ? <p>此条样本没有可用的盲听音频。</p>:<Compare key={audioBase} base={audioBase} blind={pending} onHeard={i=>setHeard(v=>({...v,[audioBase]:(v[audioBase]||0)|(1<<i)}))}/>}
          {!pending&&<section className="guide-cta after-listen">
            {sample?<Button label="用真实模型试降噪" href="http://127.0.0.1:8093/#denoise?tour=1"/>:
              <><Button label={row.replay?'用这条录音试降噪':'试另一种降噪'} href={'#denoise?tour=1'+(row.replay?'&file='+encodeURIComponent(row.replay):'')}/><Button variant="secondary" label="配置下一轮" href="#configure"/></>}
            {tour&&<TipsSwitch/>}
          </section>}
          {tour&&<ListenTip scope=".evidence-detail" step="复听" labels={['基准版本','候选版本']} heard={heard[audioBase]||0} after={<Coach target=".evidence-detail .after-listen a" step="下一步" title="再试一个模型">{row.replay?'这条录音的降噪前原音已备好。换模型或调低强度，听听断字和杂音有没有改善。':'打开降噪处理，先拿示例人声试一试，也可以换成自己的录音。'}</Coach>}/>}
          {sample&&<p className="muted">样例音频为本地生成的合成人声，评分与判定也是样例。</p>}
          {canVote&&<section className="desk-actions">{[['A','A 更好'],['B','B 更好'],['tie','听感持平']].map(([pick,label])=>
            <Button key={pick} label={label} variant="secondary" isDisabled={busy} onClick={async()=>{
              if(await action(()=>request('/api/loop/listen',{run_id:result.run_id,stem:row.stem,pick})))setVote(row.stem);
            }}/>)}</section>}
          {row.stem===vote&&<p role="status">已记录这条样本的听感</p>}
        </section>);
  return <>
    <header className="page-title studio-head">
      <section><Heading level={1}>结果分析</Heading><p>{comparison(result)} · {pending?'待人工复核':'第 '+result.round+' 轮 · 已归档'}</p></section>
      <section className="desk-actions">
        <Button variant="secondary" label="实验历史" href="#history"/>
        {pending&&<Button variant="primary" label="查看判定依据" onClick={()=>document.getElementById('review-gates')?.scrollIntoView({block:'start'})}/>}
      </section>
    </header>
    <section className="studio-panel result-summary">
      <dl><dt>常规场景 ΔPQ</dt><dd>{format(result.judge?.regular_delta,true)}</dd></dl>
      <dl><dt>回退 / 有效配对</dt><dd>{declines} / {rows.filter(r=>difference(r)!==null).length}</dd></dl>
      <dl><dt>未配对</dt><dd>{rows.filter(r=>difference(r)===null).length}</dd></dl>
      <dl><dt>{pending?'判定建议':'已确认判定'}</dt><dd>{pending?verdict[result.decision?.action]||'待查看':outcome(result)}</dd></dl>
    </section>
    <section className="inspect-layout" style={{'--inspector-width': pane.size/16+'rem'}}>
      <Card className="desk-card result-list">
        <header className="studio-head"><Heading level={2}>评测样本</Heading>
          <Selector label="样本排序" isLabelHidden value={order} onChange={setOrder} options={[
            {value:'original',label:'原始顺序'},{value:'worst',label:'分差从低到高'},{value:'best',label:'分差从高到低'}
          ]}/>
        </header>
        <section className="result-search">
          <TextInput label="搜索场景、音色或样本" value={query} onChange={setQuery} placeholder="例如：地铁"/>
          <Selector label="场景" options={sceneOptions} value={scene} onChange={setScene}/>
        </section>
        <section className="sample-filters">
          <SegmentedControl label="筛选结果" value={filter} onChange={setFilter}>
            <SegmentedControlItem value="all" label="全部"/><SegmentedControlItem value="regression" label="回退"/>
            <SegmentedControlItem value="missing" label="缺测"/>
            {pending&&recommended.size>0&&<SegmentedControlItem value="recommended" label="推荐试听"/>}
          </SegmentedControl>
          <small>{visible.length} 条</small>
        </section>
        <section className="table-scroll" ref={list}>
          <Table aria-label="逐样本评分">
            <TableHeader><TableRow isHeaderRow>
              <TableHeaderCell>场景 / 音色</TableHeaderCell><TableHeaderCell>分差</TableHeaderCell><TableHeaderCell>状态</TableHeaderCell>
            </TableRow></TableHeader>
            <TableBody>{visible.map(r=>{
              const delta=difference(r);
              return <TableRow key={r.stem} className={row?.stem===r.stem?'selected-sample':''}>
                <TableCell><button type="button" className="sample-id" aria-label={r.noise_label||r.scene_id||r.stem} onClick={()=>showRow(r.stem)} aria-pressed={row?.stem===r.stem}>
                  {r.noise_label||r.scene_id||r.stem}<small>{r.voice_name||r.voice_id||r.stem}</small></button></TableCell>
                <TableCell><b data-tone={delta<0?'loss':delta>0?'gain':'flat'}>{format(delta,true)}</b></TableCell>
                <TableCell><small className="sample-status" data-tone={delta<0?'loss':delta>0?'gain':'flat'}>{delta===null?'缺测':delta<0?'回退':delta===0?'持平':'改善'}</small></TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
          {!visible.length&&<section className="desk-actions"><p>没有符合当前条件的样本。</p>
            <Button label="清空筛选" variant="ghost" onClick={()=>{setScene('');setQuery('');setFilter('all');}}/></section>}
        </section>
      </Card>
      <ResizeHandle className="inspector-resize" label="调整证据面板宽度" resizable={pane} isReversed/>
      <section className="inspector">
        {!sheet&&detail}
        <BottomSheet label="样本音频证据" isOpen={sheet&&Boolean(row)} onOpenChange={setSheet}>
          {sheet&&detail}
        </BottomSheet>
        <Card className="desk-card" id="review-gates">
          <Heading level={2}>判定依据</Heading>
          {!sample&&<p>{result.evidence_tier==='synthetic_tts'?'固定合成音色评测':result.evidence_tier==='real_device'?'真机旁证':'历史记录未标注来源'}</p>}
          <p>{result.decision?.reason||'该轮未记录判定说明。'}</p>
          {(result.judge?.gate_checks||[]).map((g,i)=><section key={i} className="gate-row">
            <section>{g.label}<small>{String(g.actual??'—')} · 门槛 {String(g.threshold??'—')}</small></section>
            <strong data-tone={g.pass?'gain':'loss'}>{g.pass?'通过':'未通过'}</strong>
          </section>)}
          {pending&&!canArchive&&<p>这轮结果缺少可写入正式决策的合成基准证据。</p>}
          {pending&&<section className="desk-actions">
            <Button label="确认判定并归档" onClick={()=>setConfirm('apply')} isDisabled={busy||!canArchive||!result.decision?.action}/>
            <Button label="放弃本轮" variant="secondary" onClick={()=>setConfirm('reject')} isDisabled={busy}/>
          </section>}
        </Card>
      </section>
    </section>
    <SceneSummary scenes={scenes} onSelect={id=>{setScene(id);setQuery('');setFilter('all');window.scrollTo({top:0,behavior:'smooth'});}}/>
    <Dialog isOpen={Boolean(confirm)} onOpenChange={open=>{if(!open&&!busy)setConfirm(null);}} aria-labelledby="confirmation-title">
      <section className="desk-card">
        <Heading level={2} id="confirmation-title">{confirm==='reject'?'放弃本轮结果？':'确认判定并归档？'}</Heading>
        <p>{confirm==='reject'?'当前待复核结果将关闭。':result.decision?.reason || '按服务返回的建议处理本轮结果。'}</p>
        <section className="desk-actions">
          <Button label="返回" variant="secondary" onClick={()=>setConfirm(null)} isDisabled={busy}/>
          <Button label={confirm==='reject'?'确认放弃':'确认归档'} onClick={apply} isLoading={busy}/>
        </section>
      </section>
    </Dialog>
  </>;
}

function SceneSummary({scenes,onSelect}){
  return <Card className="desk-card">
    <details className="scene-summary">
      <summary>各场景评分汇总</summary>
      <section className="table-scroll"><Table aria-label="场景评分汇总">
        <TableHeader><TableRow isHeaderRow>
          {['场景','有效音频配对','基准均值','候选均值','平均分差','回退'].map(title=><TableHeaderCell key={title}>{title}</TableHeaderCell>)}
        </TableRow></TableHeader>
        <TableBody>{Array.from(scenes,([id,{label,rows}])=>{
          const paired=rows.filter(row=>difference(row)!==null);
          const avg=key=>paired.length?paired.reduce((sum,row)=>sum+row[key],0)/paired.length:null;
          const baseline=avg('baseline_pq'), candidate=avg('candidate_pq');
          return <TableRow key={id}>
            <TableCell><Button label={label} variant="secondary" onClick={()=>onSelect(id)}/></TableCell>
            <TableCell>{paired.length} / {rows.length}</TableCell>
            <TableCell>{format(baseline)}</TableCell><TableCell>{format(candidate)}</TableCell>
            <TableCell>{format(paired.length?candidate-baseline:null,true)}</TableCell>
            <TableCell>{paired.filter(row=>difference(row)<0).length}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table></section>
    </details>
  </Card>;
}

