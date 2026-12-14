const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const ids={},events={},targets={};
let focused=null,scrolls=0;
function element(){return {hidden:false,isConnected:true,style:{},offsetHeight:190,
 setAttribute(){},append(...children){children.forEach(e=>{ids[e.id]=e;});},
 getClientRects(){return this.hidden?[]:[{}];},
 getBoundingClientRect(){return {left:300,top:440,width:70,height:40,bottom:480};},
 scrollIntoView(){scrolls++;},focus(){focused=this;},
 click(){throw Error('A guide must never activate the highlighted control');}};}
for(const id of ['tourCount','tourClose','tourTitle','tourText','tourBack','tourNext'])ids[id]=element();
for(const s of ['#view-channel .noise-grid','#chInput','#chBandwidth','#chBtn'])targets[s]=element();
const origin=element();
const context=vm.createContext({URLSearchParams,innerWidth:390,innerHeight:600,
 location:{pathname:'/tools.html',search:'?view=channel',hash:''},
 document:{body:element(),activeElement:origin,createElement:element,getElementById:id=>ids[id],querySelector:s=>targets[s],addEventListener:(name,fn)=>events[name]=fn},
 window:{addEventListener:(name,fn)=>events[name]=fn},
 fetch(){throw Error('A guide must never call an API');}});
vm.runInContext(readFileSync('app/guided-tour.js','utf8'),context);
assert.equal(ids.tourBubble.hidden,true);
ids.tourLauncher.onclick();assert.equal(ids.tourCount.textContent,'1 / 4');assert.equal(ids.tourBack.disabled,true);
assert.ok(parseFloat(ids.tourBubble.style.left)+parseFloat(ids.tourBubble.style.width)<=378);
ids.tourNext.onclick();assert.equal(ids.tourCount.textContent,'2 / 4');
ids.tourBack.onclick();assert.equal(ids.tourCount.textContent,'1 / 4');
events.keydown({key:'Escape',preventDefault(){}});assert.equal(ids.tourBubble.hidden,true);assert.equal(focused,origin);
targets['#chInput'].hidden=true;
ids.tourLauncher.onclick();assert.equal(ids.tourCount.textContent,'1 / 3');
ids.tourNext.onclick();ids.tourNext.onclick();assert.equal(ids.tourNext.textContent,'完成指引');
ids.tourNext.onclick();assert.equal(ids.tourBubble.hidden,true);
ids.tourLauncher.onclick();events.toolnavigation();assert.equal(ids.tourBubble.hidden,true);
assert.ok(scrolls>0);
console.log('PASS: tour is opt-in, skips hidden controls, clamps bubble, supports back/finish/Escape/replay, restores focus and never activates controls or APIs');
