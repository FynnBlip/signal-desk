// Current served lab entry. GET only; writes blocked, no inference.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1380,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>r.request().method()==='GET'?r.continue():r.abort());
 try{
  await page.goto(process.env.SIGNAL_DESK_TEST_URL||'http://127.0.0.1:8090/');
  await page.locator('#labCharts .lab-scene').first().waitFor();
  assert.equal(await page.locator('#labCharts .lab-scene').count(),6);
  assert.equal(await page.locator('script[src*="lab.js"]').count(),1);
  assert.equal(await page.locator('script[src*="workbench.js"]').count(),0);
  await page.locator('#labLive .astryx-button').first().waitFor();
  await page.locator('#scoreMode').getByText('四版本基准',{exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get('comparison'),'versions');
  await page.locator('#scoreMode').getByText(/最近比较|本轮比较/).click();
  assert.equal(new URL(page.url()).searchParams.get('comparison'),'round');
  await page.getByRole('button',{name:'配置与运行',exact:true}).click();
  await page.locator('#labRunForm').waitFor({state:'attached'});
  if(!await page.locator('#labRunForm').isVisible())await page.locator('#labRunConfiguration > summary').click();
  assert.equal(await page.getByRole('heading',{name:'配置与运行',exact:true}).count(),1);
  await page.getByRole('button',{name:'新建实验',exact:true}).click();
  assert.equal(await page.getByRole('dialog',{name:'开始一个新实验',exact:true}).count(),1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.getByRole('button',{name:'新建实验',exact:true}).evaluate(e=>e===document.activeElement),true);
  await page.locator('.nav-tools > summary').click();
  await page.locator('.side-links a[href="/tools.html?view=corpus"]').click();
  for(const [id,name] of [['corpus','语料选择'],['tts','TTS 合成'],['channel','信道仿真'],['denoise','降噪处理'],['evaluate','客观评测']]){
   await page.locator('.side-links').getByRole('button',{name,exact:true}).click();
   await page.locator('#view-'+id).waitFor();
   assert.equal(await page.locator('#toolJourney [aria-current="page"]').getAttribute('data-tool'),id);
  }
  for(const width of [1380,1024]){
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  await page.locator('.side-links').getByRole('button',{name:'声线聚类',exact:true}).click();
  await page.locator('#voiceSpace').waitFor();
  assert.equal(new URL(page.url()).hash,'#voice');
  assert.equal(await page.locator('.voice-legend button[data-cluster]').count()>0,true);
  assert.deepEqual(errors,[]);console.log('PASS: actual lab entry, six scenes, current module navigation, named native dialog, Escape/focus, desktop overflow');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
