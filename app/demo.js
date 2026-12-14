/* Scripted training examples. No API clients, audio, model inference or formal data. */
(function(){
  'use strict';
  const STORAGE_KEY='signal-desk-operation-demo-v1';
  const scenes=['安静 · 公园','办公室','咖啡厅','食堂','路口 · 交通','地铁 · 高噪'];
  const baseline=[6.4,6.2,5.4,4.6,4.5,3.8];
  const cases={
    improve:{name:'演示候选 B',description:'改善案例',scores:[6.6,6.5,5.8,5.0,4.8,4.0],action:'promote',reason:'六个示例场景均改善，预设检查全部通过。可以练习确认晋级。'},
    regress:{name:'演示候选 C',description:'回退案例',scores:[6.6,6.4,5.5,4.5,4.2,3.2],action:'keep',reason:'安静场景略有改善，但食堂、交通与地铁出现回退。预设检查未通过，建议保留基准。'}
  };
  const initial=()=>({schema:1,candidate:'',phase:'idle',outcome:null,history:[]});
  const hasCase=id=>Object.hasOwn(cases,id);
  function rows(id){return hasCase(id)?scenes.map((name,i)=>({name,baseline:baseline[i],candidate:cases[id].scores[i],delta:Number((cases[id].scores[i]-baseline[i]).toFixed(2))})):[];}
  function meanDelta(id){const values=rows(id);return values.reduce((sum,row)=>sum+row.delta,0)/values.length;}
  function choose(state,id){if(state.phase==='review')throw Error('本轮还在等待决定，请先复核或放弃。');if(!hasCase(id))throw Error('请先选择一个演示候选版本。');return {...state,candidate:id};}
  function start(state){if(!hasCase(state.candidate))throw Error('请先选择一个演示候选版本。');if(state.phase==='review')return state;return {...state,phase:'review',outcome:null};}
  function decide(state,action){
    if(state.phase!=='review'||!hasCase(state.candidate))throw Error('当前没有待确认的示例，请先开始演练。');
    if(action!=='reject'&&action!==cases[state.candidate].action)throw Error('这项决定不符合本例的 Gate，请返回检查依据。');
    return {...state,phase:'decided',outcome:action,history:[...state.history,{candidate:state.candidate,action}].slice(-20)};
  }
  function restore(raw){
    try{
      const s=JSON.parse(raw);if(!s||s.schema!==1||!['idle','review','decided'].includes(s.phase)||!Array.isArray(s.history))return initial();
      if(s.candidate!==''&&!hasCase(s.candidate))return initial();
      const validEntry=e=>e&&hasCase(e.candidate)&&(e.action==='reject'||e.action===cases[e.candidate].action);
      if(s.history.length>20||!s.history.every(validEntry)||s.phase!=='idle'&&!hasCase(s.candidate))return initial();
      if(s.phase==='decided'&&!validEntry({candidate:s.candidate,action:s.outcome}))return initial();
      return {schema:1,candidate:s.candidate,phase:s.phase,outcome:s.phase==='decided'?s.outcome:null,history:s.history.map(e=>({candidate:e.candidate,action:e.action}))};
    }catch{return initial();}
  }
  const actionName=action=>({promote:'晋级候选',keep:'保留基准',reject:'放弃本轮'}[action]||'尚未决定');
  function report(state){return ['# 通话评测实验室 · 操作演示记录','','所有分数和结论均为预设示例，不是模型推理或真实质量证据。','正式基准与实验历史未修改。','',...state.history.map((item,i)=>`${i+1}. 演示基准 A → ${cases[item.candidate].name}：${actionName(item.action)}；示例平均 ΔPQ ${meanDelta(item.candidate).toFixed(2)}`),'','下一步：退出演示，按首次使用指南准备真实音色、噪声及模型。'].join('\n');}
  const model={initial,cases,rows,meanDelta,choose,start,decide,restore,report,STORAGE_KEY};
  if(typeof module!=='undefined'&&module.exports){module.exports=model;return;}

  const $=id=>document.getElementById(id);
  let state=initial(),pending=null;
  try{state=restore(sessionStorage.getItem(STORAGE_KEY));}catch{$('demoStorage').textContent='浏览器未允许保存演练；你仍可完成流程，刷新后会重新开始。';}
  function save(next){state=next;try{sessionStorage.setItem(STORAGE_KEY,JSON.stringify(state));}catch{$('demoStorage').textContent='本次演练暂未保存；你仍可继续，刷新后可能丢失进度。';}}
  const link=(hash,text,primary=false)=>`<a class="${primary?'lab-primary':'lab-secondary'}" href="#${hash}">${text}</a>`;
  const button=(action,text,primary=false)=>`<button type="button" class="${primary?'lab-primary':'lab-secondary'}" data-action="${action}">${text}</button>`;
  const signed=n=>`${n>0?'+':''}${n.toFixed(2)}`;
  function terms(){return '<details class="demo-terms"><summary>基准、候选和 Gate 是什么意思？</summary><dl><dt>Baseline · 当前基准</dt><dd>用来比较的现有版本。本演练从示例 A 开始。</dd><dt>Candidate · 候选版本</dt><dd>你想验证是否更好的新版本。</dd><dt>Gate · 晋级检查</dt><dd>先检查改善与回退风险，再决定可采取的动作。分数提高不会自动晋级。</dd><dt>人工决定</dt><dd>Promote 晋级：将候选作为新基准；Keep 保留：继续用现有基准；Reject 放弃：不采用本轮结果。</dd></dl></details>';}
  function selection(){
    if(state.phase==='review')return '<h1 tabindex="-1">本轮示例等待你的决定</h1><p>当前结果已保留。先查看证据，再采纳建议或放弃本轮，避免覆盖待复核内容。</p><div class="lab-actions">'+link('result','继续查看结果',true)+link('decision','进入人工决策')+'</div>';
    return `<p class="demo-kicker">选择版本 · 无需上传文件</p><h1 tabindex="-1">先练习一次版本决策</h1><p>先选一个案例，再查看候选相对基准的变化。演示立即读取预设结果，不等待真实模型。</p><form id="demoForm"><div class="lab-form-row"><label>当前基准<select disabled><option>演示基准 A</option></select></label><span>→</span><label>候选版本<select id="demoCandidate" required><option value="">请选择演示候选</option>${Object.entries(cases).map(([id,c])=>`<option value="${id}" ${state.candidate===id?'selected':''}>${c.name} · ${c.description}</option>`).join('')}</select></label></div><p id="demoError" role="alert"></p><div class="lab-actions"><button class="lab-primary" type="submit">开始演示比较</button><a class="lab-secondary" href="setup.html">准备真实评测 ↗</a></div></form>${terms()}`;
  }
  function empty(){return '<div class="demo-empty"><h1 tabindex="-1">还没有演示结果</h1><p>先选择一个候选案例。无需 Key、模型或文件。</p><div class="lab-actions">'+link('choose','选择示例版本',true)+'</div></div>';}
  function result(){
    if(state.phase==='idle')return empty();
    const c=cases[state.candidate],r=rows(state.candidate);
    return `<p class="demo-kicker">示例已载入 · 6 / 6 个预设场景 · 未运行模型</p><h1 tabindex="-1">${c.action==='promote'?'示例结论：候选有改善':'示例结论：暂时保留基准'}</h1><p>${c.reason}</p><div class="demo-summary"><span>演示基准 A → ${c.name} · 预设平均 ΔPQ</span><strong>${signed(meanDelta(state.candidate))}</strong><span>ΔPQ = 候选 − 基准；正数表示本例分数提高。</span></div><h2>先看哪些场景发生变化</h2><p>以下均为教学设定值。点“证据”查看具体差异。</p><div class="lab-table-wrap"><table class="demo-table"><caption>示例 PQ · 非模型推理结果</caption><thead><tr><th>场景</th><th>基准 A</th><th>候选</th><th>变化 ΔPQ</th><th>依据</th></tr></thead><tbody>${r.map((row,i)=>`<tr><td>${row.name}</td><td>${row.baseline.toFixed(2)}</td><td>${row.candidate.toFixed(2)}</td><td>${signed(row.delta)} · ${row.delta<0?'回退':'改善'}</td><td><a href="#evidence-${i}" aria-label="查看${row.name}示例证据">证据 →</a></td></tr>`).join('')}</tbody></table></div><div class="lab-actions">${link('decision',state.phase==='review'?'进入 Gate 与人工决策':'查看演示决定',true)}${link('choose','返回版本选择')}</div>`;
  }
  function evidence(index){
    if(state.phase==='idle')return empty();
    const row=rows(state.candidate)[index];if(!row)return result();
    return `<p class="demo-kicker">示例证据 · 无真实音频</p><h1 tabindex="-1">${row.name}：${row.delta<0?'候选发生回退':'候选分数改善'}</h1><div class="demo-summary"><span>演示基准 A ${row.baseline.toFixed(2)} → ${cases[state.candidate].name} ${row.candidate.toFixed(2)}</span><strong>ΔPQ ${signed(row.delta)}</strong></div><p>${row.delta<0?'这条反例说明：不能只看平均分。需要定位失败场景、试听差异，再检查是否满足晋级条件。':'这一场景的预设分数提高，但单个场景不足以判断是否晋级。还要查看其他场景和 Gate。'}</p><details class="demo-evidence"><summary>这条“证据”是什么？</summary><p>它是随代码提供的教学数值，不对应任何实际通话、模型输出或用户录音。演示不提供伪装成真实样本的试听。</p><p>在正式评测中，此处应检查同一通话的基准/候选评分及盲听 A/B 音频。</p></details><div class="lab-actions">${link('result','返回六场景结果')}${link('decision','进入 Gate 与人工决策',true)}</div>`;
  }
  function decision(){
    if(state.phase==='idle')return empty();
    const c=cases[state.candidate],positive=meanDelta(state.candidate)>0,noRegression=rows(state.candidate).every(row=>row.delta>=0);
    if(state.phase==='decided')return `<p class="demo-kicker">演练已完成 · 正式历史未修改</p><h1 tabindex="-1">已记录演示决定：${actionName(state.outcome)}</h1><p>${state.outcome==='promote'?`本次演练采用 ${c.name} 作为新基准。`:state.outcome==='keep'?'本次演练继续使用基准 A，候选未晋级。':'本次演练放弃临时结果，基准 A 不变。'}</p><p>你已经走完“选择版本 → 查看变化与证据 → Gate → 人工决定”。下一步可准备真实素材，取得真实模型分数并试听。</p><div class="lab-actions"><a class="lab-primary" href="setup.html">准备第一次真实比较 ↗</a>${button('restart','换一个案例重练')}${link('history','查看演练记录')}</div>`;
    return `<p class="demo-kicker">人工决定 · 演示基准 A → ${c.name}</p><h1 tabindex="-1">${c.action==='promote'?'示例建议：晋级候选':'示例建议：保留基准'}</h1><p>${c.reason}</p><section class="lab-explain"><h2>Gate · 为什么给这个建议？</h2><p>以下两项是演示的简化检查。正式评测还会检查统计显著性、样本覆盖、极端场景和听审证据，不能用这两条代替正式 Gate。</p><ul><li class="${positive?'demo-result':'demo-warning'}">${positive?'通过':'未通过'} · 示例平均 ΔPQ &gt; 0：${signed(meanDelta(state.candidate))}</li><li class="${noRegression?'demo-result':'demo-warning'}">${noRegression?'通过':'未通过'} · 六个示例场景均无回退：${rows(state.candidate).filter(row=>row.delta<0).length} 个回退场景</li></ul></section><div class="lab-actions">${button(c.action,'演示：'+actionName(c.action),true)}${button('reject','演示：放弃本轮')}${link('result','返回检查证据')}</div><p class="demo-actions-note">操作会再确认一次。听审与正式晋级仍需要真实模型结果和人工判断。</p>${terms()}`;
  }
  function historyView(){return `<p class="demo-kicker">仅本标签页 · 最多保留 20 次演练</p><h1 tabindex="-1">演练记录</h1>${state.history.length?`<div class="lab-prose-list">${state.history.map((e,i)=>`<article><h2>第 ${i+1} 次 · ${cases[e.candidate].description}</h2><p>演示基准 A → ${cases[e.candidate].name} · ${actionName(e.action)}</p><span>预设示例，不能作为版本发布或质量证据。</span></article>`).join('')}</div><div class="lab-actions">${button('export','下载演示记录')}${button('restart','从基准 A 重新演练')}</div><p id="demoDownloadStatus" role="status"></p>`:'<p>还没有演练记录。完成一次人工决定后，它会出现在这里。</p><div class="lab-actions">'+link('choose','开始第一次演练',true)+'</div>'}`;}
  function render(focus=true){
    const route=location.hash.slice(1)||'choose';
    $('labPanel').innerHTML=route==='choose'?selection():route==='decision'?decision():route==='history'?historyView():route.startsWith('evidence-')?evidence(Number(route.slice(9))):result();
    document.querySelectorAll('.side-links a').forEach(a=>{const active=a.getAttribute('href')==='#'+(route.startsWith('evidence-')?'result':route);a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    document.querySelectorAll('.demo-steps span').forEach((el,i)=>{if(i===(route==='choose'?0:route==='result'||route.startsWith('evidence-')?1:2))el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');});
    $('demoForm')?.addEventListener('submit',event=>{event.preventDefault();try{save(start(choose(state,$('demoCandidate').value)));location.hash='result';}catch(error){$('demoError').textContent=error.message;}});
    if(focus){$('labPanel').querySelector('h1')?.focus();window.scrollTo(0,0);}
  }
  $('labPanel').addEventListener('click',event=>{
    const action=event.target.closest('[data-action]')?.dataset.action;if(!action)return;
    if(action==='restart'){if(state.phase==='review'){location.hash='decision';return;}save({...initial(),history:state.history});if(location.hash==='#choose')render();else location.hash='choose';return;}
    if(action==='export'){
      try{const url=URL.createObjectURL(new Blob([report(state)],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='DEMO-NOT-QUALITY-EVIDENCE.md';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);$('demoDownloadStatus').textContent='演示记录已交给浏览器下载；文件中保留预设示例声明。';}catch{$('demoDownloadStatus').textContent='下载失败，演练记录仍保留。请重新点击下载。';}return;
    }
    if(state.phase!=='review')return;
    pending=action;$('demoConfirmTitle').textContent='确认演示：'+actionName(action);$('demoConfirmText').textContent=action==='promote'?`本次演练将采用 ${cases[state.candidate].name} 为基准。`:action==='keep'?'本次演练将保留基准 A，候选不晋级。':'仅放弃这次演练的临时结果，保留基准 A。';$('demoConfirm').showModal();
  });
  $('demoDismiss').addEventListener('click',()=>{$('demoConfirm').close();pending=null;});
  $('demoConfirm').addEventListener('cancel',()=>{pending=null;});
  $('demoCommit').addEventListener('click',()=>{if(!pending)return;save(decide(state,pending));pending=null;$('demoConfirm').close();render();});
  window.addEventListener('hashchange',()=>{if($('demoConfirm').open){$('demoConfirm').close();pending=null;}render();});
  render(false);
})();
