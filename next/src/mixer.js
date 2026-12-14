// One running speech source, with short gain ramps on the environmental layer.
// Previews use the light-weight excerpts. Export uses the seeded Opus pipeline.
const stats=buffer=>{
  let sum=0,peak=0;
  for(let c=0;c<buffer.numberOfChannels;c++){
    const samples=buffer.getChannelData(c);
    for(const v of samples){sum+=v*v;peak=Math.max(peak,Math.abs(v));}
  }
  const rms=Math.sqrt(sum/(buffer.length*buffer.numberOfChannels));
  if(!(rms>1e-7))throw Error('音频为空或静音。');
  return {buffer,rms,peak};
};

export class SceneMixer {
  constructor(report){
    this.report=report;
    this.cache=new Map();
    this.token=0;
    this.offset=0;
    this.parts={};
    this.loop=true;
    this.abort=new AbortController();
  }
  read(url){
    if(!this.cache.has(url)){
      const context=this.ctx;
      this.cache.set(url,fetch(url,{signal:this.abort.signal}).then(r=>{
        if(!r.ok||r.headers.get('content-type')?.includes('json'))throw Error('未找到试听素材。');
        return r.arrayBuffer();
      }).then(b=>context.decodeAudioData(b)).then(stats).catch(e=>{this.cache.delete(url);throw e;}));
    }
    return this.cache.get(url);
  }
  setLoop(enabled){
    this.loop=enabled;
    if(this.playing)this.seek(this.time());
  }
  finishAtEnd(){
    if(this.loop||!this.playing)return;
    const end=this.origin+this.timeline.buffer.duration,main=this.parts.speech||this.parts.environment;
    main.source.onended=()=>{
      if(this.playing&&(this.parts.speech||this.parts.environment)===main)this.pause(true);
    };
    for(const part of Object.values(this.parts))part.source.stop(end);
  }
  time(){
    if(!this.timeline)return 0;
    return (this.playing?this.ctx.currentTime-this.origin:this.offset)%this.timeline.buffer.duration;
  }
  tick=()=>{
    if(!this.playing)return;
    const length=this.timeline.buffer.duration;
    if(!this.loop&&this.ctx.currentTime-this.origin>=length){
      this.pause(true);
      return;
    }
    const t=this.time();
    if(Math.abs(t-this.last)>.04){this.last=t;this.report({time:t});}
    this.frame=requestAnimationFrame(this.tick);
  };
  fade(part,value,delay=.055){
    if(!part)return;
    const gain=part.gain.gain,now=this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value,now);
    gain.linearRampToValueAtTime(value,now+delay);
  }
  layer(name,clip,value,position){
    const prior=this.parts[name];
    if(prior&&clip===prior.clip){
      prior.value=value;
      this.fade(prior,value);
      return;
    }
    if(prior){
      this.fade(prior,0);
      prior.source.stop(this.ctx.currentTime+.06);
      delete this.parts[name];
    }
    if(!clip)return;
    const source=this.ctx.createBufferSource(),gain=this.ctx.createGain();
    source.buffer=clip.buffer;
    source.loop=true;
    gain.gain.value=0;
    source.connect(gain).connect(this.ctx.destination);
    source.start(0,position%clip.buffer.duration);
    this.parts[name]={source,gain,clip,value};
    this.fade(this.parts[name],value);
  }
  async play(voiceUrl,scene,mode){
    const token=++this.token;
    this.report({pending:true,error:''});
    try{
      this.ctx??=new AudioContext();
      if(this.ctx.state==='suspended')await this.ctx.resume();
      if(token!==this.token)return;
      const [speech,noise]=await Promise.all([
        mode!=='noise'&&voiceUrl?this.read(voiceUrl):null,
        mode!=='dry'&&scene?.preview_ready?this.read('/api/channel/noise/preview/'+encodeURIComponent(scene.preview)):null
      ]);
      if(token!==this.token)return;
      if(mode!=='dry'&&!noise)throw Error('该场景没有试听片段，可切换其他场景。');
      const main=speech||noise;
      if(!main)throw Error('请先选择输入音频。');
      const same=this.timeline===main;
      const t=same?this.time():0;
      if(!same)this.stopSources();
      this.timeline=main;
      const scale=speech&&noise?speech.rms/noise.rms*Math.pow(10,-scene.snr_db/20):1;
      // Joint headroom protects the sum while keeping the target ratio intact.
      const gain=Math.min(1,.92/((speech?.peak||0)+(noise?.peak||0)*scale));
      this.layer('speech',speech,gain,t);
      this.layer('environment',noise,gain*scale,t);
      this.origin=this.ctx.currentTime-t;
      this.playing=true;
      this.finishAtEnd();
      this.last=t;
      this.report({playing:true,pending:false,time:t,duration:main.buffer.duration,mode,scene:scene?.id||''});
      cancelAnimationFrame(this.frame);
      this.tick();
    }catch(e){
      if(token===this.token){
        this.pause();
        this.report({error:e.name==='Error'?e.message:'试听失败，请检查音频和浏览器播放权限。'});
      }
    }
  }
  stopSources(){
    cancelAnimationFrame(this.frame);
    for(const part of Object.values(this.parts))part.source.stop();
    this.parts={};
    this.playing=false;
  }
  pause(reset=false){
    this.token++;
    this.offset=reset?0:this.time();
    this.stopSources();
    this.report({playing:false,pending:false,time:this.offset});
  }
  seek(time){
    if(!this.timeline)return;
    const playing=this.playing,parts=this.parts;
    this.stopSources();
    this.offset=Math.min(time,this.timeline.buffer.duration-.001);
    this.report({time:this.offset});
    if(playing){
      for(const [name,part] of Object.entries(parts))this.layer(name,part.clip,part.value,this.offset);
      this.origin=this.ctx.currentTime-this.offset;
      this.playing=true;
      this.finishAtEnd();
      this.tick();
    }
  }
  dispose(){
    this.token++;
    this.stopSources();
    this.abort.abort();
    this.ctx?.close();
    this.cache.clear();
  }
}
