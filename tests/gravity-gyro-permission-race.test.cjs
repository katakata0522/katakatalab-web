const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../lab-tools/gravity-todo/src');
const gyroSource = fs.readFileSync(path.join(root, 'GyroManager.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function fixture({ supported = true, requiresPermission = true, preference = false } = {}) {
  const state = { requests: 0, writes: [], alerts: [], calibrations: 0 };
  const requests = [];
  const listeners = new Set();
  const storage = { getItem: () => preference ? '1' : null, setItem: (_, value) => state.writes.push(value) };
  const DeviceOrientationEvent = requiresPermission ? { requestPermission() {
    state.requests++;
    return new Promise((resolve, reject) => requests.push({ resolve, reject }));
  } } : {};
  const window = {
    addEventListener(type, fn) { if (type === 'deviceorientation') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'deviceorientation') listeners.delete(fn); }
  };
  if (supported) window.DeviceOrientationEvent = DeviceOrientationEvent;
  const engine = { gravity: { x: .4, y: .8 } };
  const GyroManager = new Function('window', 'DeviceOrientationEvent', 'localStorage',
    gyroSource.replace(/^export /gm, '') + '\nreturn GyroManager;')(window, DeviceOrientationEvent, storage);
  engine.gyroManager = new GyroManager(engine);
  const gyro = engine.gyroManager;
  const originalCalibrate = gyro.calibrate.bind(gyro);
  gyro.calibrate = (...args) => { state.calibrations++; originalCalibrate(...args); };
  function element() {
    const events = {}, attrs = {};
    return { events, attrs, classList: { toggle() {} }, setAttribute(key, value) { attrs[key] = value; },
      addEventListener(key, fn) { events[key] = fn; } };
  }
  const toggle = element(), button = element();
  const document = { getElementById: id => id === 'gyro-toggle' ? toggle : button };
  const start = mainSource.indexOf('  const gyro = engine.gyroManager;');
  const end = mainSource.indexOf("  gyroCalibrateBtn?.addEventListener('click'", start);
  assert.ok(start >= 0 && end > start);
  new Function('engine', 'document', 'alert', mainSource.slice(start, end))(engine, document, value => state.alerts.push(value));
  return { gyro, engine, state, toggle, listeners, requests, click: () => toggle.events.click(),
    settle: async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); } };
}

test('permission pending: double toggle ends OFF and does not attach a sensor listener', async () => {
  const h = fixture();
  const first = h.click(), second = h.click();
  h.requests.forEach(request => request.resolve('granted'));
  await Promise.all([first, second]);
  assert.equal(h.state.requests, 1); assert.equal(h.gyro.enabled, false);
  assert.equal(h.listeners.size, 0); assert.equal(h.toggle.attrs['aria-checked'], 'false');
  assert.equal(h.state.alerts.length, 0); assert.equal(h.state.writes.at(-1), '0');
});
test('permission pending: triple toggle ends ON with a single request and calibration', async () => {
  const h = fixture();
  const first = h.click(), second = h.click(), third = h.click();
  h.requests.forEach(request => request.resolve('granted'));
  await Promise.all([first, second, third]);
  assert.equal(h.state.requests, 1); assert.equal(h.gyro.enabled, true);
  assert.equal(h.listeners.size, 1); assert.equal(h.toggle.attrs['aria-checked'], 'true');
  assert.equal(h.state.calibrations, 1);
});
test('destroyed sensor cannot attach after permission resolves', async () => {
  const h = fixture();
  const enable = h.gyro.enable(); h.gyro.destroy();
  h.requests[0].resolve('granted'); await enable;
  assert.equal(h.gyro.enabled, false); assert.equal(h.listeners.size, 0);
  assert.equal(h.state.writes.at(-1), '0'); assert.equal(h.engine.gravity.y, 1);
});
test('restore pending: click OFF cancels auto-enable without stale UI', async () => {
  const h = fixture({ preference: true });
  const click = h.click(); h.requests.forEach(request => request.resolve('granted')); await click; await h.settle();
  assert.equal(h.gyro.enabled, false); assert.equal(h.listeners.size, 0);
  assert.equal(h.toggle.attrs['aria-checked'], 'false'); assert.equal(h.state.alerts.length, 0);
});
test('cancelled permission rejection does not show a denial alert', async () => {
  const h = fixture();
  const first = h.click(), second = h.click();
  h.requests.forEach(request => request.resolve('denied'));
  await Promise.all([first, second]);
  assert.equal(h.state.requests, 1); assert.equal(h.gyro.enabled, false); assert.equal(h.state.alerts.length, 0);
});
test('normal denial is shown once and subsequent user enable can retry', async () => {
  const h = fixture();
  const first = h.click(); h.requests[0].reject(Error('denied')); await first;
  assert.equal(h.gyro.enabled, false); assert.equal(h.state.alerts.length, 1); assert.equal(h.listeners.size, 0);
  const second = h.click(); h.requests[1].resolve('granted'); await second;
  assert.equal(h.state.requests, 2); assert.equal(h.gyro.enabled, true); assert.equal(h.listeners.size, 1);
  await h.click();
  assert.equal(h.gyro.enabled, false); assert.equal(h.listeners.size, 0); assert.equal(h.engine.gravity.x, 0);
});
test('ordinary no-permission API flow preserves sensor calculations and OFF', async () => {
  const h = fixture({ requiresPermission: false });
  await h.click(); assert.equal(h.gyro.enabled, true);
  for (const listener of h.listeners) listener({ beta: 90, gamma: 45 });
  assert.equal(h.engine.gravity.x, .3); assert.equal(h.engine.gravity.y, 1.3);
  await h.click(); assert.equal(h.gyro.enabled, false);
  assert.equal(h.engine.gravity.x, 0); assert.equal(h.engine.gravity.y, 1); assert.equal(h.state.alerts.length, 0);
});
test('unsupported sensor retains the existing single alert', async () => {
  const h = fixture({ supported: false });
  await h.click();
  assert.equal(h.gyro.enabled, false); assert.equal(h.state.requests, 0); assert.equal(h.state.alerts.length, 1);
});
