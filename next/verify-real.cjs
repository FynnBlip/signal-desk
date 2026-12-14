// Complete and document a specific pending real run in the isolated local workspace.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

const base=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';
const runId=process.env.SIGNAL_DESK_REAL_RUN_ID;
const output=path.join(__dirname,'.runtime','screenshots','real');
const themes=[['white','暖白'],['dark','深色']];

async function play(page,name){
  await page.locator(`audio[aria-label="${name}"]`).evaluate(el=>el.play());
  await page.waitForFunction(label=>document.querySelector(`audio[aria-label="${label}"]`)?.currentTime>.1,name);
}

(async()=>{
  assert(runId,'Set SIGNAL_DESK_REAL_RUN_ID to the run being verified');
  const workspace=await fetch(base+'/api/next/workspace').then(r=>r.json());
  assert.equal(workspace.profile,'local');
  assert.match(workspace.data_path,/\.runtime[/\\]local[/\\]data$/i);
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(base+'/#progress');
    const request=async url=>page.evaluate(path=>fetch(path).then(r=>r.json()),url);
    let job=await request('/api/loop/job');
    assert.equal(job.run_id,runId);
    if(job.state==='running'){
      await page.getByRole('progressbar').waitFor();
      await page.screenshot({path:path.join(output,'progress.png'),fullPage:true});
    }
    while(job.state==='running'){
      await new Promise(resolve=>setTimeout(resolve,4000));
      job=await request('/api/loop/job');
      assert.equal(job.run_id,runId);
      console.log(job.state,job.stage,job.done,job.total,job.message);
    }
    assert.equal(job.state,'done',job.message);
    const result=job.result;
    assert.equal(result.run_id,runId);
    assert.equal(result.evidence_tier,'synthetic_tts');
    assert.equal(result.rows.length,156);
    const findRegression=row=>Number.isFinite(row.baseline_pq)&&Number.isFinite(row.candidate_pq)&&row.candidate_pq<row.baseline_pq;
    const matching=result.rows.filter(row=>findRegression(row)&&result.blind_pairs.some(x=>x.stem===row.stem));
    assert(matching.length,'The verified run must have a playable regressed sample');
    const sample=matching.find(row=>row.scene_id==='TMETRO')||matching[0];
    console.log('REGRESSION',sample.scene_id,sample.stem,sample.baseline_pq,sample.candidate_pq);
    await page.getByRole('link',{name:'查看结果并复核'}).click();
    await filter(page,sample);
    await play(page,'音频 A');
    await page.getByRole('button',{name:'放大波形',exact:true}).first().click();
    await page.waitForFunction(()=>document.querySelector('.audio-waveform canvas')?.getContext('2d').getImageData(0,0,440,52).data.some((v,i)=>i%4===3&&v>0));
    await page.getByRole('button',{name:'缩小波形',exact:true}).click();
    await play(page,'音频 B');
    await page.getByRole('button',{name:'听感持平'}).click();
    await page.getByText('已记录这条样本的听感').waitFor();
    assert(await page.getByRole('heading',{name:'判定依据'}).isVisible());
    await page.getByRole('button',{name:'确认判定并归档'}).click();
    await page.getByRole('button',{name:'确认归档',exact:true}).click();
    await page.getByRole('heading',{name:'实验历史',level:1}).waitFor();
    const archive=await request('/api/loop/archive');
    const status=await request('/api/loop/status');
    const archived=[...archive.rounds,...status.rounds].find(x=>x.run_id===runId);
    assert(archived,'Current run missing from archived history');
    const round=page.locator('.history-row').filter({hasText:`第 ${archived.round} 轮`});
    await round.getByRole('link',{name:'打开结果'}).click();
    await filter(page,sample);
    await play(page,'候选版本');
    await page.locator('audio').evaluateAll(players=>players.forEach(p=>{p.pause();p.currentTime=0;}));
    for(const [theme,label] of themes){
      if(await page.getByRole('button',{name:'切换到'+label}).isVisible())await page.getByRole('button',{name:'切换到'+label}).click();
      await page.locator(`[data-desk-theme="${theme}"]`).waitFor();
      await page.screenshot({path:path.join(output,`${theme}.png`),fullPage:true});
    }
    assert.deepEqual(errors,[]);
    const evidence={dataPath:workspace.data_path, runId, round:archived.round, experimentId:archived.experiment_id,
      baseline:archived.baseline,candidate:archived.candidate,scene:sample.scene_id,stem:sample.stem,
      baselinePQ:sample.baseline_pq,candidatePQ:sample.candidate_pq,rows:result.rows.length,
      regressions:result.rows.filter(findRegression).length,decision:result.decision.action,historyUrl:page.url()};
    fs.writeFileSync(path.join(output,'evidence.json'),JSON.stringify(evidence,null,2));
    console.log('PASS REAL',JSON.stringify(evidence));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

async function filter(page,sample){
  const group=page.getByRole('radiogroup',{name:'筛选结果'});
  await group.getByText('回退',{exact:true}).click();
  await page.getByRole('textbox',{name:'搜索场景、音色或样本'}).fill(sample.stem);
  await page.locator('.result-list tbody tr').first().waitFor();
  assert.equal(await page.locator('.result-list tbody tr').count(),1);
}
