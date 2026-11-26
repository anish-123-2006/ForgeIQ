/* ForgeIQ installable app shell + background order sync. Never cache /api responses. */
const CACHE_NAME = 'forgeiq-shell-v2';
const APP_SHELL = ['/', '/manifest.webmanifest', '/forgeiq-icon.svg', '/icons/forgeiq-192.png', '/icons/forgeiq-512.png'];
const DB_NAME = 'forgeiq-sales-pwa';
const DB_VERSION = 1;
const ORDERS_STORE = 'offline-orders';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('forgeiq-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put('/', response.clone()));
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match('/')) || Response.error()));
    return;
  }

  if (['script', 'style', 'image', 'font'].includes(request.destination)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
      return response;
    })));
  }
});

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ORDERS_STORE)) db.createObjectStore(ORDERS_STORE, { keyPath: 'idempotencyKey' });
      if (!db.objectStoreNames.contains('order-catalog')) db.createObjectStore('order-catalog', { keyPath: 'userId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function notifyClients() {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach((client) => client.postMessage({ type: 'FORGEIQ_ORDERS_SYNCED' }));
}

async function flushOrders() {
  // Never replay a different user's locally queued order under the active session.
  const sessionResponse = await fetch('/api/auth/me', { credentials: 'include', headers: { 'Accept': 'application/json' } }).catch(() => null);
  if (!sessionResponse || !sessionResponse.ok) return;
  const sessionPayload = await sessionResponse.json().catch(() => null);
  const activeUserId = sessionPayload?.user?.id;
  if (!activeUserId) return;
  const db = await openDb();
  try {
    const orders = await new Promise((resolve, reject) => {
      const request = db.transaction(ORDERS_STORE, 'readonly').objectStore(ORDERS_STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const order of orders.filter((entry) => entry.actorUserId === activeUserId && (entry.state === 'pending' || entry.state === 'syncing') && (!entry.nextAttemptAt || entry.nextAttemptAt <= Date.now()))) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ORDERS_STORE, 'readwrite');
        tx.objectStore(ORDERS_STORE).put({ ...order, state: 'syncing' });
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
      try {
        const response = await fetch('/api/orders', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-ForgeIQ-Offline-Order': 'true' },
          body: JSON.stringify({ customerId: order.customerId, idempotencyKey: order.idempotencyKey, notes: order.notes, requiredBy: order.requiredBy,
            lines: order.lines, offlineCreatedAt: order.createdAt, offlineClientMetadata: { source: 'service-worker', retry: order.attempts || 0 } }),
        });
        const payload = await response.json().catch(() => ({}));
        let next;
        if (response.ok) {
          next = { ...order, state: 'synced', serverOrderId: payload.order?.id, serverOrderNumber: payload.order?.orderNumber, lastError: undefined };
        } else if (response.status === 401) {
          next = { ...order, state: 'auth_required', lastError: 'Sign in again to synchronize this order.' };
        } else if (response.status >= 400 && response.status < 500) {
          next = { ...order, state: 'conflict', lastError: payload.error || `Order rejected (${response.status}).` };
        } else {
          const attempts = (order.attempts || 0) + 1;
          next = { ...order, state: 'pending', attempts, nextAttemptAt: Date.now() + Math.min(300000, 5000 * (2 ** Math.min(attempts, 6))),
            lastError: 'Server unavailable. Order retained for retry.' };
        }
        await new Promise((resolve, reject) => {
          const tx = db.transaction(ORDERS_STORE, 'readwrite'); tx.objectStore(ORDERS_STORE).put(next);
          tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        const attempts = (order.attempts || 0) + 1;
        await new Promise((resolve, reject) => {
          const tx = db.transaction(ORDERS_STORE, 'readwrite');
          tx.objectStore(ORDERS_STORE).put({ ...order, state: 'pending', attempts,
            nextAttemptAt: Date.now() + Math.min(300000, 5000 * (2 ** Math.min(attempts, 6))),
            lastError: 'Network unavailable. Order retained for retry.' });
          tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
        });
      }
    }
  } finally {
    db.close();
  }
  await notifyClients();
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'forgeiq-order-sync') event.waitUntil(flushOrders());
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SYNC_ORDERS') event.waitUntil(flushOrders());
});
self.addEventListener('online', () => { void flushOrders(); });
