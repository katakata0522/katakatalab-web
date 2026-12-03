import test from 'node:test';
import assert from 'node:assert/strict';
import { StateStore } from '../js/state.js';
import { createPlanLink } from '../js/plan-link.js?v=20261203';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

const page = 'https://katakatalab.example/doujin-calc/';

function openPage(link, storage = memoryStorage()) {
  const events = new Map();
  globalThis.localStorage = storage;
  const browser = {
    location: new URL(link),
    history: {
      state: { section: 'calc' },
      replaceState(state, _title, url) {
        this.state = state;
        browser.location = new URL(url, browser.location);
      }
    },
    sessionStorage: memoryStorage(),
    addEventListener(event, handler) { events.set(event, handler); }
  };
  globalThis.window = browser;
  return { browser, events, storage };
}

test('編集時のURLを保ち、共有を選んだ計算条件だけをフラグメントに収める', () => {
  const { browser } = openPage(page + '?lang=ja#inputs');
  const store = new StateStore();
  store.setState({ copies: 180, costMode: 'unit', costUnit: 470, costTotal: 84600, isCashless: true });
  store.adjustCounter('goods', 1);
  assert.equal(browser.location.href, page + '?lang=ja#inputs');
  assert.deepEqual(new StateStore().state, store.state);
  const link = new URL(createPlanLink(store.state, browser.location));
  assert.equal(link.search, '');
  assert.equal(link.hash.startsWith('#plan?'), true);
  assert.equal(browser.location.href, page + '?lang=ja#inputs');

  const receiver = openPage(link);
  const imported = new StateStore();
  assert.deepEqual(imported.state, store.state);
  assert.equal(imported.multiCounter.goods, 0);
  assert.equal(receiver.browser.location.href, page);
  assert.equal(receiver.browser.history.state.section, 'calc');
  assert.equal(receiver.storage.getItem(imported.storageKey), null);
  assert.deepEqual(new StateStore().state, store.state);
});

test('旧リンクを復元してから無関係なクエリと画面内の位置を保ち、元の計画を編集時まで保持する', () => {
  const { browser, storage } = openPage(page + '?n=120&p=950&c=24680&lang=ja#inputs');
  storage.setItem('doujin_calc_state_v1.4', JSON.stringify({ customPrice: 800 }));
  const store = new StateStore();
  assert.equal(store.state.copies, 120);
  assert.equal(store.state.customPrice, 950);
  assert.equal(store.state.costTotal, 24680);
  assert.equal(browser.location.href, page + '?lang=ja#inputs');
  assert.equal(JSON.parse(storage.getItem(store.storageKey)).customPrice, 800);
  assert.equal(new StateStore().state.customPrice, 950);
  store.setState({ customPrice: 1000 });
  assert.equal(browser.location.href, page + '?lang=ja#inputs');
  assert.equal(new StateStore().state.customPrice, 1000);
});

test('開いている画面に届いた共有リンクも復元し、普通の目次リンクでは入力を保つ', () => {
  const { browser, events } = openPage(page);
  const store = new StateStore();
  browser.location.hash = 'plan?n=85&p=750';
  events.get('hashchange')();
  assert.equal(store.state.copies, 85);
  assert.equal(store.state.customPrice, 750);
  assert.equal(browser.location.href, page);
  browser.location.hash = 'inputs';
  events.get('hashchange')();
  assert.equal(store.state.copies, 85);
  assert.equal(browser.location.hash, '#inputs');
});
