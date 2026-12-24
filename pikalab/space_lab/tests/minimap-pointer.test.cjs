const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function runtime() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  const start = source.indexOf('const mm = UI.DOM.miniMap;');
  const end = source.indexOf('if (UI.DOM.bgmToggleBtn)', start);
  assert.ok(start >= 0 && end > start);
  const events = () => {
    const handlers = new Map();
    return {
      addEventListener(type, handler) { handlers.set(type, handler); },
      emit(type, props = {}) { handlers.get(type)?.({ type, ...props }); }
    };
  };
  const mm = { ...events(), captures: [], getBoundingClientRect: () => ({ left: 0, width: 116 }), setPointerCapture(id) { this.captures.push(id); } };
  const win = events(), doc = events(), State = { scrollX: 0, totalWidth: 1100, viewportW: 100, scrollVelocity: 0 };
  let frames = 0;
  vm.runInNewContext('(function(){' + source.slice(start, end) + '}).call(App)', {
    UI: { DOM: { miniMap: mm } }, App: { hasOpenedModal: () => false, transitioning: false },
    State, CanvasMap: { requestFrame() { frames++; } }, window: win, document: doc, performance: { now: () => 1000 }
  });
  const send = (type, pointerId, x) => mm.emit(type, { pointerId, button: 0, clientX: x, target: { closest: () => null } });
  return { mm, win, doc, State, send, frames: () => frames };
}

for (const finish of ['pointerup','pointercancel','lostpointercapture']) {
  test('minimap active pointer survives unrelated ' + finish, () => {
    const { mm, State, send } = runtime();
    send('pointerdown', 1, 28);
    send('pointermove', 1, 38);
    assert.equal(State.scrollX, 300);
    send('pointerdown', 2, 88);
    assert.equal(State.scrollX, 300);
    assert.deepEqual(mm.captures, [1]);
    send(finish, 2, 88);
    send('pointermove', 1, 68);
    assert.equal(State.scrollX, 600);
    send(finish, 1, 68);
    send('pointermove', 1, 98);
    assert.equal(State.scrollX, 600);
    send('pointerdown', 2, 48);
    assert.equal(State.scrollX, 400);
  });
}
for (const type of ['blur','visibilitychange']) {
  test('minimap cancels active pointer on ' + type, () => {
    const { win, doc, State, send } = runtime();
    send('pointerdown', 1, 28);
    send('pointermove', 1, 58);
    (type === 'blur' ? win : doc).emit(type);
    send('pointermove', 1, 98);
    assert.equal(State.scrollX, 500);
    send('pointerdown', 2, 48);
    assert.equal(State.scrollX, 400);
  });
}
