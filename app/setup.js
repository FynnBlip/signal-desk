/* Read-only checks: visiting a step never completes it. */
const steps=['voice','noise','dut','evaluator','run'];
let preparationState=null;
function showStep(){
  const key=location.hash.slice(1),index=steps.indexOf(key),preparing=index>=0;
  document.getElementById('welcome').hidden=preparing;
  document.getElementById('preparation').hidden=!preparing;
  steps.forEach(id=>{document.getElementById(id).hidden=id!==key;});
  document.querySelectorAll('nav a').forEach(a=>{
    if(a.hash==='#'+key)a.setAttribute('aria-current','step');else a.removeAttribute('aria-current');
  });
  document.getElementById('stepBack').disabled=index<=0;
  document.getElementById('stepNext').disabled=index===steps.length-1;
  document.getElementById('stepCount').textContent=preparing?`准备项目 ${index+1} / ${steps.length}`:'';
  const ready=preparationState?.readiness?.[key];
  document.getElementById('activeResource').textContent=key==='run'?(preparationState?.ready?'素材已检测到 · 可以进入版本选择':'开始前请确认前四项素材'):ready===true?'已检测到 · 可查看配置或选择其他项目':ready===false?'待准备 · 完成后点击「重新检查」':'尚未确认本机状态';
}
function moveStep(delta){
  const index=Math.max(0,steps.indexOf(location.hash.slice(1)));
  location.hash=steps[Math.max(0,Math.min(steps.length-1,index+delta))];
}
async function checkPreparation(){
  const button=document.getElementById('recheck');button.disabled=true;
  document.getElementById('checkMessage').textContent='正在检查本机素材…';
  try{
    const response=await fetch('/api/loop/status',{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    const state=await response.json();
    if(!state.benchmark?.readiness)throw Error('Missing readiness');
    preparationState=state.benchmark;
    const count=steps.slice(0,4).filter(key=>preparationState.readiness[key]===true).length;
    const summary=count===4?'4 项素材已检测到，可以开始比较':`已检测到 ${count} / 4 项素材`;
    document.getElementById('resourceSummary').textContent=summary;
    document.getElementById('checkMessage').textContent=summary;
    document.querySelectorAll('[data-resource]').forEach(el=>{
      const key=el.dataset.resource,ready=key==='run'?preparationState.ready:preparationState.readiness[key];
      el.dataset.ready=String(ready===true);el.textContent=key==='run'?(ready?'可进入':'待准备'):(ready?'已检测':'缺少');
    });
    const next=steps.slice(0,4).find(key=>!preparationState.readiness[key])||'run';
    const entry=document.getElementById('prepareEntry');entry.href='#'+next;entry.innerHTML=count===4?'选择比较版本 <span>→</span>':'继续准备 <span>→</span>';
  }catch(error){
    preparationState=null;
    document.getElementById('resourceSummary').textContent='暂时无法读取状态，可先查看准备步骤';
    document.getElementById('checkMessage').textContent='连接失败，请确认服务已启动后重试。';
    document.querySelectorAll('[data-resource]').forEach(el=>{el.textContent='待检查';el.dataset.ready='false';});
    const entry=document.getElementById('prepareEntry');entry.href='#voice';entry.textContent='查看准备步骤 →';
  }finally{button.disabled=false;showStep();}
}
document.getElementById('stepBack').onclick=()=>moveStep(-1);
document.getElementById('stepNext').onclick=()=>moveStep(1);
document.getElementById('recheck').onclick=checkPreparation;
window.addEventListener('hashchange',showStep);
window.addEventListener('pageshow',checkPreparation);
showStep();
