export function holdScript(buttonId: string, fillId: string, labelId: string, seconds: number) {
  return `<script>
(() => {
  const button = document.getElementById('${buttonId}');
  const fill = document.getElementById('${fillId}');
  const label = document.getElementById('${labelId}');
  let frame = 0;
  let owner = null;
  let confirmed = false;
  const cancel = () => {
    cancelAnimationFrame(frame);
    owner = null;
    if (!confirmed) fill.style.width = '0%';
  };
  const start = (input) => {
    if (owner !== null || confirmed) return;
    owner = input;
    const startTime = performance.now();
    const tick = (now) => {
      const percent = Math.min(100, (now - startTime) / ${Math.round(seconds * 1000)} * 100);
      fill.style.width = percent + '%';
      if (percent < 100) frame = requestAnimationFrame(tick);
      else {
        confirmed = true;
        label.textContent = '✓ 実行確定';
      }
    };
    frame = requestAnimationFrame(tick);
  };
  button.addEventListener('pointerdown', (event) => {
    if (event.button === 0) start(event.pointerId);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, (event) => { if (owner === event.pointerId) cancel(); });
  }
  button.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) start(event.key);
  });
  button.addEventListener('keyup', (event) => { if (owner === event.key) cancel(); });
  button.addEventListener('blur', cancel);
  window.addEventListener('pagehide', cancel);
  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
})();
</script>`;
}

export function copyFeedbackScript(buttonId: string, successClass: string) {
  return `<script>
(() => {
  const button = document.getElementById('${buttonId}');
  const originalClass = button.className;
  const originalText = button.textContent.trim();
  let timer;
  button.addEventListener('click', async () => {
    clearTimeout(timer);
    button.disabled = true;
    button.className = originalClass;
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.className = '${successClass}';
      button.textContent = '✓ コピー完了！';
    } catch {
      button.textContent = 'コピーできませんでした。もう一度お試しください';
    } finally {
      button.disabled = false;
      timer = setTimeout(() => {
        button.className = originalClass;
        button.textContent = originalText;
      }, 1600);
    }
  });
})();
</script>`;
}
