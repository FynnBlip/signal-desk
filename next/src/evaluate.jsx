import React, {useEffect,useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Table,TableBody,TableCell,TableHeader,TableHeaderCell,TableRow} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';

const base='/api/evaluate';
const metrics=['PQ','PC','CE','CU'];
const directoryLabels={clean:'干净语音',degraded:'退化音频',gtcrn:'GTCRN 输出',deepfilternet3:'DeepFilterNet3 输出'};
const format=value=>Number.isFinite(value)?value.toFixed(3):'—';

export function Evaluate({request}){
  const [dirs,setDirs]=useState({}), [settings,setSettings]=useState(null), [job,setJob]=useState(null);
  const [history,setHistory]=useState([]), [selected,setSelected]=useState('');
  const [error,setError]=useState(''), [pollError,setPollError]=useState('');
  const [busy,setBusy]=useState(false), [mode,setMode]=useState('comparison'), [folder,setFolder]=useState('');
  useEffect(()=>{
    let live=true,timer;
    Promise.all([request(base+'/dirs'),request(base+'/settings')]).then(([d,s])=>{
      if(live){setDirs(d.dirs||{});setSettings(s.settings);}
    }).catch(e=>{if(live)setError(e.message);});
    async function poll(){
      try{
        const fresh=await request(base+'/status');
        if(live){setJob(fresh);setPollError('');}
      }catch(e){if(live)setPollError(e.message);}
      if(live)timer=setTimeout(poll,1800);
    }
    poll();
    return ()=>{live=false;clearTimeout(timer);};
  },[request]);
  useEffect(()=>{
    let live=true;
    request('/api/runs/evaluate').then(data=>{if(live)setHistory(data.runs||[]);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[request,job?.state]);
  async function submit(path,payload){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const response=await request(path,payload);
      if(response.settings)setSettings(response.settings);
      if(path.endsWith('/run')){
        setSelected('');
        setJob(await request(base+'/status'));
      }
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  const running=job?.state==='running';
  const result=selected?history.find(item=>item.run_id===selected)?.result:job?.result;
  return <>
    {(error||pollError)&&<Banner status="error" title="评分操作未完成" description={error||pollError}/>}
    <Card className="desk-card">
      <Heading level={2}>音频来源</Heading>
      <FormLayout>
        <Selector label="评分方式" value={mode} onChange={setMode} options={[
          {label:'链路对比',value:'comparison'},{label:'目录评分',value:'directory'},
        ]}/>
        {mode==='directory'&&<>
          <TextInput label="WAV 所在目录" value={folder} onChange={setFolder}/>
          <Selector label="本机产物" value={Object.values(dirs).includes(folder)?folder:undefined} onChange={setFolder}
            options={Object.entries(dirs).map(([label,value])=>({label:directoryLabels[label]||label,value}))}/>
        </>}
      </FormLayout>
      <Button label="开始评分" isLoading={busy} isDisabled={busy||running||!settings||(mode==='directory'&&!folder.trim())}
        onClick={()=>submit(base+'/run',{mode,folder:mode==='directory'?folder.trim():null,settings})}/>
    </Card>
    {settings&&<Settings settings={settings} onChange={setSettings} busy={busy||running} onSave={()=>submit(base+'/settings',{settings})}/>}
    {job?.message&&<Card className="desk-card">
      <Heading level={2}>评分进度</Heading>
      <p role="status">{job.message}</p>
      {running&&<ProgressBar label="评分进度" value={job.progress||0} hasValueLabel/>}
    </Card>}
    {(result||history.length>0)&&<Card className="desk-card">
      <Heading level={2}>评分记录</Heading>
      {history.length>0&&<Selector label="评分任务" value={selected} onChange={setSelected}
        options={[{value:'',label:'当前任务'},...history.map(r=>({value:r.run_id,label:`${r.created_at} · ${r.request?.mode==='directory'?'目录':'链路'} · ${r.state}`}))]}/>}
      {result?.status==='ok'?<>
        {result.comparison?.rows?.length>0&&<Comparison comparison={result.comparison}/>}
        <Files files={result.files||[]}/>
        {!selected&&<Button href={base+'/export'} label="导出当前结果 Excel" variant="secondary"/>}
      </>:<p>该任务暂无评分结果。</p>}
    </Card>}
  </>;
}

function Settings({settings,onChange,busy,onSave}){
  function set(name,value){onChange({...settings,[name]:value});}
  function level(index,name,value){
    set('levels',settings.levels.map((l,i)=>i===index?{...l,[name]:value}:l));
  }
  return <Card className="desk-card">
    <details>
      <summary>AudioBox 评分设置</summary>
      <FormLayout>
        <TextInput label="批大小" type="number" value={String(settings.batch_size)} onChange={v=>set('batch_size',Number(v))} min={1}/>
        <Selector label="综合分" value={settings.overall_mode} onChange={v=>set('overall_mode',v)}
          options={[{value:'disabled',label:'关闭'},{value:'weighted',label:'自定义权重'},{value:'custom',label:'自定义公式'}]}/>
        {settings.overall_mode==='weighted'&&metrics.map(key=><TextInput key={key} label={`${key} 权重`} type="number"
          value={String(settings.weights[key]??0)} step="any" onChange={v=>set('weights',{...settings.weights,[key]:Number(v)})}/>)}
        {settings.overall_mode==='custom'&&<TextInput label="综合分公式" value={settings.custom_formula||''} onChange={v=>set('custom_formula',v)}
          description="使用 PQ / PC / CE / CU、算术运算和 min、max、abs、round、sqrt、pow。"/>}
        <CheckboxInput label="显示评分等级" value={Boolean(settings.level_enabled)} onChange={v=>set('level_enabled',v)}/>
        {settings.level_enabled&&<>
          <Selector label="分级指标" value={settings.level_metric} onChange={v=>set('level_metric',v)}
            options={[...metrics,'OVERALL'].map(value=>({value,label:value}))}/>
          {settings.levels.map((l,i)=><section className="form-fields" key={i}>
            <TextInput label={`等级 ${i+1} 名称`} value={l.label} onChange={v=>level(i,'label',v)}/>
            <TextInput label={`等级 ${i+1} 最低分`} value={String(l.min)} type="number" step="any" onChange={v=>level(i,'min',Number(v))}/>
          </section>)}
        </>}
      </FormLayout>
      <Button variant="secondary" label="保存评分设置" onClick={onSave} isDisabled={busy||settings.batch_size<1}/>
    </details>
  </Card>;
}

function Comparison({comparison}){
  return <>
    <Heading level={3}>链路对比</Heading>
    <section className="table-scroll"><Table aria-label="链路对比 PQ">
      <TableHeader><TableRow isHeaderRow><TableHeaderCell>样本 / 场景</TableHeaderCell><TableHeaderCell>干净</TableHeaderCell>
        <TableHeaderCell>退化</TableHeaderCell>{(comparison.models||[]).map(model=><TableHeaderCell key={model}>{model}</TableHeaderCell>)}
      </TableRow></TableHeader>
      <TableBody>{comparison.rows.map((row,i)=><TableRow key={i}>
        <TableCell>{row.sample} · {row.noise_label}</TableCell><TableCell>{format(row.clean_pq)}</TableCell>
        <TableCell>{format(row.degraded_pq)}</TableCell>{(comparison.models||[]).map(model=><TableCell key={model}>{format(row[model+'_pq'])}</TableCell>)}
      </TableRow>)}</TableBody>
    </Table></section>
  </>;
}

function Files({files}){
  const [query,setQuery]=useState('');
  const visible=files.filter(f=>[f.filename,f.source].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <Heading level={3}>逐文件评分</Heading>
    <TextInput label="按文件名或来源筛选" value={query} onChange={setQuery}/>
    <p>{visible.length} / {files.length} 条</p>
    <section className="table-scroll"><Table aria-label="逐文件 AudioBox 评分">
      <TableHeader><TableRow isHeaderRow><TableHeaderCell>文件 / 来源</TableHeaderCell>
        {[...metrics,'综合分','等级'].map(key=><TableHeaderCell key={key}>{key}</TableHeaderCell>)}
      </TableRow></TableHeader>
      <TableBody>{visible.map((file,i)=><TableRow key={i}>
        <TableCell>{file.filename} · {file.source}</TableCell>
        {[...metrics.map(key=>format(file[key.toLowerCase()])),format(file.overall),file.level||'—'].map((value,j)=><TableCell key={j}>{value}</TableCell>)}
      </TableRow>)}</TableBody>
    </Table></section>
  </>;
}
