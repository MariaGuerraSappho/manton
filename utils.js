export function projectImageURL(projectId) {
  const fallback = '/assets/placeholder.png';
  return fallback;
}

export function loadSafeImage(imgEl, projectId) {
  if (!imgEl) return;
  imgEl.src = projectImageURL(projectId);
  const onErr = () => {
    console.warn('Using placeholder for', imgEl.src);
    imgEl.src = '/assets/placeholder.png';
  };
  imgEl.onerror = onErr;
  imgEl.addEventListener('error', onErr);
}

export function postToIframe(iframe, message) {
  if (!iframe || !iframe.contentWindow) return;
  try {
    const src = iframe.getAttribute('src') || '';
    const origin = /^https?:\/\//.test(src) ? new URL(src).origin : '*';
    iframe.contentWindow.postMessage(message, origin);
  } catch {
    iframe.contentWindow.postMessage(message, '*');
  }
}