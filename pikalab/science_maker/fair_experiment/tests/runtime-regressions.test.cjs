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
  const windowEvents = new Map(), documentEvents = new Map();
  let activeElement = null;
  let visibilityState = 'visible';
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
    focus() { activeElement = this; }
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
      createDocumentFragment: () => new Element(),
      get activeElement() { return activeElement; },
      get visibilityState() { return visibilityState; },
      addEventListener: (type, listener) => documentEvents.set(type, listener)
    },
    window: { matchMedia: () => ({ matches: true }), confirm: () => shared.confirm !== false,
      addEventListener: (type, listener) => windowEvents.set(type, listener) },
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
    count() { return get('completedCount').textContent; },
    storage(key = 'pikalab_experiment_detective_v2', local = true) {
      windowEvents.get('storage')?.({key,newValue:shared.raw,storageArea:local ? context.localStorage : {}});
    },
    focusWindow() { windowEvents.get('focus')?.(); },
    visible(value = 'visible') {
      visibilityState=value;
      documentEvents.get('visibilitychange')?.();
    },
    select(id) {
      const label = get('choiceGroup').children.find(item => item.children[0].value === id);
      const radio = label.children[0]; radio.focus();
      get('choiceGroup').trigger('change', {target:{value:id,matches:()=>true}});
      return radio;
    },
    choices() { return get('choiceGroup').children; },
    chapterFocus() { get('caseChapters').children[1].focus(); },
    caseFocus() { get('caseNavigation').children[1].focus(); },
    focused() { return activeElement; },
    chapterButtons() { return get('caseChapters').children; },
    caseButtons() { return get('caseNavigation').children; },
    submit() { get('submitButton').trigger('click'); },
    completionButton() { return get('nextCaseButton').innerHTML; }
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

test('外部の解決は通知で即表示し、書込みや調査中の選択・フォーカスを変えない', () => {
  const shared={raw:null,writes:0},tab=startDetective(shared),other=startDetective(shared);
  const chosen=tab.select(require('../cases.js').getCase('plant').steps[0].answer);
  const choices=tab.choices(); other.solve('sugar');
  const before=shared.raw; tab.storage();
  assert.equal(tab.count(),'1 / 9'); assert.equal(tab.choices(),choices);assert.equal(tab.focused(),chosen);assert.equal(shared.raw,before);assert.equal(shared.writes,1);
  tab.submit(); assert.equal(tab.focused().children.length,0);
});
test('外部表示更新で章・事件の操作位置を復元し、変更がなければ再描画しない', () => {
  const shared={raw:null,writes:0},tab=startDetective(shared);
  tab.chapterFocus();shared.raw=JSON.stringify({version:1,completed:['plant']});tab.storage();
  assert.equal(tab.count(),'1 / 9');assert.equal(tab.focused(),tab.chapterButtons()[1]);
  tab.caseFocus();shared.raw=JSON.stringify({version:1,completed:['plant','sugar']});tab.storage();
  assert.equal(tab.count(),'2 / 9');assert.equal(tab.focused(),tab.caseButtons()[1]);
  const focus=tab.focused();tab.storage();assert.equal(tab.focused(),focus);assert.equal(shared.writes,0);
});
test('外部通知を読み取れないときは表示・保留記録を維持し、再訪時に更新だけする', () => {
  const shared={raw:JSON.stringify({version:1,completed:['plant']}),writes:0},tab=startDetective(shared);
  shared.readFails=true;shared.raw=JSON.stringify({version:1,completed:['plant','sugar']});tab.storage();
  assert.equal(tab.count(),'1 / 9');shared.readFails=false;tab.visible('hidden');assert.equal(tab.count(),'1 / 9');
  tab.visible();assert.equal(tab.count(),'2 / 9');assert.equal(shared.writes,0);
});
test('他の保存キーや別の保存領域の通知は無視し、復帰時に正規の記録を読む', () => {
  const shared={raw:null,writes:0},tab=startDetective(shared);shared.raw=JSON.stringify({version:1,completed:['plant']});
  tab.storage('other-app');tab.storage(undefined,false);assert.equal(tab.count(),'0 / 9');
  tab.focusWindow();assert.equal(tab.count(),'1 / 9');assert.equal(shared.writes,0);
});
test('未保存の解決を外部の追加と混ぜて表示し、外部通知からは保存しない', () => {
  const shared={raw:null,writes:0,writeFails:true},tab=startDetective(shared);
  tab.solve('plant');shared.writeFails=false;shared.raw=JSON.stringify({version:1,completed:['sugar']});tab.storage();
  assert.equal(tab.count(),'2 / 9');assert.equal(shared.writes,0);
  tab.solve('pendulum');assert.deepEqual(new Set(readCompleted(shared)),new Set(['plant','sugar','pendulum']));
});
test('明示的な外部消去後は旧解決を復活させず、通知のみでは保存しない', () => {
  const shared={raw:JSON.stringify({version:1,completed:['plant']}),writes:0},tab=startDetective(shared);
  shared.writeFails=true;tab.solve('sugar');shared.writeFails=false;
  const before=tab.count();assert.equal(before,'2 / 9');
  const other=startDetective(shared);other.clear();tab.storage();
  assert.equal(tab.count(),'0 / 9');assert.deepEqual(readCompleted(shared),[]);assert.equal(shared.writes,1);
  tab.solve('pendulum');assert.deepEqual(readCompleted(shared),['pendulum']);
});
test('保存が空だった場合の外部消去でも未保存の旧解決を振り戻さない', () => {
  const shared={raw:null,writes:0,writeFails:true},tab=startDetective(shared);tab.solve('plant');assert.equal(tab.count(),'1 / 9');
  shared.writeFails=false;const other=startDetective(shared);other.clear();tab.storage();
  assert.equal(tab.count(),'0 / 9');assert.deepEqual(readCompleted(shared),[]);
  tab.solve('sugar');assert.deepEqual(readCompleted(shared),['sugar']);
});

test('読取拒否中の外部消去の前の保留は復活させず、その後に解決した分を保持する', () => {
  const shared={raw:null,writes:0,writeFails:true},tab=startDetective(shared);
  tab.solve('plant');assert.equal(tab.count(),'1 / 9');
  shared.readFails=true;shared.writeFails=false;shared.raw=JSON.stringify({version:1,completed:[]});tab.storage();
  assert.equal(tab.count(),'1 / 9');assert.equal(shared.writes,0);
  tab.solve('sugar');assert.equal(shared.writes,0);
  shared.readFails=false;tab.focusWindow();
  assert.equal(tab.count(),'1 / 9');
  tab.solve('pendulum');assert.deepEqual(readCompleted(shared),['sugar','pendulum']);
});
