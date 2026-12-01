(() => {
  'use strict';
  const storageKey = 'jmn_v2_theme';
  const root = document.documentElement;

  function restoreTheme() {
    let theme = 'light';
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === 'dark' || saved === 'auto') theme = saved;
    } catch {
      // ストレージを使用できないときも、テーマはこの画面で切り替えられる。
    }
    root.dataset.theme = theme;
    const select = document.getElementById('theme');
    if (select) select.value = theme;
  }

  // 本文の描画前に、以前このツールで選んだテーマを反映する。
  restoreTheme();
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) restoreTheme();
  });

  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('theme');
    select.value = root.dataset.theme;
    select.addEventListener('change', () => {
      root.dataset.theme = select.value;
      try {
        localStorage.setItem(storageKey, select.value);
      } catch {
        // 保存が無効でも、選んだテーマをこの画面に保つ。
      }
    });
  });
})();
