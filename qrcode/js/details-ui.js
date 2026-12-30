'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const STORAGE_KEY = 'qr_meker_details_state_v1';
  const detailsNodes = Array.from(document.querySelectorAll('details[data-details-id]'));
  if (detailsNodes.length === 0) {
    return;
  }

  const getPathKey = () => {
    try {
      const url = new URL(window.location.href);
      return url.pathname || '/';
    } catch {
      return window.location.pathname || '/';
    }
  };

  const pathKey = getPathKey();

  const loadStore = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const saveStore = (store) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // 保存不可でも動作継続
    }
  };

  const writeCurrentState = (changedDetails) => {
    const store = loadStore();
    // Keep all unreadable settings intact. Only an actual missing key starts a new store.
    if (!store) return;
    const current = Object.hasOwn(store, pathKey) ? store[pathKey] : null;
    const next = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
    let changed = false;
    changedDetails.forEach((detail) => {
      const id = detail.dataset.detailsId;
      if (next[id] !== detail.open) {
        next[id] = detail.open;
        changed = true;
      }
    });
    if (!changed) return;
    store[pathKey] = next;
    saveStore(store);
  };

  const restoreState = () => {
    const store = loadStore();
    const pageState = store && Object.hasOwn(store, pathKey) ? store[pathKey] : null;
    if (!pageState || typeof pageState !== 'object' || Array.isArray(pageState)) {
      return;
    }
    detailsNodes.forEach((detail) => {
      const id = detail.dataset.detailsId;
      if (Object.prototype.hasOwnProperty.call(pageState, id)) {
        detail.open = Boolean(pageState[id]);
      }
    });
  };

  const faqRoot = document.querySelector('[data-faq-controls]');
  const faqOpenAllBtn = faqRoot ? faqRoot.querySelector('[data-faq-open-all]') : null;
  const faqCloseAllBtn = faqRoot ? faqRoot.querySelector('[data-faq-close-all]') : null;
  const faqDetails = faqRoot ? Array.from(faqRoot.querySelectorAll('details[data-details-id]')) : [];

  const updateFaqButtons = () => {
    if (!faqOpenAllBtn || !faqCloseAllBtn || faqDetails.length === 0) return;
    const allOpen = faqDetails.every((detail) => detail.open);
    const allClosed = faqDetails.every((detail) => !detail.open);
    faqOpenAllBtn.disabled = allOpen;
    faqCloseAllBtn.disabled = allClosed;
  };

  const observed = new WeakMap();
  const setFaqOpenState = (open) => {
    faqDetails.forEach((detail) => {
      detail.open = open;
      observed.set(detail, detail.open);
    });
    // One deliberate bulk action, one write; its queued toggle events do not repeat it.
    writeCurrentState(faqDetails);
    updateFaqButtons();
  };

  restoreState();
  detailsNodes.forEach((detail) => {
    observed.set(detail, detail.open);
    detail.addEventListener('toggle', () => {
      if (observed.get(detail) !== detail.open) {
        observed.set(detail, detail.open);
        writeCurrentState([detail]);
      }
      updateFaqButtons();
    });
  });

  if (faqOpenAllBtn && faqCloseAllBtn && faqDetails.length > 0) {
    faqOpenAllBtn.addEventListener('click', () => {
      setFaqOpenState(true);
    });
    faqCloseAllBtn.addEventListener('click', () => {
      setFaqOpenState(false);
    });
    updateFaqButtons();
  }
});
