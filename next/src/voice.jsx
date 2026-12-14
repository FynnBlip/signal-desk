import React, {useEffect,useRef,useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {SegmentedControl,SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Table,TableBody,TableCell,TableHeader,TableHeaderCell,TableRow} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';

import {VoicePreview} from './compare.jsx';
import {Space,color} from './space.jsx';
import {Glyph} from './visuals.jsx';

const base='/api/voice/cohorts';
const endpoint=(id,leaf)=>`${base}/${encodeURIComponent(id)}/${leaf}`;
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
const selector=rows=>rows.map(({id,name})=>({value:id,label:name||id}));

function useRefresh(request, path, revision, interval=0) {
  const [data,setData]=useState(null), [error,setError]=useState('');
  useEffect(()=>{
    if(!path)return;
    let active=true,timer;
    async function refresh(){
      try{
        const result=await request(path);
        if(active){setData(result);setError('');}
      }catch(e){if(active)setError(e.message);}
      if(active&&interval)timer=setTimeout(refresh,interval);
    }
    refresh();
    return ()=>{active=false;clearTimeout(timer);};
  },[request,path,revision,interval]);
  return {data,error};
}

export function Voice({local,loading,request,action,busy}){
  const [tab,setTab]=useState('cohorts'), [revision,setRevision]=useState(0);
  if(!local)return <>
    <header className="page-title"><Heading level={1}>声线资源</Heading></header>
    <Card className="desk-card"><p>{loading?'正在连接工作区…':'音色缓存与声线回归在本机工作区操作。'}</p>
      {!loading&&<Button label="打开本机声线资源" href="http://127.0.0.1:8093/#voice"/>}</Card>
  </>;
  const props={request,action,busy,revision,reload:()=>setRevision(n=>n+1)};
  return <>
    <header className="studio-head"><Heading level={1}>声线资源</Heading>
    <SegmentedControl label="声线资源视图" value={tab} onChange={setTab}>
      <SegmentedControlItem value="cohorts" label="音色集与分布"/>
      <SegmentedControlItem value="generate" label="生成音色集"/>
      <SegmentedControlItem value="regression" label="声线回归"/>
    </SegmentedControl></header>
    {tab==='cohorts'?<Cohorts {...props}/>:tab==='generate'?<Generate {...props}/>:<Regression {...props}/>}
  </>;
}

function Cohorts({request,action,busy,revision,reload}){
  const [selection,setSelection]=useState(''), [confirm,setConfirm]=useState(''), [clusterCount,setClusterCount]=useState('4');
  const {data,error}=useRefresh(request,base,revision);
  const rows=data?.cohorts||[];
  const chart=useRef(null);
  const directory=selection==='@directory';
  const selected=rows.find(row=>row.id===selection)||rows.find(row=>row.active)||rows.find(row=>row.clustered)||rows[0];
  function showDirectory(){
    setSelection('@directory');
    reload();
    chart.current?.scrollIntoView({block:'start'});
  }
  const full=selected?.completed_count===selected?.requested_count&&selected?.status==='ready';
  const fixed=full&&selected.requested_count===26&&selected.language_scope==='mandarin'&&selected.evidence_tier==='synthetic_tts';
  const eligible=fixed&&selected.n_clusters===4&&selected.can_activate&&!selected.active;
  async function submit(){
    const target=confirm==='activate'?'activate':'analyze';
    const payload=target==='analyze'?{k:confirm==='fit'||fixed?4:clusterCount==='auto'?null:Number(clusterCount),use_anchor:confirm==='analyze'}:{};
    if(await action(()=>request(endpoint(selected.id,target),payload))){setConfirm('');reload();}
  }
  return <>
    {error&&<Banner status="error" title="音色集读取失败" description={error}/>}
    <section className="cohort-bar">
      {data?<Selector label="音色集" options={[...selector(rows),{value:'@directory',label:'最近一次 WAV 目录分析'}]}
        value={directory||!selected?'@directory':selected.id} onChange={setSelection} isDisabled={busy}/>:<p>正在读取音色集…</p>}
      {directory||!selected?data&&<p>目录分析独立于固定基线，仅保存声学特征。</p>:
        <p>{selected.completed_count} / {selected.requested_count} 段 · {selected.active?'当前声线基线':selected.clustered?`已聚类 · ${selected.n_clusters} 簇`:'待聚类'}</p>}
    </section>
    <section ref={chart} className="chart-target">
      {data&&<Distribution key={directory||!selected?'@directory':selected.id} cohort={selected} directory={directory||!selected} request={request} revision={revision}/>}
    </section>
    {selected&&!directory&&<section className="studio-panel desk-card">
        <Heading level={2}>聚类与基线设置</Heading>
        {selected.probe_text&&<p>{selected.probe_text}</p>}
        {!fixed&&<Selector label="聚类簇数" options={[{label:'自动建议',value:'auto'},...[3,4,5,6,7,8].map(n=>({label:String(n),value:String(n)}))]} value={clusterCount} onChange={setClusterCount} isDisabled={busy}/>}
        <section className="desk-actions">
          <Button label={fixed?'计算四簇':'计算声线簇'} variant="secondary" isDisabled={!full||busy} onClick={()=>setConfirm('analyze')}/>
          {fixed&&!selected.active&&!eligible&&<Button label="拟合新基线" variant="secondary" isDisabled={busy} onClick={()=>setConfirm('fit')}/>}
          <Button label="设为固定声线基线" isDisabled={!eligible||busy} onClick={()=>setConfirm('activate')}/>
        </section>
    </section>}
    <DirectoryClustering request={request} action={action} busy={busy} reload={showDirectory}/>
    <Dialog isOpen={Boolean(confirm)} onOpenChange={open=>{if(!open&&!busy)setConfirm('');}} aria-labelledby="voice-operation-title">
      <Card className="desk-card">
        <Heading level={2} id="voice-operation-title">{confirm==='activate'?'设为固定声线基线？':confirm==='fit'?'独立拟合四个声线簇？':fixed?'计算四个声线簇？':'计算声线簇？'}</Heading>
        <p>{selected?.name} · {selected?.completed_count} 个音色</p>
        {confirm==='fit'&&<p>对这一组音色独立拟合 C1–C4。计算完成后可单独确认是否设为基线。</p>}
        <section className="desk-actions">
          <Button label="取消" variant="secondary" isDisabled={busy} onClick={()=>setConfirm('')}/>
          <Button label="确认" isLoading={busy} onClick={submit}/>
        </section>
      </Card>
    </Dialog>
  </>;
}

function DirectoryClustering({request,action,busy,reload}){
  const [folder,setFolder]=useState(''), [count,setCount]=useState('');
  const [result,setResult]=useState(null);
  async function analyze(){
    await action(async()=>{
      setResult(await request('/api/voice/analyze',{folder:folder.trim(),k:count?Number(count):null}));
      reload();
    });
  }
  return <Card className="desk-card">
    <Heading level={2}>按 WAV 目录聚类</Heading>
    <FormLayout>
      <TextInput label="本机 WAV 目录" value={folder} onChange={setFolder}/>
      <TextInput label="簇数（留空时自动建议）" type="number" value={count} onChange={setCount}/>
    </FormLayout>
    <Button variant="secondary" label="分析目录" isDisabled={busy||!folder.trim()||(count!==''&&(!Number.isInteger(Number(count))||Number(count)<2))} onClick={analyze}/>
    {result&&<p role="status">聚类完成 · {result.n_clusters??'—'} 个簇</p>}
  </Card>;
}

export function Distribution({cohort,request,revision,overview=false,directory=false}){
  const {data,error}=useRefresh(request,directory?'/api/voice/distribution?directory=true':cohort?endpoint(cohort.id,'distribution'):'/api/voice/distribution',revision);
  const [axis,setAxis]=useState('xyz'), [focus,setFocus]=useState(null), [sample,setSample]=useState('');
  const points=(data?.points||[]).filter(p=>Array.from(axis).every(k=>Number.isFinite(p[k])));
  const clusters=[...new Set(points.map(p=>p.cluster))].sort((a,b)=>a-b);
  const cluster=clusters.includes(focus)?focus:null;
  const candidates=points.filter(p=>cluster===null||p.cluster===cluster);
  const selected=candidates.find(p=>p.file===sample)||candidates[0];
  const sound=selected?.audio_available?(data.cohort_id?endpoint(data.cohort_id,'audio/'+encodeURIComponent(selected.file)):'/api/tts/audio/'+encodeURIComponent(selected.file)):null;
  const variance=Array.from(axis,k=>data?.embedding?.explained_variance?.['xyz'.indexOf(k)]).reduce((s,v)=>s+v,0);
  function choose(p){
    setSample(p.file);
    if(cluster!==null)setFocus(p.cluster);
  }
  if(overview&&data&&!selected&&!error)return <section className="studio-panel quick-voice">
    <header className="studio-head"><Heading level={2}>直接听一次真实降噪</Heading><Glyph name="wave"/></header>
    <p>先听这段带噪人声，再用本机模型处理。也可以选自己的录音。</p>
    <VoicePreview url="/practice/api/next/preview"/>
    <section className="guide-cta">
      <Button label="试用内置模型" href="#denoise?tour=1"/>
      <Button label="查看声线资源" href="#voice" variant="ghost"/>
    </section>
    <small>不需要密钥。准备好音色集后，这里会显示三维声线聚类。</small>
  </section>;
  return <section className="studio-panel atlas" data-overview={overview}>
    <header className="studio-head">
      <section className="atlas-title">
        <Heading level={2}>声线聚类</Heading>
        {selected&&<small>{points.length} 个音色　/　{clusters.length} 个簇</small>}
      </section>
      <section className="desk-actions">
        {selected&&<Selector label="PCA 投影" isLabelHidden value={axis} options={[{value:'xyz',label:'3D 三维投影'},{value:'xy',label:'PC1 × PC2'},{value:'xz',label:'PC1 × PC3'},{value:'yz',label:'PC2 × PC3'}]} onChange={setAxis}/>}
        {overview&&<a href="#voice">声线资源 <Glyph name="next" size={15}/></a>}
      </section>
    </header>
    {error?<Banner status="error" title="读取分布失败" description={error}/>:selected?
      <section className="atlas-body">
        <Space directory={directory} points={points} axis={axis} cluster={cluster} selected={selected} choose={choose}/>
        <aside className="atlas-side">
          <header className="studio-head"><strong>声线簇分布</strong>
            <button type="button" onClick={()=>setFocus(null)} disabled={cluster===null}>显示全部</button>
          </header>
          <section className="cluster-list">
            {overview&&<button type="button" className="all-groups" aria-label="显示全部" aria-pressed={cluster===null} onClick={()=>setFocus(null)}>全部</button>}
            {clusters.map(n=>{
              const count=points.filter(p=>p.cluster===n).length;
              return <button type="button" key={n} aria-pressed={cluster===n} style={{'--ink':color(n)}}
                onClick={()=>setFocus(cluster===n?null:n)}>
                <i/> C{n+1} <em><i style={{width:(count/points.length*100)+'%'}}/></em>
                <strong>{count}</strong><small>{(count/points.length*100).toFixed(0)}%</small>
              </button>;
            })}
          </section>
          <section className="listen">
            <header className="studio-head"><strong><Glyph name="wave"/> {directory?'样本特征':'试听音色'}</strong>
              <b style={{'--ink':color(selected.cluster)}}>C{selected.cluster+1}</b>
            </header>
            <Selector label={directory?'目录样本':'试听音色'} isLabelHidden options={candidates.map(p=>({value:p.file,label:p.name||p.file}))} value={selected.file} onChange={setSample}/>
            <dl>{['f0','f1','f2'].map(k=><section key={k}><dt>{k.toUpperCase()} · Hz</dt><dd>{fmt(selected[k+'_mean'])}</dd></section>)}</dl>
            {sound?(overview?<VoicePreview key={sound} url={sound}/>:<audio controls preload="metadata" aria-label="声线音频" key={sound} src={sound}/>):!directory&&<p>该音色暂无可用音频</p>}
          </section>
        </aside>
      </section>:<p>{!data?'正在读取声线特征…':directory?'在下方选择 WAV 目录并分析，即可查看三维聚类。':overview?'暂无可显示的聚类，请到声线资源选择音色集并完成聚类。':'当前音色集没有可投影的声线特征，请检查下方聚类设置。'}</p>}
    {selected&&<footer>
      <small>{data.embedding?.source_dimensions} 维声学特征 · PCA 投影{Number.isFinite(variance)&&' · 解释方差 '+(variance*100).toFixed(1)+'%'}</small>
      <small>连线指向簇中心，位置不代表音质高低</small>
    </footer>}
  </section>;
}

function Generate({request,action,busy,revision,reload}){
  const {data:catalog,error}=useRefresh(request,'/api/providers',revision);
  const {data:cache}=useRefresh(request,base,revision,3000);
  const {data:job,error:jobError}=useRefresh(request,base+'/job',revision,2000);
  const [providerId,setProvider]=useState(''), [label,setLabel]=useState(''), [resumeId,setResume]=useState('');
  const [preview,setPreview]=useState(null);
  const [count,setCount]=useState('26'),[seed,setSeed]=useState('42'),[language,setLanguage]=useState('mandarin'),[probe,setProbe]=useState('');
  const providers=(catalog?.providers||[]).filter(p=>p.slot_id==='03_tts');
  const resumable=(cache?.cohorts||[]).filter(c=>c.identity&&c.status!=='ready');
  const prior=resumable.find(c=>c.id===resumeId);
  const provider=providers.find(p=>p.id===(prior?.identity.provider_id||providerId))||(!prior&&providers.find(p=>p.default));
  const identity=prior?.identity||provider?.identity;
  const running=job?.state==='running';
  async function plan(){
    const selectedCount=prior?.requested_count??Number(count);
    const languageScope=prior?.language_scope||language;
    const payload={benchmark:selectedCount===26&&languageScope==='mandarin',count:selectedCount,
      seed:prior?.seed??Number(seed),language_scope:languageScope,
      kinds:['system'],version_label:prior?.version_label||prior?.name||label.trim(),
      provider_id:identity.provider_id,model:identity.model,parameters:identity.parameters};
    if(prior)Object.assign(payload,{cohort_id:prior.id,probe_text:prior.probe_text});
    else if(probe.trim())payload.probe_text=probe.trim();
    await action(async()=>setPreview({payload,plan:await request(base+'/plan',payload)}));
  }
  return <Card className="desk-card">
    <Heading level={2}>准备音色集</Heading>
    {(error||jobError)&&<Banner status="error" title="读取生成状态失败" description={error||jobError}/>}
    <FormLayout>
      <Selector label="已有未完成音色集" options={[{value:'',label:'新建'},...selector(resumable)]} value={resumeId} onChange={setResume} isDisabled={running||busy}/>
      <Selector label="合成服务" options={selector(providers)} value={provider?.id||undefined} onChange={setProvider} isDisabled={running||busy||Boolean(prior)}/>
      {!prior&&<>
        <TextInput label="音色集标签" value={label} onChange={setLabel} isDisabled={running||busy}/>
        <Selector label="音色数量" options={[10,25,26,50,100].map(n=>({value:String(n),label:n===26?'26 · 固定基准':String(n)}))}
          value={count} onChange={setCount} isDisabled={running||busy}/>
        <Selector label="音色范围" options={[{value:'mandarin',label:'普通话系统音色'},{value:'all',label:'多语种系统音色'}]}
          value={language} onChange={setLanguage} isDisabled={running||busy}/>
        <TextInput type="number" min={0} label="随机种子" value={seed} onChange={setSeed} isDisabled={running||busy}/>
        <TextArea label="固定探针文本" placeholder="留空使用服务端默认探针" value={probe} onChange={setProbe} isDisabled={running||busy}/>
      </>}
    </FormLayout>
    {provider&&!provider.ready&&<p>固定音色集需要合成服务。<a href="#tts">选择语音服务或先离线合成一条</a></p>}
    {job?.message&&<p role="status">{job.message}</p>}
    {running?<><ProgressBar label="音色生成进度" value={Math.round((job.done||0)*100/(job.total||26))} hasValueLabel/>
      <Button variant="secondary" label="暂停生成" isDisabled={busy} onClick={async()=>{await action(()=>request(base+'/cancel',{}));reload();}}/></>:
      <Button label="预览生成计划" isDisabled={busy||Boolean(jobError)||!job||!provider?.ready||!identity||(!prior&&(!label.trim()||!/^\d+$/.test(seed)))} onClick={plan}/>}
    <Dialog isOpen={Boolean(preview)} onOpenChange={open=>{if(!open&&!busy)setPreview(null);}} aria-labelledby="generation-title">
      <Card className="desk-card">
        <Heading level={2} id="generation-title">确认生成音色</Heading>
        <p>{preview?.plan.version_label} · {preview?.plan.selected_count} 个音色 · 最多 {preview?.plan.api_calls} 次生成调用</p>
        <p>{preview?.plan.probe_text}</p>
        <section className="desk-actions">
          <Button variant="secondary" label="取消" isDisabled={busy} onClick={()=>setPreview(null)}/>
          <Button label="确认生成" isLoading={busy} isDisabled={busy||running} onClick={async()=>{
            const payload=preview.payload;
            setPreview(null);
            await action(()=>request(base+'/run',payload));reload();
          }}/>
        </section>
      </Card>
    </Dialog>
  </Card>;
}

function Regression({request,action,busy,revision,reload}){
  const {data:ledger,error}=useRefresh(request,'/api/voice/regression',revision);
  const {data:job}=useRefresh(request,'/api/voice/regression/evaluate/status',revision,2000);
  const {data:history}=useRefresh(request,'/api/voice/regression/evaluate/history',job?.state);
  const [candidate,setCandidate]=useState(''), [cluster,setCluster]=useState('0'), [exported,setExported]=useState('');
  const rows=ledger?.rows||[], running=job?.state==='running';
  const choices=rows.filter(r=>r.comparable&&r.id!==ledger?.baseline_id);
  return <>
    <Card className="desk-card">
      <Heading level={2}>簇级回归</Heading>
      {error&&<Banner status="error" title="读取回归账本失败" description={error}/>}
      {ledger?.message&&<p>{ledger.message}</p>}
      {rows.length>0&&<>
        <FormLayout>
          <Selector label="候选音色集" options={selector(choices)} value={candidate||undefined} onChange={setCandidate}/>
          <Selector label="声线簇" options={(ledger.clusters||[]).map(c=>({value:String(c.cluster),label:c.name}))} value={cluster} onChange={setCluster}/>
        </FormLayout>
        <section className="desk-actions">
          <Button label="运行簇级评分" isDisabled={busy||running||!candidate} onClick={async()=>{
            await action(()=>request('/api/voice/regression/evaluate',{cluster:Number(cluster),baseline_cohort_id:ledger.baseline_id,candidate_cohort_id:candidate}));reload();
          }}/>
          <Button variant="secondary" label="导出基线簇 WAV" isDisabled={busy||!ledger.baseline_id}
            onClick={()=>action(async()=>{
              const result=await request(endpoint(ledger.baseline_id,`clusters/${cluster}/export`),{});
              setExported(result.path||result.folder||'音频已导出。');
            })}/>
          <Button variant="secondary" label="导出候选簇 WAV" isDisabled={busy||!candidate}
            onClick={()=>action(async()=>{
              const result=await request(endpoint(candidate,`clusters/${cluster}/export`),{});
              setExported(result.path||result.folder||'音频已导出。');
            })}/>
        </section>
      </>}
      {exported&&<p role="status">{exported}</p>}
      {job?.message&&<p role="status">{job.message}</p>}
      {running&&<ProgressBar label="回归评分进度" value={job.progress||0} hasValueLabel/>}
    </Card>
    {rows.length>0&&<Card className="desk-card">
      <Heading level={2}>声线对照</Heading>
      <section className="table-scroll"><Table aria-label="音色集变化">
        <TableHeader><TableRow isHeaderRow><TableHeaderCell>音色集</TableHeaderCell><TableHeaderCell>簇</TableHeaderCell>
          <TableHeaderCell>样本数</TableHeaderCell><TableHeaderCell>状态</TableHeaderCell></TableRow></TableHeader>
        <TableBody>{rows.flatMap(row=>(row.clusters||[]).map(c=><TableRow key={`${row.id}-${c.cluster}`}>
          <TableCell>{row.name}</TableCell><TableCell>C{c.cluster+1}</TableCell><TableCell>{c.count}</TableCell>
          <TableCell><Badge label={row.role==='baseline'?'基线':row.comparable?'可比较':'独立拟合'} variant={row.comparable?'info':'neutral'}/></TableCell>
        </TableRow>))}</TableBody>
      </Table></section>
    </Card>}
    {(history?.rows||[]).length>0&&<Card className="desk-card">
      <Heading level={2}>回归评分历史</Heading>
      {history.rows.map(row=><details key={row.run_id}><summary>{row.created_at} · C{row.cluster+1} · {row.candidate_cohort_id}</summary>
        <pre className="capture-inspection">{JSON.stringify(row.metrics,null,2)}</pre></details>)}
    </Card>}
  </>;
}
