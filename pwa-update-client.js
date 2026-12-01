// 作業内容を保存したり移したりせず、まだ使い始めていない画面だけを新しい版で開き直す。
export function registerToolUpdates(workerPath, scope, canReload = () => true) {
  const workers = window.isSecureContext && navigator.serviceWorker;
  if (!workers) return;

  const workerUrl = new URL(workerPath, document.baseURI).href;
  let previous = workers.controller;
  let used = false;
  let refreshTimer;
  function protectWork(event) {
    if (!event.isTrusted) return;
    used = true;
    clearTimeout(refreshTimer);
  }
  for (const type of ['pointerdown', 'keydown', 'click', 'input', 'change', 'paste', 'drop', 'compositionstart']) {
    document.addEventListener(type, protectWork, { capture: true, passive: true });
  }
  workers.addEventListener('controllerchange', () => {
    const current = workers.controller;
    const replaced = previous?.scriptURL === workerUrl && current?.scriptURL === workerUrl && previous !== current;
    previous = current;
    if (!replaced || used) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!used && !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') &&
          !document.querySelector('dialog[open]') && canReload()) window.location.reload();
    }, 1500);
  });

  workers.register(workerPath, { scope, updateViaCache: 'none' }).then(registration => {
    if (!registration) return;
    let lastCheck = 0;
    let checking = false;
    function check() {
      if (!registration.active || registration.installing || checking || document.hidden || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheck < 60_000) return;
      lastCheck = now;
      checking = true;
      registration.update().catch(() => {}).finally(() => { checking = false; });
    }
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('online', () => { lastCheck = 0; check(); });
    window.setInterval(check, 5 * 60_000);
    check();
  }).catch(error => console.warn('Service worker registration failed:', error));
}
