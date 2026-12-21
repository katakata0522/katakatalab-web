const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = fs.readFileSync(path.join(__dirname, '..', 'script-core.js'), 'utf8');
const loader = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

for (const readyState of ['loading', 'interactive', 'complete']) {
    test(`本体の初期化: DOMが${readyState}でも準備後に一度だけ開始する`, () => {
        const listeners = [];
        let initialized = 0;
        const document = {
            readyState,
            addEventListener(type, fn, options) { listeners.push({ type, fn, options }); },
            getElementById(id) { if (id === 'diagnose-btn') initialized++; return null; },
            querySelectorAll: () => []
        };
        const context = vm.createContext({ document, console: { error() {} } });
        vm.runInContext(core, context);
        if (readyState === 'loading') {
            assert.equal(initialized, 0);
            const listener = listeners.find(item => item.type === 'DOMContentLoaded');
            assert.equal(listener.options.once, true);
            document.readyState = 'interactive';
            listener.fn();
        } else {
            assert.equal(listeners.length, 0);
        }
        assert.equal(initialized, 1);
    });
}

for (const version of ['', '?science_rev=abc123']) {
    test(`動的ローダーは本体と補助に同じ配信版を使う（${version || '版指定なし'}）`, () => {
        const appended = [];
        const addEventListener = () => {};
        const document = {
            currentScript: { src: 'https://example.test/pikalab/science_maker/script.js' + version },
            addEventListener,
            createElement() {
                const events = new Map();
                return { addEventListener: (type, fn) => events.set(type, fn), events };
            },
            head: { appendChild: script => appended.push(script) }
        };
        vm.runInNewContext(loader, { document, URL, console });
        assert.equal(document.addEventListener, addEventListener);
        assert.equal(appended.length, 1);
        assert.equal(appended[0].src, 'https://example.test/pikalab/science_maker/script-core.js' + version);
        appended[0].events.get('load')();
        assert.equal(appended.length, 2);
        assert.equal(appended[1].src, 'https://example.test/pikalab/science_maker/summer-support.js' + version);
        assert.equal(document.addEventListener, addEventListener);
    });
}

test('テーマ変更による印刷同期の繰り返しで保存リスナーが重複しない', () => {
    const nodes = new Map();
    const document = {
        readyState: 'loading', addEventListener() {},
        getElementById(id) { return nodes.get(id) || null; }
    };
    const inputListeners = [];
    const input = { value: '初期値', addEventListener: (type, fn) => inputListeners.push({ type, fn }) };
    const print = { textContent: '' };
    nodes.set('plan-title', input);
    nodes.set('print-plan-title', print);
    let savesScheduled = 0;
    const context = vm.createContext({ document, setTimeout: () => ++savesScheduled, clearTimeout() {} });
    vm.runInContext(core, context);
    for (let i = 0; i < 10; i++) context.syncPrintElements();
    assert.equal(inputListeners.length, 1);
    input.value = '新しい研究';
    inputListeners[0].fn();
    assert.equal(print.textContent, '新しい研究');
    assert.equal(savesScheduled, 1);
    input.value = '次のテーマ';
    context.syncPrintElements();
    assert.equal(print.textContent, '次のテーマ');
    assert.equal(inputListeners.length, 1);
});


test('share copy fallback reports only actual success, including missing and throwing APIs', async () => {
    const start=core.indexOf("        shareCopyBtn.addEventListener('click', () => {");
    const end=core.indexOf('\n        });',start);
    assert.ok(start>=0&&end>start);
    const listenerCode=core.slice(start,end+12);
    for(const mode of ['success','reject','throw','missing','method-missing']){
        for(const legacy of ['true','false','throw']){
            const calls=[],toasts=[];let handler;
            const clipboard=mode==='missing'?undefined:mode==='method-missing'?{}:{
                writeText(value){calls.push(['clipboard',value]);if(mode==='throw')throw Error('synthetic');if(mode==='reject')return Promise.reject(Error('synthetic'));return Promise.resolve();}
            };
            const ctx={shareCopyBtn:{addEventListener:(_,fn)=>handler=fn},shareLinkInput:{value:'https://example.test/synthetic',select(){},setSelectionRange(){}},navigator:{clipboard},document:{execCommand(){calls.push(['legacy']);if(legacy==='throw')throw Error('synthetic');return legacy==='true'}},showToast:(...args)=>toasts.push(args)};
            vm.runInNewContext(listenerCode,ctx);
            assert.doesNotThrow(handler);
            await new Promise(setImmediate);
            const success=mode==='success'||legacy==='true';
            assert.equal(toasts.length,1);
            assert.deepEqual(toasts[0],success?['📋 リンクをコピーしました！','success']:['コピーできませんでした。選択したリンクをコピーしてください。','error']);
            assert.equal(calls.filter(x=>x[0]==='legacy').length,mode==='success'?0:1);
        }
    }
});
