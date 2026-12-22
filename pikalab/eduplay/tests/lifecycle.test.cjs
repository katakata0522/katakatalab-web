const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function runtime() {
    const timers = new Map();
    const observers = [];
    const ready = [];
    let nextTimer = 0;
    const document = {
        activeElement: null,
        getElementById: id => elements[id] || null,
        addEventListener: (name, callback) => { if (name === 'DOMContentLoaded') ready.push(callback); },
        querySelectorAll: selector => selector.includes('parents-modal-open') ? [opener] : [closer]
    };
    function element(classes = []) {
        const names = new Set(classes);
        const attrs = new Map();
        const handlers = new Map();
        return {
            style: {},
            classList: { add: name => names.add(name), remove: name => names.delete(name), contains: name => names.has(name) },
            setAttribute: (name, value) => attrs.set(name, value),
            getAttribute: name => attrs.get(name),
            hasAttribute: name => attrs.has(name),
            removeAttribute: name => attrs.delete(name),
            addEventListener: (name, fn) => { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); },
            removeEventListener: (name, fn) => handlers.get(name)?.delete(fn),
            listenerCount: name => handlers.get(name)?.size || 0,
            emit(name, event = {}) { for (const fn of [...(handlers.get(name) || [])]) fn({ preventDefault() {}, target: this, ...event }); },
            focus() { document.activeElement = this; }
        };
    }
    const app = element();
    const overlay = element(['hidden']);
    const first = element();
    const last = element();
    const back = element();
    const opener = element();
    const closer = element();
    const dialog = element();
    overlay.querySelector = () => first;
    overlay.querySelectorAll = () => [first, last];
    const elements = { app, 'clear-overlay': overlay, 'game-back-btn': back, 'parents-modal': dialog };
    const scope = {
        document,
        console: { log() {}, warn() {}, error() {} },
        setTimeout: callback => { timers.set(++nextTimer, callback); return nextTimer; },
        clearTimeout: id => timers.delete(id),
        MutationObserver: class {
            constructor(callback) { this.callback = callback; this.active = false; observers.push(this); }
            observe() { this.active = true; }
            disconnect() { this.active = false; }
        }
    };
    scope.window = scope;
    const context = vm.createContext(scope);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../common.js'), 'utf8') + '\nthis.utils = EduUtils;', context);
    context.utils.shootConfetti = () => {};
    context.utils.awardEduplayBadge = () => {};
    const flushTimers = () => { const pending = [...timers.values()]; timers.clear(); pending.forEach(callback => callback()); };
    const hide = () => { overlay.classList.add('hidden'); observers.filter(o => o.active).forEach(o => o.callback()); };
    return { context, document, app, overlay, first, last, back, opener, closer, dialog, ready, observers, flushTimers, hide };
}

test('クリア画面の繰り返し表示で監視やキー処理を重複させず、再プレイ時にinertを解除する', () => {
    const r = runtime();
    for (let round = 0; round < 3; round++) {
        r.context.utils.completeGameClear('');
        assert.equal(r.overlay.listenerCount('keydown'), 1);
        assert.equal(r.observers.filter(o => o.active).length, 1);
        assert.equal(r.app.hasAttribute('inert'), true);
        r.flushTimers();
        assert.equal(r.document.activeElement, r.first);
        r.last.focus();
        let prevented = false;
        r.overlay.emit('keydown', { key: 'Tab', preventDefault() { prevented = true; } });
        assert.equal(prevented, true);
        assert.equal(r.document.activeElement, r.first);
        r.hide();
        assert.equal(r.app.hasAttribute('inert'), false);
        assert.equal(r.overlay.listenerCount('keydown'), 0);
        assert.equal(r.observers.filter(o => o.active).length, 0);
        assert.equal(r.document.activeElement, r.back);
    }
});

test('即座に閉じたクリア画面へ遅れてフォーカスを移さない', () => {
    const r = runtime();
    r.context.utils.completeGameClear('');
    r.hide();
    r.flushTimers();
    assert.equal(r.document.activeElement, r.back);
});

test('元からあるinertをクリア画面の終了で解除しない', () => {
    const r = runtime();
    r.app.setAttribute('inert', '');
    r.context.utils.completeGameClear('');
    r.hide();
    assert.equal(r.app.hasAttribute('inert'), true);
});

test('保護者モーダルは共通処理だけで開閉し、Escape相当のcloseでも状態を戻す', () => {
    const r = runtime();
    let showCount = 0;
    r.dialog.showModal = () => { showCount++; r.dialog.setAttribute('open', ''); };
    r.dialog.close = () => { r.dialog.removeAttribute('open'); r.dialog.emit('close'); };
    r.ready.forEach(callback => callback());
    r.opener.emit('click');
    assert.equal(showCount, 1);
    assert.equal(r.opener.getAttribute('aria-expanded'), 'true');
    r.dialog.close();
    assert.equal(r.opener.getAttribute('aria-expanded'), 'false');
    assert.equal(r.document.activeElement, r.opener);
    r.opener.emit('click');
    r.closer.emit('click');
    assert.equal(showCount, 2);
    assert.equal(r.opener.getAttribute('aria-expanded'), 'false');
});

test('dialog未対応ブラウザでも保護者画面を表示して閉じられる', () => {
    const r = runtime();
    r.ready.forEach(callback => callback());
    r.opener.emit('click');
    assert.equal(r.dialog.style.display, 'block');
    r.dialog.emit('click');
    assert.equal(r.dialog.style.display, 'none');
    assert.equal(r.opener.getAttribute('aria-expanded'), 'false');
});

test('各ゲームのクリア画面はinert対象のmainの後に置き、モーダルの二重初期化をなくす', () => {
    for (const name of ['matching', 'hiragana', 'puzzle', 'shopping', 'zukan', 'piano', 'index']) {
        const html = fs.readFileSync(path.join(__dirname, '..', name + '.html'), 'utf8');
        const main = html.match(/<main\b[^>]*id="app"[\s\S]*?<\/main>/)?.[0];
        assert.ok(main, name);
        assert.doesNotMatch(main, /id="clear-overlay"/, name);
        assert.doesNotMatch(html, /const openBtns = document\.querySelectorAll/, name);
        assert.equal((html.match(/src="common\.js"/g) || []).length, 1, name);
    }
});

test('back long press prevents pointer cancellation and short link clicks but preserves keyboard activation', () => {
    function setup() {
        const handlers = new Map(), windows = new Map(), docs = new Map(), timers = new Map();
        let id = 0, now = 0, nav = 0, hints = 0, spoken = 0;
        const btn = {
            style: {}, innerText: 'Back', title: '', removeAttribute() {},
            getBoundingClientRect() { return {left:0,right:100,top:0,bottom:40}; },
            addEventListener(name,fn) { handlers.set(name,fn); }
        };
        const doc = { visibilityState:'visible', getElementById:()=>null,
            addEventListener(name,fn){ docs.set(name,fn); },
            createElement(){return {style:{},remove(){}};}, body:{appendChild(){hints++;}}
        };
        const location = {}; Object.defineProperty(location,'href',{set(){nav++;}});
        const ctx=vm.createContext({document:doc,location,console:{log(){},warn(){},error(){}},
            Date:{now:()=>now}, requestAnimationFrame:fn=>fn(),
            setTimeout(fn,delay){timers.set(++id,{fn,at:now+delay});return id;},
            clearTimeout(i){timers.delete(i);},addEventListener(name,fn){windows.set(name,fn);},
            speak(){spoken++;}
        });
        ctx.window=ctx;
        vm.runInContext(fs.readFileSync(path.join(__dirname,'../common.js'),'utf8')+'\nEduSound.speak=()=>speak(); this.utils=EduUtils;',ctx);
        ctx.utils.setupLongPressBack(btn,'index.html');
        function advance(ms){const target=now+ms;for(;;){const next=[...timers.entries()].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);now=next[1].at;next[1].fn();}now=target;}
        function emit(name,extra={}){let prevented=false;handlers.get(name)?.({button:0,isPrimary:true,pointerId:1,cancelable:true,clientX:50,clientY:20,detail:1,preventDefault(){prevented=true;},...extra});return prevented;}
        return {emit,advance,doc,docs,windows,btn,get nav(){return nav;},get hints(){return hints;},get spoken(){return spoken;}};
    }
    const normal=setup();normal.emit('pointerdown');normal.advance(1499);assert.equal(normal.nav,0);normal.advance(1);assert.equal(normal.nav,1);
    const early=setup();early.emit('pointerdown');early.advance(250);early.emit('pointerup');assert.equal(early.emit('click'),true);early.advance(2000);assert.equal(early.nav,0);assert.equal(early.hints,1);
    for(const cancel of ['pointerleave','lostpointercapture','pointercancel','pointermove','blur','visibilitychange']){
        const r=setup();r.emit('pointerdown');r.advance(250);
        if(cancel==='blur')r.windows.get('blur')();
        else if(cancel==='visibilitychange'){r.doc.visibilityState='hidden';r.docs.get('visibilitychange')();}
        else r.emit(cancel,cancel==='pointermove'?{clientX:110}:{});
        r.advance(2000);assert.equal(r.nav,0,cancel);assert.equal(r.hints,0,cancel);assert.equal(r.btn.style.backgroundSize,'0% 100%',cancel);
        assert.equal(r.emit('click'),true,cancel);
        r.emit('pointerdown');r.advance(1500);assert.equal(r.nav,1,'retry '+cancel);
    }
    for(const extra of [{button:2},{isPrimary:false,pointerId:2}]){
        const r=setup();r.emit('pointerdown',extra);r.advance(2000);assert.equal(r.nav,0);assert.equal(r.spoken,0);
    }
    const multi=setup();multi.emit('pointerdown');multi.emit('pointerup',{pointerId:2});multi.advance(1500);assert.equal(multi.nav,1);
    const keyboard=setup();assert.equal(keyboard.emit('click',{detail:0}),false);
});
