// Verify the same theme toggle reaches every redesigned view at phone width.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.SIGNAL_DESK_LOCAL_URL||'http://127.0.0.1:8093';
const pages={
  home:'评测概览',guide:'引导评测',practice:'样例练习',configure:'配置评测',progress:'运行进度',results:'结果分析',history:'实验历史',
  benchmark:'四版本基准',materials:'素材准备',corpus:'语料',tts:'语音合成',channel:'信道仿真',
  denoise:'降噪处理',evaluate:'音频评分',voice:'声线资源',capture:'真机采集',demo:'操作演练',workflow:'评测流程',
};
const legacyEntries={
  '/tools.html?view=channel':'channel','/setup.html':'materials','/architecture.html':'workflow',
  '/capture.html':'capture','/demo.html':'demo',
};

(async()=>{
  const browser=await chromium.launch({channel:process.env.SIGNAL_DESK_BROWSER||'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base);
    await page.getByRole('button',{name:'页面导航'}).click();
    await page.getByRole('dialog',{name:'页面导航'}).getByRole('link',{name:'声线资源'}).click();
    await page.getByRole('heading',{name:'声线资源',level:1}).waitFor();
    await page.getByRole('dialog',{name:'页面导航'}).waitFor({state:'hidden'});
    for(const [id,theme] of [['white','暖白'],['dark','深色']]){
      if(await page.getByRole('button',{name:'切换到'+theme}).isVisible())await page.getByRole('button',{name:'切换到'+theme}).click();
      for(const [route,title] of Object.entries(pages)){
        await page.evaluate(value=>{location.hash=value;},route);
        await page.getByRole('heading',{name:title,exact:true,level:1}).waitFor();
        const layout=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve({
          width:document.documentElement.scrollWidth,viewport:innerWidth,
          theme:document.querySelector('[data-desk-theme]')?.dataset.deskTheme
        }))));
        assert.equal(layout.theme,id,`${theme} / ${route} lost its theme`);
        assert(layout.width<=layout.viewport,`${theme} / ${route} overflows ${layout.width}/${layout.viewport}`);
      }
    }
    for(const [entry,route] of Object.entries(legacyEntries)){
      await page.goto(base+entry);
      await page.getByRole('heading',{name:pages[route],exact:true,level:1}).waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS mobile navigation, 18 views × two themes at 390px, and five legacy entries');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
