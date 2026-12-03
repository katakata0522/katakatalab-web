import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

async function createUpdateServer(publicRoot, scope, appDir, workerFile) {
  const appRoot = path.resolve(publicRoot, appDir);
  const source = fs.readFileSync(path.join(appRoot, workerFile), 'utf8');
  const previous = source.replace(/(const (?:CACHE_NAME|STATIC_CACHE) = ['"])([^'"]+)(['"];)/, '$1$2-previous-e2e$3')
    .replace('autoUpdate: false', 'autoUpdate: true');
  let candidate = false;
  const server = http.createServer((request, response) => {
    try {
      const requestUrl = new URL(request.url, 'http://localhost');
      const pathname = requestUrl.pathname;
      response.setHeader('Cache-Control', 'no-store');
      // 本番Apacheと同じく、明示されたindex.htmlをディレクトリURLへ転送する。
      if (pathname.endsWith('/index.html')) {
        response.writeHead(301, { Location: pathname.slice(0, -'index.html'.length) + requestUrl.search }).end();
        return;
      }
      if (pathname === '/probe.html' || pathname === scope + 'session.html') {
        response.setHeader('Content-Type', 'text/html');
        response.end('<!doctype html><title>PWA update session</title>');
        return;
      }
      const shared = ['/pwa-runtime.js', '/pwa-update-client.js', '/icon-192.png', '/icon-512.png'].includes(pathname);
      if (!shared && !pathname.startsWith(scope)) throw new Error('outside scope');
      let relative = shared ? pathname.slice(1) : pathname.slice(scope.length) || 'index.html';
      if (relative.endsWith('/')) relative += 'index.html';
      const directory = shared ? path.resolve(publicRoot) : appRoot;
      const file = path.resolve(directory, decodeURIComponent(relative));
      if (!file.startsWith(directory + path.sep)) throw new Error('outside root');
      let bytes = fs.readFileSync(file);
      if (relative === workerFile) bytes = Buffer.from(candidate ? source : previous);
      if (relative === 'index.html' && !candidate) bytes = Buffer.from(bytes.toString().replace('<html', '<html data-previous-shell'));
      response.setHeader('Content-Type', relative.endsWith('.js') ? 'text/javascript' : relative.endsWith('.css') ? 'text/css' : relative.endsWith('.html') ? 'text/html' : 'application/octet-stream');
      response.end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    publish() { candidate = true; },
    close() {
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    },
  };
}

// トップページでは全画面を閉じてから更新する既存の動作を保つ。
export async function verifyRootUpdate(browser, publicRoot) {
  const scope = '/audit-root/';
  const release = await createUpdateServer(publicRoot, scope, '.', 'sw.js');
  const { origin } = release;
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(origin + scope + 'session.html');
    await page.evaluate(async scope => {
      await navigator.serviceWorker.register(scope + 'sw.js', { updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
    }, scope);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const second = await context.newPage();
    await second.goto(origin + scope + 'session.html');
    await second.waitForFunction(() => !!navigator.serviceWorker.controller);
    await second.evaluate(async scope => {
      window.pwaRegistration = await navigator.serviceWorker.getRegistration(scope);
    }, scope);
    const probe = await context.newPage();
    await probe.goto(origin + '/probe.html');
    release.publish();
    await page.evaluate(async scope => {
      window.previousController = navigator.serviceWorker.controller;
      localStorage.setItem('pwa-update-preserved', 'keep');
      await (await navigator.serviceWorker.getRegistration(scope)).update();
    }, scope);
    await page.waitForFunction(async scope => (await navigator.serviceWorker.getRegistration(scope))?.waiting?.state === 'installed', scope);
    assert.ok(await page.evaluate(() => navigator.serviceWorker.controller === window.previousController));
    await second.waitForFunction(() => window.pwaRegistration.waiting?.state === 'installed');
    await context.setOffline(true);
    assert.ok((await page.evaluate(() => fetch('./index.html').then(response => response.text()))).includes('previous-shell'));
    await page.close();
    assert.ok((await second.evaluate(() => fetch('./index.html').then(response => response.text()))).includes('previous-shell'));
    const remaining = await second.evaluate(async scope => {
      const registration = window.pwaRegistration;
      return { waiting: registration.waiting?.state, active: registration.active?.state,
        controller: navigator.serviceWorker.controller?.state, caches: await caches.keys() };
    }, scope);
    assert.ok(remaining.waiting, '残った画面の更新状態: ' + JSON.stringify(remaining));
    await second.close();
    await probe.waitForFunction(async scope => {
      const registration = await navigator.serviceWorker.getRegistration(scope);
      return registration?.active?.state === 'activated' && !registration.waiting;
    }, scope);
    await probe.close();
    const reopened = await context.newPage();
    const launch = await reopened.goto(origin + scope + 'index.html', { waitUntil: 'domcontentloaded' });
    assert.ok(launch?.ok() && launch.fromServiceWorker());
    assert.equal((await launch.text()).includes('previous-shell'), false);
    assert.equal(await reopened.evaluate(() => localStorage.getItem('pwa-update-preserved')), 'keep');
    console.log(JSON.stringify({ rootPwaUpdate: 'PASS', twoOpenPages: 'PASS', offlineRestart: 'PASS', storagePreserved: 'PASS' }));
  } finally {
    await context.close();
    await release.close();
  }
}

export async function verifyWordChangerUpdate(browser, publicRoot) {
  const scope = '/tool-wc-v1/';
  const release = await createUpdateServer(publicRoot, scope, 'tool-wc-v1', 'service-worker.js');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const url = release.origin + scope;
  try {
    const idle = await context.newPage();
    let idleLoads = 0;
    idle.on('framenavigated', frame => { if (frame === idle.mainFrame()) idleLoads++; });
    await idle.clock.install();
    await idle.goto(url);
    await idle.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/tool-wc-v1/service-worker.js'));
    await idle.clock.fastForward(3000);
    assert.equal(await idle.locator('html[data-previous-shell]').count(), 1);
    assert.equal(idleLoads, 1, '初回インストールでは画面を再読み込みしない');

    const working = await context.newPage();
    await working.goto(url);
    await working.locator('#methodToggle').click();
    await working.getByRole('button', { name: '全角英数→半角' }).click();
    const input = working.getByRole('textbox', { name: '入力' });
    await input.fill('ＡＢＣ１２３');
    await working.getByRole('button', { name: '変換する' }).click();
    const result = working.locator('#resultText');
    assert.equal(await result.innerText(), 'ABC123');
    await working.locator('#usageNotes > summary').click();

    const cleared = await context.newPage();
    await cleared.goto(url);
    await cleared.locator('#inputText').fill('元に戻せる文章');
    await cleared.getByRole('button', { name: 'クリア', exact: true }).click();

    await idle.bringToFront();
    release.publish();
    // ページの定期確認に任せ、テストから registration.update() を呼ばない。
    await idle.clock.fastForward(5 * 60_000);
    await idle.waitForFunction(() => !document.documentElement.hasAttribute('data-previous-shell'));
    assert.equal(idleLoads, 2, '開いたままの空のタブを一度だけ更新する');
    await working.locator('#pwaStatus').filter({ hasText: '最新版を取得しました' }).waitFor();
    assert.equal(await input.inputValue(), 'ＡＢＣ１２３');
    assert.equal(await result.innerText(), 'ABC123');
    await cleared.getByRole('button', { name: '元に戻す' }).click();
    assert.equal(await cleared.locator('#inputText').inputValue(), '元に戻せる文章');
    assert.equal(await working.evaluate(() => localStorage.getItem('jmn_v2_inputHistory')), null);

    // 作業を終えたタブは自動で切り替わり、別タブの作業は続けられる。
    await input.fill('');
    await input.press('Tab');
    await working.waitForFunction(() => !document.documentElement.hasAttribute('data-previous-shell'));
    await context.setOffline(true);
    const offline = await context.newPage();
    const launch = await offline.goto(url + 'index.html');
    assert.ok(launch.ok() && launch.fromServiceWorker());
    assert.equal(await offline.locator('html[data-previous-shell]').count(), 0);
    await offline.getByRole('button', { name: '変換する' }).waitFor();
    console.log(JSON.stringify({ wordChangerAutoUpdate: 'PASS', openTabs: 3, draftResultUndo: 'PASS', offline: 'PASS' }));
  } finally {
    await context.close();
    await release.close();
  }
}

export async function verifyQrUpdate(browser, publicRoot) {
  const scope = '/qrcode/';
  const release = await createUpdateServer(publicRoot, scope, 'qrcode', 'sw.js');
  const context = await browser.newContext();
  const url = release.origin + scope;
  try {
    const idle = await context.newPage();
    await idle.clock.install();
    await idle.goto(url);
    await idle.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/qrcode/sw.js'));
    await idle.clock.fastForward(3000);
    assert.equal(await idle.locator('html[data-previous-shell]').count(), 1);

    const editing = await context.newPage();
    await editing.goto(url + 'en/');
    const field = editing.locator('#qrText');
    await field.fill('QR draft to keep');
    await editing.evaluate(() => { window.previousController = navigator.serviceWorker.controller; });
    await idle.bringToFront();
    release.publish();
    await idle.clock.fastForward(5 * 60_000);
    await idle.waitForFunction(() => !document.documentElement.hasAttribute('data-previous-shell'));
    assert.ok(await editing.evaluate(() => window.previousController &&
      navigator.serviceWorker.controller !== window.previousController));
    assert.equal(await field.inputValue(), 'QR draft to keep');

    await context.setOffline(true);
    const offline = await context.newPage();
    const response = await offline.goto(url + 'en/');
    assert.ok(response.ok() && response.fromServiceWorker());
    assert.equal(await offline.locator('html').getAttribute('lang'), 'en');
    await offline.locator('#qrText').fill('offline');
    const asset = await offline.evaluate(async () => {
      const reply = await fetch('/pwa-update-client.js?v=20261201-1');
      return reply.ok && (await reply.text()).includes('registerToolUpdates');
    });
    assert.ok(asset, 'オフラインでも更新クライアントを読み込める');
    console.log(JSON.stringify({qrAutoUpdate: 'PASS', englishDraft: 'PASS', offlineEnglish: 'PASS'}));
  } finally {
    await context.close();
    await release.close();
  }
}
