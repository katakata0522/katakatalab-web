const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { normalizeHistoryData } = require('../js/app.js');

test('しおりには登録作品の読書位置と所要時間だけを保存し、リセットで消す', () => {
    const entries = new Map();
    const { app } = createReader({
        libraries: { story: {} },
        localStorage: {
            getItem: key => entries.get(key) ?? null,
            setItem: (key, value) => entries.set(key, value),
            removeItem: key => entries.delete(key)
        }
    });
    Object.assign(app.state, { libraryKey: 'story', words: ['あ', 'い', 'う', 'え'], index: 2, totalElapsedTime: 300 });
    app.rememberLibraryPosition();
    assert.deepEqual(JSON.parse(entries.get('pikalab_speed_reader_bookmark_story')), { progress: .5, elapsed: 300 });
    assert.equal(app.readLibraryPosition().progress, .5);
    app.resetReader();
    assert.equal(entries.size, 0);
    Object.assign(app.state, { libraryKey: null, rawText: '自分の文章', index: 1 });
    app.rememberLibraryPosition();
    assert.equal(entries.size, 0);
});

function createReader(environment = {}) {
    const pending = new Map();
    let nextId = 0;
    let completions = 0;
    const context = vm.createContext({
        Date: { now: () => 1000 },
        setTimeout(callback) { pending.set(++nextId, callback); return nextId; },
        clearTimeout(id) { pending.delete(id); },
        ...environment
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8') + '\nglobalThis.Reader = SpeedReaderApp;', context);
    const app = Object.create(context.Reader.prototype);
    app.state = { words: ['one'], index: 0, wpm: 250, totalElapsedTime: 0, startTime: null, timer: null, completionTimer: null };
    app.els = {};
    app.updatePlayButtonUI = app.updateWpmUI = app.renderWord = app.updateProgress = () => {};
    app.showCompletionFeedback = () => { completions += 1; };
    return {
        app, pending, completions: () => completions,
        flush() { const callbacks = [...pending.values()]; pending.clear(); callbacks.forEach(callback => callback()); }
    };
}

test('読み終えた直後のリセットは古い完了通知をキャンセルする', () => {
    const runtime = createReader();
    runtime.app.executeStartReader();
    runtime.flush();
    runtime.app.resetReader();
    runtime.flush();
    assert.equal(runtime.completions(), 0);
    assert.equal(runtime.pending.size, 0);
});

test('次の読書の開始後に前の完了通知を表示しない', () => {
    const runtime = createReader();
    runtime.app.executeStartReader();
    runtime.flush();
    runtime.app.state.words = ['next', 'book'];
    runtime.app.startReader();
    runtime.flush();
    assert.equal(runtime.completions(), 0);
});

test('操作がなければ従来の余韻後に完了通知を1回だけ表示する', () => {
    const runtime = createReader();
    runtime.app.executeStartReader();
    runtime.flush();
    assert.equal(runtime.completions(), 0);
    runtime.flush();
    runtime.flush();
    assert.equal(runtime.completions(), 1);
});

test('保存済み日別履歴は数値化して不正値から回復する', () => {
    const original = { '2026-10-01': '2', '2026-10-02': -3, '2026-10-03': 'broken', '2026-10-04': 4 };
    const history = normalizeHistoryData({ dailyHistory: original });
    assert.deepEqual(history.dailyHistory, { '2026-10-01': 2, '2026-10-02': 0, '2026-10-03': 0, '2026-10-04': 4 });
    history.dailyHistory['2026-10-01'] += 1;
    assert.equal(history.dailyHistory['2026-10-01'], 3);
    assert.equal(original['2026-10-01'], '2');
});
