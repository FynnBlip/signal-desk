// Browser acceptance for the isolated sample and copied historical data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge'});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const exceptions=[];
    page.on('pageerror',error=>exceptions.push(error.message));
    const sample=process.env.SIGNAL_DESK_SAMPLE_URL||'http://127.0.0.1:8092';
    const local=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';
    const output=path.join(__dirname,'.runtime','screenshots');
    fs.mkdirSync(output,{recursive:true});
    await page.goto(sample);
    await page.getByText('样例工作区',{exact:true}).waitFor();
    await page.getByRole('button',{name:'跳过引导'}).click();
    await page.getByRole('link',{name:'配置新评测'}).click();
    await page.getByRole('button',{name:'启动评测',exact:true}).click();
    await page.getByRole('heading',{name:'运行进度',exact:true}).waitFor();
    await page.getByRole('progressbar').waitFor();
    await page.getByRole('link',{name:'查看结果并复核'}).click({timeout:20000});
    await page.getByText('回退',{exact:true}).first().click();
    await page.getByRole('textbox',{name:'搜索场景、音色或样本'}).fill('地铁');
    await page.getByRole('button',{name:'地铁',exact:true}).last().click();
    await page.getByRole('heading',{name:'判定依据'}).waitFor();
    assert.match(await page.locator('.inspector').innerText(),/参考音色 02/);
    await play(page,'音频 A');
    await page.getByRole('button',{name:'放大波形',exact:true}).first().click();
    const wave=page.locator('.audio-waveform canvas').first();
    await wave.waitFor();
    await page.waitForFunction(()=>document.querySelector('.audio-waveform canvas')?.getContext('2d').getImageData(0,0,440,52).data.some((v,i)=>i%4===3&&v>0));
    await page.getByRole('button',{name:'缩小波形',exact:true}).click();
    await page.getByRole('button',{name:'听感持平'}).click();
    await page.getByText('已记录这条样本的听感').waitFor();
    await page.getByRole('button',{name:'确认判定并归档'}).click();
    await page.getByRole('button',{name:'确认归档',exact:true}).click();
    await page.getByRole('link',{name:'打开结果',exact:true}).first().click();
    await play(page,'候选版本');
    await page.getByText('回退',{exact:true}).first().click();
    await page.getByRole('textbox',{name:'搜索场景、音色或样本'}).fill('地铁');
    const measured=await page.locator('.inspector').evaluate(el=>el.getBoundingClientRect().width);
    const divider=page.locator('.inspector-resize');
    await divider.focus();
    await divider.press('ArrowLeft');
    const resized=await page.locator('.inspector').evaluate(el=>el.getBoundingClientRect().width);
    assert.notEqual(resized,measured,'keyboard resize changes inspector width');
    for(const [theme,label] of [['white','暖白'],['dark','深色']]){
      if(await page.getByRole('button',{name:'切换到'+label}).isVisible())await page.getByRole('button',{name:'切换到'+label}).click();
      await page.locator(`[data-desk-theme="${theme}"]`).waitFor();
      await page.screenshot({path:path.join(output,`${theme}.png`),fullPage:true});
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'地铁',exact:true}).last().click();
    await page.getByRole('dialog',{name:'样本音频证据'}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'样本音频证据'}).waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(local+'/#history');
    await page.getByRole('link',{name:'打开结果',exact:true}).first().click();
    await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length>10);
    await play(page,'候选版本');
    const snapshot=await page.locator('.page-title').innerText();
    assert.deepEqual(exceptions,[]);
    console.log('PASS: sample configuration, live progress, regressions, matching playback, judgment and archive, two themes, 390px; local history',snapshot);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

async function play(page,label){
  const audio=page.locator(`audio[aria-label="${label}"]`);
  await audio.waitFor({state:"attached"});
  await audio.evaluate(element=>element.play());
  await page.waitForFunction(name=>document.querySelector(`audio[aria-label="${name}"]`)?.currentTime>.1,label);
}
