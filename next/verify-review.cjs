// No writes. Use the existing local ledger and actual audio to verify deep links and transport.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';

(async()=>{
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:940}});
    page.setDefaultTimeout(10000);
    const errors=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.url().includes('/api/'))requests.push(r.url());});
    const overview=await (await page.request.get(base+'/api/next/overview')).json();
    const latest=overview.rounds[0],focus=latest.metrics.focus;
    assert(focus?.stem,'需要一轮包含回退且有音频的评测');
    // Keep the archive navigation scenario independent of a live user review.
    // This override is confined to the test browser. All audio and history are real.
    if((await (await page.request.get(base+'/api/next/job')).json()).result){
      await page.route('**/api/next/job',route=>route.fulfill({json:{state:'idle'}}));
    }
    await page.goto(base);
    await page.getByRole('button',{name:'跳过引导'}).click();
    await page.locator('.jump-sample').waitFor();
    await page.locator('.voice-point').first().waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({path:'.runtime/workbench.png',fullPage:true});
    await page.locator('.jump-sample').click();
    const panel=page.locator('.evidence-detail');
    await panel.waitFor();
    assert((await panel.innerText()).includes(focus.voice_name||focus.stem));
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.track audio')).every(a=>a.readyState>=1));
    await page.locator('.wave-lane').first().click({position:{x:100,y:10}});
    await page.getByRole('button',{name:'播放基准版本'}).click();
    await page.waitForFunction(()=>document.querySelector('.track audio').currentTime>1);
    const tracks=page.locator('.track');
    const readTracks=()=>tracks.evaluateAll(rows=>rows.map(row=>{
      const audio=row.querySelector('audio');
      return {paused:audio.paused,time:audio.currentTime,slider:Number(row.querySelector('input').value),
        fill:row.querySelector('.wave-lane').style.getPropertyValue('--elapsed'),label:row.querySelector('time').innerText};
    }));
    const [first,untouched]=await readTracks();
    assert(first.slider>0&&first.time>1);
    assert(untouched.paused&&untouched.time===0&&untouched.slider===0&&untouched.fill==='0%');
    await page.getByRole('button',{name:'播放候选版本'}).click();
    await page.waitForFunction(()=>!document.querySelectorAll('.track audio')[1].paused);
    await page.waitForFunction(()=>document.querySelectorAll('.track input')[1].valueAsNumber>0);
    const [stopped,second]=await readTracks();
    assert(stopped.paused&&!second.paused&&second.time<first.time);
    assert(Math.abs(stopped.time-stopped.slider)<.02);
    await page.waitForFunction(()=>document.querySelectorAll('.track audio')[1].currentTime>.85);
    assert.deepEqual((await readTracks())[0],stopped,'B playback changed the paused A track');
    await page.getByRole('button',{name:'暂停候选版本'}).click();
    await tracks.nth(1).locator('input').press('Home');
    assert.deepEqual((await readTracks())[0],stopped,'B seek changed A');
    await page.getByRole('button',{name:'播放基准版本'}).click();
    await page.waitForFunction(t=>document.querySelector('.track audio').currentTime>t+.15,stopped.time);
    const [resumed,resting]=await readTracks();
    assert(resumed.time<stopped.time+1&&resting.time===0&&resting.fill==='0%');
    await page.getByRole('button',{name:'暂停基准版本'}).click();
    await page.screenshot({path:'.runtime/compare.png',fullPage:true});
    await page.getByRole('button',{name:'下一条'}).click();
    assert(!(await panel.innerText()).includes(focus.voice_name||focus.stem));
    await page.goBack();
    await page.locator('.scene-chart button').last().click();
    await panel.waitFor();
    const selected=latest.scenes.at(-1);
    assert.equal(await page.locator('.sample-id').count(),selected.count);
    assert((await panel.innerText()).includes(selected.label));
    await page.goto(base+'/#history');
    await page.getByRole('textbox',{name:'搜索历史'}).fill(latest.time.slice(0,10));
    await page.locator('.history-row').first().waitFor();
    await page.goto(base+'/#configure');
    await page.getByRole('button',{name:'启动评测'}).waitFor();
    await page.locator('.snr-list b').first().waitFor();
    await page.screenshot({path:'.runtime/setup.png',fullPage:true});
    await page.goto(base+'/#benchmark');
    await page.getByRole('table',{name:'四版本证据样本'}).waitFor();
    assert.equal(await page.locator('audio').count(),6);
    await page.getByRole('combobox',{name:'分数显示'}).click();
    await page.getByRole('option',{name:'相对 V2 的分差'}).click();
    assert.equal(await page.locator('.heatmap tbody tr:first-child td:nth-child(3)').innerText(),'0.000');
    await page.screenshot({path:'.runtime/paper-board.png',fullPage:true});
    await page.locator('.heatmap button').last().click();
    assert.equal(await page.locator('.benchmark-evidence tbody tr').count(),26);
    await page.getByRole('button',{name:/清除筛选/}).click();
    assert.equal(await page.locator('.benchmark-evidence tbody tr').count(),156);
    await page.setViewportSize({width:390,height:844});
    await page.goto(base);
    await page.locator('.jump-sample').click();
    await page.getByRole('dialog',{name:'样本音频证据'}).waitFor();
    await page.waitForTimeout(450);
    await page.screenshot({path:'.runtime/phone.png'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert(!requests.some(url=>/\/api\/loop\/(status|archive|job)$/.test(url)));
    assert.deepEqual(errors,[]);
    console.log('PASS: real worst sample and scene links, independent A/B play, seek and resume, archive search, setup, benchmark, mobile evidence');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
