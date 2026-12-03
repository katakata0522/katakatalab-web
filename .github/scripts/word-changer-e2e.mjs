import assert from 'node:assert/strict';

async function openMethodList(page) {
  const toggle = page.locator('#methodToggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

// トップのWorkerが制御中に専用キャッシュの作成に失敗しても、準備完了と誤表示しない。
async function verifyCatalogEntry(browser, base) {
  const context = await browser.newContext({serviceWorkers:'allow', viewport:{width:390,height:844}});
  const origin = new URL(base).origin;
  const workerUrl = origin + '/tool-wc-v1/service-worker.js';
  const isPrecache = request => request.url().startsWith(origin + '/tool-wc-v1/app.js?') &&
    request.serviceWorker()?.url() === workerUrl;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  try {
    await context.route('**/*', async route => {
      const request = route.request();
      if (isPrecache(request)) {
        await held;
        return route.abort();
      }
      return new URL(request.url()).origin === origin ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(base + '/', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js'));
    await page.locator('#project-search').fill('半角カナ');
    const link = page.locator('a.project-row[href="tool-wc-v1/"]');
    await Promise.all([context.waitForEvent('request', {predicate:isPrecache, timeout:15000}), link.click()]);
    const notice = page.locator('#pwaStatus');
    await page.locator('#usageNotes summary').click();
    assert.match(await notice.textContent(), /準備中/);
    release();
    await notice.filter({hasText:'準備できませんでした'}).waitFor();
    await openMethodList(page);
    await page.locator('[data-tab-id="upper"]').click();
    await page.locator('#inputText').fill('abc');
    await page.locator('#convertBtn').click();
    assert.equal(await page.locator('#resultText').textContent(), 'ABC');
  } finally {
    release();
    await context.close();
  }
}

// Rootの実HTTPサーバーで検証する。ブラウザ・PWA本体の確認はCIで行う。
export async function verifyWordChanger(browser, base) {
  await verifyCatalogEntry(browser, base);
  for (const width of [320,390,820,1366]) {
    const context=await browser.newContext({viewport:{width,height:850}, colorScheme:width===390?'dark':'light', serviceWorkers:'allow'});
    try {
      const origin=new URL(base).origin;
      await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await context.addInitScript(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copied=text;},readText:async()=> '貼付😀'}});
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
      const response=await page.goto(base+'/tool-wc-v1/',{waitUntil:'domcontentloaded'});
      assert.ok(response?.ok());await page.locator('#toolLayout').waitFor({state:'visible'});
      const theme = page.getByRole('combobox', {name: '表示テーマ'});
      const colorScheme = () => page.locator('html').evaluate(root => getComputedStyle(root).colorScheme);
      assert.equal(await theme.inputValue(), 'light');
      assert.equal(await colorScheme(), 'light');
      if (width === 390) {
        await theme.selectOption('auto');
        assert.equal(await colorScheme(), 'dark');
        await page.emulateMedia({colorScheme: 'light'});
        assert.equal(await colorScheme(), 'light');
        await theme.selectOption('dark');
        await page.reload({waitUntil: 'domcontentloaded'});
        assert.equal(await theme.inputValue(), 'dark');
        assert.equal(await colorScheme(), 'dark');
      }
      const choices = page.locator('#practicalTabsContainer button');
      if (width <= 760) {
        assert.equal(await page.locator('#methodChoices').isVisible(), false);
        await openMethodList(page);
        await choices.first().focus();
        await page.keyboard.press('Escape');
        assert.ok(await page.locator('#methodToggle').evaluate(el => el === document.activeElement));
      }
      await openMethodList(page);
      assert.ok(await choices.evaluateAll(buttons => buttons.every(button =>
        button.scrollWidth <= button.clientWidth && button.getBoundingClientRect().height >= 44
      )), '変換方法が切れず、指で押せる ' + width);
      const input=page.locator('#inputText'),result=page.locator('#resultText'),convert=page.locator('#convertBtn');
      assert.equal(await page.locator('[data-tab-id]').count(),19);
      await page.locator('[data-tab-id="upper"]').click();
      await input.fill('ab👩‍💻');await convert.click();assert.equal(await result.textContent(),'AB👩‍💻');
      const guide = page.locator('#usageNotes');
      assert.equal(await guide.evaluate(el => el.open), false);
      await guide.locator('summary').press('Enter');
      assert.ok(await guide.locator('p').first().isVisible());
      await guide.locator('summary').press('Space');
      assert.equal(await result.textContent(),'AB👩‍💻');
      await page.locator('#copyBtn').click();await page.waitForFunction(()=>window.__copied==='AB👩‍💻');
      await page.locator('#reverseBtn').click();assert.equal(await input.inputValue(),'AB👩‍💻');await convert.click();assert.equal(await result.textContent(),'ab👩‍💻');
      await page.locator('#reuseBtn').click();assert.equal(await page.locator('#resultArea').isVisible(),false);
      await page.locator('#clearInputBtn').click();await page.locator('#undoClearBtn').click();assert.equal(await input.inputValue(),'ab👩‍💻');
      await input.fill('');await page.locator('#pasteBtn').click();await page.waitForFunction(()=>document.querySelector('#inputText').value==='貼付😀');
      await input.fill('あ'.repeat(2001));assert.equal(await convert.isDisabled(),true);assert.match(await page.locator('#inputError').textContent(),/原文は保持/);assert.equal((await input.inputValue()).length,2001);
      await input.fill('a');await input.press('Enter');assert.equal(await input.inputValue(),'a\n');
      await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,bubbles:true,cancelable:true})));
      assert.equal(await page.locator('#resultArea').isVisible(),false);
      await input.fill('ABC');await input.press('Control+Enter');assert.equal(await result.textContent(),'abc');
      assert.equal(await page.evaluate(()=>localStorage.getItem('jmn_v2_inputHistory')),null);
      await page.locator('details.history summary').click();await page.locator('#rememberInput').check();await convert.click();
      await page.reload({waitUntil:'domcontentloaded'});await page.locator('#toolLayout').waitFor({state:'visible'});
      assert.equal(await input.inputValue(),'');await page.locator('details.history summary').click();await page.locator('#restoreInput').click();assert.equal(await input.inputValue(),'ABC');
      await page.locator('#forgetInput').click();assert.equal(await page.locator('#restoreInput').isVisible(),false);await page.locator('#rememberInput').uncheck();
      await openMethodList(page);
      await page.locator('#tab-fun').click();await page.locator('[data-tab-id="reverse"]').click();await input.fill('A👩‍💻B');await convert.click();assert.equal(await result.textContent(),'B👩‍💻A');
      await openMethodList(page);
      await page.locator('[data-tab-id="suddenDeath"]').click();await input.fill('あ'.repeat(999)+'\n'.repeat(1000)+'b');await convert.click();assert.match(await page.locator('#operationStatus').textContent(),/長くなりすぎ/);assert.equal(await page.locator('#resultArea').isVisible(),false);assert.equal((await input.inputValue()).length,2000);
      await input.fill('あ'.repeat(120)+'\n二行目');await convert.click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'横はみ出し '+width);
      assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.method-grid button')].filter(b=>b.offsetWidth).every(b=>b.getBoundingClientRect().height>=44)));
      // Verify the controlling worker, not merely a root worker registration.
      await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.includes('/tool-wc-v1/service-worker.js'),{},{timeout:20000});
      await context.setOffline(true);
      const launch=await page.goto(base+'/tool-wc-v1/index.html',{waitUntil:'domcontentloaded'});
      assert.ok(launch?.ok()&&launch.fromServiceWorker(),'旧インストールの起動先をオフラインで開ける');
      await page.locator('#toolLayout').waitFor({state:'visible'});
      await openMethodList(page);
      await page.locator('#tab-practical').click();await page.locator('[data-tab-id="upper"]').click();await input.fill('offline');await convert.click();assert.equal(await result.textContent(),'OFFLINE');
      assert.deepEqual(errors,[]);console.log(JSON.stringify({wordChanger:'PASS',width,oldLaunch:'PASS',conversion:'PASS',offline:'PASS',history:'PASS'}));
    } finally {await context.close();}
  }
}
