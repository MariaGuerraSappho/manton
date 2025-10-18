const RNBO_VERSION = "1.4.0"; // match my patcher export

let rnboReady = null;
export async function getRNBO() {
  if (rnboReady) return rnboReady;

  rnboReady = (async () => {
    // A) CDN ESM (pinned)
    try {
      const mod = await import(`https://esm.sh/@rnbo/js@${RNBO_VERSION}?bundle&target=es2020`);
      const RNBO = mod?.default ?? mod;
      if (RNBO?.createDevice) {
        // Optional sanity log
        console.log(`[RNBO] Using @rnbo/js ${RNBO_VERSION} from esm.sh`);
        return RNBO;
      }
      console.warn("[RNBO] esm.sh loaded but createDevice missing, falling back.");
    } catch (e) {
      console.warn("[RNBO] esm.sh import failed, falling back to local files:", e);
    }

    // B) Local fallback (same-origin, pinned)
    // Place these files at /rnbo/1.4.0/: rnbo.min.js, rnbo.wasm, rnbo.worklet.js
    await new Promise((resolve, reject) => {
      if (window.RNBO?.createDevice) return resolve();
      const s = document.createElement("script");
      s.src = `/rnbo/${RNBO_VERSION}/rnbo.min.js`;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Failed to load /rnbo/${RNBO_VERSION}/rnbo.min.js`));
      document.head.appendChild(s);
    });

    if (typeof window.RNBO?.setup === "function") {
      await window.RNBO.setup({
        wasmURL: `/rnbo/${RNBO_VERSION}/rnbo.wasm`,
        workletURL: `/rnbo/${RNBO_VERSION}/rnbo.worklet.js`
      });
    }

    if (!window.RNBO?.createDevice) {
      throw new Error("RNBO loaded but createDevice not found");
    }

    console.log(`[RNBO] Using local RNBO ${RNBO_VERSION}`);
    return window.RNBO;
  })();

  return rnboReady;
}