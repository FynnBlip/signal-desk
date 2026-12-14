// Real browser + isolated HTTP fixtures. No paid API, model inference or real data writes.
// Start tests/serve_lab_fixture.py on 8091 first. Requires Playwright + Edge.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1366,height:900}});
 const base='http://127.0.0.1:8091',errors=[],calls=[];
 page.on('pageerror',e=>errors.push(e.message));
 const identity=id=>({provider_id:id,model:id+'-model',parameters:{speed:1},adapter_version:'test-only'});
 const providers=[{slot_id:'03_tts',id:'missing',name:'测试服务 · 缺配置',default:true,ready:false,missing:['TEST_API_KEY'],identity:identity('missing')},{slot_id:'03_tts',id:'fixture-b',name:'测试服务 B',ready:true,identity:identity('fixture-b')}];
 await page.route('**/api/providers',r=>r.fulfill({json:{providers}}));
 await page.route('**/api/voice/cohorts/plan',r=>{const p=r.request().postDataJSON();calls.push(p);return r.fulfill({json:{status:'ok',selected_count:26,api_calls:26,probe_text:'测试探针',version_label:p.version_label,identity:identity(p.provider_id),voices:[{voice_id:p.provider_id+'-voice',name:p.provider_id+' 音色'}]}})});
 await page.route('**/api/voice/cohorts/run',r=>{calls.push(r.request().postDataJSON());return r.continue()});
 let navigation=0;
 const open=async hash=>{await page.goto(base+'/?provider-test='+(++navigation)+'#'+hash);await page.locator('#labPanel').waitFor()};
 const screenshot=async name=>{if(process.env.SIGNAL_DESK_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SIGNAL_DESK_SCREENSHOTS,name+'.png'),fullPage:true})};
 try{
  await page.request.get(base+'/__test__/resources?mode=offline');
  await open('tts');await page.locator('#labTTSProvider').waitFor();
  assert.equal(await page.locator('#labPreparePreview').isDisabled(),true);
  assert.match(await page.locator('#labProviderControls').innerText(),/TEST_API_KEY/);
  assert.equal(await page.locator('input[type=password]').count(),0);
  await screenshot('stage-d-missing-key');
  await page.locator('#labTTSProvider').selectOption('fixture-b');
  assert.equal(await page.locator('#labPreparePreview').isEnabled(),true);
  await page.locator('#labPrepareLabel').fill('浏览器隔离验收');
  await page.locator('#labPreparePreview').click();await page.locator('#labDialogConfirm').waitFor();
  assert.equal(calls[0].provider_id,'fixture-b');assert.equal(calls[0].model,'fixture-b-model');
  await page.getByText('查看所选音色',{exact:true}).click();
  assert.match(await page.locator('#labDialog').innerText(),/fixture-b 音色/);
  await page.locator('#labDialogConfirm').click();await page.locator('#labDialog').waitFor({state:'hidden'});
  assert.equal(calls.length,2);assert.deepEqual(calls[1].parameters,calls[0].parameters);assert.equal(calls[1].provider_id,calls[0].provider_id);
  assert.equal(await page.locator('#labTTSProvider').isDisabled(),true);
  await page.request.get(base+'/__test__/resources?mode=ready');
  await open('tts');await page.locator('#labCohortCache button').first().waitFor();
  assert.equal(await page.locator('#labPreparePreview').isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'选择缓存，查看声线',exact:true}).isEnabled(),true);
  await page.getByRole('button',{name:'选择缓存，查看声线',exact:true}).click();
  await page.getByRole('button',{name:'四簇聚类',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'四簇聚类',exact:true}).isEnabled(),true);
  // Built-in/custom versions are fixture metadata, not actual denoising evidence.
  await page.route('**/api/loop/options',r=>r.fulfill({json:{versions:[{id:'v1',model:'noisereduce',strength:1,label:'v1 · noisereduce',ready:true},{id:'custom-0123456789ab',model:'fixture-dut',strength:.5,atten_lim_db:10,label:'用户版本',ready:false}]}}));
  await open('denoise');await page.getByRole('heading',{name:'内置示例与用户版本',exact:true}).waitFor();
  const text=await page.locator('#labPanel').innerText();assert.match(text,/依赖已就绪/);assert.match(text,/尚未就绪/);assert.match(text,/atten_lim_db: 10/);
  await screenshot('stage-d-denoise');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await open('tts');await page.locator('#labTTSProvider').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await screenshot('stage-d-mobile');
  assert.deepEqual(errors,[]);
  console.log('PASS: real Edge browser; missing config, provider selection + preview/run identity, task lock, cache without Key, version metadata, mobile overflow. All service/audio states are fixtures.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
