import { registerToolUpdates } from '../pwa-update-client.js?v=20261201-1';

(() => {
  const installButton = document.getElementById('pwaInstallButton');
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const isStandalone = () => (
    window.matchMedia?.('(display-mode: standalone)').matches
    || navigator.standalone === true
  );

  let deferredInstallPrompt = null;
  let activeToast = null;

  function closeToast() {
    if (!activeToast) return;
    activeToast.remove();
    activeToast = null;
  }

  function showToast(message, options = {}) {
    closeToast();

    const toast = document.createElement('div');
    toast.className = 'pwa-toast';
    toast.setAttribute('role', 'status');

    const text = document.createElement('span');
    text.className = 'pwa-toast__message';
    text.textContent = message;
    toast.append(text);

    if (options.secondaryLabel) {
      const secondary = document.createElement('button');
      secondary.type = 'button';
      secondary.className = 'pwa-toast__button';
      secondary.textContent = options.secondaryLabel;
      secondary.addEventListener('click', closeToast);
      toast.append(secondary);
    }

    document.body.append(toast);
    activeToast = toast;

    if (options.autoCloseMs) {
      window.setTimeout(() => {
        if (activeToast === toast) closeToast();
      }, options.autoCloseMs);
    }
    return toast;
  }

  function hideInstallButton() {
    if (installButton) installButton.hidden = true;
  }

  function showInstallButton() {
    if (!installButton || isStandalone()) return;
    installButton.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    showInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    hideInstallButton();
    showToast('ホーム画面に追加しました。次回から1タップで開けます。', {
      autoCloseMs: 4200,
    });
  });

  if (installButton) {
    installButton.addEventListener('click', async () => {
      if (isStandalone()) {
        hideInstallButton();
        return;
      }

      if (deferredInstallPrompt) {
        const prompt = deferredInstallPrompt;
        deferredInstallPrompt = null;
        hideInstallButton();

        try {
          await prompt.prompt();
          await prompt.userChoice;
        } catch (error) {
          console.warn('PWA install prompt failed:', error);
        }
        return;
      }

      if (isIos) {
        showToast('Safariの共有ボタンから「ホーム画面に追加」を選んでください。', {
          secondaryLabel: '閉じる',
        });
      }
    });
  }

  if (isIos && !isStandalone()) {
    showInstallButton();
  }

  const displayMode = window.matchMedia?.('(display-mode: standalone)');
  displayMode?.addEventListener?.('change', () => {
    if (isStandalone()) hideInstallButton();
  });

  registerToolUpdates('./sw.js', './', () =>
    document.dispatchEvent(new Event('screenshot-crop-before-update', { cancelable: true }))
  );
})();
