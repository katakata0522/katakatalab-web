/* 旧PWAの登録URLとキャッシュ所有境界を維持。公開ビルドで配信内容から版を生成。 */
const CACHE_PREFIX = 'tool-wc-v1-cache-';
const CACHE_NAME = 'tool-wc-v1-cache-auto-v1';
const ASSETS = [
  './', './index.html', './manifest.json',
  './theme.js?v=20261201-wc1', './style.css?v=20261203-layout',
  './conversions.js?v=20261129-wc2', './methods.js?v=20261129-wc2',
  './app.js?v=20261203-layout',
  '/icon-192.png', '/icon-512.png',
];
importScripts('/pwa-runtime.js?v=20261121-recommendations');
self.PwaRuntime.configure({
  cacheName: CACHE_NAME, cachePrefix: CACHE_PREFIX, assets: ASSETS,
  fallbackAsset: './index.html', autoUpdate: true, versionedPrecache: true,
});
