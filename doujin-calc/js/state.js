/**
 * state.js (v1.4.0)
 * 同人即売会シミュレーター 状態管理 & 永続化ストア
 */

import { DOUJIN_CONFIG } from './config.js?v=20261121-tools';
import { DoujinCalculator } from './calculator.js?v=20261219-price';
import { captureSharedPlan, takeSharedPlan, finishSharedPreview } from './plan-link.js?v=20261203';

const COUNTER_KEYS = ['newBook', 'set', 'backNumber', 'goods'];

export function normalizeMultiCounter(raw) {
  return Object.fromEntries(COUNTER_KEYS.map(key => {
    const value = Number(raw?.[key]);
    return [key, Number.isSafeInteger(value) && value >= 0 ? value : 0];
  }));
}

export function defaultDoujinState() {
  return {
    copies: 100,
    nonSale: 2,
    costTotal: 35000,
    costMode: 'total',
    costUnit: 350,
    deadlineType: 'normal',
    changeMode: 'standard',
    fixedFee: 7000,
    shippingFee: 2500,
    otherFee: 0,
    noveltyUnit: 0,
    noveltyCopies: 0,
    anthoMembers: 0,
    anthoPageFee: 0,
    isCashless: false,
    cashlessRatio: 30,
    customPrice: 800,
    soldPercent: 70
  };
}

/**
 * 部数を変えても、今入力している側の印刷費を正として反対側を合わせる。
 * 総額モードのまま部数だけ変えて単価モードに切り替えると、古い単価で印刷費が吹き飛ぶのを防ぐ。
 */
export function withSyncedCost(state, patch) {
  const next = { ...state, ...patch };
  const copies = Math.max(1, parseInt(next.copies, 10) || 1);
  next.copies = copies;
  next.costMode = next.costMode === 'unit' ? 'unit' : 'total';
  const switchingToUnit = state.costMode !== 'unit' && next.costMode === 'unit';
  const switchingToTotal = state.costMode === 'unit' && next.costMode !== 'unit';
  if (switchingToUnit && patch.costUnit == null) {
    next.costUnit = Math.round((Number(next.costTotal) || 0) / copies);
  }
  if (switchingToTotal && patch.costTotal == null) {
    next.costTotal = Math.round((Number(next.costUnit) || 0) * copies);
  }
  if (next.costMode === 'unit') {
    next.costTotal = Math.round((Number(next.costUnit) || 0) * copies);
  } else {
    next.costUnit = Math.round((Number(next.costTotal) || 0) / copies);
  }
  return next;
}

export class StateStore {
  constructor() {
    this.storageKey = 'doujin_calc_state_v1.4';
    this.checklistKey = 'doujin_calc_checklist_v1.4';
    this.counterKey = 'doujin_calc_multi_counter_v1.4';

    this.listeners = new Set();
    this.state = this.loadInitialState();
    this.checklist = this.loadChecklist();
    this.invalidPrice = null;
    this.counterError = '';
    this.refreshCounter();
    if (this.needsCounterMigration) {
      void this.withCounterLock(() => {
        this.refreshCounter(true);
        if (this.needsCounterMigration) this.saveCounter();
        return true;
      });
    }
    window.addEventListener?.('storage', event => {
      if (event.key === this.counterKey || event.key === null) {
        this.refreshCounter();
        this.render();
      }
    });
    window.addEventListener?.('hashchange', () => {
      const shared = captureSharedPlan(window);
      if (shared) {
        this.state = this.normalizeState(shared);
        this.invalidPrice = null;
        this.render(true);
      }
    });
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.saveState();
    this.render();
  }

  render(replaceFocusedInput = false) {
    this.listeners.forEach(fn => fn(this.state, this.multiCounter, this.checklist, replaceFocusedInput));
  }

  sanitizeNumber(val, defaultVal = 0, min = 0, max = Infinity) {
    if (val === null || val === undefined) return defaultVal;
    if (typeof val === 'number') return Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : defaultVal;
    const normalized = val.toString()
      .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
      .replace(/,/g, '')
      .trim();
    const num = parseFloat(normalized);
    return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : defaultVal;
  }

  loadInitialState() {
    const shared = takeSharedPlan(window);
    if (shared) return this.normalizeState(shared);

    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) return this.normalizeState(JSON.parse(saved));
    } catch (e) {}

    return defaultDoujinState();
  }

  normalizeState(raw) {
    const defaults = defaultDoujinState();
    const src = raw && typeof raw === 'object' ? raw : {};
    const deadlineType = Object.hasOwn(DOUJIN_CONFIG.DEADLINE_DISCOUNTS, src.deadlineType) ? src.deadlineType : defaults.deadlineType;
    const changeMode = Object.hasOwn(DOUJIN_CONFIG.CHANGE_MODES, src.changeMode) ? src.changeMode : defaults.changeMode;
    return {
      copies: this.sanitizeNumber(src.copies, defaults.copies, 1),
      nonSale: this.sanitizeNumber(src.nonSale, defaults.nonSale, 0),
      costTotal: this.sanitizeNumber(src.costTotal, defaults.costTotal, 0),
      costMode: src.costMode === 'unit' ? 'unit' : 'total',
      costUnit: this.sanitizeNumber(src.costUnit, defaults.costUnit, 0),
      deadlineType,
      changeMode,
      fixedFee: this.sanitizeNumber(src.fixedFee, defaults.fixedFee, 0),
      shippingFee: this.sanitizeNumber(src.shippingFee, defaults.shippingFee, 0),
      otherFee: this.sanitizeNumber(src.otherFee, defaults.otherFee, 0),
      noveltyUnit: this.sanitizeNumber(src.noveltyUnit, defaults.noveltyUnit, 0),
      noveltyCopies: this.sanitizeNumber(src.noveltyCopies, defaults.noveltyCopies, 0),
      anthoMembers: this.sanitizeNumber(src.anthoMembers, defaults.anthoMembers, 0),
      anthoPageFee: this.sanitizeNumber(src.anthoPageFee, defaults.anthoPageFee, 0),
      isCashless: src.isCashless === true || src.isCashless === '1',
      cashlessRatio: this.sanitizeNumber(src.cashlessRatio, defaults.cashlessRatio, 0, 100),
      customPrice: this.sanitizeNumber(src.customPrice, defaults.customPrice, 0),
      soldPercent: this.sanitizeNumber(src.soldPercent, defaults.soldPercent, 0, 100)
    };
  }

  loadChecklist() {
    try {
      const saved = localStorage.getItem(this.checklistKey);
      return saved ? JSON.parse(saved) : DOUJIN_CONFIG.DEFAULT_CHECKLIST.map(item => ({ ...item }));
    } catch (e) {
      return DOUJIN_CONFIG.DEFAULT_CHECKLIST.map(item => ({ ...item }));
    }
  }

  refreshCounter(strict = false, allowMalformedReset = false) {
    let saved;
    try {
      saved = localStorage.getItem(this.counterKey);
    } catch (error) {
      if (strict) throw error;
      if (this.multiCounter) return;
    }
    let raw = null;
    try {
      if (saved != null) {
        raw = JSON.parse(saved);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new TypeError('Invalid counter storage');
        }
      }
    } catch (error) {
      // A malformed ledger is not the same as a missing ledger. Do not turn
      // a failed read into zero sales and overwrite it during an increment.
      if (strict && !allowMalformedReset) throw error;
      if (this.multiCounter && !allowMalformedReset) return;
      raw = null;
    }
    this.multiCounter = normalizeMultiCounter(raw);
    this.newBookSales = [];
    this.needsCounterMigration = false;
    if (!this.multiCounter.newBook) return;
    const sales = raw.newBookSales;
    if (Array.isArray(sales) && sales.every(sale => Number.isFinite(sale?.price) && sale.price >= 0 && Number.isSafeInteger(sale.count) && sale.count > 0)
        && sales.reduce((sum, sale) => sum + sale.count, 0) === this.multiCounter.newBook) {
      this.newBookSales = sales;
      return;
    }
    // Older counters recorded quantities only. A shared planner URL may carry
    // another price; value the legacy quantity at the last price on this device.
    let price = defaultDoujinState().customPrice;
    try {
      const savedPlan = JSON.parse(localStorage.getItem(this.storageKey));
      if (savedPlan?.customPrice != null) price = this.sanitizeNumber(savedPlan.customPrice, price, 0);
    } catch {}
    this.newBookSales = [{ price, count: this.multiCounter.newBook, estimated: true }];
    this.needsCounterMigration = true;
  }

  saveState() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.state));
      finishSharedPreview(window);
      localStorage.setItem(this.checklistKey, JSON.stringify(this.checklist));
    } catch (e) {}
  }

  setCustomPriceInput(raw) {
    const digits = raw.normalize('NFKC').trim();
    if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(digits)) {
      const amount = Number(digits.replaceAll(',', ''));
      if (Number.isSafeInteger(amount)) {
        this.setState({ customPrice: amount });
        return;
      }
    }
    this.invalidPrice = raw;
    this.render();
  }

  setState(partial) {
    if ('customPrice' in partial) this.invalidPrice = null;
    this.state = { ...this.state, ...partial };
    this.notify();
  }

  saveCounter() {
    localStorage.setItem(this.counterKey, JSON.stringify({ ...this.multiCounter, newBookSales: this.newBookSales }));
    this.needsCounterMigration = false;
  }

  withCounterLock(operation) {
    const run = () => {
      const previousCounts = this.multiCounter;
      const previousSales = this.newBookSales;
      try {
        this.counterError = '';
        return operation();
      } catch {
        // A rejected storage write did not register the sale. Keep the confirmed
        // ledger and allow the user to retry without silently losing extra sales.
        this.multiCounter = previousCounts;
        this.newBookSales = previousSales;
        this.counterError = 'レジを保存できませんでした。記録を確認して、もう一度操作してください。';
        this.render();
        return false;
      }
    };
    const locks = window.navigator?.locks;
    if (!locks) return run();
    return locks.request(this.counterKey, run).catch(() => {
      this.counterError = 'レジを開けませんでした。もう一度操作してください。';
      this.render();
      return false;
    });
  }

  get newBookRevenue() {
    return this.newBookSales.reduce((sum, sale) => sum + sale.price * sale.count, 0);
  }

  get registerPrice() {
    const price = this.state.customPrice;
    return this.invalidPrice === null && Number.isSafeInteger(price) && price >= 0 ? price : null;
  }

  adjustCounter(key, delta) {
    if (!COUNTER_KEYS.includes(key) || ![1, -1].includes(delta)) return false;
    const price = this.registerPrice;
    return this.withCounterLock(() => {
      this.refreshCounter(true);
      if (delta > 0 && (key === 'newBook' || key === 'set')
          && this.multiCounter.newBook + this.multiCounter.set >= DoujinCalculator.calculateCosts(this.state).N_sale) return false;
      const next = Math.max(0, this.multiCounter[key] + delta);
      if (!Number.isSafeInteger(next) || next === this.multiCounter[key]) return false;
      if (key === 'newBook' && delta > 0 && price === null) return false;
      if (key === 'newBook') {
        const last = this.newBookSales.at(-1);
        if (delta < 0) {
          if (--last.count === 0) this.newBookSales.pop();
        } else if (last?.price === price && !last.estimated) {
          last.count++;
        } else {
          this.newBookSales.push({ price, count: 1 });
        }
      }
      this.multiCounter[key] = next;
      this.saveCounter();
      this.render();
      return true;
    });
  }

  resetCounter(resetPlan = false) {
    return this.withCounterLock(() => {
      // The explicit reset retains its existing ability to clear a malformed ledger.
      // Storage access errors still abort the operation.
      this.refreshCounter(true, true);
      this.newBookSales = [];
      this.multiCounter = normalizeMultiCounter(null);
      this.saveCounter();
      if (resetPlan) {
        this.invalidPrice = null;
        this.state = defaultDoujinState();
        this.saveState();
      }
      this.render();
      return true;
    });
  }

  toggleChecklistItem(idx) {
    if (this.checklist[idx]) {
      this.checklist[idx].checked = !this.checklist[idx].checked;
      this.notify();
    }
  }

  resetAll() {
    return this.resetCounter(true);
  }
}
