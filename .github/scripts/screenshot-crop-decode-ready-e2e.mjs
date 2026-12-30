import assert from 'node:assert/strict';

// 実際のPNGデコードの完了だけを遅らせ、二枚目のUIが先行するタイミングを検査する。
export async function verifyScreenshotCropDecodeReady(browser, base) {
  for (const [width, height] of [[390, 850], [1366, 850]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 500, serviceWorkers: 'block', locale: 'ja-JP' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin && route.request().resourceType() !== 'media'
        ? route.continue() : route.abort());
      await page.addInitScript(() => {
        const names = new Map(), create = URL.createObjectURL.bind(URL);
        const decode = HTMLImageElement.prototype.decode;
        let released = false;
        const waiting = [];
        URL.createObjectURL = object => {
          const url = create(object);
          if (object instanceof File) names.set(url, object.name);
          return url;
        };
        HTMLImageElement.prototype.decode = async function () {
          const task = decode.call(this);
          if (names.get(this.src) === 'qa-second.png' && !released) {
            await task;
            await new Promise(resolve => waiting.push(resolve));
            return;
          }
          return task;
        };
        window.__cropDecodeGate = {
          waiting: () => waiting.length,
          release: () => { released = true; for (const resolve of waiting.splice(0)) resolve(); }
        };
      });
      await page.goto(base + '/screenshot-crop/', { waitUntil: 'domcontentloaded' });
      const images = await page.evaluate(() => {
        const make = (w, h, top, bottom) => {
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#111827'; ctx.fillRect(0, 0, w, top); ctx.fillRect(0, h - bottom, w, bottom);
          ctx.fillStyle = '#e0f2fe'; ctx.fillRect(0, top, w, h - top - bottom);
          return canvas.toDataURL('image/png').split(',')[1];
        };
        return [
          { name: 'qa-first.png', data: make(1080, 2400, 92, 108) },
          { name: 'qa-second.png', data: make(1170, 2532, 96, 110) },
          { name: 'qa-third.png', data: make(1080, 1920, 82, 92) }
        ];
      });
      await page.locator('#fileInput').setInputFiles(images.map(image => ({
        name: image.name, mimeType: 'image/png', buffer: Buffer.from(image.data, 'base64')
      })));
      await page.waitForFunction(() => document.getElementById('readyHint').textContent.includes('切り取り位置'));
      const summary = page.locator('#advancedCropPanel > summary');
      if (!await page.locator('#advancedCropPanel').evaluate(panel => panel.open)) await summary.click();
      const range = page.locator('#cropTop');
      await range.evaluate(el => { el.value = '143'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      assert.equal(await page.locator('#cropTopValue').textContent(), '143px');
      await page.locator('#reviewNextButton').click();
      await page.waitForFunction(() => document.getElementById('batchProgress').textContent.includes('2枚目') && window.__cropDecodeGate.waiting() > 0);
      if (!await page.locator('#advancedCropPanel').evaluate(panel => panel.open)) await summary.click();
      assert.equal(await range.isDisabled(), true);
      assert.ok(await page.locator('input[data-edge]').evaluateAll(edges => edges.every(edge => edge.disabled)));
      assert.equal(await page.locator('#readyHint').textContent(), '自動調整中…');
      await range.scrollIntoViewIfNeeded();
      const box = await range.boundingBox(); assert.ok(box);
      await page.mouse.click(box.x + box.width * .7, box.y + box.height / 2);
      assert.equal(await range.inputValue(), '143');
      assert.equal(await page.locator('#cropTopValue').textContent(), '143px');
      await page.evaluate(() => window.__cropDecodeGate.release());
      await page.waitForFunction(() => !document.getElementById('cropTop').disabled && document.getElementById('readyHint').textContent.includes('切り取り位置'));
      assert.match(await page.locator('#batchProgress').textContent(), /2枚目/);
      assert.equal(await range.inputValue(), (await page.locator('#cropTopValue').textContent()).replace('px', ''));
      assert.ok(await page.locator('input[data-edge]').evaluateAll(edges => edges.every(edge => !edge.disabled)));
      await range.scrollIntoViewIfNeeded();
      const readyBox = await range.boundingBox(); assert.ok(readyBox);
      await page.mouse.click(readyBox.x + readyBox.width * .35, readyBox.y + readyBox.height / 2);
      assert.equal(await range.inputValue(), (await page.locator('#cropTopValue').textContent()).replace('px', ''));
      assert.notEqual(await range.inputValue(), '143');
      assert.match(await page.locator('#batchProgress').textContent(), /2枚目/);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ screenshotCropDecodeReady: 'PASS', width, height, pendingDisabled: true, sameImageAfterDecode: true }));
    } finally { await context.close(); }
  }
}
