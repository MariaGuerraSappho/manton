export function initUI({ ble, usb, viz, audio, elements }) {
  const {
    bleDot, bleConnect, randomise, mappingList, outputSelect,
    gateLed, jerkVal, burstVal, zcrVal, audioLevel, cpuText, usbConnect, inputSelect,
    startAudio, mainContent, currentEffectLabel, effectCount, stopAudio
  } = elements;

  let cpuSamples = [];
  let lastTS = performance.now();
  
  // Recording state
  let isRecording = false;
  let recordedData = [];
  const recordBtn = document.getElementById("recordBtn");
  const stopRecordBtn = document.getElementById("stopRecordBtn");
  const recordStatus = document.getElementById("recordStatus");
  const dataDisplay = document.getElementById("dataDisplay");
  const copyDataBtn = document.getElementById("copyDataBtn");

  const bypassToggle = document.getElementById("bypassToggle");
  const bypassText = document.getElementById("bypassText");
  const wetSlider = document.getElementById("wetSlider");
  const wetVal = document.getElementById("wetVal");
  const hearingText = document.getElementById("hearingText");
  const rnboConnText = document.getElementById("rnboConnText");
  const inLevel = document.getElementById("inLevel");
  const outLevel = document.getElementById("outLevel");
  const xrateText = document.getElementById("xrateText");
  const latencyText = document.getElementById("latencyText");
  const testToneToggle = document.getElementById("testToneToggle");

  // --- NEW: Audio Start Logic ---
  startAudio.addEventListener("click", async () => {
    try {
      startAudio.textContent = "Loading RNBO...";
      startAudio.disabled = true;
      
      await audio.init();
      // Make sure the output element is actively playing
      audio.ensurePlayback();
      audio.onLevel((rms) => { audioLevel.style.width = `${Math.min(100, Math.max(0, rms * 140))}%`; });
      audio.onInputLevel(rms => { inLevel.style.width = `${Math.min(100, Math.max(0, rms * 140))}%`; });
      audio.onOutputLevel(rms => { outLevel.style.width = `${Math.min(100, Math.max(0, rms * 140))}%`; });
      xrateText.textContent = `${audio.getSampleRate()} Hz`;
      latencyText.textContent = `${Math.round(audio.getBaseLatency()*1000)}`;
      wetSlider.value = audio.getWet().toFixed(2); wetVal.textContent = Number(wetSlider.value).toFixed(2);
      bypassToggle.checked = audio.getBypass(); bypassText.textContent = audio.getBypass() ? 'On' : 'Off';
      hearingText.textContent = audio.getHearingLabel();
      
      await populateInputs();
      await populateOutputs();
      
      const inId = inputSelect.value;
      if (inId) {
        try { await audio.setInputDevice(inId); } catch (err) { console.error('Input device error:', err); }
      }
      const outId = outputSelect.value;
      if (outId) {
        try { await audio.setOutputDevice(outId); } catch (err) { console.error('Output device error:', err); }
      }
      
      // Enable the rest of the UI
      startAudio.textContent = "Audio Running";
      mainContent.classList.add("ready");
      
    } catch (err) {
      console.error('Audio start error:', err);
      startAudio.disabled = false;
      startAudio.textContent = "Start Audio";
      alert('Failed to start audio engine: ' + err.message + '\n\nPlease check your internet connection and try again.');
    }
  });

  if (stopAudio) {
    stopAudio.addEventListener("click", async () => {
      try {
        await audio.fadeOutAndStop(1.5);
        mainContent.classList.remove("ready");
        hearingText.textContent = 'Dry';
        bypassToggle.checked = true; bypassText.textContent = 'On';
        wetSlider.value = '0'; wetVal.textContent = '0.00';
        rnboConnText.textContent = '❌';
        startAudio.disabled = false; startAudio.textContent = "Start Audio";
      } catch (e) { console.warn(e); }
    });
  }

  bypassToggle.addEventListener("change", () => {
    audio.setBypass(bypassToggle.checked);
    bypassText.textContent = bypassToggle.checked ? 'On' : 'Off';
    hearingText.textContent = audio.getHearingLabel();
    if (bypassToggle.checked) { wetSlider.value = '0'; wetVal.textContent = '0.00'; }
  });

  wetSlider.addEventListener("input", () => {
    audio.setWet(parseFloat(wetSlider.value));
    wetVal.textContent = Number(wetSlider.value).toFixed(2);
    hearingText.textContent = audio.getHearingLabel();
  });

  testToneToggle.addEventListener("change", () => {
    audio.setTestTone(testToneToggle.checked);
  });

  function setBleState(connected) {
    if (bleDot) bleDot.classList.toggle("ok", connected);
    if (bleConnect) bleConnect.textContent = connected ? "Connected" : "Connect PiezoXiao";
  }

  async function populateOutputs() {
    if (!outputSelect) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outs = devices.filter(d => d.kind === "audiooutput");
    outputSelect.innerHTML = "";
    outs.forEach(d => {
      const opt = document.createElement("option");
      opt.value = d.deviceId; opt.textContent = d.label || `Output ${outs.indexOf(d) + 1}`;
      outputSelect.appendChild(opt);
    });
  }

  async function populateInputs() {
    if (!inputSelect) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const ins = devices.filter(d => d.kind === "audioinput");
    inputSelect.innerHTML = "";
    ins.forEach((d, i) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId; opt.textContent = d.label || `Input ${i + 1}`;
      inputSelect.appendChild(opt);
    });
  }

  bleConnect.addEventListener("click", async () => {
    if (!audio.isReady()) {
      alert("Please start the audio engine first.");
      return;
    }
    try {
      await ble.connect();
    } catch (err) {
      console.error('BLE connect error:', err);
      alert('Failed to connect: ' + err.message);
    }
  });

  if (usbConnect) {
    usbConnect.addEventListener("click", async () => {
      if (!audio.isReady()) {
        alert("Please start the audio engine first.");
        return;
      }
      try {
        await usb.connect();
      } catch (err) {
        console.error('USB connect error:', err);
        alert('Failed to connect: ' + err.message);
      }
    });
  }

  if (outputSelect) {
    outputSelect.addEventListener("change", async (e) => {
      try { await audio.setOutputDevice(e.target.value); } catch (err) { console.warn("setSinkId failed", err); }
    });
  }
  if (inputSelect) {
    inputSelect.addEventListener("change", async (e) => {
      try { await audio.setInputDevice(e.target.value); } catch (err) { console.warn("setInputDevice failed", err); }
    });
  }

  const formatEffectName = (url) => {
    const base = (url || '').split('/').pop().replace('.json','');
    return (base.replace('rnbo.','') || 'Unknown').replace(/(^|[-_])(\w)/g, (_,a,b)=> (a?' ':'')+b.toUpperCase());
  };

  if (currentEffectLabel) currentEffectLabel.textContent = 'Effect: None';

  randomise.addEventListener("click", async () => {
    try {
      if (!audio.isReady()) { alert('Please click "Start Audio" first.'); return; }
      const count = Math.max(1, Math.min(3, parseInt(effectCount?.value || "1", 10)));
      const pool = PATCHES.slice().sort(() => Math.random() - 0.5);
      const chosen = pool.slice(0, count);
      randomise.disabled = true; randomise.textContent = "Loading...";
      await audio.loadRnboPatches(chosen);
      const names = chosen.map(formatEffectName).join(' + ');
      if (currentEffectLabel) currentEffectLabel.textContent = `${count > 1 ? 'Effects' : 'Effect'}: ${names}`;
      renderMappings();
      randomise.disabled = false; randomise.textContent = "Randomise";
    } catch (err) {
      console.error('Randomise failed:', err);
      alert(`Failed to load effects: ${err.message}`);
      randomise.disabled = false; randomise.textContent = "Randomise";
    }
  });

  function renderMappings() {
    if (!mappingList) return;
    mappingList.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:8px;">
        <button id="btnRandomizeMap" class="primary">🔄 Randomize Mappings</button>
        <button id="btnClearMap">🗑 Clear Mappings</button>
      </div>
      <div style="max-height:260px;overflow:auto;border:1px solid #24262b;border-radius:8px;">
        <table style="width:100%;border-collapse:collapse;font-size:11px;">
          <thead style="position:sticky;top:0;background:#0f1113;">
            <tr>
              <th style="text-align:left;padding:6px 8px;">Feature</th>
              <th style="text-align:right;padding:6px 8px;">Value</th>
              <th style="text-align:right;padding:6px 8px;">Scaled</th>
              <th style="text-align:left;padding:6px 8px;">RNBO Param</th>
              <th style="text-align:right;padding:6px 8px;">Range</th>
              <th style="text-align:right;padding:6px 8px;">Param Out</th>
            </tr>
          </thead>
          <tbody id="mapRows"></tbody>
        </table>
      </div>`;
    const tbody = mappingList.querySelector("#mapRows");
    const rows = [];
    audio.mappings.forEach((m, i) => {
      const tr = document.createElement("tr");
      tr.dataset.paramId = m.paramId;
      tr.innerHTML = `
        <td style="padding:6px 8px;font-family:'Space Mono',monospace;">${m.feature}</td>
        <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="fv"></td>
        <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="sv"></td>
        <td style="padding:6px 8px;">${m.paramId}</td>
        <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;">[${m.min.toFixed(2)}..${m.max.toFixed(2)}]</td>
        <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="po"></td>`;
      tbody.appendChild(tr); rows.push(tr);
    });
    // Gate → WET virtual row
    const gtr = document.createElement("tr");
    gtr.innerHTML = `
      <td style="padding:6px 8px;font-family:'Space Mono',monospace;">gate→WET</td>
      <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="gatev">0.00</td>
      <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="wetv">0.00</td>
      <td style="padding:6px 8px;">WET</td>
      <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;">[0.00..1.00]</td>
      <td style="padding:6px 8px;text-align:right;font-family:'Space Mono',monospace;" class="po_wet">0.00</td>`;
    tbody.appendChild(gtr);
    // Buttons
    mappingList.querySelector("#btnRandomizeMap").onclick = () => { audio.randomiseMappings(); renderMappings(); };
    mappingList.querySelector("#btnClearMap").onclick = () => { audio.clearMappings(); renderMappings(); };
    // Throttled updater 50–100ms
    let last = 0;
    function tick(ts){
      if (ts - last < 60) return requestAnimationFrame(tick);
      last = ts;
      const st = audio.getFeatureState();
      rows.forEach(tr => {
        const id = tr.dataset.paramId;
        const map = audio.mappings.find(m=>m.paramId===id);
        const found = audio.getParam(id);
        tr.style.opacity = found ? 1 : 0.4;
        const fv = tr.querySelector('.fv');
        const sv = tr.querySelector('.sv');
        const po = tr.querySelector('.po');
        if (map) {
          const x = Math.min(1, Math.max(0, st.values[map.feature] ?? 0));
          const val = map.min + (map.max - map.min) * (map.curve ? map.curve(x) : x);
          fv.textContent = x.toFixed(2);
          sv.textContent = val.toFixed(2);
          po.textContent = found ? found.value.toFixed(2) : '—';
        }
      });
      gtr.querySelector('.gatev').textContent = (st.values.gate ?? 0).toFixed(2);
      gtr.querySelector('.wetv').textContent = audio.getWet().toFixed(2);
      gtr.querySelector('.po_wet').textContent = audio.getWet().toFixed(2);
      hearingText.textContent = audio.getHearingLabel();
      rnboConnText.textContent = audio.hasRNBO() ? '✅' : '❌';
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  
  function updateParameterDisplays() {
    if (!audio.mappings || audio.mappings.length === 0) return;
    
    audio.mappings.forEach(m => {
      const safeParamName = m.param.replace(/[^a-zA-Z0-9]/g, '_');
      const valueEl = document.querySelector(`.param-value-${safeParamName}`);
      const fillEl = document.querySelector(`.param-fill-${safeParamName}`);
      
      if (audio.rnboDevice) {
        const param = audio.rnboDevice.parameters.find(p => p.name === m.param);
        if (param) {
          const currentVal = param.value;
          m.currentValue = currentVal;
          
          if (valueEl) {
            valueEl.textContent = currentVal.toFixed(2);
          }
          
          if (fillEl) {
            const normalizedPos = ((currentVal - m.range.min) / (m.range.max - m.range.min)) * 100;
            fillEl.style.width = `${Math.max(0, Math.min(100, normalizedPos))}%`;
          }
        }
      }
    });
    
    requestAnimationFrame(updateParameterDisplays);
  }

  function updateReadouts(data) {
    jerkVal.textContent = (data.env ?? 0).toFixed(2);
    burstVal.textContent = (Math.abs(data.d_env) ?? 0).toFixed(2);
    zcrVal.textContent = (data.jerk ?? 0).toFixed(2);
    
    // Capture data if recording
    if (isRecording) {
      recordedData.push({
        timestamp: Date.now(),
        env: data.env,
        d_env: data.d_env,
        jerk: data.jerk,
        burst: data.burst,
        zcr: data.zcr,
        gate: data.gate
      });
      recordStatus.textContent = `Recording... ${recordedData.length} samples`;
    }
    
    // CPU proxy: frame-to-frame delta
    const now = performance.now();
    const dt = now - lastTS; lastTS = now;
    cpuSamples.push(dt);
    if (cpuSamples.length > 30) cpuSamples.shift();
    const avg = cpuSamples.reduce((a,b)=>a+b,0) / cpuSamples.length;
    cpuText.textContent = `${Math.round(avg)} ms`;
  }
  function updateGate(on) {
    gateLed.classList.toggle("on", on);
  }

  // Patch list
  const PATCHES = [
    "./rnbo.overdrive.json",
    "./rnbo.filterdelay.json",
    "./rnbo.flanger.json",
    "./rnbo.chorus.json",
    "./rnbo.wahwah.json",
    "./rnbo.tremolo.json",
    "./rnbo.vibrato.json",
    "./rnbo.ringmod.json",
    "./rnbo.pitchshifter.json",
    "./rnbo.octaver.json",
    "./rnbo.platereverb.json",
    "./rnbo.freqshifter.json",
    "./rnbo.freezer.json",
    "./rnbo.guitarsynth.json",
    "./rnbo.looper.json"
  ];

  // Recording controls
  recordBtn.addEventListener("click", () => {
    isRecording = true;
    recordedData = [];
    recordBtn.disabled = true;
    stopRecordBtn.disabled = false;
    recordStatus.textContent = "Recording... 0 samples";
    dataDisplay.value = "";
    copyDataBtn.disabled = true;
  });

  stopRecordBtn.addEventListener("click", () => {
    isRecording = false;
    recordBtn.disabled = false;
    stopRecordBtn.disabled = true;
    recordStatus.textContent = `Stopped. ${recordedData.length} samples captured.`;
    
    // Format data as CSV
    let csv = "timestamp,env,d_env,jerk,burst,zcr,gate\n";
    recordedData.forEach(d => {
      csv += `${d.timestamp},${d.env.toFixed(4)},${d.d_env.toFixed(4)},${d.jerk.toFixed(4)},${d.burst.toFixed(4)},${d.zcr.toFixed(4)},${d.gate.toFixed(4)}\n`;
    });
    
    dataDisplay.value = csv;
    copyDataBtn.disabled = false;
  });

  copyDataBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(dataDisplay.value);
      const originalText = copyDataBtn.textContent;
      copyDataBtn.textContent = "✓ Copied!";
      setTimeout(() => {
        copyDataBtn.textContent = originalText;
      }, 2000);
    } catch (err) {
      console.error("Copy failed", err);
      // Fallback: select text
      dataDisplay.select();
    }
  });

  // BLE state listeners
  ble.addEventListener("connect", () => setBleState(true));
  ble.addEventListener("disconnect", () => setBleState(false));
  ble.addEventListener("scanstart", () => { if (bleConnect) { bleConnect.textContent = "Scanning…"; bleConnect.disabled = true; } });
  ble.addEventListener("scanend", () => { if (bleConnect) { bleConnect.disabled = false; } });
  if (usb) {
    usb.addEventListener("connect", () => setBleState(true));
    usb.addEventListener("disconnect", () => setBleState(false));
    usb.addEventListener("scanstart", () => { if (usbConnect) { usbConnect.textContent = "Opening…"; usbConnect.disabled = true; } });
    usb.addEventListener("scanend", () => { if (usbConnect) { usbConnect.textContent = "Connect USB"; usbConnect.disabled = false; } });
  }

  return {
    setBleState,
    updateReadouts,
    updateGate
  };
}