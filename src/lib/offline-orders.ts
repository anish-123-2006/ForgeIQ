import { ApiError, apiRequest } from './api';

export type OfflineOrderState = 'pending' | 'syncing' | 'synced' | 'auth_required' | 'conflict';
export interface OfflineOrder {
  idempotencyKey: string;
  actorUserId: string;
  customerId: string;
  notes?: string;
  requiredBy?: string;
  lines: Array<{ productVariantId: string; quantity: number }>;
  createdAt: string;
  state: OfflineOrderState;
  attempts: number;
  nextAttemptAt?: number;
  lastError?: string;
  serverOrderId?: string;
  serverOrderNumber?: string;
}
export interface CachedOrderOptions {
  customers: Array<{ id: string; name: string; state: string; stateCode?: string }>;
  products: Array<{ id: string; name: string; packWeightG: number; sellingPricePaise: number }>;
}

type CatalogRecord = { userId: string; options: CachedOrderOptions; cachedAt: string };
const DB_NAME = 'forgeiq-sales-pwa';
const DB_VERSION = 1;
const ORDERS_STORE = 'offline-orders';
const CATALOG_STORE = 'order-catalog';
let syncPromise: Promise<void> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('Offline storage is not supported by this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ORDERS_STORE)) db.createObjectStore(ORDERS_STORE, { keyPath: 'idempotencyKey' });
      if (!db.objectStoreNames.contains(CATALOG_STORE)) db.createObjectStore(CATALOG_STORE, { keyPath: 'userId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open offline order storage.'));
  });
}

async function withStore<T>(storeName: string, mode: IDBTransactionMode, task: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = task(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB operation failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction was aborted.'));
    });
  } finally {
    db.close();
  }
}

export async function cacheOrderOptions(userId: string, options: CachedOrderOptions) {
  const record: CatalogRecord = { userId, options, cachedAt: new Date().toISOString() };
  await withStore(CATALOG_STORE, 'readwrite', (store) => store.put(record));
}

export async function getCachedOrderOptions(userId: string): Promise<CachedOrderOptions | null> {
  const record = await withStore<CatalogRecord | undefined>(CATALOG_STORE, 'readonly', (store) => store.get(userId));
  return record?.options ?? null;
}

export async function clearCachedOrderOptions(userId: string) {
  await withStore(CATALOG_STORE, 'readwrite', (store) => store.delete(userId));
}

export async function queueOfflineOrder(order: Omit<OfflineOrder, 'state' | 'attempts'>): Promise<OfflineOrder> {
  const queued: OfflineOrder = { ...order, state: 'pending', attempts: 0 };
  await withStore(ORDERS_STORE, 'readwrite', (store) => store.put(queued));
  await requestBackgroundSync();
  return queued;
}

export async function updateOfflineOrder(idempotencyKey: string, patch: Partial<OfflineOrder>) {
  const existing = await withStore<OfflineOrder | undefined>(ORDERS_STORE, 'readonly', (store) => store.get(idempotencyKey));
  if (!existing) return;
  await withStore(ORDERS_STORE, 'readwrite', (store) => store.put({ ...existing, ...patch }));
}

export async function getOfflineOrders(actorUserId?: string): Promise<OfflineOrder[]> {
  const all = await withStore<OfflineOrder[]>(ORDERS_STORE, 'readonly', (store) => store.getAll());
  return all.filter((order) => !actorUserId || order.actorUserId === actorUserId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function requestBackgroundSync() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;
    const syncManager = (registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }).sync;
    if (syncManager) await syncManager.register('forgeiq-order-sync');
    registration.active?.postMessage({ type: 'SYNC_ORDERS' });
  } catch {
    // The app also retries on the next page load and browser online event.
  }
}

export async function flushOfflineOrders(actorUserId: string, onChange?: () => void) {
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    const orders = (await getOfflineOrders(actorUserId)).filter((order) =>
      (order.state === 'pending' || order.state === 'syncing') && (!order.nextAttemptAt || order.nextAttemptAt <= Date.now()));
    for (const order of orders) {
      await updateOfflineOrder(order.idempotencyKey, { state: 'syncing', lastError: undefined });
      onChange?.();
      try {
        const response = await apiRequest<{ order: { id: string; orderNumber?: string; duplicate?: boolean } }>('/orders', {
          method: 'POST',
          headers: { 'X-ForgeIQ-Offline-Order': 'true' },
          body: JSON.stringify({
            customerId: order.customerId,
            idempotencyKey: order.idempotencyKey,
            notes: order.notes,
            requiredBy: order.requiredBy,
            lines: order.lines,
            offlineCreatedAt: order.createdAt,
            offlineClientMetadata: { source: 'installed-pwa', retry: order.attempts },
          }),
        });
        await updateOfflineOrder(order.idempotencyKey, {
          state: 'synced', serverOrderId: response.order.id, serverOrderNumber: response.order.orderNumber,
          lastError: undefined, nextAttemptAt: undefined,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await updateOfflineOrder(order.idempotencyKey, { state: 'auth_required', lastError: 'Sign in again to synchronize this order.' });
        } else if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          await updateOfflineOrder(order.idempotencyKey, { state: 'conflict', lastError: error.message });
        } else {
          const attempts = order.attempts + 1;
          const delay = Math.min(5 * 60_000, 5_000 * (2 ** Math.min(attempts, 6)));
          await updateOfflineOrder(order.idempotencyKey, { state: 'pending', attempts, nextAttemptAt: Date.now() + delay,
            lastError: 'Network/server unavailable. The order remains safely queued for retry.' });
        }
      }
      onChange?.();
    }
  })().finally(() => { syncPromise = null; });
  return syncPromise;
}
