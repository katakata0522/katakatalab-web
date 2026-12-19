const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { repositoryRoot } = require('./helpers/repository.cjs');

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');
}

test('トップページに目的バー、カテゴリ絞り込み、制作ノート2列一覧がある', () => {
  const html = read('index.html');
  const script = read('script.js');

  assert.match(html, /class="compact-purpose"/);
  assert.match(html, /data-purpose-filter="check"/);
  assert.match(html, /data-blog-filter="all"/);
  assert.match(html, /id="blog-filter-status"/);
  assert.match(html, /class="compact-spotlight"/);
  assert.match(html, /class="compact-grid"/);
  assert.match(html, /href="motion-atlas\/"/);
  assert.match(html, /href="guides\/it-basics\/"/);
  assert.match(script, /applyBlogFilter/);
  assert.match(script, /getProjectSearchSuggestions/);
  assert.match(script, /recordRecentProject/);
  assert.match(script, /navigator\.clipboard/);
  assert.match(script, /projects\.json\?v=/);
  assert.match(script, /noResults\.classList\.add\('visible'\)/);
});



test('ルートService WorkerはKatakataLab自身の旧キャッシュだけを削除する', async () => {
  const source = read('sw.js');
  const currentCache = source.match(/const CACHE_NAME = '([^']+)'/)?.[1];
  assert.ok(currentCache, 'ルートService WorkerのCACHE_NAMEが必要です');

  const listeners = new Map();
  const deleted = [];
  const context = {
    self: {
      addEventListener(type, listener) { listeners.set(type, listener); },
      skipWaiting() {},
      clients: { claim: async () => undefined },
      location: { origin: 'https://katakatalab.com' },
      registration: { scope: 'https://katakatalab.com/' },
    },
    caches: {
      open: async () => ({ addAll: async () => undefined, put: async () => undefined }),
      keys: async () => [
        currentCache,
        'katakatalab-old-test',
        'focus-studio-v5',
        'typing-dojo-v3',
        'workbox-precache-test',
      ],
      delete: async (name) => { deleted.push(name); return true; },
      match: async () => null,
    },
    fetch: async () => ({ ok: true, clone() { return this; } }),
    URL,
    console,
  };

  vm.createContext(context);
  context.importScripts = () => vm.runInContext(read('pwa-runtime.js'), context);
  vm.runInContext(source, context, { filename: 'sw.js' });
  const activate = listeners.get('activate');
  assert.equal(typeof activate, 'function');

  let activation;
  activate({ waitUntil(promise) { activation = promise; } });
  await activation;

  assert.deepEqual(deleted, ['katakatalab-old-test']);
});

test('主要ツールからトップへ戻る導線がpx/rem変換にもある', () => {
  assert.match(read('px-rem-converter/index.html'), /breadcrumbs-tool/);
  assert.match(read('px-rem-converter/index.html'), /href="\.\.\/"/);
});
