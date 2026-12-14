import React,{useRef,useState,useLayoutEffect} from 'react';
import {Glyph} from './visuals.jsx';

const initial={yaw:21,pitch:19};
export const color=n=>'var(--series-'+(n%8)+')';
const axisName=k=>'PC'+('xyz'.indexOf(k)+1);

// Apply one camera transform to grid, centroids and observations. Keep the
// coordinate domain fixed while focusing a cluster so the other points stay put.
function scene(points,axes,view,width,height){
  const spatial=axes.length===3;
  const ranges=Array.from(axes,key=>{
    const values=points.map(p=>p[key]),lo=Math.min(...values),hi=Math.max(...values);
    return {mid:(lo+hi)/2,radius:Math.max(.01,(hi-lo)/2)};
  });
  const yaw=view.yaw*Math.PI/180,pitch=view.pitch*Math.PI/180;
  // Fit each PC to its labeled axis, independent of the current cluster.
  const ratio=Math.max(1,Math.min(1.85,width/height));
  const stretch=[ratio,1,1.2];
  const radii=ranges.map((r,i)=>r.radius*stretch[i]);
  const unit=Math.max(...radii);
  const bounds=radii.map((v,i)=>Math.max(v+unit*.06,unit*.25));
  const [a,b,c=0]=bounds;
  function rotate([x,y,z=0]){
    if(!spatial)return [x,y,0];
    const depth=x*Math.sin(yaw)+z*Math.cos(yaw);
    return [x*Math.cos(yaw)-z*Math.sin(yaw),y*Math.cos(pitch)-depth*Math.sin(pitch),y*Math.sin(pitch)+depth*Math.cos(pitch)];
  }
  const edges=[],grid=[];
  for(let i=0;i<bounds.length;i++){
    const j=(i+1)%bounds.length,k=(i+2)%bounds.length;
    for(const side of [-1,1]){
      for(const back of spatial?[-1,1]:[0]){
        const start=[-a,-b,-c];
        start[j]=bounds[j]*side;
        if(spatial)start[k]=bounds[k]*back;
        const end=[...start];end[i]=bounds[i];
        edges.push([start,end]);
      }
    }
    for(let t=1;t<8;t++){
      for(const other of spatial?[j,k]:[j]){
        const start=[-a,-b,-c];
        // Draw only the far faces of the box.
        if(spatial){
          const fixed=other===j?k:j;
          const normal=[0,0,0];normal[fixed]=1;
          if(rotate(normal)[2]<0)start[fixed]*=-1;
        }
        start[other]=bounds[other]*(t/4-1);
        const end=[...start];end[i]=bounds[i];
        grid.push([start,end]);
      }
    }
  }
  const corners=edges.flat().map(rotate);
  const xMax=Math.max(...corners.map(p=>Math.abs(p[0]))),yMax=Math.max(...corners.map(p=>Math.abs(p[1])));
  const compact=width<500;
  const zoom=Math.min((width-64)/(xMax*2),(height-(compact?105:72))/(yMax*2));
  function project(v){
    const [x,y,z]=rotate(v);
    return {x:width/2+x*zoom,y:height/2-y*zoom,z:z/unit};
  }
  const dots=points.map(point=>{
    const vector=Array.from(axes,(k,i)=>(point[k]-ranges[i].mid)*stretch[i]);
    return {...point,vector,...project(vector)};
  });
  const centers=new Map();
  for(const cluster of new Set(points.map(p=>p.cluster))){
    const group=dots.filter(p=>p.cluster===cluster);
    const mean=ranges.map((_,i)=>group.reduce((sum,p)=>sum+p.vector[i],0)/group.length);
    centers.set(cluster,project(mean));
  }
  const labels=Array.from(axes,(key,i)=>{
    const v=[-a,-b,-c];v[i]=bounds[i];
    const p=project(v),length=Math.max(1,Math.hypot(p.x-width/2,p.y-height/2));
    return {key:axisName(key),x:p.x+16*(p.x-width/2)/length,y:p.y+16*(p.y-height/2)/length};
  });
  // Choose a free quadrant around each centroid without nudging any data point.
  const obstacles=[...dots,...centers.values(),...labels];
  for(const p of centers.values()){
    const offsets=[[0,-20],[0,22],[23,0],[-23,0],[21,-16],[-21,-16],[21,17],[-21,17]];
    let best=-1;
    for(const [dx,dy] of offsets){
      const x=p.x+dx,y=p.y+dy;
      const clearance=Math.min(...obstacles.map(q=>Math.hypot((q.x-x)*.78,q.y-y)));
      if(clearance>best){best=clearance;p.dx=dx;p.dy=dy;}
      if(clearance>=18)break;
    }
    obstacles.push({x:p.x+p.dx,y:p.y+p.dy});
  }
  return {grid,edges,project,dots:dots.sort((a,b)=>a.z-b.z),centers,labels};
}

export function Space({points,axis,cluster,selected,choose,directory}){
  const [view,setView]=useState(initial),[hover,setHover]=useState('');
  const [size,setSize]=useState([700,410]);
  const drag=useRef(null),host=useRef(null);
  const [w,h]=size,spatial=axis==='xyz';
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([{contentRect:r}])=>setSize([r.width,r.height]));
    observer.observe(host.current);
    return ()=>observer.disconnect();
  },[]);
  const {grid,edges,project,dots,centers,labels}=scene(points,axis,view,w,h);
  const line=([start,end],i)=>{
    const a=project(start),b=project(end);
    return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}/>;
  };
  function begin(e){
    if(!spatial||!e.isPrimary||e.button!==0||e.target.closest('[role="button"]'))return;
    drag.current={x:e.clientX,y:e.clientY,...view};
    e.currentTarget.setPointerCapture(e.pointerId);
    setHover('');
  }
  function move(e){
    if(!drag.current||!e.isPrimary)return;
    const {x,y,yaw,pitch}=drag.current;
    setView({yaw:yaw+(e.clientX-x)*.45,pitch:Math.max(-75,Math.min(75,pitch+(y-e.clientY)*.45))});
  }
  const point=dots.find(p=>p.file===hover);
  return <figure className="voice-plot" data-spatial={spatial} aria-label="声线 PCA 投影" ref={host}>
    <svg className="pc-scene" width="100%" height="100%" viewBox={'0 0 '+w+' '+h}
      onPointerDown={begin} onPointerMove={move} onLostPointerCapture={()=>{drag.current=null;}}>
      <g className="pc-grid">{grid.map(line)}</g>
      <g className="pc-edges">{edges.map(line)}</g>
      {labels.map(p=><text className="axis-label" key={p.key} x={p.x} y={p.y+4}>{p.key}</text>)}
      {dots.map(p=>{
        const center=centers.get(p.cluster);
        return <line key={p.file} x1={p.x} y1={p.y} x2={center.x} y2={center.y} stroke={color(p.cluster)} opacity={cluster===null||cluster===p.cluster ? .63 : .09}/>;
      })}
      {Array.from(centers,([id,p])=><g key={id} transform={'translate('+p.x+' '+p.y+')'} fill={color(id)} opacity={cluster===null||cluster===id?1:.18}>
        <path d="M0-6 6 0 0 6-6 0Z" stroke="var(--plot-base)"/>
        <text className="cluster-label" x={p.dx} y={p.dy+5}>C{id+1}</text>
      </g>)}
      {dots.map(p=>{
        const active=cluster===null||p.cluster===cluster,pressed=selected.file===p.file;
        const radius=(w<500?4.6:6.2)+p.z*1.2;
        const name=(p.name||p.file)+' · C'+(p.cluster+1);
        return <g key={p.file} transform={'translate('+p.x+' '+p.y+')'} opacity={active?1:.16}
          style={{color:color(p.cluster)}} className="voice-point" role="button" aria-label={name} tabIndex={active?0:-1}
          aria-pressed={pressed} onClick={()=>choose(p)} onPointerEnter={()=>setHover(p.file)} onPointerLeave={()=>setHover('')}
          onFocus={()=>setHover(p.file)} onBlur={()=>setHover('')}
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(p);}}}>
          <circle r={radius+6} fill="currentColor" opacity=".13" pointerEvents="none"/>
          <circle className="dot-core" r={radius} fill="currentColor" stroke="var(--dot-edge,var(--plot-focus))" strokeOpacity=".65"/>
          <circle r={radius+4} className="dot-ring"/>
        </g>;
      })}
    </svg>
    <figcaption><Glyph name="mouse" size={16}/>{spatial?'拖动旋转 · ':''}{directory?'点选查看特征':'点选试听'}</figcaption>
    {spatial&&<section className="camera">
      {[[ -15,'left','向左旋转'],[15,'right','向右旋转'],[0,'reset','重置视角']].map(([delta,icon,title])=>
        <button type="button" key={icon} title={title} aria-label={title} onClick={()=>setView(v=>delta?{...v,yaw:v.yaw+delta}:initial)}><Glyph name={icon} size={16}/></button>)}
    </section>}
    <small className="projection-mark">PCA　/　{spatial?'3D':'2D'}</small>
    {point&&<output style={{left:Math.min(w-84,Math.max(84,point.x)),top:point.y}}>
      {point.name||point.file} · C{point.cluster+1}
    </output>}
  </figure>;
}
