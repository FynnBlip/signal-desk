const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const demo=require('../app/demo.js');

let state=demo.initial();
assert.throws(()=>demo.start(state),/选择/,'empty candidate never starts');
assert.throws(()=>demo.choose(state,'v2'),/选择/,'formal version IDs are not demo candidates');
state=demo.start(demo.choose(state,'improve'));
assert.equal(demo.start(state),state,'repeat start cannot replace a pending result');
assert.throws(()=>demo.choose(state,'regress'),/等待决定/);
assert.throws(()=>demo.decide(state,'keep'),/Gate/);
assert.deepEqual(demo.restore(JSON.stringify(state)),state,'refresh resumes pending review');
state=demo.decide(state,'promote');
assert.equal(state.history.length,1);
assert.throws(()=>demo.decide(state,'promote'),/没有待确认/,'double confirmation is blocked');
assert.deepEqual(demo.restore(JSON.stringify(state)),state);
assert.match(demo.report(state),/预设示例，不是模型推理/);
assert.match(demo.report(state),/正式基准与实验历史未修改/);
state=demo.start(demo.choose({...demo.initial(),history:state.history},'regress'));
assert.throws(()=>demo.decide(state,'promote'),/Gate/,'regression cannot promote even via direct model call');
assert.equal(demo.decide(state,'keep').outcome,'keep');
assert.equal(demo.decide(state,'reject').outcome,'reject');
for(const raw of ['broken','null','{}',JSON.stringify({...state,candidate:'<script>'}),JSON.stringify({...state,history:[{candidate:'regress',action:'promote'}]})]){
  assert.deepEqual(demo.restore(raw),demo.initial(),'invalid storage safely returns to a selectable state');
}
for(const id of Object.keys(demo.cases)){
  assert.equal(demo.rows(id).length,6);
  assert.ok(demo.rows(id).every(r=>Math.abs(r.candidate-r.baseline-r.delta)<1e-9));
}
assert.ok(demo.meanDelta('improve')>0);
assert.ok(demo.meanDelta('regress')<0);

// Boot the actual browser branch with unavailable storage and tripwires for network clients.
const elements=new Map();
const get=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',addEventListener(){},querySelector(){return null;}});return elements.get(id);};
const forbid=()=>{throw Error('Demo must not access the network');};
vm.runInNewContext(fs.readFileSync('app/demo.js','utf8'),{
  document:{getElementById:get,querySelectorAll:()=>[]},
  location:{hash:'#history'},window:{addEventListener(){}},
  sessionStorage:{getItem(){throw Error('storage denied');},setItem(){throw Error('storage denied');}},
  fetch:forbid,XMLHttpRequest:forbid,WebSocket:forbid,
});
assert.match(get('demoStorage').textContent,/仍可完成流程/);
assert.match(get('labPanel').innerHTML,/还没有演练记录/);
const html=fs.readFileSync('app/demo.html','utf8');
assert.match(html,/connect-src 'none'/,'browser blocks network API connections');
assert.match(html,/form-action 'none'/,'form cannot submit to the real service');
assert.doesNotMatch(html,/src=["']\/?lab\.js/,'demo never initializes the live-workspace controller');
console.log('PASS: demo selection, Gate, three decisions, repeat start/confirm, refresh, corrupt/denied storage, derived metrics, export notices and API isolation');
