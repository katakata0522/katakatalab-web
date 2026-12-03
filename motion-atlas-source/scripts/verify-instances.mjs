import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadTsGraph } from './load-ts-graph.mjs';

const require = createRequire(import.meta.url);
const { chromium, webkit, firefox } = require('playwright');
const engine = { chromium, webkit, firefox }[process.env.ATLAS_BROWSER ?? 'chromium'];
assert(engine, 'Choose chromium, webkit, or firefox');
const data = file => fileURLToPath(new URL('../src/data/' + file, import.meta.url));
const { ALL_PATTERNS } = loadTsGraph(data('index.ts'));
const { renderTailwindCode } = loadTsGraph(data('tailwindRegistry.ts'));
const browser = await engine.launch({ executablePath: process.env.ATLAS_BROWSER_EXECUTABLE });
const errors = [];
let current;
try {
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(current + ': ' + e.message));
  let fixture;
  await page.route('http://atlas.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture }));
  await page.addInitScript(() => {
    window.foreignBindings = [];
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, fn, options) {
      const source = document.currentScript?.closest('[data-motion-example]');
      if (source && this instanceof Element && this.isConnected && !source.contains(this)) {
        window.foreignBindings.push(type);
      }
      return add.call(this, type, fn, options);
    };
  });
  for (const pattern of ALL_PATTERNS) {
    const params = { duration: pattern.defaultDuration, distance: pattern.secondarySlider?.defaultValue ?? 0, easing: pattern.defaultEasing };
    const formats = { html: pattern.buildCode(params), tailwind: renderTailwindCode(pattern, params) };
    for (const [format, code] of Object.entries(formats)) {
      current = pattern.id + '/' + format;
      fixture = '<!doctype html><html lang="ja"><meta charset="utf-8"><body>' + code + code + '</body></html>';
      await page.goto('http://atlas.test/' + current);
      const copies = page.locator('[data-motion-example]');
      assert.equal(await copies.count(), 2, current);
      const issues = await page.evaluate(() => {
        const issues = [...window.foreignBindings];
        const ids = Array.from(document.querySelectorAll('[id]'), node => node.id);
        if (new Set(ids).size !== ids.length) issues.push('duplicate IDs');
        for (const attr of ['for', 'aria-controls', 'aria-describedby', 'aria-labelledby']) {
          for (const element of document.querySelectorAll('[' + attr + ']')) {
            for (const id of element.getAttribute(attr).trim().split(/\s+/)) {
              if (!element.closest('[data-motion-example]').contains(document.getElementById(id))) issues.push(attr + '=' + id);
            }
          }
        }
        return issues;
      });
      errors.push(...issues.map(issue => current + ': ' + issue));
      const first = copies.first(), second = copies.last();
      if (pattern.id === 'search-command-modal') {
        await second.locator('button').first().focus();
        await page.keyboard.press('Control+k');
        assert.equal(await second.locator('dialog[open]').count(), 1, current);
        assert.equal(await first.locator('dialog[open]').count(), 0, current);
      }
      if (pattern.id === 'carousel-peek-slider') {
        for (const copy of [second, first]) {
          const dot = copy.getByRole('button', {name: /2枚目/});
          await dot.click();
          assert.equal(await dot.getAttribute('aria-pressed'), 'true', current);
          if (copy === second) assert.equal(await first.getByRole('button', {name: /2枚目/}).getAttribute('aria-pressed'), 'false', current);
        }
      }
      if (pattern.id === 'micro-button-hold') {
        for (const copy of [second, first]) {
          const button = copy.locator('button');
          await button.focus();
          await page.keyboard.down('Space');
          try { await button.filter({ hasText: '✓' }).waitFor({ timeout: 3000 }); }
          finally { await page.keyboard.up('Space'); }
          if (copy === second) assert.ok(!(await first.innerText()).includes('✓'), current);
        }
      }
      if (pattern.id === 'ftr-newsletter-form') {
        const email = second.locator('input[type=email]');
        await email.fill('practice@example.invalid');
        await second.getByRole('button', { name: '登録デモ' }).click();
        await second.getByRole('status').filter({ hasText: '登録中' }).waitFor();
        await second.getByRole('button', { name: '再試行' }).click();
        await second.getByRole('status').filter({ hasText: '登録完了' }).waitFor();
        assert.equal(await email.inputValue(), 'practice@example.invalid', current);
        assert.equal(await first.getByRole('status').innerText(), '', current);
      }
      if (pattern.id === 'guide-pagination-vs-more') {
        await second.locator('[data-page="3"]').click();
        assert.ok((await second.innerText()).includes('便せん') && !(await first.innerText()).includes('便せん'), current);
      }
      if (pattern.id.includes('password-strength')) {
        await second.locator('input[type=password]').fill('Password1!');
        assert.ok((await second.innerText()).includes('安全（十分な強度）') && !(await first.innerText()).includes('安全（十分な強度）'), current);
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('Passed both copy formats with two instances of all ' + ALL_PATTERNS.length + ' examples.');
} finally {
  await browser.close();
}
