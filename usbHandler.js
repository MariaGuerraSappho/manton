export class UsbHandler extends EventTarget {
  constructor() {
    super();
    this.port = null;
    this.reader = null;
    this.buffer = "";
  }
  async connect() {
    try {
      if (!("serial" in navigator)) throw new Error("Web Serial not supported");
      this.dispatchEvent(new Event("scanstart"));
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: 115200 });
      this._readLoop();
      this.dispatchEvent(new Event("connect"));
      this.port.addEventListener("disconnect", () => this._onDisconnect());
    } catch (e) {
      console.warn("USB connect error", e);
      this._onDisconnect();
    } finally {
      this.dispatchEvent(new Event("scanend"));
    }
  }
  _onDisconnect() { this.dispatchEvent(new Event("disconnect")); }
  async _readLoop() {
    const textDecoder = new TextDecoderStream();
    this.port.readable.pipeTo(textDecoder.writable).catch(()=>{});
    const readable = textDecoder.readable.getReader();
    this.reader = readable;
    try {
      while (true) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) this._enqueue(value);
      }
    } catch (_) {
    } finally {
      try { this.reader.releaseLock(); } catch (_) {}
      try { await this.port.close(); } catch (_) {}
      this._onDisconnect();
    }
  }
  _enqueue(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      const parts = line.split(",").map(s => s.trim());
      if (parts.length < 7) continue;
      const [t, env, d_env, jerk, burst, gate, zcr] = parts.map(parseFloat);
      if ([t, env, d_env, jerk, burst, gate, zcr].some(v => !Number.isFinite(v))) continue;
      const detail = { t, env, d_env, jerk, burst, gate, zcr };
      this.dispatchEvent(new CustomEvent("data", { detail }));
    }
  }
}

