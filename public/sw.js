/**
 * Service Worker - Mega Sorte PWA & Offline Engine
 * Versão: v3-network-first-html
 */

const CACHE_NAME = 'mega-sorte-offline-v3';
const STATIC_ASSETS = [
  '/manifest.json'
];

// Instalação: Pré-cache mínimo de manifesto e ativação imediata
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
});

// Ativação: Limpeza de caches antigos (ex: v2) e controle imediato dos clientes
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Não intercepta requisições não-GET ou protocolos não-HTTP
  if (request.method !== 'GET' || !url.protocol.startsWith('http')) {
    return;
  }

  // Nunca interceptar ou cachear rotas de API backend ou Firebase/Auth
  if (
    (url.origin === location.origin && url.pathname.startsWith('/api/')) ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('googleapis.com')
  ) {
    return;
  }

  const isHtmlNavigation =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    Boolean(request.headers.get('accept')?.includes('text/html'));

  // 1. HTML / Navegação: SEMPRE Network-First (garante receber novos publishes imediatamente)
  if (url.origin === location.origin && isHtmlNavigation) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone));
          }
          return networkResponse;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || new Response('Offline', { status: 503 })))
    );
    return;
  }

  // 2. Assets versionados do Vite (/assets/*) ou fontes: Cache-First
  const isImmutableAsset =
    (url.origin === location.origin && url.pathname.startsWith('/assets/')) ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com');

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // 3. Demais recursos da mesma origem / CDN: Network-First com fallback offline
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then(
          (cachedResponse) =>
            cachedResponse ||
            new Response('Offline', { status: 503, statusText: 'Offline' })
        )
      )
  );
});
