/**
 * sw.js (v1.5.0)
 * 同人即売会シミュレーター オフラインキャッシュ
 */

const CACHE_PREFIX = 'doujin-calc-';
const CACHE_NAME = 'doujin-calc-v1.9';

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/tailwind.built.css?v=20261125',
  './css/style.css?v=20261124-mobile-design',
  '../theme-sync.js?v=20261125',
  './js/config.js?v=20261121-tools',
  './js/toast.js',
  './js/calculator.js?v=20261219-price',
  './js/legal-tax-data.js?v=20261203',
  './js/plan-link.js?v=20261203',
  './js/state.js?v=20261225-counter-read-guard',
  './js/renderer.js?v=20261219-price',
  './js/app.js?v=20261225-counter-read-guard',
  './js/lucide.min.js'
];

importScripts('/pwa-runtime.js?v=20261203');
self.PwaRuntime.configure({
  cacheName: CACHE_NAME, cachePrefix: CACHE_PREFIX, assets: STATIC_ASSETS,
  precacheOnly: true, versionedPrecache: true,
});
