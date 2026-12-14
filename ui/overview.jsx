import React from 'react';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Badge} from '@astryxdesign/core/Badge';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './overview.css';

function Summary({result, label, baseline, candidate, archived, running, failed, job, preparation, readiness, delta}) {
  const decisions={accept:`建议晋级 ${candidate}`,accept_conditional:`建议有条件晋级 ${candidate}`,iterate:`建议保留 ${baseline}`};
  let title='先听一次降噪对比', description='用预设示例熟悉比较流程。', action='体验示例', href='/demo.html';
  let status='首次比较', variant='info', metric, metricLabel;
  if(running || failed){
    title=running?'正在比较两个版本':'本次比较未完成';
    status=running?'运行中':'运行失败';
    variant=running?'info':'error';
    description=job.message || (running?'正在处理测试样本。':'请检查运行记录。');
    action='查看运行状态'; href='#run';
    if(running){metric=`${job.done??0} / ${job.total??'—'}`; metricLabel='已完成样本';}
  }else if(result){
    status=label; variant=archived?'neutral':'info';
    title=decisions[result.decision?.action] || '查看比较结果';
    description=`${baseline} → ${candidate} · ${result.rows?.length??0} 个样本`;
    action=archived?'查看判定依据':'试听并复核';href=archived?'#history':'#loop';
    metric=delta; metricLabel='常规场景平均分变化（PQ）';
  }
  return <div className="comparison-cards">
    <Card variant="blue" className="comparison-card">
      <div><Badge label={status} variant={variant}/></div>
      <Heading level={2}>{title}</Heading><Text>{description}</Text>
      {metric && <div className="comparison-metric"><strong>{metric}</strong><Text>{metricLabel}</Text></div>}
      <div className="card-action"><Button label={action} href={href} variant="primary"/></div>
    </Card>
    {!running && !failed && <Card className="comparison-card" id="labReadiness">
      <Heading level={2}>下一次比较</Heading>
      {readiness ? <ul className="material-list">
        {Object.entries({voice:'参考音色',noise:'场景噪声',dut:'降噪算法',evaluator:'评分模型'}).map(([key,name])=>
          <li key={key}><Text>{name}</Text><Badge label={readiness[key]===true?'已就绪':readiness[key]===false?'待准备':'待检测'} variant={readiness[key]===false?'warning':'neutral'}/></li>)}
      </ul> : <Text>{preparation.description}</Text>}
      <div className="card-action"><Button label={preparation.action} href={preparation.href} variant="secondary"/></div>
    </Card>}
  </div>;
}

const roots=new Map();
function mount(id, element){
  const host=document.getElementById(id);
  if(!roots.has(host)) roots.set(host,createRoot(host));
  roots.get(host).render(<Theme theme={neutralTheme}>{element}</Theme>);
}
window.renderComparison=props=>{
  mount('labLive',<Summary {...props}/>);
  mount('scoreMode',<SegmentedControl label="比较数据来源" value={props.mode} onChange={props.onModeChange}>
    <SegmentedControlItem value="round" label={props.archived?'最近比较':'本轮比较'}/>
    <SegmentedControlItem value="versions" label="四版本基准"/>
  </SegmentedControl>);
};
