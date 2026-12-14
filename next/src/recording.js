// The server contract matches the original capture tool: ordered mono PCM16
// chunks and explicit segment offsets, followed by a completeness check.
export class Recording {
  constructor(token, update) {
    this.token = token;
    this.update = update;
    this.buffer = [];
    this.frames = 0;
    this.total = 0;
    this.chunks = [];
    this.segments = [];
    this.failures = 0;
    this.pending = 0;
    this.upload = Promise.resolve();
  }

  async fetch(path, body, binary = false) {
    const headers = {'X-Capture-Token': this.token};
    if (body !== undefined) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers, body: body === undefined || binary ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const info = await response.json().catch(() => ({}));
      throw Error(typeof info.detail === 'string' ? info.detail : `采集请求失败（${response.status}）`);
    }
    return response;
  }

  async open() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw Error('麦克风需要 HTTPS 或 localhost。');
    }
    const {scripts} = await (await this.fetch('/api/capture/scripts')).json();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:1},
      video:false
    });
    try {
      this.context = new AudioContext();
      await this.context.resume();
      await this.context.audioWorklet.addModule('/capture-worklet.js');
      this.node = new AudioWorkletNode(this.context,'capture-processor');
      this.context.createMediaStreamSource(this.stream).connect(this.node);
      this.node.connect(this.context.destination);
      const track = this.stream.getAudioTracks()[0], settings = track.getSettings();
      this.processing = {
        echo_cancellation: settings.echoCancellation ?? null,
        noise_suppression: settings.noiseSuppression ?? null,
        auto_gain_control: settings.autoGainControl ?? null,
      };
      this.sampleRate = this.context.sampleRate;
      track.onended = () => {
        this.failures++;
        this.update({message:'设备已断开。请封存已有分片以检查完整性。', disconnected:true});
      };
      this.node.port.onmessage = ({data}) => {
        if (data.type === 'level') this.update({peak:data.peak});
        if (data.type === 'stopped') this.stopAck?.();
        if (data.type === 'pcm') {
          this.buffer.push(data.samples);
          this.frames += data.samples.length;
          this.total += data.samples.length;
          if (this.frames >= this.sampleRate) this.flush();
          if (this.recording && this.total >= this.sampleRate * 600) this.stop().catch(error=>this.update({message:error.message}));
        }
      };
      return {scripts, sampleRate:this.sampleRate, processing:this.processing};
    } catch (error) {
      await this.release();
      throw error;
    }
  }

  async start({speaker, route, consent, script}) {
    if (!this.session) {
      const response = await this.fetch('/api/capture/session', {
        speaker_code:speaker, declared_route:route, consent_local_recording:consent,
        sample_rate:this.sampleRate, channel_count:1, processing:this.processing,
        settings_reported:Object.values(this.processing).every(value => value !== null),
        device_label:this.stream.getAudioTracks()[0].label, browser:navigator.userAgent
      });
      this.session = (await response.json()).session.session_id;
    }
    this.segmentStart = this.total;
    this.script = script;
    this.recording = true;
    this.node.port.postMessage('start');
    this.update({phase:'recording', message:'正在录制当前段。'});
  }

  flush() {
    if (!this.frames) return;
    const frames = this.frames, pcm = new ArrayBuffer(frames * 2), view = new DataView(pcm);
    let offset = 0;
    for (const buffer of this.buffer) for (const sample of buffer) {
      const x = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, Math.round(x * (x < 0 ? 32768 : 32767)), true);
      offset += 2;
    }
    this.buffer = [];
    this.frames = 0;
    const seq = this.chunks.length;
    this.chunks.push({seq,frames});
    if (this.pending >= 10) {
      this.failures++;
      return;
    }
    this.pending++;
    this.upload = this.upload.then(async () => {
      try { await this.fetch(`/api/capture/session/${this.session}/chunk?seq=${seq}&frames=${frames}`, pcm, true); }
      catch { this.failures++; }
      finally { this.pending--; }
    });
  }

  async stop() {
    if (!this.recording) return;
    if (this.stopping) return this.stopping;
    this.stopping = (async () => {
      await new Promise((resolve,reject) => {
        const timeout = setTimeout(() => {
          this.stopAck = null;
          reject(Error('音频线程未确认停止，请恢复音频上下文后重试。'));
        }, 5000);
        this.stopAck = () => {
          clearTimeout(timeout);
          this.stopAck = null;
          resolve();
        };
        this.node.port.postMessage('stop');
      });
      this.recording = false;
      this.flush();
      if (this.total > this.segmentStart) this.segments.push({
        script_id:this.script, start_frame:this.segmentStart, end_frame:this.total
      });
      await this.upload;
      this.update({phase:'ready', segments:[...this.segments], message:`已收到停止确认。共 ${this.chunks.length} 个分片，上传失败 ${this.failures} 次。`});
    })();
    try { await this.stopping; }
    finally { this.stopping = null; }
  }

  async release() {
    this.stream?.getTracks().forEach(track=>track.stop());
    this.stream = null;
    const context = this.context;
    this.context = null;
    if (context && context.state !== 'closed') await context.close();
  }

  async seal() {
    await this.upload;
    await this.release();
    const response = await this.fetch(`/api/capture/session/${this.session}/finalize`, {
      chunks:this.chunks,total_frames:this.total,client_upload_failures:this.failures,segments:this.segments
    });
    return (await response.json()).result;
  }

  async audio() {
    return URL.createObjectURL(await (await this.fetch(`/api/capture/audio/${this.session}`)).blob());
  }
}
