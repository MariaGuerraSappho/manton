export class Visualiser {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 0;
    this.height = 0;

    // Raw features
    this.features = { env: 0, d_env: 0, jerk: 0, burst: 0, zcr: 0, gate: 0 };

    // Adaptive scalers (rolling max with decay)
    this.scalers = {
      env: { max: 0.01, decay: 0.995 },
      d_env: { max: 0.01, decay: 0.995 },
      jerk: { max: 0.01, decay: 0.995 },
      burst: { max: 0.01, decay: 0.995 },
      zcr: { max: 0.01, decay: 0.995 }
    };

    // Detector scores (0-1)
    this.detectors = {
      BEND: 0,
      SPEED: 0,
      SHAKE: 0,
      HIT: 0,
      VIBRATE: 0
    };

    // Display values with decay
    this.displays = {
      BEND: 0,
      SPEED: 0,
      SHAKE: 0,
      HIT: 0,
      VIBRATE: 0
    };

    // Timeline history (10s at 60fps = 600 samples)
    this.timelineData = [];
    this.maxTimelineSamples = 600;

    // Event badges
    this.events = []; // {type, time, score}
    this.eventThresholds = {
      BEND: { q75: 0.6, buffer: [] },
      SPEED: { q75: 0.6, buffer: [] },
      SHAKE: { q75: 0.6, buffer: [] },
      HIT: { q75: 0.6, buffer: [] },
      VIBRATE: { q75: 0.6, buffer: [] }
    };
    this.eventCrossState = { BEND: false, SPEED: false, SHAKE: false, HIT: false, VIBRATE: false };
    this.eventCrossCount = { BEND: 0, SPEED: 0, SHAKE: 0, HIT: 0, VIBRATE: 0 };

    // Smooth env for VIBRATE
    this.smoothEnv = 0;

    this.lastTime = performance.now();

    this._resize();
    window.addEventListener("resize", () => this._resize());
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  push({ env = 0, d_env = 0, jerk = 0, burst = 0, zcr = 0, gate = 0 }) {
    this.features = { env, d_env, jerk, burst, zcr, gate };

    // Update scalers
    for (const key of ["env", "d_env", "jerk", "burst", "zcr"]) {
      const val = Math.abs(this.features[key]);
      const s = this.scalers[key];
      s.max = Math.max(s.max * s.decay, val);
    }

    // Scale features to 0-1
    const E = this._scale("env", env);
    const D = this._scale("d_env", Math.abs(d_env));
    const J = this._scale("jerk", Math.abs(jerk));
    const B = this._scale("burst", burst);
    const Z = this._scale("zcr", zcr);

    // Smooth env for VIBRATE (50ms ~ 3 samples at 60fps)
    this.smoothEnv = this.smoothEnv * 0.7 + E * 0.3;

    // Compute detector scores
    const stability = 1 - Math.min(1, D);
    this.detectors.BEND = Math.min(1, Math.max(0, E * stability));
    this.detectors.SPEED = Math.min(1, Math.max(0, D * (1 - J * 0.6)));
    this.detectors.SHAKE = Math.min(1, Math.max(0, 0.6 * Z + 0.4 * B));
    this.detectors.HIT = Math.min(1, Math.max(0, 0.7 * J + 0.3 * D));
    this.detectors.VIBRATE = Math.min(1, Math.max(0, Z * this.smoothEnv));

    // Update event thresholds (3s window = 180 samples)
    const maxBuffer = 180;
    for (const type of ["BEND", "SPEED", "SHAKE", "HIT", "VIBRATE"]) {
      const buf = this.eventThresholds[type].buffer;
      buf.push(this.detectors[type]);
      if (buf.length > maxBuffer) buf.shift();
      if (buf.length > 10) {
        const sorted = buf.slice().sort((a, b) => a - b);
        this.eventThresholds[type].q75 = sorted[Math.floor(sorted.length * 0.75)];
      }
    }

    // Detect events (cross threshold for 2 samples)
    for (const type of ["BEND", "SPEED", "SHAKE", "HIT", "VIBRATE"]) {
      const score = this.detectors[type];
      const thresh = Math.max(0.6, this.eventThresholds[type].q75);
      const wasAbove = this.eventCrossState[type];
      const isAbove = score > thresh;

      if (isAbove && !wasAbove) {
        this.eventCrossCount[type] = 1;
      } else if (isAbove && wasAbove) {
        this.eventCrossCount[type]++;
        if (this.eventCrossCount[type] === 2) {
          this.events.push({ type, time: Date.now(), score });
        }
      } else {
        this.eventCrossCount[type] = 0;
      }
      this.eventCrossState[type] = isAbove;
    }

    // Keep only last 10s of events
    const now = Date.now();
    this.events = this.events.filter(e => now - e.time < 10000);

    // Add to timeline
    this.timelineData.push({ env, d_env: Math.abs(d_env), time: now });
    if (this.timelineData.length > this.maxTimelineSamples) this.timelineData.shift();
  }

  _scale(key, val) {
    const s = this.scalers[key];
    if (s.max < 0.001) return 0;
    return Math.min(1, Math.max(0, val / s.max));
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width * window.devicePixelRatio;
    this.height = rect.height * window.devicePixelRatio;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  _loop() {
    const now = performance.now();
    const dt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    // Update display values with decay (τ = 0.4s)
    const tau = 0.4;
    for (const type of ["BEND", "SPEED", "SHAKE", "HIT", "VIBRATE"]) {
      const score = this.detectors[type];
      this.displays[type] = Math.max(score, this.displays[type] - dt / tau);
    }

    this._draw();
    requestAnimationFrame(this._loop);
  }

  _draw() {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio;

    ctx.clearRect(0, 0, this.width, this.height);

    // Layout: top 40% = timeline, bottom 60% = meters
    const timelineH = this.height * 0.4;
    const metersH = this.height * 0.6;

    // Gate glow
    if (this.features.gate > 0.5) {
      ctx.fillStyle = "rgba(56, 224, 224, 0.04)";
      ctx.fillRect(0, 0, this.width, timelineH);
    }

    // Draw timeline
    this._drawTimeline(0, 0, this.width, timelineH, dpr);

    // Draw meters
    this._drawMeters(0, timelineH, this.width, metersH, dpr);
  }

  _drawTimeline(x, y, w, h, dpr) {
    const ctx = this.ctx;
    const padding = 16 * dpr;
    const graphW = w - padding * 2;
    const graphH = h - padding * 2;
    const graphX = x + padding;
    const graphY = y + padding;

    // Background
    ctx.fillStyle = "#0f1113";
    ctx.fillRect(graphX, graphY, graphW, graphH);

    if (this.timelineData.length < 2) return;

    // Auto-scale env and d_env
    let maxEnv = 0.01, maxD = 0.01;
    for (const d of this.timelineData) {
      maxEnv = Math.max(maxEnv, Math.abs(d.env));
      maxD = Math.max(maxD, d.d_env);
    }

    const scaleEnv = (v) => graphY + graphH - ((v / maxEnv) * graphH * 0.9);
    const scaleD = (v) => graphY + graphH - ((v / maxD) * graphH * 0.9);

    const now = Date.now();
    const timeSpan = 10000; // 10s

    // Draw lines
    ctx.lineWidth = 1.5 * dpr;

    // env line (aqua)
    ctx.strokeStyle = "#38e0e0";
    ctx.beginPath();
    this.timelineData.forEach((d, i) => {
      const px = graphX + ((now - d.time) / timeSpan) * graphW;
      const px2 = graphX + graphW - px + graphX;
      const py = scaleEnv(Math.abs(d.env));
      if (i === 0) ctx.moveTo(px2, py);
      else ctx.lineTo(px2, py);
    });
    ctx.stroke();

    // d_env line (grey)
    ctx.strokeStyle = "#6b7280";
    ctx.beginPath();
    this.timelineData.forEach((d, i) => {
      const px = graphX + ((now - d.time) / timeSpan) * graphW;
      const px2 = graphX + graphW - px + graphX;
      const py = scaleD(d.d_env);
      if (i === 0) ctx.moveTo(px2, py);
      else ctx.lineTo(px2, py);
    });
    ctx.stroke();

    // Event badges
    const colors = {
      BEND: "#38e0e0",
      SPEED: "#6b7280",
      SHAKE: "#f59e0b",
      HIT: "#ff6b6b",
      VIBRATE: "#22c55e"
    };
    this.events.forEach(e => {
      const age = now - e.time;
      if (age > timeSpan) return;
      const px = graphX + graphW - (age / timeSpan) * graphW;
      const py = graphY + 8 * dpr;

      ctx.fillStyle = colors[e.type];
      ctx.fillRect(px - 3 * dpr, py, 6 * dpr, 12 * dpr);

      ctx.fillStyle = "#fff";
      ctx.font = `${8 * dpr}px "Noto Sans", sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(e.type[0], px, py + 9 * dpr);
    });

    // Border
    ctx.strokeStyle = "#24262b";
    ctx.lineWidth = 1;
    ctx.strokeRect(graphX, graphY, graphW, graphH);
  }

  _drawMeters(x, y, w, h, dpr) {
    const ctx = this.ctx;
    const padding = 16 * dpr;
    const meterW = w - padding * 2;
    const meterH = (h - padding * 6) / 5;

    const meters = [
      { label: "BEND", color: "#38e0e0", value: this.displays.BEND },
      { label: "SPEED", color: "#6b7280", value: this.displays.SPEED },
      { label: "SHAKE", color: "#f59e0b", value: this.displays.SHAKE },
      { label: "HIT", color: "#ff6b6b", value: this.displays.HIT },
      { label: "VIBRATE", color: "#22c55e", value: this.displays.VIBRATE }
    ];

    meters.forEach((m, i) => {
      const my = y + padding + i * (meterH + padding);

      // Label
      ctx.fillStyle = "#9aa0a6";
      ctx.font = `${10 * dpr}px "Noto Sans", sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(m.label, x + padding, my + meterH * 0.5 + 3 * dpr);

      // Bar background
      const barX = x + padding + 80 * dpr;
      const barW = meterW - 80 * dpr;
      const barH = meterH * 0.6;
      const barY = my + (meterH - barH) * 0.5;

      ctx.fillStyle = "#0f1113";
      ctx.fillRect(barX, barY, barW, barH);

      // Fill
      const fillW = barW * Math.min(1, Math.max(0, m.value));
      if (fillW > 0) {
        ctx.fillStyle = m.color;
        ctx.fillRect(barX, barY, fillW, barH);
      }

      // Peak cap
      if (fillW > 2 * dpr) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(barX + fillW - 2 * dpr, barY, 2 * dpr, barH);
      }

      // Border
      ctx.strokeStyle = "#24262b";
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, barY, barW, barH);
    });
  }
}