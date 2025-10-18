export class BleHandler extends EventTarget {
  constructor({ targetName = "PiezoXiao" } = {}) {
    super();
    this.targetName = targetName;
    this.device = null;
    this.charRX = null;
    this.buffer = "";
    this.NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
    this.NUS_RX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  }
  async connect() {
    try {
      this.dispatchEvent(new Event("scanstart"));
      if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) throw new Error("Bluetooth unavailable");
      const cached = (navigator.bluetooth.getDevices ? await navigator.bluetooth.getDevices() : []).find(d => d.name?.includes(this.targetName));
      const req = cached || await this._requestWithFallback();
      this.device = req;
      const server = await this.device.gatt.connect();
      const service = await server.getPrimaryService(this.NUS_SERVICE);
      this.charRX = await service.getCharacteristic(this.NUS_RX);
      await this.charRX.startNotifications();
      this.charRX.addEventListener("characteristicvaluechanged", this._onRX.bind(this));
      this.device.addEventListener("gattserverdisconnected", () => this._onDisconnect());
      this.dispatchEvent(new Event("connect"));
    } catch (e) {
      console.error("BLE connect error", e);
      this._onDisconnect();
    } finally {
      this.dispatchEvent(new Event("scanend"));
    }
  }
  _onDisconnect() {
    this.dispatchEvent(new Event("disconnect"));
  }
  _onRX(event) {
    const dv = event.target.value;
    let chunk = "";
    for (let i = 0; i < dv.byteLength; i++) chunk += String.fromCharCode(dv.getUint8(i));
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      const parts = line.split(",").map(s => s.trim());
      if (parts.length < 7) continue;
      const [t, env, d_env, jerk, burst, gate, zcr] = parts.map(parseFloat);
      const detail = { t, env, d_env, jerk, burst, gate, zcr };
      this.dispatchEvent(new CustomEvent("data", { detail }));
    }
  }
  async _requestWithFallback() {
    // Use a single, broad request so the picker shows all devices
    return await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [this.NUS_SERVICE]
    });
  }
}