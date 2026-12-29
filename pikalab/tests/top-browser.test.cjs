const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

// CIでビルド後に明示実行する。通常のNodeテストではブラウザを起動しない。
// RUN_PIKALAB_TOP_BROWSER=1 node --test tests/top-browser.test.cjs
const enabled = process.env.RUN_PIKALAB_TOP_BROWSER === '1';
const root = path.resolve(__dirname, '../dist');
const storageKey = 'pikalab_profile_v1';
const catalog = require('../js/app-data.json').apps.filter(app => !app.isAmazonCard);
const alwaysVisible = new Set(['focus-timer', 'speed-reader']);

function expectedIds(category) {
    return catalog.filter(app => category === 'parents'
        ? app.categories.includes('parents')
        : alwaysVisible.has(app.id) || (!app.categories.includes('parents') && (category === 'middle' || app.categories.includes(category))))
        .map(app => app.id);
}

// pwa-cache-e2e.mjsと同じ公開プレフィックスで、生成済み成果物だけを配信する。
function createBuiltServer() {
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
    return http.createServer((request, response) => {
        try {
            const pathname = new URL(request.url, 'http://localhost').pathname;
            if (!pathname.startsWith('/pikalab/')) throw new Error('outside test scope');
            let relative = decodeURIComponent(pathname.slice('/pikalab/'.length));
            if (!relative || relative.endsWith('/')) relative += 'index.html';
            const file = path.resolve(root, relative);
            if (!file.startsWith(root + path.sep)) throw new Error('outside build');
            const bytes = fs.readFileSync(file);
            response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
            response.end(bytes);
        } catch {
            response.writeHead(404);
            response.end('Not found');
        }
    });
}

async function ready(page) {
    await page.waitForFunction(() => document.querySelectorAll('#apps-grid .app-card').length > 0);
}

async function entered(page) {
    await page.waitForFunction(() => document.getElementById('login-modal').style.display === 'none' && !document.getElementById('main-interface').inert);
}

async function openMenu(page) {
    await page.locator('#menu-toggle-btn').click();
    await page.waitForFunction(() => document.activeElement?.id === 'app-search');
}

async function closeMenu(page) {
    await page.locator('#app-search').press('Escape');
    await page.locator('#dropdown-menu').waitFor({ state: 'hidden' });
}

async function settleProfile(page) {
    await page.evaluate(() => navigator.locks?.request('pikalab-profile-v1', () => true));
}
async function readProfile(page) {
    await settleProfile(page);
    return page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
}
// 保留ログの二重反映防止IDは専用テストで確認する。ここでは利用者データ全項目と世代は維持。
function withoutVisitReceipts(profile) {
    const { visitAppliedV1, ...records } = profile;
    return records;
}

async function launch(page, link, baseUrl) {
    const id = await link.getAttribute('data-launch-app');
    const href = await link.getAttribute('href');
    const before = (await readProfile(page)).playCounts[id] || 0;
    // アイコンを押しても委譲ハンドラが親リンクを解決する。
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.locator('span').first().click()]);
    await popup.waitForURL(new URL(href, baseUrl).href);
    assert.equal(popup.url(), new URL(href, baseUrl).href);
    await popup.close();
    const saved = await readProfile(page);
    assert.equal(saved.playCounts[id], before + 1, '一回のクリックを一回だけ記録する');
    assert.equal(saved.recentApps[0].id, id);
    assert.ok(saved.badges.includes(id));
    await page.locator('#launcher-overlay').waitFor({ state: 'hidden' });
    return id;
}

test('ビルド済みTOPの入室・全カテゴリ・検索・設定復元・起動導線を検証する', { skip: !enabled, timeout: 120000 }, async t => {
    assert.ok(fs.existsSync(path.join(root, 'index.html')), '先にnpm run buildを実行してください');
    const { chromium } = require('playwright');
    const server = createBuiltServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    t.after(async () => {
        try {
            await browser?.close();
        } finally {
            await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
        }
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}/pikalab/`;
    browser = await chromium.launch({ headless: true });
    await t.test('言葉当ての入力欄はIME変換中に送信せず、通常のEnterで正解する', { timeout: 15000 }, async () => {
        // TOPの起動導線用スタブではなく、ビルド済み教材を別の文脈でそのまま開く。
        const kotoba = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
        try {
            const page = await kotoba.newPage();
            page.setDefaultTimeout(5000);
            await page.addInitScript(() => { Math.random = () => 0; }); // 初回のお題を「にんじん」に固定
            const response = await page.goto(new URL('kotoba/', baseUrl).href, { waitUntil: 'domcontentloaded' });
            assert.equal(response?.status(), 200);
            await page.locator('#solve-button').press('Enter');

            const input = page.locator('#solve-input');
            const overlay = page.locator('#solve-modal-overlay');
            const life = page.locator('#life-info');
            await page.waitForFunction(() => document.activeElement?.id === 'solve-input');
            await input.fill('にんじん');
            const initialLife = await life.textContent();

            // Chromium上で変換中の通知を模擬し、Enter自体は実際のキー操作で送る。
            await input.dispatchEvent('compositionstart', { data: 'にんじん', bubbles: true });
            await page.keyboard.press('Enter');
            assert.equal(await overlay.isVisible(), true, '変換確定のEnterは判定しない');
            assert.equal(await life.textContent(), initialLife);
            assert.equal(await page.locator('#score-info').textContent(), 'スコア: 0');
            await input.dispatchEvent('compositionend', { data: 'にんじん', bubbles: true });
            await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true });
            assert.equal(await overlay.isVisible(), true, '変換のフラグが残るEnterも判定しない');

            await page.keyboard.press('Enter');
            await overlay.waitFor({ state: 'hidden' });
            assert.match(await page.locator('#message-display').textContent(), /^一発大正解/);
            assert.equal(await page.locator('#score-info').textContent(), 'スコア: 1000');
            assert.equal(await life.textContent(), initialLife);
            assert.equal(await page.locator('#next-button').isVisible(), true);
        } finally {
            await kotoba.close();
        }
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    // 新しいタブのリンク先だけを確認し、個々のLabの実行はこのテストの対象に含めない。
    await context.route('**/*', route => {
        const request = route.request();
        if (request.isNavigationRequest() && request.url().startsWith(baseUrl) && request.url() !== baseUrl) {
            return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>TOP navigation target</title>' });
        }
        return route.continue();
    });
    await context.addInitScript(key => {
        window.__profileWrites = 0;
        window.__audioStarts = 0;
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
            if (this === localStorage && name === key) window.__profileWrites++;
            return setItem.call(this, name, value);
        };
        // resumeが永遠に保留されるブラウザでも、入室は完了しなければならない。
        window.AudioContext = class {
            constructor() { this.state = 'suspended'; }
            createGain() { return { gain: { value: 0 }, connect() {} }; }
            resume() { window.__audioStarts++; return new Promise(() => {}); }
        };
    }, storageKey);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('#login-modal').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#apps-grid img').count(), 0, '初回の入室前にカード画像を取得しない');
    const robot = page.getByRole('button', { name: 'ロボット', exact: true });
    await robot.click();
    assert.equal(await robot.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#avatar-selector [aria-pressed="true"]').count(), 1);
    await page.locator('#user-name-input').fill('TOPテスト');
    // 遷移アニメーション前の同一ターン連打を確実に再現する。
    await page.locator('#enter-lab-btn').evaluate(button => { button.click(); button.click(); });
    await entered(page);
    await ready(page);
    assert.equal((await readProfile(page)).loginCount, 1);
    assert.equal((await readProfile(page)).name, 'TOPテスト');
    assert.equal(await page.evaluate(() => window.__profileWrites), 1);
    assert.equal(await page.evaluate(() => window.__audioStarts), 1);

    const cardText = await page.locator('#apps-grid .app-card').evaluateAll(cards => Object.fromEntries(cards.map(card => [card.dataset.appId, card.textContent.toLowerCase()])));
    for (const category of ['low', 'high', 'middle', 'parents']) {
        await page.locator(`#btn-${category}`).click();
        assert.equal(await page.locator(`#btn-${category}`).getAttribute('aria-pressed'), 'true');
        assert.deepEqual(await page.locator('#apps-grid .app-card:not(.hidden)').evaluateAll(cards => cards.map(card => card.dataset.appId)), expectedIds(category));
        await openMenu(page);
        for (const term of ['ラボ', 'PLAY_ARROW', 'zzzz-no-match']) {
            await page.locator('#app-search').fill(term);
            const expected = expectedIds(category).filter(id => cardText[id].includes(term.toLowerCase()));
            assert.deepEqual(await page.locator('#apps-grid .app-card:not(.hidden)').evaluateAll(cards => cards.map(card => card.dataset.appId)), expected);
            assert.equal(await page.locator('#search-empty').isVisible(), expected.length === 0);
        }
        await page.locator('#app-search-clear').click();
        assert.equal(await page.locator('#app-search').inputValue(), '');
        await closeMenu(page);
    }
    await page.locator('#btn-low').click();
    assert.equal(await page.locator('[data-app-id="focus-timer"]').isVisible(), true);
    await openMenu(page);
    await page.locator('#app-search').fill('分数');
    await closeMenu(page);
    assert.equal(await page.locator('[data-app-id="fraction-lab"]').isVisible(), true);
    await openMenu(page);
    await page.locator('#app-search').fill('読書感想文');
    await closeMenu(page);
    await page.locator('#other-category-btn').click();
    assert.equal(await page.locator('#btn-parents').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-app-id="book-report"]').isVisible(), true);
    assert.equal(await page.locator('#app-search').inputValue(), '読書感想文');
    await openMenu(page);
    await page.locator('#app-search').fill('zzzz-no-match');
    await closeMenu(page);
    assert.equal(await page.locator('#other-category-btn').isVisible(), false);
    await page.locator('#reset-search-btn').click();
    await page.locator('#btn-low').click();

    await page.locator('header [data-action="open-settings"]:visible').click();
    await page.locator('#settings-modal').waitFor({ state: 'visible' });
    // フェード後の初期フォーカスがキー入力中に移動しないよう、ダイアログの準備を待つ。
    await page.waitForFunction(() => document.getElementById('settings-modal').contains(document.activeElement));
    await page.locator('#volume-slider').press('End');
    for (let i = 0; i < 8; i++) await page.locator('#volume-slider').press('ArrowLeft');
    await page.locator('#settings-sound-toggle').click();
    await page.locator('#text-large').click();
    await page.locator('#motion-toggle').click();
    const savedSettings = await readProfile(page);
    assert.equal(savedSettings.volumeDb, -8);
    assert.equal(savedSettings.isMuted, true);
    assert.equal(savedSettings.textSize, 'large');
    assert.equal(savedSettings.reduceMotion, true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready(page);
    await entered(page);
    assert.equal(await page.locator('body').evaluate(body => body.classList.contains('text-large') && body.classList.contains('reduce-motion')), true);
    assert.equal(await page.locator('#sound-icon').textContent(), 'volume_off');
    await page.locator('#main-sound-toggle').click();
    assert.equal((await readProfile(page)).isMuted, false);
    await page.locator('header [data-action="open-settings"]:visible').click();
    assert.equal(await page.locator('#volume-slider').inputValue(), '-8');
    await page.locator('#settings-modal [data-close-modal]').first().click();
    await page.locator('#settings-modal').waitFor({ state: 'hidden' });

    await openMenu(page);
    await page.locator('#dropdown-menu [data-action="open-record"]').click();
    await page.locator('#record-modal').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.getElementById('record-modal').contains(document.activeElement));
    assert.equal(await page.locator('#main-interface').evaluate(main => main.inert), true);
    assert.equal(await page.locator('footer').evaluate(footer => footer.closest('[inert]')?.id), 'main-interface');
    assert.ok(await page.locator('#badge-grid .badge-item').count() > 0);
    await page.keyboard.press('Escape');
    await page.locator('#record-modal').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#main-interface').evaluate(main => main.inert), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-toggle-btn');
    await page.locator('#dropdown-menu').waitFor({ state: 'hidden' });

    const missionId = await launch(page, page.locator('#mission-section a[data-launch-app]'), baseUrl);
    assert.equal(await page.locator('#mission-section a[data-launch-app]').count(), 0);
    assert.ok((await readProfile(page)).lastMissionClearedDate);
    const cardId = await launch(page, page.locator('#apps-grid .app-card:not(.hidden) a[data-launch-app]').first(), baseUrl);
    await openMenu(page);
    assert.equal(await page.locator('#recent-list a[data-launch-app]').first().getAttribute('data-launch-app'), cardId, '再読み込みなしで直前の起動履歴を表示する');
    await launch(page, page.locator('#recent-list a[data-launch-app]').first(), baseUrl);
    await page.locator('#dropdown-menu').waitFor({ state: 'hidden' });
    assert.ok((await readProfile(page)).badges.includes(missionId));
    assert.deepEqual(errors, [], 'TOPの実行時例外がない');

    const blocked = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await blocked.addInitScript(() => {
        window.__blockedProfileMutations = [];
        for (const method of ['getItem', 'setItem', 'removeItem']) {
            Storage.prototype[method] = function (key) {
                if (this === localStorage && method !== 'getItem' && ['pikalab_profile_v1', 'wonder_school_profile_v2'].includes(key)) {
                    window.__blockedProfileMutations.push(method + ':' + key);
                }
                throw new DOMException('Storage denied', 'SecurityError');
            };
        }
        window.AudioContext = class { constructor() { throw new Error('Audio unavailable'); } };
    });
    const blockedPage = await blocked.newPage();
    const blockedErrors = [];
    blockedPage.on('pageerror', error => blockedErrors.push(error.message));
    await blockedPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await blockedPage.setViewportSize({ width: 667, height: 375 });
    await blockedPage.locator('#login-modal').waitFor({ state: 'visible' });
    await blockedPage.locator('#profile-recovery-login').waitFor({ state: 'visible' });
    assert.equal(await blockedPage.locator('#profile-recovery-message').innerText(), 'きろくを読みこめませんでした。保存してあるきろくは上書きしないよ。');
    assert.equal(await blockedPage.locator('#guest-enter-btn').isVisible(), false, '異常時は通常の入室では記録を上書きしない');
    await blockedPage.waitForFunction(() => document.activeElement?.id === 'profile-read-retry-btn');
    const panel = await blockedPage.locator('#login-modal .modal-content').boundingBox();
    await blockedPage.mouse.move(panel.x + panel.width / 2, panel.y + panel.height / 2);
    await blockedPage.mouse.wheel(0, 900);
    // locator.clickは画面外のボタンを自動スクロールするため、指が届く座標を先に検証する。
    await blockedPage.waitForFunction(() => {
        const btn = document.getElementById('profile-temporary-enter-btn');
        const rect = btn.getBoundingClientRect();
        return btn.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    await blockedPage.locator('#profile-temporary-enter-btn').click();
    await entered(blockedPage);
    await ready(blockedPage);
    assert.equal(await blockedPage.locator('#profile-temporary-notice').innerText(), '今はきろくを保存していません。');
    assert.equal(await blockedPage.evaluate(() => document.activeElement?.id), 'main-content');
    assert.deepEqual(await blockedPage.evaluate(() => window.__blockedProfileMutations), []);
    await openMenu(blockedPage);
    await blockedPage.locator('#dropdown-menu [data-action="open-settings"]').click();
    await blockedPage.locator('#text-large').click();
    assert.equal(await blockedPage.locator('body').evaluate(body => body.classList.contains('text-large')), true);
    assert.deepEqual(await blockedPage.evaluate(() => window.__blockedProfileMutations), [], '一時利用中は設定を変更しても旧記録の書き込み・削除を試みない');
    assert.deepEqual(blockedErrors, [], '保存・音声が拒否されても操作は継続できる');
    await blocked.close();
});


test('別タブの設定変更をTOPに反映し、通知前の別設定操作でも最新設定を保護する', { skip: !enabled, timeout: 120000 }, async t => {
    const { chromium } = require('playwright');
    const server = createBuiltServer();
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    let browser;
    t.after(async()=>{await browser?.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});});
    const baseUrl = 'http://127.0.0.1:'+server.address().port+'/pikalab/';
    browser=await chromium.launch({headless:true});
    for (const [width,height] of [[390,844],[768,1024],[1366,850]]) {
        await t.test(width+'x'+height, async()=>{
            const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
            const errors=[];
            try {
                const fixture=baseUrl+'profile-fixture.html';
                await context.route(fixture,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Profile fixture</title>'}));
                const other=await context.newPage();
                await other.goto(fixture);
                await other.evaluate(key=>localStorage.setItem(key,JSON.stringify({name:'同期テスト',avatar:'face',badges:['color-lab'],loginCount:9,playCounts:{'color-lab':21},darkMode:false,textSize:'normal',reduceMotion:false,volumeDb:-28,isMuted:true})),storageKey);
                const page=await context.newPage();
                page.on('pageerror',error=>errors.push(error.message));
                await page.addInitScript(key=>{
                    window.__blockStorageEvent=false;window.__profileWrites=0;
                    window.addEventListener('storage',event=>{if(window.__blockStorageEvent)event.stopImmediatePropagation();},true);
                    const set=Storage.prototype.setItem;
                    Storage.prototype.setItem=function(k,v){if(this===localStorage&&k===key)window.__profileWrites++;return set.call(this,k,v);};
                },storageKey);
                await page.goto(baseUrl,{waitUntil:'domcontentloaded'});await entered(page);await ready(page);
                const original=await readProfile(page);
                const change=async prefs=>other.evaluate(({key,prefs})=>localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),...prefs})),{key:storageKey,prefs});
                const ui=async values=>page.waitForFunction(p=>{
                    const x=id=>document.getElementById(id);
                    return x('sound-icon').textContent=== (p.isMuted?'volume_off':'volume_up') &&
                        x('volume-slider').value===String(p.isMuted?-40:p.volumeDb) &&
                        document.body.classList.contains('text-large')===p.textSize.includes('large') &&
                        document.body.classList.contains('reduce-motion')===p.reduceMotion &&
                        x('dark-mode-toggle').classList.contains('bg-indigo-500')===p.darkMode;
                },values);
                const writes=await page.evaluate(()=>window.__profileWrites);
                const on={darkMode:true,textSize:'large',reduceMotion:true,volumeDb:-8,isMuted:false};
                await change(on);await ui(on);
                const off={darkMode:false,textSize:'normal',reduceMotion:false,volumeDb:-28,isMuted:true};
                await change(off);await ui(off);
                assert.equal(await page.evaluate(()=>window.__profileWrites),writes,'受信のみで保存しない');
                await page.evaluate(()=>window.__blockStorageEvent=true);
                const externalRecords={loginCount:10,playCounts:{'color-lab':22},extraRecord:{value:7}};
                await change({isMuted:false,volumeDb:-8,...externalRecords});
                await page.waitForTimeout(80);
                if(width<768){await openMenu(page);await page.locator('#dropdown-menu [data-action="open-settings"]').click();}
                else await page.locator('[data-action="open-settings"]').filter({visible:true}).click();
                await page.locator('#dark-mode-toggle').click();
                assert.deepEqual(withoutVisitReceipts(await readProfile(page)),{...withoutVisitReceipts(original),...externalRecords,isMuted:false,volumeDb:-8,darkMode:true});
                await ui({...off,isMuted:false,volumeDb:-8,darkMode:true});
                // 最小音量はミュートとし、通知前に他タブが設定した復帰音量を保持する。
                await change({volumeDb:-16});
                await page.locator('#volume-slider').fill('-40');
                assert.deepEqual(withoutVisitReceipts(await readProfile(page)),{...withoutVisitReceipts(original),...externalRecords,isMuted:true,volumeDb:-16,darkMode:true});
                await page.locator('#settings-sound-toggle').click();
                assert.deepEqual(withoutVisitReceipts(await readProfile(page)),{...withoutVisitReceipts(original),...externalRecords,isMuted:false,volumeDb:-16,darkMode:true});
                await ui({...off,isMuted:false,volumeDb:-16,darkMode:true});
                assert.deepEqual(errors,[]);
            } finally { await context.close(); }
        });
    }
});

test('排他待ちの訪問・設定を閉じたタブから復旧し、同時起動を欠落・二重加算しない', { skip: !enabled, timeout: 120000 }, async t => {
    const { chromium } = require('playwright');
    const server=createBuiltServer();
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    let browser;
    t.after(async()=>{await browser?.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});});
    const baseUrl='http://127.0.0.1:'+server.address().port+'/pikalab/';
    const fixture=baseUrl+'profile-journal-fixture.html';
    const prefix='pikalab_visit_pending_v1:';
    browser=await chromium.launch({headless:true});
    for(const [width,height] of [[390,844],[1366,850]]) {
        await t.test(width+'x'+height, async()=>{
            const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
            const errors=[];
            try {
                await context.route(fixture,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Profile journal fixture</title>'}));
                await context.addInitScript(prefix=>{
                    window.__denyCleanup=false;
                    const remove=Storage.prototype.removeItem;
                    Storage.prototype.removeItem=function(key){
                        if(this===localStorage&&key.startsWith(prefix)&&window.__denyCleanup)throw new DOMException('test cleanup denied','SecurityError');
                        return remove.call(this,key);
                    };
                    // 同時起動の検査のみ、新しいタブを大量に開く必要がないため既定遷移を止める。製品の委譲ハンドラはそのまま実行。
                    window.addEventListener('click',e=>{if(e.target.closest?.('a[data-launch-app]'))e.preventDefault();},true);
                },prefix);
                const helper=await context.newPage();await helper.goto(fixture);
                await helper.evaluate(key=>localStorage.setItem(key,JSON.stringify({name:'排他テスト',avatar:'face',badges:[],loginCount:1,recentApps:[],playCounts:{},isMuted:true,volumeDb:-28,extra:{keep:1}})),storageKey);
                const open=async()=>{const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(baseUrl,{waitUntil:'domcontentloaded'});await entered(page);await ready(page);await settleProfile(page);return page;};
                const journal=()=>helper.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>JSON.parse(localStorage.getItem(k))),prefix);
                let a=await open();
                const b=await open();
                const clickLab=(page,id)=>page.locator('#apps-grid a[data-launch-app="'+id+'"]').evaluate(link=>link.click());
                assert.equal(await a.evaluate(()=>typeof navigator.locks?.request),'function');
                // 2画面の保存を同時に発生させ、排他完了を待って実際の保存値を確認。
                for(let i=0;i<12;i++){
                    const start=Date.now()+50;
                    await Promise.all([a,b].map((page,j)=>page.evaluate(({start,id})=>new Promise(resolve=>setTimeout(()=>{document.querySelector('#apps-grid a[data-launch-app="'+id+'"]').click();resolve();},Math.max(0,start-Date.now()))),{start,id:j===0||i%2===0?'color-lab':'fraction-lab'})));
                    const p=await readProfile(a);
                    assert.equal((p.playCounts['color-lab']||0)+(p.playCounts['fraction-lab']||0),2*(i+1));
                }
                const previous=await readProfile(a);
                assert.equal(previous.playCounts['color-lab'],18);
                assert.equal(previous.playCounts['fraction-lab'],6);
                assert.deepEqual(new Set(previous.badges),new Set(['color-lab','fraction-lab']));
                assert.deepEqual(previous.extra,{keep:1});
                // ロックを保持したまま訪問・設定操作をし、書込み開始前にタブを閉じる。
                await helper.evaluate(()=>{navigator.locks.request('pikalab-profile-v1',()=>new Promise(resolve=>window.__releaseProfileLock=resolve));});
                await helper.waitForFunction(()=>typeof window.__releaseProfileLock==='function');
                await clickLab(a,'color-lab');await a.locator('#main-sound-toggle').click();
                assert.equal((await journal()).length,2);
                await a.close();
                await helper.evaluate(()=>window.__releaseProfileLock());
                a=await open();
                const recovered=await readProfile(a);
                assert.equal(recovered.playCounts['color-lab'],19);
                assert.equal(recovered.playCounts['fraction-lab'],6);
                assert.equal(recovered.isMuted,false);
                assert.equal((await journal()).length,0);
                // 本体保存の成功後、ログ削除のみ拒否されても再読込で増えない。
                await a.evaluate(()=>window.__denyCleanup=true);
                await clickLab(a,'fraction-lab');
                const committed=await readProfile(a);
                assert.equal(committed.playCounts['fraction-lab'],7);
                const pending=await journal();
                assert.equal(pending.length,1);
                assert.ok(committed.visitAppliedV1.includes(pending[0].id));
                await b.reload({waitUntil:'domcontentloaded'});await entered(b);await ready(b);
                assert.equal((await readProfile(b)).playCounts['fraction-lab'],7);
                assert.equal((await journal()).length,0);
                // 旧版の同じ現行キーへの直接上書き（削除とは別）を模擬。
                const latest=await readProfile(b);
                await helper.evaluate(({key,latest})=>{
                    const {visitEpochV1,visitAppliedV1,...old}=latest;
                    localStorage.setItem(key,JSON.stringify({...old,playCounts:{'fraction-lab':8},badges:['fraction-lab'],recentApps:[{id:'fraction-lab',name:'Fraction Lab',url:'fraction_lab/'}]}));
                },{key:storageKey,latest});
                await b.waitForFunction(({key,epoch})=>JSON.parse(localStorage.getItem(key)).visitEpochV1===epoch,{key:storageKey,epoch:latest.visitEpochV1});
                const repaired=await readProfile(b);
                assert.equal(repaired.playCounts['color-lab'],19);
                assert.equal(repaired.playCounts['fraction-lab'],8);
                assert.ok(repaired.badges.includes('color-lab'));
                // 削除→作成は世代剥離として扱わず、旧タブからデータを復活させない。
                const replacement={name:'別プロフィール',loginCount:1,badges:[],playCounts:{},recentApps:[]};
                await helper.evaluate(({key,replacement})=>{localStorage.removeItem(key);localStorage.setItem(key,JSON.stringify(replacement));},{key:storageKey,replacement});
                await b.waitForTimeout(50);
                await clickLab(b,'color-lab');
                assert.deepEqual(await readProfile(b),replacement);
                assert.deepEqual(errors,[]);
            } finally {await context.close();}
        });
    }
});
