// Read-only browser checks against the active local voice collection.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');

(async()=>{
  const base=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const distribution=await (await page.request.get(base+'/api/voice/distribution')).json();
    const {points}=distribution;
    assert(points.length>1);
    await page.goto(base);
    const chart=page.locator('.voice-plot');
    const dots=page.locator('.voice-point');
    const position=()=>page.locator('.voice-point[aria-pressed=true]').getAttribute('transform');
    await chart.waitFor();
    assert.equal(await dots.count(),points.length);
    assert.equal(await chart.locator('.axis-label').count(),3);
    assert.equal(await chart.locator('.cluster-label').count(),new Set(points.map(p=>p.cluster)).size);
    const initial=await position();
    const bounds=await chart.boundingBox();
    await page.mouse.move(bounds.x+20,bounds.y+82);
    await page.mouse.down();
    await page.mouse.move(bounds.x+154,bounds.y+120,{steps:8});
    await page.mouse.up();
    assert.notEqual(await position(),initial);
    await page.getByRole('button',{name:'重置视角'}).click();
    assert.equal(await position(),initial);
    const group=page.locator('.cluster-list button:not(.all-groups)').first();
    await group.click();
    assert.equal(await group.getAttribute('aria-pressed'),'true');
    assert(await dots.evaluateAll(nodes=>nodes.some(p=>p.tabIndex===-1)));
    await page.getByRole('button',{name:'显示全部'}).click();
    assert.equal(await group.getAttribute('aria-pressed'),'false');
    const other=page.locator('.voice-point[aria-pressed=false]').first();
    const name=await other.getAttribute('aria-label');
    await other.click();
    assert.equal(await page.locator('.voice-point[aria-pressed=true]').getAttribute('aria-label'),name);
    const audio=page.locator('audio[aria-label="声线音频"]');
    await audio.evaluate(async a=>{a.muted=true;await a.play();});
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>0);
    await audio.evaluate(a=>a.pause());
    const preview=page.locator('.voice-preview');
    await page.waitForFunction(()=>document.querySelector('.voice-preview canvas')?.getContext('2d')
      .getImageData(0,0,440,52).data.some((v,i)=>i%4===3&&v>0));
    await preview.getByRole('slider').press('Home');
    await preview.getByRole('slider').press('End');
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>1);
    await preview.getByRole('slider').press('Home');
    await preview.getByRole('button',{name:'播放音色'}).click();
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>.2);
    await preview.getByRole('button',{name:'暂停音色'}).click();
    await preview.getByRole('button',{name:'更多播放选项'}).click();
    assert(await audio.evaluate(a=>a.controls));
    const ink=()=>preview.locator('canvas').evaluate(el=>{
      const rgba=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
      const first=rgba.findIndex((v,i)=>i%4===3&&v===255);
      return Array.from(rgba.slice(first-3,first));
    });
    const initialInk=await ink();
    if(await page.getByRole('button',{name:'切换到'+'深色'}).isVisible())await page.getByRole('button',{name:'切换到'+'深色'}).click();
    await page.locator('[data-desk-theme="dark"]').waitFor();
    assert.notDeepEqual(initialInk,await ink());
    if(await page.getByRole('button',{name:'切换到'+'暖白'}).isVisible())await page.getByRole('button',{name:'切换到'+'暖白'}).click();
    await page.locator('[data-desk-theme="white"]').waitFor();
    assert.deepEqual(initialInk,await ink());
    await page.getByRole('button',{name:'收起侧栏'}).click();
    await page.reload();
    await chart.waitFor();
    assert(!await page.locator('.desk-nav').isVisible());
    await page.getByRole('button',{name:'显示侧栏'}).click();
    await page.keyboard.press('Control+k');
    const query=page.getByRole('textbox',{name:'搜索页面和实验'});
    await query.waitFor();
    assert(await query.evaluate(el=>el===document.activeElement));
    await query.fill('降噪');
    await page.waitForTimeout(280);
    await page.screenshot({path:'.runtime/paper-search.png'});
    await query.press('Enter');
    await page.getByRole('heading',{level:1,name:'降噪处理'}).waitFor();
    await page.getByRole('button',{name:'全局搜索'}).click();
    const latest=(await (await page.request.get(base+'/api/next/overview')).json()).rounds[0];
    await query.fill('第 '+latest.round+' 轮');
    await page.locator('.jump-list a').first().waitFor();
    await query.press('Enter');
    await page.locator('.evidence-detail').waitFor();
    assert(page.url().includes('#results/'));
    await page.goto(base+'/#home');
    await chart.waitFor();
    await page.locator('.atlas a[href="#voice"]').click();
    await page.getByRole('combobox',{name:'音色集',exact:true}).waitFor();
    const select=async(label,option)=>{
      await page.getByRole('combobox',{name:label,exact:true}).click();
      await page.getByRole('option',{name:option,exact:true}).click();
    };
    await select('PCA 投影','PC1 × PC3');
    assert.equal(await chart.locator('.axis-label').count(),2);
    await dots.first().click();
    await select('PCA 投影','3D 三维投影');
    assert.equal(await chart.locator('.axis-label').count(),3);
    const directory=await (await page.request.get(base+'/api/voice/distribution?directory=true')).json();
    await select('音色集','最近一次 WAV 目录分析');
    if(directory.points.length){
      await page.getByRole('combobox',{name:'目录样本'}).waitFor();
      assert.equal(await dots.count(),directory.points.length);
      assert.equal(await audio.count(),0);
    }
    await page.goto(base+'/#home');
    await chart.waitFor();
    for(const width of [1280,1024,820,390,360]){
      await page.setViewportSize({width,height:844});
      await page.waitForTimeout(160);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
      assert(await chart.evaluate(el=>{
        const plot=el.getBoundingClientRect();
        return [...el.querySelectorAll('.dot-core')].every(dot=>{
          const b=dot.getBoundingClientRect();
          return b.left>=plot.left&&b.right<=plot.right&&b.top>=plot.top&&b.bottom<=plot.bottom;
        });
      }),'clipped points at '+width);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS 3D rotation, reset, focus, selection, waveform playback, theme redraw, navigation, search, 2D axes, directory source and layout');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
