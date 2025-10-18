import { loadRNBOEffect } from './rnboEffects.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.nodes = null;
    this.mediaIn = null;
    this.destStreamNode = null;
    this.outEl = null;
    this.wet = 0.0;
    this.bypass = false;
    this.inAnalyser = null;
    this.outAnalyser = null;
    this._inLevelCb = null;
    this._outLevelCb = null;
    this.testTone = null;
    this.testToneGain = null;
    this.featuresSmoothed = { env:0, d_env:0, jerk:0, burst:0, zcr:0, gate:0 };
    this.levelCallback = null;
    this.mappings = []; // ensure iterable before any effects load
    this.masterGain = null;
  }
  
  isReady() {
    return !!this.ctx && this.ctx.state === 'running';
  }
  
  async init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      
      // Input
      this.mediaIn = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: this._inputDeviceId ? { exact: this._inputDeviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      const inNode = this.ctx.createMediaStreamSource(this.mediaIn);
      
      // Wet/Dry/Mix graph
      this.wetGain = this.ctx.createGain(); this.wetGain.gain.value = this.wet;
      this.dryGain = this.ctx.createGain(); this.dryGain.gain.value = 1 - this.wet;
      this.mix = this.ctx.createGain(); // sum node
      this.masterGain = this.ctx.createGain(); this.masterGain.gain.value = 1;
      // Analysers
      this.inAnalyser = this.ctx.createAnalyser(); this.inAnalyser.fftSize = 256;
      this.outAnalyser = this.ctx.createAnalyser(); this.outAnalyser.fftSize = 256;
      // RNBO placeholder chain tap (connect later)
      this.wetInput = this.ctx.createGain(); // mic -> wetInput -> RNBO chain -> wetGain
      inNode.connect(this.wetInput);
      inNode.connect(this.dryGain);
      inNode.connect(this.inAnalyser);
      this.dryGain.connect(this.mix);
      this.mix.connect(this.masterGain);
      this.masterGain.connect(this.outAnalyser);
      this.masterGain.connect(this.ctx.destination);
      
      // Output
      this.destStreamNode = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.destStreamNode);

      this.outEl = new Audio(); this.outEl.autoplay = true; this.outEl.srcObject = this.destStreamNode.stream;
      try { await this.outEl.play(); } catch (_) {}

      // Level meters
      const td = new Uint8Array(this.inAnalyser.frequencyBinCount);
      const od = new Uint8Array(this.outAnalyser.frequencyBinCount);
      const meterLoop = () => {
        try {
          this.inAnalyser.getByteTimeDomainData(td);
          this.outAnalyser.getByteTimeDomainData(od);
          const rms = d => {
            let s=0; for(let i=0;i<d.length;i++){ const v=(d[i]-128)/128; s+=v*v; }
            return Math.sqrt(s/d.length);
          };
          if (this._inLevelCb) this._inLevelCb(rms(td));
          if (this._outLevelCb) this._outLevelCb(rms(od));
          if (this.levelCallback) this.levelCallback(rms(od));
        } catch {}
        requestAnimationFrame(meterLoop);
      };
      meterLoop();

      this.nodes = { inNode };
      console.log('Audio engine initialized successfully');
    } catch (err) {
      console.error('Audio init error:', err);
      throw err;
    }
  }

  async setOutputDevice(deviceId) {
    try {
      if (this.outEl && this.outEl.setSinkId) {
        await this.outEl.setSinkId(deviceId);
      }
    } catch (err) {
      console.error('Error setting output device:', err);
    }
  }
  
  getSampleRate(){ return this.ctx?.sampleRate ?? 0; }
  getBaseLatency(){ return this.ctx?.baseLatency ?? 0; }
  onInputLevel(cb){ this._inLevelCb = cb; }
  onOutputLevel(cb){ this._outLevelCb = cb; }
  onLevel(cb){ this.levelCallback = cb; } // add setter used by UI
  ensurePlayback(){ try { this.outEl?.play(); } catch (_) {} }
  getWet(){ return this.wet; }
  setWet(v){
    const w = Math.min(1, Math.max(0, v));
    this.wet = w;
    if (!this.wetGain || !this.dryGain) return; // graph not ready yet
    this.wetGain.gain.value = w;
    this.dryGain.gain.value = 1 - w;
  }
  getBypass(){ return this.bypass; }
  setBypass(on){
    this.bypass = !!on;
    if (!this.ctx || !this.nodes?.inNode || !this.wetInput || !this.dryGain) {
      // Not initialized yet; just store state
      return;
    }
    const hasBypassParam = this.rnboDevices?.some(d => d.parameters.find(p=>/bypass/i.test(p.name)));
    if (hasBypassParam) {
      this.rnboDevices.forEach(d => {
        const p = d.parameters.find(p=>/bypass/i.test(p.name));
        if (p) p.value = this.bypass ? 1 : 0;
      });
    }
    this.setWet(this.bypass ? 0 : this.wet);
    // Optionally disconnect RNBO input when bypassed
    try { this.wetInput.disconnect(); } catch {}
    this.nodes?.inNode?.connect(this.bypass ? this.dryGain : this.wetInput);
  }
  getHearingLabel(){
    if (this.bypass || this.wet <= 0.001) return 'Dry';
    if (this.wet >= 0.999) return 'Wet';
    return 'Blend';
  }
  setTestTone(on){
    if (!this.ctx) return;
    if (on) {
      if (!this.testTone) {
        this.testTone = this.ctx.createOscillator();
        this.testTone.frequency.value = 440;
        this.testToneGain = this.ctx.createGain(); this.testToneGain.gain.value = 0.2;
        this.testTone.connect(this.testToneGain);
        // route: test tone goes into same src paths (both dry and wet)
        this.testToneGain.connect(this.wetInput);
        this.testToneGain.connect(this.dryGain);
        this.testTone.start();
      }
    } else {
      try { this.testTone?.stop(); } catch {}
      try { this.testTone?.disconnect(); this.testToneGain?.disconnect(); } catch {}
      this.testTone = null; this.testToneGain = null;
    }
  }
  hasRNBO(){ return Array.isArray(this.rnboDevices) && this.rnboDevices.length>0; }
  getParam(id){
    for (const d of (this.rnboDevices||[])) {
      const p = d.parameters.find(pp => pp.name === id);
      if (p) return p;
    }
    return null;
  }
  
  async loadRnboPatches(urls) {
    try {
      if (!this.ctx) throw new Error('Audio context not initialized. Click "Start Audio" first.');
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      try { this.nodes.placeholder?.disconnect(); } catch {}
      if (this.rnboDevices?.length) {
        this.rnboDevices.forEach(d => { try { d.node.disconnect(); } catch {} });
        this.rnboDevices = [];
      }
      const devices = [];
      for (const url of urls) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Patch fetch failed: ${res.status} ${res.statusText}`);
        const patchData = await res.json();
        const { device, node } = await loadRNBOEffect(patchData, this.ctx);
        if (!device?.node) throw new Error('RNBO device created without node');
        devices.push(device);
      }
      // Connect wet path: wetInput -> d0 -> d1 -> ... -> wetGain -> mix
      let last = this.wetInput;
      devices.forEach(d => { last.connect(d.node); last = d.node; });
      last.connect(this.wetGain);
      this.wetGain.connect(this.mix);
      this.rnboDevices = devices;
      this.rnboDevice = devices[devices.length - 1];
      this.randomiseMappings();
      console.log('✅ RNBO patches loaded:', urls);
    } catch (err) {
      console.error('RNBO load error:', err);
      throw new Error(`RNBO load failed: ${err.message}`);
    }
  }
  
  async setInputDevice(deviceId) {
    this._inputDeviceId = deviceId;
    if (!this.ctx || !this.nodes) return;
    try {
      try { this.nodes.inNode.disconnect(); } catch (_) {}
      try { this.mediaIn.getTracks().forEach(t => t.stop()); } catch (_) {}
      this.mediaIn = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      const inNode = this.ctx.createMediaStreamSource(this.mediaIn);
      
      // Re-wire same as init: mic -> wetInput, dryGain, inAnalyser
      inNode.connect(this.wetInput);
      inNode.connect(this.dryGain);
      inNode.connect(this.inAnalyser);
      
      this.nodes.inNode = inNode;
    } catch (err) {
      console.error('Error setting input device:', err);
      throw err;
    }
  }
  
  async fadeOutAndStop(seconds = 1.5) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      const g = this.masterGain?.gain;
      if (g) { g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + seconds); }
    } catch {}
    await new Promise(r => setTimeout(r, Math.max(0, seconds * 1000)));
    try { this.setTestTone(false); } catch {}
    try { this.setWet(0); } catch {}
    this.bypass = true;
    try { this.mediaIn?.getTracks()?.forEach(t => t.stop()); } catch {}
    try { this.outEl?.pause(); this.outEl.srcObject = null; } catch {}
    try { await this.ctx.suspend(); await this.ctx.close(); } catch {}
    // Clear references for clean restart
    this.ctx = null; this.nodes = null; this.mediaIn = null;
    this.destStreamNode = null; this.outEl = null;
    this.inAnalyser = null; this.outAnalyser = null;
    this.masterGain = null; this.wetGain = null; this.dryGain = null; this.mix = null; this.wet = 0;
    if (this.rnboDevices?.length) { this.rnboDevices = []; this.rnboDevice = null; }
  }
  
  applyFeatures(f) {
    if (!this.ctx) return;
    // clamp + simple smoothing
    const clamp01 = v => Math.min(1, Math.max(0, v || 0));
    const alpha = 0.2;
    for (const k of ['env','d_env','jerk','burst','zcr','gate']) {
      const v = clamp01(f[k]);
      this.featuresSmoothed[k] = this.featuresSmoothed[k]*(1-alpha) + v*alpha;
    }
    // Gate → WET
    const targetWet = this.featuresSmoothed.gate > 0.5 ? 0.8 : 0.2;
    this.setWet(this.bypass ? 0 : targetWet);
    // mapping loop
    for (const m of this.mappings) {
      const x = clamp01(this.featuresSmoothed[m.feature]);
      const val = m.min + (m.max - m.min) * (m.curve ? m.curve(x) : x);
      const p = this.getParam(m.paramId);
      if (p) { try { p.value = val; } catch {} } // gray/skip handled by UI
    }
  }
  
  randomiseMappings() {
    if (!this.rnboDevices || this.rnboDevices.length === 0) return;
    const allParams = this.rnboDevices.flatMap(d => d.parameters || []);
    const params = allParams.filter(p => !/bypass/i.test(p.name) && p.max > p.min);
    const features = ["env", "d_env", "jerk", "burst", "zcr"].sort(() => Math.random() - 0.5);
    const selected = params.slice(0, Math.min(6, params.length));
    this.mappings = selected.map((p, i) => {
      const f = features[i % features.length];
      return { feature: f, paramId: p.name, min: p.min, max: p.max };
    });
  }
  
  clearMappings(){ this.mappings = []; }
  getFeatureState(){ return { values: { ...this.featuresSmoothed } }; }
}