// Exercises the isolated local app. Capture uses Chromium's synthetic microphone.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');

(async()=>{
  const base=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge',
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try{
    const page=await browser.newPage({permissions:['microphone'],acceptDownloads:true});
    page.setDefaultTimeout(8000);
    const exceptions=[];
    page.on('pageerror',e=>exceptions.push(e.message));
    await page.goto(base+'/#capture');
    const open=page.getByRole('button',{name:'打开麦克风，检查电平'});
    assert(await open.isDisabled());
    await page.getByRole('checkbox',{name:/录音者已知情/}).check();
    await open.click();
    for(let i=0;i<2;i++){
      if(i===1){
        await page.getByRole('combobox',{name:'录音脚本'}).click();
        await page.getByRole('option',{name:/^p2/}).click();
      }
      await page.getByRole('button',{name:'开始这一段'}).click();
      await page.getByText('正在录制当前段。',{exact:true}).waitFor();
      await page.waitForTimeout(1200);
      await page.getByRole('button',{name:'停止这一段'}).click();
      await page.getByText(/已收到停止确认/).waitFor();
    }
    await page.getByRole('button',{name:'封存本次采集'}).click();
    await page.getByText('采集已封存。',{exact:true}).waitFor();
    const result=JSON.parse(await page.locator('pre.capture-inspection').textContent());
    assert.equal(result.segments.length,2);
    assert.equal(result.integrity.complete,true);
    assert.equal(result.loop_vote_allowed,false);
    await play(page,'已封存录音');

    await page.goto(base+'/#voice');
    await page.getByRole('combobox',{name:'试听音色'}).waitFor();
    await page.waitForFunction(()=>document.querySelectorAll('.voice-point').length>=25);
    await page.getByRole('combobox',{name:'PCA 投影'}).click();
    await page.getByRole('option',{name:'PC1 × PC3'}).click();
    await page.locator('.voice-point').first().click();
    await play(page,'声线音频');
    await page.getByText('声线回归',{exact:true}).click();
    await page.locator('table[aria-label="音色集变化"] tbody tr').first().waitFor();

    await page.goto(base+'/#benchmark');
    const evidenceRows=page.getByRole('table',{name:'四版本证据样本'}).locator('tbody tr');
    await evidenceRows.first().waitFor();
    const status=await (await page.request.get(base+'/api/loop/status')).json();
    const benchmark=status.benchmark_run;
    assert(benchmark?.samples>0);
    const sample=status.version_summary.raw_evidence[0];
    assert.equal(status.version_summary.raw_evidence.length,benchmark.samples);
    await page.getByRole('textbox',{name:'搜索场景或音色'}).fill(sample.stem);
    assert.equal(await evidenceRows.count(),1);
    for(const label of ['干净语音','退化输入','V1','V2','V3','V4']){
      await play(page,label);
    }

    await page.goto(base+'/#demo');
    await page.getByText('回退案例',{exact:true}).click();
    await page.getByRole('button',{name:'开始演练'}).click();
    await page.getByRole('button',{name:'保留基准'}).click();
    await page.getByRole('button',{name:'确认决定'}).click();
    await page.getByText('回退案例 · 保留基准').waitFor();
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:'下载演练记录'}).click();
    assert.equal((await download).suggestedFilename(),'signal-desk-demo.md');

    await page.goto(base+'/#history');
    await page.getByRole('button',{name:'预览实验报告'}).click();
    await page.getByRole('dialog',{name:'实验报告'}).getByText('查看报告正文').waitFor();

    await page.goto(base+'/#evaluate');
    await page.getByText('AudioBox 评分设置',{exact:true}).click();
    await page.getByRole('combobox',{name:'综合分'}).click();
    await page.getByRole('option',{name:'自定义权重'}).click();
    await page.getByRole('spinbutton',{name:'PQ 权重'}).waitFor();
    assert.deepEqual(exceptions,[]);
    console.log(`PASS capture, cohort projection and playback, regression ledger, ${benchmark.samples} benchmark rows and six audio tracks, demo, report and evaluation settings`);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

async function play(page,label){
  await page.locator(`audio[aria-label="${label}"]`).evaluate(el=>el.play());
  await page.waitForFunction(name=>document.querySelector(`audio[aria-label="${name}"]`)?.currentTime>.1,label);
}
