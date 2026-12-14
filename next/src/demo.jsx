import {Coach,TipsSwitch} from './coach.jsx';
import React, {useEffect,useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl,SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Table,TableBody,TableCell,TableHeader,TableHeaderCell,TableRow} from '@astryxdesign/core/Table';
import lessons from '../../app/demo.js';

const storageKey='signal-next.lesson';
const decisions={promote:'晋级候选',keep:'保留基准',reject:'放弃本轮'};
export function Demo(){
  const [state,setState]=useState(()=>{
    try{return lessons.restore(sessionStorage.getItem(storageKey));}
    catch{return lessons.initial();}
  });
  const [confirm,setConfirm]=useState('');
  const selected=lessons.cases[state.candidate];
  const review=state.phase==='review';
  useEffect(()=>{try{sessionStorage.setItem(storageKey,JSON.stringify(state));}catch{}},[state]);
  function download(){
    const url=URL.createObjectURL(new Blob([lessons.report(state)],{type:'text/markdown;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;a.download='signal-desk-demo.md';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <>
    <header className="page-title"><Heading level={1}>操作演练</Heading><p>用预设分数练习查看回退、核对晋级条件并作出决定。</p></header>
    <section className="guide-cta demo-tour">
      <Button label="跟着气泡练习盲听" href="#practice" variant="primary"/><TipsSwitch/>
      {!selected&&!confirm&&<Coach target=".demo-tour a" step="开始" title="第一次来？">从听一段人声开始，我会带你做完评测，再试真实降噪。下面也可以单独练习判定。</Coach>}
    </section>
    <Card className="desk-card">
      <Heading level={2}>选择示例</Heading>
      <SegmentedControl label="演练案例" value={state.candidate} isDisabled={review} onChange={id=>setState(current=>lessons.choose(current,id))}>
        {Object.entries(lessons.cases).map(([id,item])=><SegmentedControlItem key={id} value={id} label={item.description}/>)}
      </SegmentedControl>
      <Button label="开始演练" isDisabled={!selected||review} onClick={()=>setState(current=>lessons.start(current))}/>
    </Card>
    {selected&&state.phase!=='idle'&&<Card className="desk-card">
      <Heading level={2}>场景结果</Heading>
      <section className="table-scroll"><Table aria-label="预设演练样本">
        <TableHeader><TableRow isHeaderRow><TableHeaderCell>场景</TableHeaderCell><TableHeaderCell>基准</TableHeaderCell>
          <TableHeaderCell>候选</TableHeaderCell><TableHeaderCell>分差</TableHeaderCell></TableRow></TableHeader>
        <TableBody>{lessons.rows(state.candidate).map(r=><TableRow key={r.name}>
          <TableCell>{r.name}</TableCell><TableCell>{r.baseline.toFixed(2)}</TableCell><TableCell>{r.candidate.toFixed(2)}</TableCell>
          <TableCell>{r.delta.toFixed(2)}</TableCell>
        </TableRow>)}</TableBody>
      </Table></section>
      <Banner status={selected.action==='promote'?'success':'warning'} title={selected.action==='promote'?'示例检查通过':'示例出现回退'}
        description={selected.reason}/>
      {review?<section className="desk-actions">
        <Button label={decisions[selected.action]} onClick={()=>setConfirm(selected.action)}/>
        <Button label={decisions.reject} variant="secondary" onClick={()=>setConfirm('reject')}/>
      </section>:<p>本轮决定 · {decisions[state.outcome]}</p>}
    </Card>}
    <Card className="desk-card">
      <Heading level={2}>演练记录</Heading>
      {state.history.length?<ol>{state.history.map((row,i)=><li key={i}>{lessons.cases[row.candidate].description} · {decisions[row.action]}</li>)}</ol>:<p>完成一次演练后会在这里显示决定。</p>}
      <Button variant="secondary" label="下载演练记录" isDisabled={!state.history.length} onClick={download}/>
    </Card>
    <Dialog isOpen={Boolean(confirm)} onOpenChange={open=>{if(!open)setConfirm('');}} aria-labelledby="demo-decision">
      <Card className="desk-card">
        <Heading level={2} id="demo-decision">{decisions[confirm]}？</Heading><p>{selected?.description}</p>
        <section className="desk-actions">
          <Button variant="secondary" label="取消" onClick={()=>setConfirm('')}/>
          <Button label="确认决定" onClick={()=>{setState(current=>lessons.decide(current,confirm));setConfirm('');}}/>
        </section>
      </Card>
    </Dialog>
  </>;
}
