const CACHE_NAME = 'kates-gadgets-offline-v2';
const APP_PAGES = [
  '/main.html',
  '/pages/analytics.html',
  '/pages/history.html',
  '/pages/inventory.html',
  '/pages/sales.html',
  '/pages/transfers.html'
];

function isCacheablePage(pathname) {
  return pathname !== '/login.html' && pathname !== '/pages/users.html';
}

function cleanPageResponse(response) {
  return response.text().then(function (html) {
    const shell = html.replace(/<script>window\.__APP_BOOTSTRAP__=[\s\S]*?<\/script>/, '');
    return new Response(shell, {
      status: response.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  });
}

async function cachePageAndAssets(cache, pagePath) {
  const pageUrl = new URL(pagePath, self.location.origin);
  const response = await fetch(pageUrl.href, { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok || new URL(response.url).pathname !== pageUrl.pathname) {
    throw new Error('Could not cache app page: ' + pagePath);
  }
  const html = await response.clone().text();
  await cache.put(pageUrl.href, await cleanPageResponse(response));

  const references = /<(?:link|script|img)\b[^>]*?\b(?:href|src)=["']([^"']+)["'][^>]*>/gi;
  let match;
  const assetUrls = new Set();
  while ((match = references.exec(html))) {
    const assetUrl = new URL(match[1], pageUrl);
    if (assetUrl.origin === self.location.origin && assetUrl.pathname !== pageUrl.pathname) {
      assetUrls.add(assetUrl.href);
    }
  }
  await Promise.all(Array.from(assetUrls).map(async function (assetUrl) {
    const assetResponse = await fetch(assetUrl, { credentials: 'same-origin' });
    if (!assetResponse.ok) throw new Error('Could not cache app asset: ' + assetUrl);
    await cache.put(assetUrl, assetResponse);
  }));
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE_NAME);
    for (const pagePath of APP_PAGES) {
      await cachePageAndAssets(cache, pagePath);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.filter(function (name) {
      return name.startsWith('kates-gadgets-offline-') && name !== CACHE_NAME;
    }).map(function (name) {
      return caches.delete(name);
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.status >= 500) throw new Error('App server is temporarily unavailable.');
        const finalPath = new URL(response.url).pathname;
        if (response.ok && isCacheablePage(url.pathname) && finalPath === url.pathname) {
          await cache.put(request, await cleanPageResponse(response.clone()));
        }
        return response;
      } catch {
        if (isCacheablePage(url.pathname)) {
          const cachedPage = await cache.match(url.pathname === '/' ? '/main.html' : url.href);
          if (cachedPage) return cachedPage;
        }
        return new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title><body><h1>Page unavailable offline</h1><p>Reconnect to the internet and sign in to use this page.</p></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  event.respondWith((async function () {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      const cache = await caches.open(CACHE_NAME);
      const cachedAsset = await cache.match(request);
      if (cachedAsset) return cachedAsset;
      throw new Error('App asset is unavailable while offline: ' + url.pathname);
    }
  })());
});
