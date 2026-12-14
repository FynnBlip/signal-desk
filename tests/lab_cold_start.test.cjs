// User recovery contracts. Run real frontend functions with isolated transport/DOM.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function harness(){
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',hidden:false,dataset:{},disabled:false,setAttribute(){},classList:{toggle(){}}});return elements.get(id);};
 const c=vm.createContext({console,AbortController,setTimeout,clearTimeout,document:{getElementById:el,querySelector:()=>el('switch'),querySelectorAll:()=>[],addEventListener(){}},location:{hash:''},history:{pushState(){}},window:{scrollTo(){}},setInterval(){},fetch(){throw Error('Unexpected network');}});
 vm.runInContext(fs.readFileSync('app/lab.js','utf8'),c);return {el,run:s=>vm.runInContext(s,c)};
}
(async()=>{
 {
  const {run,el}=harness();run(`fetch=()=>new Promise(()=>{});globalThis.request=labRequest;labGet=url=>request(url,{},r=>r.json(),5)`);
  await run('labRefresh()');assert.equal(run('labBusy'),false);assert.equal(el('labConnection').hidden,false);assert.match(el('labConnection').innerHTML,/读取超时/);assert.match(el('labConnection').innerHTML,/启动.bat/);
  run(`fetch=async url=>({ok:true,json:async()=>url.endsWith('/status')?{workspace_mode:'blank',benchmark:{ready:false,readiness:{}}}:{state:'idle'}})`);
  await run('labRefresh()');assert.equal(el('labConnection').hidden,true);assert.equal(run('labConnectionError'),false);
 }
 {
  const {run}=harness();run(`fetch=async()=>({ok:false,status:500,json:async()=>{throw SyntaxError('HTML response')}})`);
  await assert.rejects(run(`labPost('/api/loop/run',{})`),/HTTP 500/);
  run(`fetch=async()=>({ok:false,status:422,json:async()=>({detail:[{msg:'Field required'}]})})`);
  await assert.rejects(run(`labPost('/api/loop/run',{})`),/输入信息不完整/);
  run(`fetch=async()=>({ok:true,json:async()=>new Promise(()=>{})})`);
  await assert.rejects(run(`labRequest('/api/loop/run',{method:'POST'},r=>r.json(),5)`),/可能已提交/);
 }
 {
  const {run,el}=harness();run(`labData={status:{experiment_id:'e',baseline:'v1',benchmark:{ready:true}},job:{state:'idle'}};globalThis.posts=0;labPost=async()=>{posts++;return {status:'ok'}}`);
  el('labBaseline').value='v1';el('labCandidate').value='';await run('labSubmitRun({preventDefault(){}})');assert.equal(run('posts'),0);assert.match(el('labRunFeedback').textContent,/请选择/);
  run(`labData.job={state:'running',cancel_requested:true,stage:'evaluate',done:2,total:10};labRunStatus()`);
  assert.match(el('labRunStatus').innerHTML,/正在安全停止/);assert.match(el('labRunStatus').innerHTML,/等待当前处理单元结束/);assert.doesNotMatch(el('labRunStatus').innerHTML,/onclick="labCancel/);
 }
 {
  const {run,el}=harness();run(`labRequest=async()=>{throw Error('离线')}`);const button={disabled:false};
  run('globalThis.downloadButton={disabled:false}');await run(`labDownload('xlsx',downloadButton)`);assert.equal(run('downloadButton.disabled'),false);assert.match(el('labDownloadStatus').textContent,/下载失败.*当前报告仍保留/);
  const html=run(`labReadiness({ready:false,readiness:{voice:false,noise:false,dut:true,evaluator:false}})`);for(const section of ['voice','noise','dut','evaluator'])assert.ok(html.includes('/setup.html#'+section));
 }
 console.log('PASS: stalled headers/body timeout, offline recovery, readable 500/422, empty candidate no writes, cancellation acknowledgement, download retry, targeted preparation');
})().catch(e=>{console.error(e);process.exitCode=1});
