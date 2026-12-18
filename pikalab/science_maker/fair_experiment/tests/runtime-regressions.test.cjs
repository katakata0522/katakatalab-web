const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const source = fs.readFileSync(path.join(root, 'tailwind.input.css'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/style.css'), 'utf8');
test('保存キーは保存データ読み込みより前に初期化される', () => {
  assert.ok(app.indexOf('const STORAGE_KEY =') < app.indexOf('solved: readSolved()'));
});
test('選択時にラジオを再生成せず、フォーカスを守る', () => {
  const section = app.slice(app.indexOf('function handleSelect('), app.indexOf('function handleHint('));
  assert.doesNotMatch(section, /\brender\(\)/);
  assert.match(section, /progress.selected = event.target.value/);
});
test('図版の広い余白とSVG A/Bラベル配置を確保する', () => {
  assert.match(app, /viewBox="0 0 640 320"/);
  assert.match(css, /Experiment Detective v3: collision-safe layout refinement/);
  assert.match(source, /Experiment Detective v3: collision-safe layout refinement/);
});

// 開いたままのタブを別のDOMで起動し、解答・解決・消去の公開ボタンと同じハンドラーを操作する。
function startDetective(shared) {
  class Element {
    constructor() {
      this.children = []; this.dataset = {}; this.attrs = new Map(); this.events = new Map();
      this.classList = { toggle() {}, remove() {} };
    }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.append(node); }
    replaceChildren(fragment) { this.children = [...fragment.children]; }
    get lastElementChild() { return this.children.at(-1); }
    setAttribute(key, value) { this.attrs.set(key, value); }
    removeAttribute(key) { this.attrs.delete(key); }
    querySelectorAll(selector) { return selector === '.choice-option' ? this.children : []; }
    addEventListener(type, listener) { this.events.set(type, listener); }
    trigger(type, event = {}) { this.events.get(type)?.(event); }
    scrollIntoView() {}
    focus() {}
  }
  const vm = require('node:vm');
  const cases = require('../cases.js');
  const ids = new Map();
  const get = id => {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  };
  const context = {
    ExperimentDetectiveData: cases,
    document: {
      getElementById: get,
      createElement: () => new Element(),
      createDocumentFragment: () => new Element()
    },
    window: { matchMedia: () => ({ matches: true }), confirm: () => shared.confirm !== false },
    localStorage: {
      getItem(key) {
        assert.equal(key, 'pikalab_experiment_detective_v2');
        if (shared.readFails) throw new Error('storage unavailable');
        return shared.raw;
      },
      setItem(key, raw) {
        assert.equal(key, 'pikalab_experiment_detective_v2');
        if (shared.writeFails) throw new Error('storage unavailable');
        shared.writes = (shared.writes ?? 0) + 1;
        shared.raw = raw;
      }
    }
  };
  const runtime = process.env.DETECTIVE_APP_PATH
    ? fs.readFileSync(process.env.DETECTIVE_APP_PATH, 'utf8') : app;
  vm.runInNewContext(runtime, context, { filename: 'app.js' });
  return {
    solve(id) {
      get('caseNavigation').trigger('click', { target: { closest: () => ({ dataset: { caseId: id } }) } });
      for (const step of cases.getCase(id).steps) {
        get('choiceGroup').trigger('change', { target: {
          value: step.answer, matches: selector => selector === 'input[name="detective-choice"]'
        } });
        get('submitButton').trigger('click');
        get('submitButton').trigger('click');
      }
      assert.equal(get('completionPanel').hidden, false);
    },
    clear() { get('clearProgress').trigger('click'); },
    count() { return get('completedCount').textContent; }
  };
}
const readCompleted = shared => JSON.parse(shared.raw).completed;

test('別タブで別の事件を続けて解決しても、先の記録を消さない', () => {
  const shared = { raw: null };
  const first = startDetective(shared), second = startDetective(shared);
  first.solve('plant');
  second.solve('sugar');
  assert.deepEqual(readCompleted(shared), ['plant', 'sugar']);
  assert.equal(second.count(), '2 / 9');
  assert.equal(startDetective(shared).count(), '2 / 9');
});

test('別タブで確認して消去した記録を、開いたままの画面で復活させない', () => {
  const shared = { raw: JSON.stringify({ version: 1, completed: ['plant', 'sugar'] }) };
  const stale = startDetective(shared), resetter = startDetective(shared);
  resetter.clear();
  stale.solve('pendulum');
  assert.deepEqual(readCompleted(shared), ['pendulum']);
  assert.equal(stale.count(), '1 / 9');
});

test('一時的な読み取り失敗は他の記録に触れず、次の解決時に未保存の記録も保つ', () => {
  const shared = { raw: JSON.stringify({ version: 1, completed: ['plant'] }), writes: 0 };
  const tab = startDetective(shared);
  shared.readFails = true;
  tab.solve('sugar');
  assert.equal(tab.count(), '2 / 9');
  assert.equal(shared.writes, 0);
  assert.deepEqual(readCompleted(shared), ['plant']);
  shared.readFails = false;
  tab.solve('pendulum');
  assert.deepEqual(readCompleted(shared), ['plant', 'sugar', 'pendulum']);
});

test('一時的な書き込み失敗でも、別タブの記録と同じ画面の未保存記録をまとめる', () => {
  const shared = { raw: null };
  const tab = startDetective(shared), other = startDetective(shared);
  shared.writeFails = true;
  tab.solve('plant');
  assert.equal(tab.count(), '1 / 9');
  shared.writeFails = false;
  other.solve('sugar');
  tab.solve('pendulum');
  assert.deepEqual(new Set(readCompleted(shared)), new Set(['plant', 'sugar', 'pendulum']));
  assert.equal(tab.count(), '3 / 9');
});

test('消去の確認を取り消したときは記録を変更しない', () => {
  const shared = { raw: JSON.stringify({ version: 1, completed: ['plant'] }), confirm: false, writes: 0 };
  startDetective(shared).clear();
  assert.deepEqual(readCompleted(shared), ['plant']);
  assert.equal(shared.writes, 0);
});

test('未知の保存形式や壊れた進捗を、空の記録とみなして上書きしない', () => {
  for (const bad of [
    '[]', '{}', '{"version":1,"completed":null}',
    '{"version":2,"completed":["plant"],"extra":1}',
    '{"version":1,"completed":["plant","future-case"]}'
  ]) {
    const shared = {raw: bad, writes: 0};
    const tab = startDetective(shared);
    tab.solve('sugar');
    assert.equal(tab.count(),'1 / 9');
    assert.equal(shared.raw,bad);
    assert.equal(shared.writes,0);
    shared.raw=JSON.stringify({version:1, completed:['plant']});
    tab.solve('pendulum');
    assert.deepEqual(readCompleted(shared),['plant','sugar','pendulum']);
  }
});

test('版番号がない旧形式に保存済みの事件も引き継ぐ', () => {
  const shared = {raw: '{"completed":["plant"]}'};
  startDetective(shared).solve('sugar');
  assert.deepEqual(readCompleted(shared),['plant','sugar']);
});

test('消去を保存できなければ画面でも消さず、再試行でだけ消去する', () => {
  const raw=JSON.stringify({version:1,completed:['plant','sugar']});
  const shared={raw,writes:0,writeFails:true};
  const tab=startDetective(shared);
  tab.clear();
  assert.equal(tab.count(),'2 / 9');
  assert.equal(shared.raw,raw);
  assert.equal(shared.writes,0);
  shared.writeFails=false;
  tab.clear();
  assert.equal(tab.count(),'0 / 9');
  assert.equal(shared.writes,1);
  assert.deepEqual(readCompleted(shared),[]);
  assert.equal(startDetective(shared).count(),'0 / 9');
});

test('保存済み記録がないときは保存が使えなくても画面内の進捗をやり直せる', () => {
  const shared={raw:null,writes:0,writeFails:true};
  const tab=startDetective(shared);
  tab.solve('plant');
  assert.equal(tab.count(),'1 / 9');
  tab.clear();
  assert.equal(tab.count(),'0 / 9');
  assert.equal(shared.raw,null);
  assert.equal(shared.writes,0);
});
