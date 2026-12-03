const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ensureAnalyticsCoverage } = require('../.github/scripts/build-public-root.cjs');
const catalog = require('../data/tool-history.json').flatMap(group => group.tools);
const root = path.resolve(__dirname, '..');

test('both release note pages match the dated catalog', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-tool-history.cjs'), '--check']);
});

test('sharing a release directory uses its own language and URL while keeping it out of search', () => {
  for (const [file, locale] of [['guides/tool-updates.html', 'ja_JP'], ['en/tool-updates.html', 'en_US']]) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const canonical = 'https://katakatalab.com/' + file;
    assert.ok(html.includes(`rel="canonical" href="${canonical}"`));
    assert.ok(html.includes(`property="og:url" content="${canonical}"`));
    assert.ok(html.includes(`property="og:locale" content="${locale}"`));
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(description && html.includes(`property="og:description" content="${description}"`));
    assert.match(html, /<meta name="robots" content="noindex, follow">/);
  }
});

test('the tools link directly to their own notes in the matching language', () => {
  // These two tools publish their own footer from independent repositories.
  const independent = new Set(['higedanfan', 'asobi-pocket']);
  for (const tool of catalog.filter(tool => !independent.has(tool.id))) {
    const pages = [[tool.url, '/guides/tool-updates.html']];
    if (tool.englishUrl) pages.push([tool.englishUrl, '/en/tool-updates.html']);
    for (const [url, notes] of pages) {
      const entry = tool.id === 'code-studio' ? 'pikalab/scripts/finalize-code-studio-ui.cjs' : url.slice(1) + 'index.html';
      const html = fs.readFileSync(path.join(root, entry), 'utf8');
      const link = html.match(new RegExp(`<a\\b[^>]*href="${notes.replaceAll('.', '\\.')}#${tool.id}"[^>]*>`, 'g'));
      assert.equal(link?.length, 1, entry);
      assert.match(link[0], /target="_blank"/, entry);
      assert.match(link[0], /rel="noopener(?: noreferrer)?"/, entry);
    }
  }
});

test('the root publication keeps release notes opened from learning tools free of tracking', t => {
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-release-notes-'));
  t.after(() => fs.rmSync(build, {recursive: true, force: true}));
  for (const directory of ['guides', 'en']) {
    fs.mkdirSync(path.join(build, directory));
    const target = path.join(directory, 'tool-updates.html');
    fs.copyFileSync(path.join(root, target), path.join(build, target));
  }
  ensureAnalyticsCoverage(build);
  for (const directory of ['guides', 'en']) {
    assert.doesNotMatch(fs.readFileSync(path.join(build, directory, 'tool-updates.html'), 'utf8'), /<script\b/i);
  }
});
