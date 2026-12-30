import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { VitePWA } from 'vite-plugin-pwa'
import htmlBuildInputs from './scripts/html-build-inputs.cjs'

const { getHtmlInputs } = htmlBuildInputs;

function normalizeHtmlPath(context) {
  return String(context?.filename || context?.path || '').replace(/\\/g, '/');
}

function isLabPage(context, directoryName) {
  const htmlPath = normalizeHtmlPath(context);
  return htmlPath.endsWith(`/${directoryName}/index.html`);
}

function hasScript(html, source) {
  return html.includes(`src="${source}"`) || html.includes(`src='${source}'`);
}

function contentVersionedScript(directory, source, parameter = 'v', dependencies = []) {
  const hash = createHash('sha256').update(fs.readFileSync(path.join(__dirname, directory, source)));
  for (const dependency of dependencies) {
    hash.update('\0').update(fs.readFileSync(path.join(__dirname, directory, dependency)));
  }
  return `${source}?${parameter}=${hash.digest('hex').slice(0, 16)}`;
}

const lessonScripts = {
  'kotowaza_quiz/index.html': ['../data/idioms.js', 'script.js'],
  'fraction_lab/index.html': ['../js/shared-profile-write.js', 'script.js'],
  'space_lab/index.html': ['../js/shared-profile-write.js'],
  'manabi_land/index.html': ['script.js'],
  'eduplay/index.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/hiragana.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/matching.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/piano.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/puzzle.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/shopping.html': ['../js/shared-profile-write.js', 'common.js'],
  'eduplay/zukan.html': ['../js/shared-profile-write.js', 'common.js'],
  'science_maker/index.html': ['topics.js', 'script.js'],
};

function versionLessonScripts(html, context) {
  const [directory, page] = normalizeHtmlPath(context).split('/').slice(-2);
  const sources = lessonScripts[`${directory}/${page}`];
  if (!sources) return html;
  // タグを追加せず、辞書・ローダー・出題処理の元の読み込み順を保つ。
  return html.replace(/(<script\b[^>]*?\bsrc=)(["'])([^"'?#]+)(?:\?[^"']*)?\2/gi,
    (tag, attribute, quote, source) => {
      if (!sources.includes(source)) return tag;
      const science = directory === 'science_maker';
      const children = science && source === 'script.js' ? ['script-core.js', 'summer-support.js'] : ((directory === 'eduplay' && source === 'common.js' || directory === 'fraction_lab' && source === 'script.js') ? ['../js/shared-profile-write.js'] : []);
      const versionKey = source === '../js/shared-profile-write.js' ? 'profile_rev' : (directory === 'eduplay' ? 'eduplay_rev' : (science ? 'science_rev' : (directory === 'fraction_lab' ? 'fraction_rev' : 'v')));
      return attribute + quote + contentVersionedScript(directory, source, versionKey, children) + quote;
    });
}

function pikalabLearningEvolution() {
  return {
    name: 'pikalab-learning-evolution',
    transformIndexHtml(html, context) {
      // 外部フォントが応答しなくても、ラボの起動を止めない。
      html = html.replace(/<link\b[^>]*>/gi, tag => {
        if (!/href=["']https:\/\/fonts\.googleapis\.com\//i.test(tag) || !/rel=["']stylesheet["']/i.test(tag)) return tag;
        if (normalizeHtmlPath(context).includes('/articles/')) {
          return tag.replace(/\s*\/?\>$/, ' media="print" data-article-font>');
        }
        return tag.replace(/\s*\/?\>$/, ' media="print" onload="this.media=\'all\'">');
      });
      const tags = [];

      html = versionLessonScripts(html, context);

      if (isLabPage(context, 'fraction_lab') && !hasScript(html, './concept-evolution.js')) {
        tags.push({
          tag: 'script',
          attrs: { src: contentVersionedScript('fraction_lab', './concept-evolution.js', 'fraction_rev'), defer: true },
          injectTo: 'body'
        });
      }

      if (isLabPage(context, 'speed_reader')) {
        const speedScripts = ['./js/constants.js', './js/app.js', './js/comprehension.js']
          .map(source => contentVersionedScript('speed_reader', source));

        speedScripts.forEach((source) => {
          if (!hasScript(html, source)) {
            tags.push({
              tag: 'script',
              attrs: { src: source, defer: true },
              injectTo: 'body'
            });
          }
        });
      }

      return { html, tags };
    }
  };
}


function pwaPrecacheAssets() {
  let outputRoot;
  // コピー後にWorkboxが走査する。公開済みのPWA資産だけを明示し、内部資料を含めない。
  const assets = [
    'focus_studio/manifest.json', 'space_lab/manifest.json', 'science_maker/manifest.json',
    'science_maker/script.js', 'science_maker/script-core.js', 'science_maker/summer-support.js',
    'science_maker/topics.js', 'js/qrcode.min.js', 'eduplay/common.js', 'js/shared-profile-write.js',
    'fraction_lab/script.js', 'fraction_lab/concept-evolution.js',
    'science_maker/fair_experiment/app.js', 'science_maker/fair_experiment/cases.js'
  ];
  return {
    name: 'pikalab-pwa-precache-assets',
    configResolved(config) { outputRoot = path.resolve(config.root, config.build.outDir); },
    writeBundle() {
      for (const relative of assets) {
        const destination = path.join(outputRoot, relative);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(path.join(__dirname, relative), destination);
      }
    }
  };
}

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true
      }
    },
    rollupOptions: {
      input: getHtmlInputs(__dirname),
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            return 'vendor';
          }
        }
      }
    }
  },
  server: {
    port: 3099
  },
  plugins: [
    pikalabLearningEvolution(),
    pwaPrecacheAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.png', 'icon-512.png'],
      // 自動の相対パス注入は使わず、各入口で登録先を明示する
      injectRegister: false,
      // ルートと各ラボのmanifestを参照HTMLが明示する
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        importScripts: ['education-sw-privacy.js'],
        // アプリ本体だけを先読みし、大型画像・音声は必要時に取得する
        globPatterns: ['**/*.{js,css,html,ico,svg,json,webmanifest}'],
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        // 全必須資産の取得が成功した版を有効化し、操作中の画面はそのまま使える。
        skipWaiting: true,
        clientsClaim: true,
        // 複数ページ構成なので、各ラボへの遷移をトップHTMLへ置き換えない
        navigateFallback: null,
        // 教材専用の版パラメーターだけを除外。汎用の ?v= は他教材に影響するので残す。
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^science_rev$/, /^eduplay_rev$/, /^profile_rev$/, /^fraction_rev$/],
        // 外部フォントはブラウザーのstyle-src・font-srcとHTTPキャッシュに任せる。
        // Workerのfetchは本番のconnect-src 'self'により外部へ接続できない。
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.href.startsWith(self.registration.scope) && /\.(?:png|jpg|jpeg|svg|webp)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pikalab-images-cache',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 }
            }
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.href.startsWith(self.registration.scope) && /\.(?:js|css)$/i.test(url.pathname) && !/\/(?:sw|sw-hardened|service-worker|pwa-runtime)\.js$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'pikalab-static-resources-cache',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 }
            }
          }
        ]
      }
    })
  ]
})

