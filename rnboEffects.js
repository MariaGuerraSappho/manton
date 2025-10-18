import { getRNBO } from './rnboLoader.js';

export async function loadRNBOEffect(patchData, audioContext) {
  const RNBO = await getRNBO();
  const device = await RNBO.createDevice({ context: audioContext, patcher: patchData });
  const node = device.node;
  console.log(`[RNBO] Loaded effect – ${device.parameters?.length ?? 0} params`);
  return { device, node };
}

export async function loadBuiltInEffect(effectName, audioContext) {
  const res = await fetch(`/${effectName}.json`);
  if (!res.ok) throw new Error(`Failed to fetch ${effectName}: ${res.status} ${res.statusText}`);
  const patchData = await res.json();
  return loadRNBOEffect(patchData, audioContext);
}

