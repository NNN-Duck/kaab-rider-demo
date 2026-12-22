      const response = await fetch(key, { cache: 'no-cache' });
      if (canCache(response, key)) await cache.put(key, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // The old kaab-v46 cache may be shared with another app. Leave it intact.
    const names = await caches.keys();
    const outdated = names.filter(name => name.startsWith(prefix) && name !== cacheName);
    await Promise.all(outdated.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  const isApp = request.mode === 'navigate' && (url.href === scope || url.href === shell);
  if (!isApp && !assets.has(url.href)) return;
  const key = isApp ? shell : url.href;

  // Always check the network for a newer release. On a slow connection the
  // cached version can open while the new version finishes downloading.
  const stored = caches.open(cacheName).then(cache => cache.match(key)).catch(() => undefined);
  const network = fetch(request, { cache: 'no-cache' });
  event.waitUntil(network.then(async response => {
    if (!canCache(response, key)) return;
    const copy = response.clone();
    const cache = await caches.open(cacheName);
    await cache.put(key, copy);
  }).catch(() => {}));

  event.respondWith((async () => {
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve(stored), 4500);
    });
    try {
      const response = await Promise.race([network, timeout]) || await network;
      if (response.status >= 500) return (await stored) || response;
      return response;
    } catch (error) {
      const saved = await stored;
      if (saved) return saved;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  })());
});
