const CACHE_NAME = 'atom-v126';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/styles/01-base-layout.css',
  '/styles/02-modules-views.css',
  '/styles/03-responsive.css',
  '/styles/04-atom-theme.css',
  '/styles/05-voice-assistant.css',
  '/styles/06-calendar-anniversaries.css',
  '/styles/07-planner-workouts.css',
  '/styles/08-energy-trash.css',
  '/calorie-scanner.css',
  '/calorie-scanner.js',
  '/weekly-review.css',
  '/weekly-review.js',
  '/live-cards.css',
  '/live-cards.js',
  '/ios-themes.css',
  '/ios-theme-switcher.js',
  '/assets/hero.png',
  '/assets/astro-daozai.png',
  '/assets/astro-daozai-happy.png',
  '/assets/astro-daozai-wink.png',
  '/assets/astro-daozai-focused.png',
  '/assets/theme-kitty.webp',
  '/assets/theme-silver.webp',
  '/assets/theme-midnight.webp',
  '/auth.css',
  '/auth.js',
  '/js/db-adapter.js',
  '/js/i18n.js',
  '/js/workout-dock.js',
  '/js/anniversaries.js',
  '/js/voice-assistant.js',
  '/js/notifications.js',
  '/js/trash-modal.js',
  '/app.js',
  '/finance.js',
  '/finance.css',
  '/planner-recurrence.js',
  '/lunar.js',
  '/manifest.json',
  '/favicon.svg'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then(cacheNames => {
        return Promise.all(
          cacheNames.filter(name => name !== CACHE_NAME).map(name => caches.delete(name))
        );
      })
    ])
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('/#view-planner');
      }
    })
  );
});

self.addEventListener('fetch', event => {
  // Only cache GET requests for our static assets
  if (event.request.method !== 'GET' || event.request.url.includes('/api/')) {
    return;
  }
  
  // Refresh application code and HTML online; retain a cached fallback offline.
  if (/\/(?:auth|app|finance|live-cards|planner-recurrence|lunar|calorie-scanner)\.(?:js|css)(?:\?|$)/.test(event.request.url) || (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html'))) {
    event.respondWith(
      fetch(event.request).then(response => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(response => {
      return response || fetch(event.request).then(fetchRes => {
        return caches.open(CACHE_NAME).then(cache => {
          cache.put(event.request, fetchRes.clone());
          return fetchRes;
        });
      });
    }).catch(() => {
      // Offline fallback for HTML
      if (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html')) {
        return caches.match('/');
      }
    })
  );
});
