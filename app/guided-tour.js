/* Contextual, opt-in guidance. It highlights controls; it never activates them. */
(()=>{
 const routes={
  channel:[['#view-channel .noise-grid','选择噪声场景','颜色区分场景；点击启用或跳过，也可以先试听。'],['#chInput','选择输入音频','选一段已有语音。长文件名可以展开列表查看。'],['#chBandwidth','选择通话带宽','不确定时先保留默认宽带。'],['#chBtn','准备好再运行','点击这里施加信道，结果会显示在页面下方。']],
  evaluate:[['#evalModeSeg','选择评测方式','自己的 WAV 文件夹选「目录评测」。'],['#evalFolderRow','指定音频位置','填写本机目录，或选择已有音频目录。'],['#evBtn','开始评分','确认输入后再运行，完成后在下方查看结果。']],
  tts:[['#ttsText','输入要说的话','先用一句短文本试听效果。'],['#voiceGrid','选择声音','先选音色；试听与合成可能调用已配置的服务。'],['#ttsBtn','确认后合成','确认文本和音色，再点击合成。引导不会代你调用服务。']],
  denoise:[['#dnInput','选择待处理音频','选择信道仿真产生的音频。'],['#dnModel','选择降噪算法','优先使用已就绪的算法。'],['#dnBtn','运行并试听','运行后对比输入与输出，听人声是否更清楚。']],
  corpus:[['#items','挑选测试文本','保留你要测的语句，也可以添加自己的文本。'],['#genBtn','保存语料','确认文本后保存，供后续语音合成使用。']],
  voice:[['#labCohortSelect','选择声线资源','选择一组已聚类的音色。没有素材时先准备音频。'],['#voiceSpace','用位置观察声线','每个点是一种音色，拖动可旋转；点击音色查看试听入口。'],['.voice-legend','用颜色筛选','C1–C4 对应不同声线簇。点击一簇聚焦，点「显示全部」恢复。']],
  welcome:[['.audio-task','先选你要做的事','处理单段或一组音频，从这里进入；下面可以直达具体工具。'],['.compare-task','需要验证版本时','这里显示本机实际缺项，点击继续准备会带你补齐。'],['.try-demo','也可以先体验','没有素材或 Key 时，先用演示熟悉比较过程。']],
  preparation:[['.prep-sidebar','先看缺什么','已检测和缺少来自本机检查；浏览步骤不会把缺项变成完成。'],['section:not([hidden]) .step-action','只做当前这一步','点击按钮进入实际操作，返回后重新检查。'],['#recheck','更新准备状态','完成配置后点击这里，重新读取本机状态。']],
  run:[['#labRunReadiness','先检查素材','缺项旁的入口会打开对应的准备步骤。'],['#labRunConfiguration','选择比较版本','在这里检查当前基准和候选版本，准备就绪后可以开始评测。']],
  history:[['.lab-history-round','查阅一轮实验','展开轮次可查看判定和场景评分。']],
  loop:[['#labPanel','试听复核','新结果生成后，可在这里试听并确认判定。']],
  lab:[['#labLive','查看比较进展','这里会显示当前任务或最近一次比较的结果。'],['#labReadiness','先检查实验条件','缺少的素材会给出准备入口。']]
 };
 const launcher=document.createElement('button');launcher.id='tourLauncher';launcher.type='button';launcher.textContent='? 操作指引';launcher.setAttribute('aria-label','打开当前页面操作指引');(document.querySelector('.workspace main')||document.body).append(launcher);
 const spotlight=document.createElement('div');spotlight.id='tourSpotlight';spotlight.hidden=true;spotlight.setAttribute('aria-hidden','true');
 const bubble=document.createElement('section');bubble.id='tourBubble';bubble.hidden=true;bubble.setAttribute('role','dialog');bubble.setAttribute('aria-label','操作指引');
 bubble.innerHTML='<div class="tour-top"><span id="tourCount"></span><button type="button" id="tourClose" aria-label="关闭操作指引">跳过 ×</button></div><h2 id="tourTitle"></h2><p id="tourText"></p><div class="tour-actions"><button type="button" id="tourBack">上一步</button><button type="button" id="tourNext">下一步 →</button></div>';
 document.body.append(spotlight,bubble);
 let active=[],index=0,returnFocus=null,target=null;
 const visible=el=>el&&el.getClientRects().length>0;
 function close(){spotlight.hidden=bubble.hidden=true;target=null;if(returnFocus?.isConnected)returnFocus.focus();}
 function position(){
  if(!target||bubble.hidden)return;
  if(!visible(target)){close();return;}
  const r=target.getBoundingClientRect(),w=Math.min(320,innerWidth-24),h=bubble.offsetHeight;
  Object.assign(spotlight.style,{left:r.left-5+'px',top:r.top-5+'px',width:r.width+10+'px',height:r.height+10+'px'});
  const below=r.bottom+16,top=below+h<=innerHeight-12?below:Math.max(12,r.top-h-16);
  Object.assign(bubble.style,{width:w+'px',left:Math.max(12,Math.min(r.left,innerWidth-w-12))+'px',top:Math.min(top,Math.max(12,innerHeight-h-12))+'px'});
 }
 function show(){
  const step=active[index];target=document.querySelector(step[0]);
  if(!visible(target)){close();return;}
  document.getElementById('tourCount').textContent=`${index+1} / ${active.length}`;
  document.getElementById('tourTitle').textContent=step[1];document.getElementById('tourText').textContent=step[2];
  document.getElementById('tourBack').disabled=index===0;document.getElementById('tourNext').textContent=index===active.length-1?'完成指引':'下一步 →';
  spotlight.hidden=bubble.hidden=false;target.scrollIntoView({block:'center',behavior:'instant'});position();document.getElementById('tourNext').focus({preventScroll:true});
 }
 launcher.onclick=()=>{
  const view=new URLSearchParams(location.search).get('view')||location.hash.slice(1)||'lab';
  const key=location.pathname==='/setup.html'?(!document.getElementById('welcome').hidden?'welcome':'preparation'):view;
  active=(routes[key]||routes.lab).filter(step=>visible(document.querySelector(step[0])));
  if(!active.length)return;
  returnFocus=document.activeElement;index=0;show();
 };
 document.getElementById('tourClose').onclick=close;document.getElementById('tourBack').onclick=()=>{if(index>0){index--;show();}};
 document.getElementById('tourNext').onclick=()=>{if(index===active.length-1)close();else{index++;show();}};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!bubble.hidden){e.preventDefault();close();}});
 window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
 for(const event of ['hashchange','popstate','toolnavigation'])window.addEventListener(event,close);
})();
