const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const enabled = process.env.RUN_PIKALAB_COLOR_BROWSER === '1';
async function waitProgressSettled(page,key='color_lab_progress_v1') {
    for (let i=0;i<100;i++) {
        if (await page.evaluate(async key=>{const locks=navigator.locks;if(!locks)return true;const q=await locks.query();return !q.held.some(l=>l.name===key)&&!q.pending.some(l=>l.name===key);},key)) return;
        await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw new Error('Color Lab progress did not settle');
}


// 配信物の操作・CSS・フォーカスは許可されたCIの実ブラウザで検査する。
test('いろのじっけんしつの保存・混色・コース・ダイアログを実ブラウザで確認する', { skip: !enabled, timeout: 180000 }, async t => {
    const { chromium } = require('playwright');
    const root = path.resolve(__dirname, '../dist');
    const artifacts = path.resolve(__dirname, '../visual-guard-artifacts/color');
    const baselineRoot = path.resolve(__dirname, '../../.pikalab-baseline/pikalab/dist');
    const hasBaseline = fs.existsSync(path.join(baselineRoot, 'color_lab/index.html'));
    if (process.env.PIKALAB_COMPARE_BASELINE === 'true') assert.ok(hasBaseline, '表示比較を要求した検証ではbaseline配信物が必要');
    const server = http.createServer((req, res) => {
        try {
            const pathname = new URL(req.url, 'http://localhost').pathname;
            const baseline = pathname.startsWith('/baseline/pikalab/');
            const prefix = baseline ? '/baseline/pikalab/' : '/pikalab/';
            assert.ok(pathname.startsWith(prefix));
            const activeRoot = baseline ? baselineRoot : root;
            let relative = decodeURIComponent(pathname.slice(prefix.length));
            if (relative.endsWith('/')) relative += 'index.html';
            const file = path.resolve(activeRoot, relative);
            assert.ok(file.startsWith(activeRoot + path.sep));
            const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
            const bytes = fs.readFileSync(file);
            res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
            res.end(bytes);
        } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    t.after(async () => { await browser?.close(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
    browser = await chromium.launch({ headless: true });
    fs.mkdirSync(artifacts, { recursive: true });
    const url = `http://127.0.0.1:${server.address().port}/pikalab/color_lab/`;
    const reports = [];
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
        const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
        await context.addInitScript(() => { Math.random = () => 0.1; });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.waitForSelector('.palette-use-btn');
        await page.screenshot({ path: path.join(artifacts, `${viewport.width}-initial.png`), fullPage: true });
        assert.equal(await page.locator('#saved-colors-container button button').count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
        const slotGeometry = await page.locator('.palette-slot').evaluateAll(slots => slots.map(slot => ({ width: slot.getBoundingClientRect().width, height: slot.getBoundingClientRect().height })));
        assert.equal(slotGeometry.length, 4, '4色のスロットが表示される');
        assert.ok(slotGeometry.every(slot => slot.width > 0 && slot.height > 0), 'スロットが非表示・寸法ゼロにならない');
        let baselineSlotGeometry = null;
        // baseline比較が有効なCIだけで元画面と比較する。通常CIの404画面を基準にしない。
        if (hasBaseline) {
            const baselinePage = await context.newPage();
            await baselinePage.goto(url.replace('/pikalab/', '/baseline/pikalab/'), { waitUntil: 'networkidle' });
            await baselinePage.waitForSelector('.palette-slot');
            baselineSlotGeometry = await baselinePage.locator('.palette-slot').evaluateAll(slots => slots.map(slot => ({ width: slot.getBoundingClientRect().width, height: slot.getBoundingClientRect().height })));
            assert.deepEqual(slotGeometry, baselineSlotGeometry, `スロット寸法は${viewport.width}pxで元画面と同じ`);
            await baselinePage.close();
        }

        assert.equal(await page.getByRole('heading', { name: /ひかりを かさねよう/ }).isVisible(), true);
        assert.equal(await page.getByText('2色を えらんで、まんなかの いろを つくろう。', { exact: true }).isVisible(), true);
        await page.locator('#slider-r').press('End');
        await page.locator('#slider-g').press('End');
        await page.locator('#slider-b').press('Home');
        assert.equal(await page.locator('#hex-code').textContent(), '#FFFF00');
        await page.locator('#slider-g').press('Home');
        assert.equal(await page.locator('#hex-code').textContent(), '#FF0000');
        await page.locator('.palette-use-btn').nth(0).click();
        assert.equal(await page.locator('.palette-use-btn').nth(0).evaluate(el => document.activeElement === el), true);
        await page.locator('#slider-r').press('Home');
        await page.locator('#slider-g').press('End');
        await page.locator('.palette-use-btn').nth(1).click();
        await page.locator('.palette-use-btn').nth(0).click();
        await page.locator('.palette-use-btn').nth(1).click();
        await page.getByRole('button', { name: /2色の まんなかを つくる/ }).click();
        assert.equal(await page.locator('#blend-colors-btn').isDisabled(), true);
        await page.waitForFunction(() => document.getElementById('hex-code').textContent === '#808000');
        await page.locator('.toast').filter({ hasText: /2色の まんなか/ }).waitFor();
        await page.waitForFunction(() => document.getElementById('blob-character').classList.contains('animate-blob') && !document.getElementById('blob-character').classList.contains('character-pop-burst'));
        assert.equal(await page.evaluate(() => localStorage.getItem('color_lab_blend_count')), '1');
        await page.screenshot({ path: path.join(artifacts, `${viewport.width}-mixed.png`), fullPage: true });
        assert.ok(await page.locator('.toast').count() > 0);
        assert.ok((await page.locator('.toast').evaluateAll(toasts => toasts.map(el => getComputedStyle(el).pointerEvents))).every(value => value === 'none'), '通知はパレットのポインター操作を遮らない');

        // 選択した色を並べ替えても選択対象・保存値が追従する。
        await page.locator('.palette-use-btn').nth(0).click();
        // 狭い画面でも全スロットを先に表示し、ドラッグ中の自動スクロールを避ける。
        await page.locator('#view-lab').evaluate(el => { el.style.scrollBehavior = 'auto'; });
        await page.locator('#saved-colors-container').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'auto' }));
        await page.waitForTimeout(200);
        await page.locator('#saved-colors-container').evaluate(el => {
            window.__paletteDrag = [];
            for (const type of ['dragstart', 'dragover', 'drop', 'dragend']) el.addEventListener(type, event => window.__paletteDrag.push({ type, slot: event.target.closest('.palette-slot')?.dataset.slotIndex }));
        });
        const sourceSlot = await page.locator('.palette-slot').nth(0).boundingBox();
        const targetSlot = await page.locator('.palette-slot').nth(2).boundingBox();
        const pointerTargets = await page.evaluate(({ sourceSlot, targetSlot }) => [sourceSlot, targetSlot].map(rect => document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('.palette-slot')?.dataset.slotIndex), { sourceSlot, targetSlot });
        assert.deepEqual(pointerTargets, ['0', '2'], '表示中のスロットにネイティブ入力が届く');
        await page.mouse.move(sourceSlot.x + sourceSlot.width / 2, sourceSlot.y + sourceSlot.height / 2);
        await page.mouse.down();
        await page.mouse.move(targetSlot.x + targetSlot.width / 2, targetSlot.y + targetSlot.height / 2, { steps: 12 });
        await page.mouse.move(targetSlot.x + targetSlot.width / 2, targetSlot.y + targetSlot.height / 2 + 1);
        await page.mouse.up();
        assert.equal(await page.locator('.palette-slot').nth(2).evaluate(el => el.classList.contains('selected')), true, JSON.stringify({ viewport, sourceSlot, targetSlot, events: await page.evaluate(() => window.__paletteDrag) }));
        await waitProgressSettled(page,'color_lab_saved_colors');
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('color_lab_saved_colors'))[2].r), 255);
        await page.locator('.palette-slot').nth(2).locator('.palette-delete-btn').click();
        assert.equal(await page.locator('.palette-use-btn').nth(2).evaluate(el => document.activeElement === el), true);

        // コード形式を変えるだけならレシピ固有名は変化しない。
        await page.locator('#recipe-tab-fantasy').click();
        await page.getByRole('button', { name: '夕暮れのそら', exact: true }).click();
        await page.locator('#hex-code').click();
        assert.equal(await page.locator('#color-name-display').textContent(), '夕暮れのそら');
        await page.locator('#recipe-tab-basic').click();
        await page.getByRole('button', { name: 'しろ', exact: true }).click();
        await page.getByRole('button', { name: 'くろ', exact: true }).click();
        assert.equal(await page.locator('#svg-sunglasses').evaluate(el => el.classList.contains('hidden')), true);

        await page.locator('#open-dressup-btn').click();
        assert.equal(await page.locator('main').evaluate(el => el.inert), true);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'close-dressup-btn');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'confirm-dressup-btn');
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'close-dressup-btn');
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'open-dressup-btn');
        assert.equal(await page.locator('main').evaluate(el => el.inert), false);

        await page.locator('#tab-game').click();
        for (const course of ['normal', 'challenge']) {
            await page.locator(`#start-${course}-game`).click();
            assert.equal(await page.locator('#game-level-total').isVisible(), true);
            for (let round = 0; round < 10; round++) {
                const target = (await page.locator('#game-target-rgb').textContent()).match(/\d+/g).map(Number);
                if (course === 'normal' && target.includes(0) && target.filter(value => value === 255).length === 2) {
                    assert.match(await page.locator('#game-hint').innerText(), /ひかりを かさねる/);
                }
                for (const [index, channel] of ['r', 'g', 'b'].entries()) {
                    await page.locator(`#game-${channel}`).evaluate((element, value) => { element.value = String(value); element.dispatchEvent(new Event('input', { bubbles: true })); }, target[index]);
                }
                await page.locator('#check-btn').click();
                assert.equal(await page.locator('#result-score').textContent(), '100てん');
                await page.locator('#next-level-btn').click();
            }
            assert.equal(await page.locator('#game-complete').isVisible(), true);
            assert.match(await page.locator('#final-score').textContent(), /1000/);
            await page.waitForTimeout(400);
            assert.equal(await page.locator('.shiny-particle').count(), 0);
            assert.equal(await page.evaluate(() => document.activeElement.id), 'exit-game-from-complete');
            await page.screenshot({ path: path.join(artifacts, `${viewport.width}-${course}-complete.png`), fullPage: true });
            await page.locator('#exit-game-from-complete').click();
        }
        await page.locator('#start-timeattack-game').click();
        assert.equal(await page.locator('#game-level-total').isVisible(), false);
        assert.doesNotMatch(await page.locator('#game-progress-title').innerText(), /\/\s*10/);
        await page.locator('#tab-game').press('ArrowLeft');
        assert.equal(await page.locator('#view-lab').isVisible(), true);
        await page.locator('#tab-lab').press('ArrowRight');
        assert.equal(await page.locator('#game-menu').isVisible(), true);
        assert.equal(await page.locator('.shiny-particle').count(), 0);
        await page.locator('#open-calendar-btn').click();
        assert.ok(await page.locator('.calendar-day-cell.stamped').count() >= 1);
        await page.keyboard.press('Escape');
        await page.locator('#open-trophy-btn').click();
        assert.match(await page.locator('#trophy-title-normal').textContent(), /1000/);
        await page.keyboard.press('Escape');
        assert.deepEqual(errors, []);
        reports.push({ viewport, slotGeometry, baselineSlotGeometry, errors, normalScore: 1000, challengeScore: 1000 });
        await context.close();
    }
    // 壊れた保存値・低モーション設定でも操作を継続できる。
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addInitScript(() => {
        localStorage.setItem('color_lab_daily_stamps', 'null');
        localStorage.setItem('color_lab_save_count', 'garbage');
        localStorage.setItem('color_lab_saved_colors', '{broken');
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('#tab-game').click();
    await page.locator('#open-calendar-btn').click();
    assert.equal(await page.locator('#calendar-modal').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.locator('#tab-lab').click();
    await page.locator('.palette-use-btn').nth(0).click();
    await waitProgressSettled(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('color_lab_save_count')), '1');
    const reducedAnimation = await page.locator('#blob-character').evaluate(element => { element.classList.add('character-mixer-spin'); return getComputedStyle(element).animationName; });
    assert.equal(reducedAnimation, 'none');
    assert.deepEqual(errors, []);
    await page.locator('#tab-game').click();
    await page.clock.install();
    await page.locator('#start-timeattack-game').click();
    await page.clock.runFor(31000);
    assert.equal(await page.locator('#game-complete').isVisible(), true);
    assert.equal(await page.locator('#complete-title').textContent(), 'タイムアップ！');
    assert.equal(await page.locator('.shiny-particle').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'exit-game-from-complete');
    assert.deepEqual(errors, []);
    await context.close();
    fs.writeFileSync(path.join(artifacts, 'report.json'), JSON.stringify({ reports, malformedStorageErrors: errors, reducedAnimation }, null, 2));
});


// Initial storage read denial must not become an empty record on a later write.
// Existing browser test entry remains the official CI route; this is independent of the visual baseline.
test('Color Lab protects unread counters, best scores and stamp history', { skip: !enabled, timeout: 240000 }, async t => {
    const { chromium } = require('playwright');
    const root = path.resolve(__dirname, '../dist');
    const server = http.createServer((req, res) => {
        try {
            const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
            assert.ok(pathname.startsWith('/pikalab/'));
            let relative = pathname.slice('/pikalab/'.length);
            if (relative.endsWith('/')) relative += 'index.html';
            const file = path.resolve(root, relative);
            assert.ok(file.startsWith(root + path.sep));
            const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webp':'image/webp'};
            const bytes=fs.readFileSync(file);
            res.writeHead(200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
            res.end(bytes);
        } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    t.after(async () => { await browser?.close(); await new Promise(resolve => {server.close(resolve);server.closeAllConnections();}); });
    browser = await chromium.launch({headless:true,args:['--mute-audio']});
    const origin = 'http://127.0.0.1:' + server.address().port;
    const palette = JSON.stringify([{r:255,g:0,b:0,name:'R'},{r:0,g:0,b:255,name:'B'},null,null]);
    const cases = {save:['color_lab_save_count','9'],blend:['color_lab_blend_count','9'],normal:['color_lab_best_normal','1000'],challenge:['color_lab_best_challenge','1000'],timeattack:['color_lab_best_timeattack','10'],stamp:['color_lab_daily_stamps','["2024-02-29","2026-10-01"]']};
    async function answer(page, exact) {
        const rgb = (await page.locator('#game-target-rgb').textContent()).match(/\d+/g).map(Number);
        for (const [i, channel] of ['r','g','b'].entries()) await page.locator('#game-'+channel).evaluate((element, value) => {
            element.value=String(value);element.dispatchEvent(new Event('input',{bubbles:true}));
        }, exact?rgb[i]:(rgb[i]+128)%256);
        await page.locator('#check-btn').click();await page.locator('#next-level-btn').click();
    }
    async function course(page, mode, low) {
        await page.locator('#start-'+mode+'-game').click();
        for (let i=0;i<10;i++) await answer(page,!low||i!==0);
        await page.locator('#game-complete').waitFor({state:'visible'});
    }
    async function timeattack(page, answers) {
        await page.locator('#start-timeattack-game').click();
        for(let i=0;i<answers;i++)await answer(page,true);
        const left=Number((await page.locator('#game-timer-display').textContent()).match(/\d+/)[0]);assert.ok(left>0);
        await page.clock.runFor((left+1)*1000);await page.locator('#game-complete').waitFor({state:'visible'});
    }
    async function blend(page) {
        await page.locator('.palette-use-btn').nth(0).click();await page.locator('.palette-use-btn').nth(1).click();
        await page.locator('#blend-colors-btn').click();await page.clock.runFor(1500);
        await page.waitForFunction(()=>document.querySelector('#hex-code').textContent==='#800080');
    }
    for (const viewport of [{width:390,height:844},{width:667,height:375}]) for (const [kind,[key,prior]] of Object.entries(cases)) await t.test(viewport.width+' '+kind, async () => {
        const extra=kind==='normal'||kind==='challenge'?{['color_lab_award_medal_'+kind]:'prior medal',['color_lab_award_title_'+kind]:'prior title'}:{};
        const context=await browser.newContext({viewport,reducedMotion:'reduce',serviceWorkers:'block'});
        await context.addInitScript(({seed,key})=>{
            Math.random=()=>0.1;
            const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
            for(const [k,v] of Object.entries(seed))set.call(localStorage,k,v);
            let denied=true;
            window.__colorReadGuard={raw:()=>get.call(localStorage,key),restore:()=>{denied=false;},get:k=>get.call(localStorage,k)};
            Storage.prototype.getItem=function(k){if(this===localStorage&&k===key&&denied)throw new DOMException('Synthetic read-only denial','SecurityError');return get.call(this,k);};
        },{seed:{color_lab_saved_colors:palette,[key]:prior,...extra},key});
        await context.route('**/*',route=>route.request().url().startsWith(origin+'/')&&route.request().resourceType()!=='media'?route.continue():route.abort());
        const page=await context.newPage(), errors=[];page.on('pageerror',error=>errors.push(error.message));
        try {
            await page.goto(origin+'/pikalab/color_lab/',{waitUntil:'domcontentloaded'});
            await page.locator('.palette-use-btn').first().waitFor();await page.clock.install();
            const read=()=>page.evaluate(()=>window.__colorReadGuard.raw());
            if(kind==='save')await page.locator('.palette-use-btn').nth(2).click();
            else if(kind==='blend')await blend(page);
            else {await page.locator('#tab-game').click();if(kind==='normal'||kind==='challenge')await course(page,kind,true);else await timeattack(page,kind==='timeattack'?1:0);}
            await waitProgressSettled(page);
            assert.equal(await read(),prior,'existing unread progress must be preserved');
            await page.evaluate(()=>window.__colorReadGuard.restore());
            if(kind==='save')await page.locator('.palette-use-btn').nth(3).click();
            else if(kind==='blend')await blend(page);
            else{await page.locator('#exit-game-from-complete').click();if(kind==='normal'||kind==='challenge')await course(page,kind,false);else await timeattack(page,kind==='timeattack'?11:0);}
            await waitProgressSettled(page);
            const after=await read();
            if(kind==='save'||kind==='blend')assert.equal(after,'10');
            if(kind==='normal'||kind==='challenge'){
                assert.equal(after,'1000');assert.equal(await page.evaluate(k=>window.__colorReadGuard.get(k),'color_lab_award_medal_'+kind),'prior medal');
                assert.equal(await page.evaluate(k=>window.__colorReadGuard.get(k),'color_lab_award_title_'+kind),'prior title');
            }
            if(kind==='timeattack')assert.equal(after,'11');
            if(kind==='stamp'){const stamps=JSON.parse(after);assert.deepEqual(stamps.slice(0,2),JSON.parse(prior));assert.equal(stamps.length,3);}
            assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
        } finally {await context.close();}
    });
});


// Preserve unread palette slots and merge only disjoint temporary colors.
test('Color Lab preserves existing palette while reads are unavailable', { skip: !enabled, timeout: 240000 }, async t => {
    const { chromium } = require('playwright');
    const { createHash } = require('node:crypto');
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    const root = path.resolve(__dirname, '../dist');
    const next = fs.readFileSync(path.join(root, 'color_lab/script.js'));
    const server = http.createServer((req,res)=>{try { const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname); assert(p.startsWith('/pikalab/')); let f=fs.realpathSync(path.resolve(root,'.'+p.slice('/pikalab'.length))); if(fs.statSync(f).isDirectory())f=fs.realpathSync(path.join(f,'index.html')); assert(f.startsWith(fs.realpathSync(root)+path.sep)); const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'}; res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'}).end(fs.readFileSync(f)); } catch { res.writeHead(404).end(); }});
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    let browser; t.after(async()=>{ await browser?.close(); await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}); });
    browser=await chromium.launch({headless:true,args:['--mute-audio']});
    const h={origin:'http://127.0.0.1:'+server.address().port};
const key='color_lab_saved_colors',red={r:255,g:0,b:0,name:'R',extra:'prior'},blue={r:0,g:0,b:255,name:'B'};
const seeds={disjoint:JSON.stringify([red,blue,null,null]),conflict:JSON.stringify([red,null,null,null]),absent:null,unknown:'{"unknown":true}',writeDenied:JSON.stringify([red,null,null,null])};
async function run(browser,h,viewport,scenario,isNew){const initial=seeds[scenario];const ctx=await browser.newContext({viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(({key,initial})=>{const g=Storage.prototype.getItem,s=Storage.prototype.setItem;if(initial!==null)s.call(localStorage,key,initial);let denied=true,writeDenied=false;window.__paletteGuard={raw:()=>g.call(localStorage,key),restore:()=>{denied=false;},write:value=>{writeDenied=value;}};Storage.prototype.getItem=function(k){if(this===localStorage&&k===key&&denied)throw new DOMException('Synthetic read-only denial','SecurityError');return g.call(this,k);};Storage.prototype.setItem=function(k,v){if(this===localStorage&&k===key&&writeDenied)throw new DOMException('Synthetic write denial','QuotaExceededError');return s.call(this,k,v);};},{key,initial});
 await ctx.route('**/*',r=>r.request().url().startsWith(h.origin+'/')&&r.request().resourceType()!=='media'?r.continue():r.abort());
 const p=await ctx.newPage(),err=[];p.on('pageerror',e=>err.push(e.message));try{
 const pending=p.waitForResponse(r=>new URL(r.url()).pathname==='/pikalab/color_lab/script.js');await p.goto(h.origin+'/pikalab/color_lab/',{waitUntil:'domcontentloaded'});assert.equal(hash(await (await pending).body()),hash(next));await p.locator('.palette-use-btn').first().waitFor();
 const save=async i=>{await p.locator('.palette-use-btn').nth(i).click();await waitProgressSettled(p,'color_lab_saved_colors');},remove=async i=>{await p.locator('.palette-slot').nth(i).locator('.palette-delete-btn').click();await waitProgressSettled(p,'color_lab_saved_colors');},raw=()=>p.evaluate(()=>window.__paletteGuard.raw());
 const first=scenario==='disjoint'?2:scenario==='writeDenied'?1:0;await save(first);const during=await raw();
 if(isNew){assert.equal(during,initial);await p.locator('.toast-warning').first().waitFor({state:'visible'});assert.ok(await p.locator('.toast-warning').count());}else assert.notEqual(during,initial);
 await p.evaluate(()=>window.__paletteGuard.restore());
 if(scenario==='disjoint'){await save(3);const a=JSON.parse(await raw());if(isNew){assert.deepEqual(a[0],red);assert.deepEqual(a[1],blue);}else{assert.equal(a[0],null);assert.equal(a[1],null);}assert.ok(a[2]&&a[3]);}
 if(scenario==='conflict'){await save(2);if(isNew)assert.equal(await raw(),initial);await remove(0);const a=JSON.parse(await raw());if(isNew)assert.deepEqual(a[0],red);else assert.equal(a[0],null);assert.ok(a[2]);}
 if(scenario==='absent'){await save(1);const a=JSON.parse(await raw());assert.ok(a[0]&&a[1]);}
 if(scenario==='unknown'){await save(1);if(isNew)assert.equal(await raw(),initial);else assert.ok(Array.isArray(JSON.parse(await raw())));}
 if(scenario==='writeDenied'){await p.evaluate(()=>window.__paletteGuard.write(true));await save(2);if(isNew)assert.equal(await raw(),initial);await p.evaluate(()=>window.__paletteGuard.write(false));await save(3);const a=JSON.parse(await raw());if(isNew)assert.deepEqual(a[0],red);else assert.equal(a[0],null);assert.ok(a[1]&&a[2]&&a[3]);}
 assert.deepEqual(err,[]);const g=await p.evaluate(()=>({w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));assert.ok(g.scroll<=g.w+1);return{viewport,scenario,isNew,during,after:await raw(),geometry:g};
 }finally{await ctx.close();}}

    for(const viewport of [{width:390,height:844},{width:667,height:375}]) for(const scenario of Object.keys(seeds)) await t.test(viewport.width+' '+scenario,()=>run(browser,h,viewport,scenario,true));
});


// Shared native locks are verified using real interaction, not synthetic storage-only clicks.
test('Color Lab serializes progress across tabs and never loses newer best scores', {skip:!enabled,timeout:240000},async t=>{
    const {chromium}=require('playwright'),{verifyColorProgress}=require('./progress-browser-cases.cjs');
    const {verifyColorPalette}=require('./palette-browser-cases.cjs');
    const root=path.resolve(__dirname,'../dist');
    const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
    const server=http.createServer((req,res)=>{
      try{
        const url=new URL(req.url,'http://localhost');assert.ok(url.pathname.startsWith('/pikalab/'));
        let filename=path.resolve(root,'.'+decodeURIComponent(url.pathname.slice('/pikalab'.length)));
        assert.ok(filename.startsWith(root+path.sep));
        if(fs.statSync(filename).isDirectory())filename=path.join(filename,'index.html');
        res.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream'});res.end(fs.readFileSync(filename));
      }catch{res.writeHead(404).end();}
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    let browser;
    t.after(async()=>{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
    browser=await chromium.launch({headless:true});
    await t.test('progress counts and scores',()=>verifyColorProgress(browser,'http://127.0.0.1:'+server.address().port));
    await t.test('palette slots',()=>verifyColorPalette(browser,'http://127.0.0.1:'+server.address().port));
});
