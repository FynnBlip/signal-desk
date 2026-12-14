// Adapted from PR #2's raw Float32 transport. Stop acknowledgement orders the tail.
class CaptureProcessor extends AudioWorkletProcessor {
 constructor(){super();this.recording=false;this.tick=0;this.port.onmessage=({data})=>{if(data==='start')this.recording=true;if(data==='stop'){this.recording=false;this.port.postMessage({type:'stopped'});}};}
 process(inputs){const samples=inputs[0]?.[0];if(samples){if(this.recording)this.port.postMessage({type:'pcm',samples:samples.slice()});if(++this.tick%8===0){let peak=0;for(const n of samples)peak=Math.max(peak,Math.abs(n));this.port.postMessage({type:'level',peak});}}return true;}
}
registerProcessor('capture-processor',CaptureProcessor);
