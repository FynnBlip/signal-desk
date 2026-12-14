import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {SideNav, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Badge} from '@astryxdesign/core/Badge';
import {Dialog} from '@astryxdesign/core/Dialog';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Stepper, Step} from '@astryxdesign/core/Stepper';
import {Heading} from '@astryxdesign/core/Heading';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';
import {gothicTheme} from '@astryxdesign/theme-gothic/built';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '@astryxdesign/theme-gothic/theme.css';
import './desk.css';
import {Results} from './results.jsx';
import {Benchmark} from './benchmark.jsx';
import {Capture} from './capture.jsx';
import {Voice} from './voice.jsx';
import {useSession,useResource,historyKey,request} from './session.js';
import {Configure} from './configure.jsx';
import {Home,RoundList,version,comparison} from './overview.jsx';
import {Glyph,studioTheme} from './visuals.jsx';
import {Guide,Welcome,Practice,TaskStrip,JobMeter,LiveRound,OtherTasks,stages,firstVisit,rememberVisit,PracticeStrip} from './guide.jsx';
import {Demo} from './demo.jsx';
import {ToolPage, tools} from './tools.jsx';

const studioThemes={white:studioTheme(neutralTheme),dark:studioTheme(gothicTheme)};
const pages = {home:'工作台', guide:'引导评测', configure:'配置评测', progress:'运行进度', results:'结果分析', history:'实验历史', benchmark:'四版本基准', materials:'素材准备'};
const audioPages = {voice:'声线资源', ...tools, capture:'真机采集', demo:'操作演练'};
const routes = {...pages,...audioPages,workflow:'评测流程',practice:'样例练习'};
const legacyViews={lab:'home',overview:'home',compare:'benchmark',run:'configure',loop:'results',listen:'results',
  conclusion:'results',evidence:'results',quick:'evaluate',tools:'workflow'};
const legacyPages={'/setup.html':'materials','/architecture.html':'workflow','/capture.html':'capture','/demo.html':'demo','/tools.html':'workflow'};

function readRoute(){
  const query=new URLSearchParams(location.search);
  const [hash,filters]=location.hash.slice(1).split('?');
  const [view,key]=hash.split('/');
  if(query.get('comparison')==='versions'&&(!view||view==='lab'))return {page:'benchmark'};
  const requested=view||query.get('view')||legacyPages[location.pathname];
  const page=Object.hasOwn(legacyViews,requested)?legacyViews[requested]:requested;
  return {page:Object.hasOwn(routes,page)?page:'home',key,filters};
}
function App(){
  const [theme,setTheme] = useState(()=>{
    try{return localStorage.getItem('signal-next.theme')||'white';}
    catch{return 'white';}
  });
  const [searching,setSearching]=useState(false);
  const openSearch=()=>setSearching(true);
  useEffect(()=>{
    const shortcut=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.altKey&&!e.isComposing){
        if(document.querySelector('[role="dialog"]'))return;
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
  const [folded,setFolded]=useState(()=>{
    try{return localStorage.getItem('signal-next.folded')==='yes';}catch{return false;}
  });
  function toggleSidebar(){
    setFolded(!folded);
    try{localStorage.setItem('signal-next.folded',folded?'no':'yes');}catch{}
  }
  const [menu,setMenu] = useState(false);
  const [route,setRoute] = useState(readRoute);
  const session=useSession(route);
  const [first,setFirst]=useState(firstVisit);
  const {state,workspace,job,running,rounds,selected,review,pending,loading,action,busy,
    error,setError,failure,refresh}=session;
  const guidePage=['guide','practice'].includes(route.page);
  const guidedTrial=route.page==='denoise'&&new URLSearchParams(route.filters).has('tour');
  const welcome=first&&route.page==='home'&&!pending&&!running&&!['error','cancelled'].includes(job.state);
  function enter(page){
    setFirst(false);
    rememberVisit();
    location.hash=page;
  }
  useEffect(()=>{
    if(first&&(guidePage||running||pending)){setFirst(false);rememberVisit();}
  },[first,guidePage,running,pending]);
  useEffect(()=>{
    const onRoute=()=>{setRoute(readRoute());setMenu(false);window.scrollTo(0,0);};
    window.addEventListener('hashchange',onRoute);
    return ()=>window.removeEventListener('hashchange',onRoute);
  },[]);
  const activeTheme=theme==='dark'?'dark':'white';
  const nextTheme=activeTheme==='dark'?'white':'dark';
  const themeLabel=nextTheme==='dark'?'切换到深色':'切换到暖白';
  const name=routes[route.page];
  return <Theme theme={studioThemes[activeTheme]} mode={activeTheme==='dark'?'dark':'light'}>
    <section className="desk" style={studioThemes[activeTheme].palette} data-desk-theme={activeTheme}>
      {searching&&<QuickJump close={()=>setSearching(false)} rounds={rounds}/>}
      <section className="desk-shell" data-folded={folded}>
        <aside className="desk-nav" id="desktop-nav"><WorkspaceNav current={route.page} running={running} rounds={rounds} simple={welcome||guidePage||guidedTrial} local={workspace?.profile==='local'} search={openSearch}/></aside>
        <section className="desk-content">
          <header className="desk-header">
            <section className="desk-location">
              <button type="button" className="rail-toggle" title={folded?'显示侧栏':'收起侧栏'} aria-label={folded?'显示侧栏':'收起侧栏'} aria-expanded={!folded} aria-controls="desktop-nav" onClick={toggleSidebar}><Glyph name="sidebar"/></button>
              {folded&&<SearchButton open={openSearch}/>}
              <a href="#home">通话评测</a><Glyph name="next" size={13}/><strong>{name}</strong>
            </section>
            <section className="desk-mobile-nav">
              <Button label="页面导航" variant="secondary" onClick={()=>setMenu(true)}/>
              <SearchButton open={openSearch}/>
              <BottomSheet label="页面导航" isOpen={menu} onOpenChange={setMenu}>
                <WorkspaceNav current={route.page} running={running} simple={welcome||guidePage||guidedTrial} local={workspace?.profile==='local'} close={()=>setMenu(false)}/>
              </BottomSheet>
            </section>
            <section className="desk-head-actions">

              {workspace&&<small className="connection" data-sample={workspace.profile==='sample'}>{workspace.profile==='sample'?'样例工作区':'本机工作区'}</small>}
              <button type="button" className="rail-icon theme-switch" title={themeLabel} aria-label={themeLabel}
                onClick={()=>{setTheme(nextTheme);try{localStorage.setItem('signal-next.theme',nextTheme);}catch{}}}>
                <Glyph name={nextTheme==='dark'?'moon':'sun'} size={19}/>
              </button>
            </section>
          </header>
          {route.page!=='guide'&&route.page!=='progress'&&<TaskStrip job={job} pending={pending} offline={session.connection} sample={workspace?.profile==='sample'}/>}
          <OtherTasks job={route.page==='denoise'?{...job,activities:job.activities?.filter(a=>a.kind!=='denoise')}:job} offline={session.connection}/>
          {workspace?.profile==='local'&&!guidePage&&!running&&!pending&&!welcome&&<PracticeStrip/>}
          <main className="desk-main" data-page={route.page}>
            {route.page==='workflow'&&<Workflow/>}
            {failure&&<section className="desk-actions"><Banner status="error" title="数据读取失败" description={failure}/><Button label="重新连接" onClick={refresh}/></section>}
            {error&&<Banner status="error" title="操作未完成" description={error} isDismissable onDismiss={()=>setError('')}/>}
            {welcome&&<Welcome session={session} enter={enter}/>}
            {route.page==='guide'&&<Guide session={session}/>}
            {route.page==='practice'&&(workspace?.profile==='local'?<Practice/>:workspace?<Guide session={session}/>:null)}
            {route.page==='home'&&!welcome&&<Home live={running&&state?<LiveRound job={job} state={state} sample={workspace?.profile==='sample'}/>:null} job={job} workspace={workspace} state={state} pending={pending} running={running} rounds={rounds}/>}
            {route.page==='configure'&&<Configure key={route.filters} initialCandidate={new URLSearchParams(route.filters).get('candidate')} state={state} pending={pending} refresh={refresh} local={workspace?.profile==='local'} active={running||Boolean(pending)||loading||!workspace||Boolean(failure)} busy={busy} action={action}/>}
            {route.page==='progress'&&<Progress sample={workspace?.profile==='sample'} latest={rounds[0]} job={job} busy={busy} action={action}/>}
            {route.page==='results'&&<Results key={(selected?historyKey(selected):'empty')+route.filters} result={selected} pending={review}
              loading={loading} filters={new URLSearchParams(route.filters)}
              sample={workspace?.profile==='sample'} action={action} request={request} busy={busy}/>}
            {route.page==='history'&&<History items={rounds} local={workspace?.profile==='local'}/>}
            {route.page==='benchmark'&&<Benchmark ready={state?.benchmark?.ready} blocked={running||Boolean(pending)}
              local={workspace?.profile==='local'} request={request} action={action} busy={busy}/>}
            {route.page==='materials'&&<Materials workspace={workspace} readiness={state?.benchmark}/>}
            {route.page==='voice'&&<Voice local={workspace?.profile==='local'} loading={!workspace} request={request} action={action} busy={busy}/>}
            {route.page==='demo'&&<Demo/>}
            {route.page==='capture'&&<Capture local={workspace?.profile==='local'} loading={!workspace}/>}
            {Object.hasOwn(tools,route.page)&&<ToolPage channelFile={new URLSearchParams(route.filters).get('input')} trialId={new URLSearchParams(route.filters).get('session')} file={new URLSearchParams(route.filters).get('file')} key={route.page+route.filters} tour={new URLSearchParams(route.filters).has('tour')} kind={route.page} workspace={workspace} request={request}/>}
          </main>
        </section>
      </section>
    </section>
  </Theme>;
}

function SearchButton({open}){
  return <button type="button" className="rail-icon" title="搜索页面和实验 (Ctrl+K)" aria-label="全局搜索" onClick={open}><Glyph name="search" size={17}/></button>;
}

function QuickJump({rounds,close}){
  const [query,setQuery]=useState(''),[index,setIndex]=useState(0);
  const {data,error}=useResource('/api/next/overview?history=true');
  const normalize=value=>value.toLowerCase().replace(/\s/g,'');
  const entries=[
    ...Object.entries(routes).map(([id,label])=>({label,id,href:'#'+id})),
    ...(data?.rounds||rounds).map(r=>({label:'第 '+r.round+' 轮　'+comparison(r),id:'history',
      href:'#results/'+historyKey(r),date:r.time?.slice(0,10),keywords:[r.experiment_id,r.run_id,r.judge?.verdict].join(' ')})),
  ].filter(row=>normalize([row.label,row.date,row.keywords].join(' ')).includes(normalize(query)));
  const active=Math.min(index,entries.length-1);
  function navigate(e){
    if(e.nativeEvent.isComposing||!entries.length)return;
    if(e.key==='Enter'){e.preventDefault();location.hash=entries[active].href;close();}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const next=(active+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length;
      setIndex(next);
      document.getElementById('jump-'+next)?.scrollIntoView({block:'nearest'});
    }
  }
  return <Dialog isOpen onOpenChange={v=>{if(!v)close();}} aria-labelledby="jump-heading">
    <section className="quick-jump">
      <header className="studio-head"><Heading id="jump-heading" level={2}>跳转到页面或实验</Heading><Button label="关闭" size="sm" variant="ghost" onClick={close}/></header>
      <TextInput label="搜索页面和实验" isLabelHidden hasAutoFocus placeholder="输入页面名称、轮次、日期或版本" value={query} onKeyDown={navigate} onChange={v=>{setIndex(0);setQuery(v);}}/>
      <section className="jump-list" key={query}>
        {entries.map((row,i)=><a key={row.href} id={'jump-'+i} data-current={i===active} href={row.href} onClick={close}>
          <Glyph name={row.id} size={16}/>{row.label}<small>{row.date}</small>
        </a>)}
        {!entries.length&&<p role="status">{data||error?'没有匹配项':'正在搜索实验记录…'}</p>}
        {error&&<p role="status">暂时无法读取完整实验历史</p>}
      </section>
    </section>
  </Dialog>;
}

function WorkspaceNav({current,running,close,rounds=[],search,simple=false,local=false}){
  const [expanded,setExpanded]=useState(false);
  const compact=simple&&!expanded;
  const entries=compact?{home:'工作台',guide:'引导评测',...(local?{practice:'样例练习'}:{}),progress:'运行进度',...(local?{denoise:'降噪处理',tts:'语音合成'}:{}),voice:'声线资源'}:local?{...pages,practice:'样例练习'}:pages;
  return <SideNav header={<header className="rail-title"><a className="wordmark" href="#home" onClick={close}><i><Glyph name="wave" size={22}/></i><strong>Signal Desk</strong></a>{search&&<SearchButton open={search}/>}</header>}>
    <SideNavSection title="评测">
    {Object.entries(entries).map(([id,label])=><SideNavItem key={id} icon={<Glyph name={id}/>} label={label} href={`#${id}`} isSelected={current===id} onClick={close}
      endContent={id==='progress'&&running?<small className="live-text">运行中</small>:undefined}/>)}
    </SideNavSection>
    {compact?<Button label="展开全部功能" icon={<Glyph name="layers" size={16}/>} variant="ghost" onClick={()=>setExpanded(true)}/>:<SideNavSection title="音频工具">
      {Object.entries(audioPages).map(([id,label])=><SideNavItem key={id} icon={<Glyph name={id}/>} label={label} href={`#${id}`} isSelected={current===id} onClick={close}/>)}
    </SideNavSection>}
    {!compact&&rounds.length>0&&<SideNavSection title="最近实验">
      {rounds.slice(0,3).map(r=><SideNavItem key={historyKey(r)} label={'第 '+r.round+' 轮　'+comparison(r)} href={'#results/'+historyKey(r)} onClick={close}/>)}
    </SideNavSection>}
  </SideNav>;
}

function Workflow(){
  const flow=[
    ['语料','corpus','保存通话探针或自定义文本。'],
    ['音色','voice','准备 26 个合成音色，拟合并锁定四簇基线。'],
    ['信道','channel','施加六场景噪声和 Opus 编解码。'],
    ['降噪','denoise','同一批输入分别送入基准和候选。'],
    ['评分','evaluate','使用 AudioBox 计算逐条感知评分。'],
    ['人工复核','results','查看异常、盲听配对音频，并按判定依据确认归档。'],
  ];
  return <>
    <PageTitle title="评测流程" description="两套降噪版本共享同一组参考语音、场景和评分规则。"/>
    <Button label="跟着引导跑一轮" href="#guide"/>
    <Card className="desk-card">
      <ol className="workflow-steps">{flow.map(([label,page,description])=><li key={page}>
        <section><Heading level={2}>{label}</Heading><p>{description}</p></section>
        <Button href={`#${page}`} label={`查看${label}`} variant="secondary"/>
      </li>)}</ol>
    </Card>
  </>;
}

function Progress({job,busy,action,latest,sample}){
  const running=job.state==='running';
  const step=Math.max(0,stages.findIndex(([id])=>id===job.stage));
  return <>
    <PageTitle title="运行进度" description={job.state==='idle'?'':job.run_id}/>
    <Card className="desk-card">
      {job.result?.status==='ok'||running ? <>
        <Stepper activeStep={job.result?.status==='ok'?4:step} label="评测环节" density="compact">
          {stages.map(([id,label],i)=><Step key={id} step={i} label={label}/>)}
        </Stepper>
        {running&&<JobMeter job={job} sample={sample}/>}
        {!running&&job.message&&<p role="status">{job.message}</p>}
        {job.result&&<p>{job.result.metrics?.count??job.result.rows?.length} 组音频配对 · 等待人工确认</p>}
        {running&&<Button label="请求停止" variant="secondary" isDisabled={busy||job.cancel_requested} onClick={()=>action(()=>request('/api/loop/cancel',{}))}/>}
        {job.result?.status==='ok'&&<Button variant="primary" label="查看结果并复核" href="#results"/>}
      </>:<><Heading level={2}>{job.state==='error'?'运行失败':job.state==='cancelled'?'任务已停止':'当前无评测任务'}</Heading>
        {job.message&&<p>{job.message}</p>}<section className="desk-actions">
        <Button variant="primary" label="配置评测" href="#configure"/>
        {latest&&<Button label={'查看第 '+latest.round+' 轮结果'} href={'#results/'+historyKey(latest)}/>}</section></>}
    </Card>
    {job.state!=='idle'&&job.events?.length>0&&<Card className="desk-card"><Heading level={2}>运行记录</Heading><ol className="event-list">
      {job.events.slice(-20).map((e,i)=><li key={i}>
        <time>{e.time&&new Date(e.time).toLocaleTimeString('zh-CN',{hour12:false})}</time>
        <strong>{stages.find(([key])=>key===e.stage)?.[1]||e.stage}</strong>
        <p>{e.message||e.type}</p></li>)}
    </ol></Card>}
  </>;
}

function History({items,local}){
  const [report,setReport]=useState(null), [reportOpen,setReportOpen]=useState(false), [reportError,setReportError]=useState('');
  async function openReport(){
    setReportOpen(true);setReport(null);setReportError('');
    try{setReport(await request('/api/loop/report'));}
    catch(e){setReportError(e.message);}
  }
  return <>
    <header className="studio-head"><Heading level={1}>实验历史</Heading>
    {local&&<section className="desk-actions">
      <Button label="预览实验报告" onClick={openReport}/>
      <Button label="导出 Excel" variant="secondary" href="/api/loop/report.xlsx"/>
      <Button label="导出 Markdown" variant="secondary" href="/api/loop/report.md"/>
    </section>}
    </header>
    <Dialog isOpen={reportOpen} onOpenChange={setReportOpen} aria-labelledby="loop-report-title">
      <section className="desk-card">
        <Heading level={2} id="loop-report-title">实验报告</Heading>
        {reportError?<Banner status="error" title="报告读取失败" description={reportError}/>:report?<>
          <p>{report.summary?.benchmark} · {report.rounds?.length||0} 个轮次</p>
          <p>{version(report.summary?.baseline)} → {version(report.summary?.candidate)} · {report.summary?.conclusion||report.summary?.ranking_note||'查看以下逐轮记录。'}</p>
          <details><summary>查看报告正文</summary><pre className="capture-inspection">{report.markdown}</pre></details>
        </>:<p role="status">正在读取报告…</p>}
        <Button label="关闭" variant="secondary" onClick={()=>setReportOpen(false)}/>
      </section>
    </Dialog>
    <RoundList items={items}/>
  </>;
}

function Materials({workspace,readiness}){
  const entries=[
    ['voice','参考音色','data/voice/cohorts','固定矩阵使用已激活、已声明合成来源的 26 音色普通话资源。旧缓存可以试听；正式使用前按来源清单重新导入。'],
    ['noise','场景噪声','data/noise','为六个通话场景准备正式噪声音频和素材清单。'],
    ['dut','降噪算法','data/models/denoise','内置版本和本机模型取决于当前安装依赖及权重。'],
    ['evaluator','AudioBox 评分模型','models/audiobox-aesthetics/checkpoint.pt','将评分权重放到隔离工作目录下。'],
  ];
  return <>
    <PageTitle title="素材准备" description={workspace?.data_path}/>
    {entries.map(([id,label,path,description])=><Card key={id} className="desk-card">
      <div className="material-heading"><Heading level={2}>{label}</Heading><Badge
        label={readiness?.readiness?.[id]?'已检测到':'待准备'} variant={readiness?.readiness?.[id]?'success':'warning'}/></div>
      <p>{description}</p><code>{path}</code>
      {id==='dut'&&<Button label="试用或导入模型" href="#denoise?tour=1"/>}
      {id==='voice'&&<Button label="离线合成或配置语音服务" href="#tts"/>}
      {id==='voice'&&<Button variant="secondary" label="打开声线资源" href="#voice"/>}
    </Card>)}
  </>;
}

function PageTitle({title,description}){
  return <div className="page-title"><Heading level={1}>{title}</Heading>{description&&<p>{description}</p>}</div>;
}

createRoot(document.getElementById('signal-app')).render(<App/>);
