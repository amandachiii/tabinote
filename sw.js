/* 旅帳 TabiNote — 輕量離線快取 Service Worker（Network-First 策略） */
var CACHE_NAME = 'tabinote-pwa-v1';

var PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon.svg',
  './styles/tokens.css',
  './styles/base.css',
  './styles/layout.css',
  './styles/components.css',
  './js/config.js',
  './js/constants.js',
  './js/currency.js',
  './js/categorizer.js',
  './js/rewards.js',
  './js/settlement.js',
  './js/sampleData.js',
  './js/receiptAi.js',
  './js/supabaseClient.js',
  './js/storage.js',
  './js/icons.js',
  './js/charts.js',
  './js/views/expensesView.js',
  './js/views/analyticsView.js',
  './js/views/rewardsView.js',
  './js/views/settlementView.js',
  './js/views/expenseModal.js',
  './js/views/settingsModal.js',
  './js/views/tripsModal.js',
  './js/views/welcomeView.js',
  './js/app.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_URLS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) {
          return caches.delete(k);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  // 僅快取同源靜態檔案，外部 API（Supabase / Gemini / 即時匯率）一律直接連線
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then(function (networkRes) {
        if (networkRes && networkRes.status === 200) {
          var copy = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return networkRes;
      })
      .catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
      })
  );
});
