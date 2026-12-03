'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const client = fs.readFileSync(path.join(__dirname, '../../pwa-update-client.js'), 'utf8')
  .replace('export function', 'function');
const base = 'https://example.test/qrcode/';
const qr = fs.readFileSync(path.join(__dirname, '../js/pwa.js'), 'utf8')
  .replace(/^import [^;]+;/, '')
  .replace('import.meta.url', JSON.stringify(base + 'js/pwa.js'));
const worker = () => ({scriptURL: base + 'sw.js'});
const settle = () => new Promise(resolve => setImmediate(resolve));

function events() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { listeners.set(type, fn); },
    emit(type, event = {}) { listeners.get(type)?.(event); },
  };
}

async function setup(initial = worker(), documentUrl = base) {
  let reloads = 0, checks = 0, now = 1_000_000;
  const fields = [], timers = new Map();
  const registration = { active: true, update: async () => { checks++; } };
  const workers = {
    ...events(), controller: initial,
    async register(script, options) {
      assert.equal(new URL(script, documentUrl).href, worker().scriptURL);
      assert.equal(new URL(options.scope, documentUrl).href, base);
      assert.equal(options.updateViaCache, 'none');
      return registration;
    },
  };
  const document = { ...events(), baseURI: documentUrl, querySelectorAll: () => fields, querySelector: () => null };
  const navigator = { serviceWorker: workers, onLine: true };
  const window = {
    ...events(), isSecureContext: true, location: { reload() { reloads++; } },
    setInterval(callback, delay) { assert.equal(delay, 300_000); this.poll = callback; },
  };
  vm.runInNewContext(client + '\n' + qr, { window, document, navigator, URL, Date: {now: () => now}, console,
    setTimeout(fn, delay) { assert.equal(delay, 1500); const key = Symbol(); timers.set(key, fn); return key; },
    clearTimeout: key => timers.delete(key),
  });
  await settle();
  return { document, navigator, window, fields,
    change(next = worker()) { workers.controller = next; workers.emit('controllerchange'); },
    flush() { for (const fn of Array.from(timers.values())) fn(); timers.clear(); },
    advance(ms) { now += ms; }, reloads: () => reloads, checks: () => checks,
  };
}

test('英語版のクエリ付きURLでも日本語版と同じワーカーに登録する', async () => {
  const h = await setup(worker(), base + 'en/?type=wifi#qr-preview');
  h.change(); h.flush();
  assert.equal(h.reloads(), 1);
});

test('初回の登録とサイト全体のワーカーからの引き継ぎで画面を更新しない', async () => {
  for (const initial of [null, {scriptURL: 'https://example.test/sw.js'}]) {
    const h = await setup(initial);
    const installed = worker();
    h.change(installed);
    h.change(installed);
    h.flush();
    assert.equal(h.reloads(), 0);
    h.change();
    h.flush();
    assert.equal(h.reloads(), 1);
  }
});

test('更新直後に入力を始めた場合も、復元済みの下書きがある場合も画面を保持する', async () => {
  const typing = await setup();
  typing.change();
  typing.document.emit('compositionstart', {isTrusted: true});
  typing.flush();
  typing.change();
  typing.flush();
  assert.equal(typing.reloads(), 0);

  const restored = await setup();
  restored.fields.push({value: '復元した入力', defaultValue: ''});
  restored.change();
  restored.flush();
  assert.equal(restored.reloads(), 0);
});

test('開いたままの画面は通信復帰後にも更新を確認し、連続した確認をまとめる', async () => {
  const h = await setup();
  assert.equal(h.checks(), 1);
  h.window.emit('focus');
  assert.equal(h.checks(), 1);
  h.advance(300_000);
  h.document.hidden = true;
  h.window.poll();
  assert.equal(h.checks(), 1);
  h.document.hidden = false;
  h.navigator.onLine = false;
  h.document.emit('visibilitychange');
  assert.equal(h.checks(), 1);
  h.navigator.onLine = true;
  h.window.emit('online');
  assert.equal(h.checks(), 2);
});
