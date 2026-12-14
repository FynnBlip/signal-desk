/* Reuse existing operations; navigation itself never starts an audio job. */
if(location.pathname==='/tools.html'){
  document.body.classList.add('independent-tools');
  const tools=[['corpus','语料选择'],['tts','TTS 合成'],['voice','声线聚类'],['channel','信道仿真'],['denoise','降噪处理'],['evaluate','客观评测']];
  const nav=document.querySelector('.side-links');
  nav.innerHTML='<a class="nav-item" href="/setup.html">带我开始</a><p class="nav-label">音频工具 · 按需使用</p>'+tools.map(([id,label])=>`<button class="nav-item" data-tool="${id}" onclick="showView('${id}')">${label}</button>`).join('')+'<a class="nav-item" href="/capture.html">真机采集</a><p class="nav-label">版本比较</p><a class="nav-item" href="/#lab">比较总览</a><a class="nav-item" href="/#run">选择版本与运行</a><a class="nav-item" href="/#loop">复核与决策</a>';
  const rail=document.createElement('nav');
  rail.id='toolJourney';rail.setAttribute('aria-label','音频处理流程');
  rail.innerHTML='<strong>音频处理</strong><span>可从任意一步开始</span><div>'+tools.map(([id,label],i)=>`<button data-tool="${id}" onclick="showView('${id}')">${i+1} ${label}</button>`).join('')+'</div>';
  document.querySelector('main').prepend(rail);
  const descriptions={corpus:'选一段测试文本，后续生成不同音色时复用。',tts:'输入文本、选择音色，再确认生成。',voice:'选择一组已有音频，查看声音分组和代表样本。',channel:'给干净音频加入噪声，模拟通话传输。',denoise:'选择音频和降噪算法，运行后试听效果。',evaluate:'选择一个 WAV 文件夹，获取每段音频的评分。'};
  tools.forEach(([id])=>{
    const subtitle=document.querySelector(`#view-${id} .subtitle`);
    if(subtitle)subtitle.textContent=descriptions[id];
  });
  // A static form label is not evidence that dependencies or inputs are ready.
  document.querySelectorAll('.semantic-state.ready:not([id])').forEach(badge=>{
    badge.className='semantic-state idle';badge.textContent='待配置';
  });
  const originalShowView=showView;
  showView=function(name,anchor,replace=false){
    if(name==='voice'){location.href='/#voice';return;}
    window.dispatchEvent(new Event('toolnavigation'));
    if(name==='overview'||name==='loop'){location.href=name==='loop'?'/#loop':'/#lab';return;}
    const valid=tools.some(([id])=>id===name)?name:'evaluate';
    originalShowView(valid,anchor,replace);
    document.querySelectorAll('[data-tool]').forEach(button=>{
      const active=button.dataset.tool===valid;
      button.classList.toggle('active',active);
      if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    });
  };
  // Keep secondary explanations available without making them the first task.
  document.querySelectorAll('.tool-context-strip').forEach(strip=>{
    const details=document.createElement('details');details.className='tool-context-details';
    const summary=document.createElement('summary');summary.textContent='查看输入与输出';
    strip.before(details);details.append(summary,strip);
  });
  showView(new URLSearchParams(location.search).get('view')||'evaluate',undefined,true);
  if(new URLSearchParams(location.search).get('view')==='evaluate')setEvalMode('directory');
}
