import { Platform } from 'react-native';
import { AppData } from './core/types';
import { attentionAt, computeTasks, dueCount, vehicleName } from './features/maintenance/logic';
import { cadenceDays, maintenanceCadenceDays } from './features/maintenance/cadence';
import { PUSH_SERVER_URL, VAPID_PUBLIC_KEY } from './pushConfig';

/**
 * Web/PWA notifications. Everything here is on-device and offline:
 *  - permission prompt (must be triggered by a user gesture),
 *  - a "due" snapshot stored in the Cache API for the service worker,
 *  - Periodic Background Sync registration so an installed Android PWA can
 *    remind the user while the app is closed — no server required.
 * The service worker also accepts server-sent Web Push for the optional backend.
 */

const isWeb = Platform.OS === 'web';

function canNotify(): boolean {
  return (
    isWeb &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator
  );
}

export const WEB_NOTIFICATIONS_SUPPORTED = canNotify();

export type PermState = 'unsupported' | 'default' | 'granted' | 'denied';

export function getPermission(): PermState {
  if (!canNotify()) return 'unsupported';
  return Notification.permission as PermState;
}

let registration: ServiceWorkerRegistration | null = null;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWeb || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    registration = reg.active ? reg : await navigator.serviceWorker.ready;
    return registration;
  } catch {
    return null;
  }
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (registration || !canNotify()) return registration;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return registerServiceWorker();
  registration = reg.active ? reg : await navigator.serviceWorker.ready;
  return registration;
}

/**
 * Ask the browser to protect this origin's storage from eviction. Every
 * vehicle and its service history lives only on-device, so eviction under
 * storage pressure would silently wipe the user's data. Browsers are far more
 * likely to grant this once notification permission is granted or the PWA is
 * installed; safe to call repeatedly.
 */
export async function requestPersistentStorage(): Promise<void> {
  if (!isWeb || typeof navigator === 'undefined') return;
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* unsupported */
  }
}

/** Request permission. Must be called from a user gesture (tap). */
export async function requestPermission(): Promise<PermState> {
  if (!canNotify()) return 'unsupported';
  try {
    // Some mobile browsers require the permission request in the original tap.
    const result = await Notification.requestPermission();
    if (result === 'granted') await requestPersistentStorage();
    return result;
  } catch {
    return getPermission();
  }
}

/**
 * Everything the service worker needs to decide, at event time, whether to
 * show a "maintenance due" reminder, a "update your mileage" prompt, or both.
 * All vehicles are included (a vehicle with nothing due can still have a
 * stale odometer reading).
 */
export function buildSnapshot(data: AppData, now = Date.now()) {
  return {
    vehicles: data.vehicles.map((v) => {
      const tasks = computeTasks(v, now);
      const attention = tasks.filter((t) => t.status === 'ok').map(attentionAt)
        .filter((time): time is number => time !== null);
      return {
        id: v.id,
        name: vehicleName(v),
        due: tasks.filter((t) => t.status !== 'ok').length,
        attention,
        mileageUpdatedAt: v.mileageUpdatedAt,
        cadenceDays: cadenceDays(v),
        maintenanceCadenceDays: maintenanceCadenceDays(v),
      };
    }),
    savedAt: now,
  };
}

// Send only anonymous wake times and intervals. The worker has no vehicle IDs,
// names, odometer readings or service descriptions.
type Wake = { from: number; days: number };
async function writeSnapshot(data: AppData): Promise<Wake[]> {
  const snapshot = buildSnapshot(data);
  const cache = await caches.open('mt-data');
  await cache.put('/snapshot.json', Response.json(snapshot));
  const previous = await cache.match('/notify-state.json');
  const state = previous ? await previous.json() : {};
  const wakes: Wake[] = [];
  const day = 86_400_000;
  for (const v of snapshot.vehicles) {
    if (v.mileageUpdatedAt) {
      wakes.push({
        from: Math.max(Date.parse(v.mileageUpdatedAt), state.mileage?.[v.id] ?? 0) + v.cadenceDays * day,
        days: v.cadenceDays,
      });
    }
    if (v.due || v.attention.length) {
      const first = v.due ? snapshot.savedAt : Math.min(...v.attention);
      const next = (state.maint?.[v.id] ?? 0) + v.maintenanceCadenceDays * day;
      wakes.push({ from: Math.max(first, next), days: v.maintenanceCadenceDays });
    }
  }
  return wakes;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Subscribe to Web Push and register the subscription with the backend so the
 * server can wake this device on a schedule (mainly for iOS / exact timing;
 * Android also gets on-device background sync). The push carries no data — the
 * service worker renders reminders from the on-device snapshot.
 */
async function subscribeToPush(reg: ServiceWorkerRegistration, wakes: Wake[]): Promise<void> {
  if (!PUSH_SERVER_URL || !VAPID_PUBLIC_KEY || !('pushManager' in reg)) return;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    if (!wakes.length) return;
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    });
  }
  const response = await fetch(`${PUSH_SERVER_URL}/${wakes.length ? 'subscribe' : 'unsubscribe'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sub.toJSON(), wakes }),
    signal: AbortSignal.timeout?.(15000),
  });
  if (!response.ok) throw new Error('Unable to register reminder schedule');
}

async function ensureBackgroundSync(reg: ServiceWorkerRegistration): Promise<void> {
  try {
    if (!('periodicSync' in reg)) return; // Android/Chrome only
    const status = await (navigator as any).permissions
      ?.query({ name: 'periodic-background-sync' })
      .catch(() => null);
    if (status && status.state !== 'granted') return;
    await (reg as any).periodicSync.register('maintenance-check', {
      minInterval: 12 * 60 * 60 * 1000, // 12h; the browser picks the real cadence
    });
  } catch {
    /* not supported / not an installed PWA — on-open reminders still work */
  }
}

async function showNotification(reg: ServiceWorkerRegistration | null, title: string, body: string) {
  try {
    if (reg) {
      await reg.showNotification(title, {
        body,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        tag: 'maintenance-summary',
        renotify: true,
      } as NotificationOptions);
    } else {
      new Notification(title, { body }); // desktop fallback
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Keep the background snapshot fresh and background sync registered. Pass
 * `confirm: true` right after the user enables reminders to fire a one-off
 * confirmation notification (we otherwise stay quiet while the app is open —
 * the in-app badges already show what's due).
 */
let webQueue = Promise.resolve();

export function syncWebReminders(data: AppData, options?: { confirm?: boolean }) {
  const work = webQueue.then(() => updateWebReminders(data, options));
  webQueue = work.catch(() => {});
  return work;
}

async function updateWebReminders(
  data: AppData,
  { confirm = false }: { confirm?: boolean } = {},
): Promise<void> {
  if (getPermission() !== 'granted') return;
  const reg = await getRegistration();
  const wakes = await writeSnapshot(data);
  if (reg) {
    await ensureBackgroundSync(reg); // Android offline background reminders
    await subscribeToPush(reg, wakes); // server push (all platforms)
  }

  if (confirm && !(await sendTestReminder(data))) throw new Error('Reminder display failed');
}

export interface WebTap {
  vehicleId: string;
  editMileage: boolean;
}

function parseNavUrl(url: string): WebTap | null {
  try {
    const u = new URL(url, 'https://placeholder.local');
    const vehicleId = u.searchParams.get('vehicle');
    if (!vehicleId) return null;
    return { vehicleId, editMileage: u.searchParams.get('editMileage') === '1' };
  } catch {
    return null;
  }
}

/** Deep link when the app is cold-started from a notification tap (?vehicle=…). */
export function getInitialWebNav(): WebTap | null {
  if (!isWeb || typeof window === 'undefined') return null;
  const tap = parseNavUrl(window.location.href);
  if (tap) window.history.replaceState(null, '', '/');
  return tap;
}

/** Deep link when a notification is tapped while the app is already open. */
export function addWebNotificationTapListener(handler: (tap: WebTap) => void): () => void {
  if (!canNotify()) return () => {};
  const onMessage = (event: MessageEvent) => {
    const d = event.data;
    if (d?.type === 'notification-click' && typeof d.url === 'string') {
      const tap = parseNavUrl(d.url);
      if (tap) handler(tap);
    }
  };
  navigator.serviceWorker.addEventListener('message', onMessage);
  return () => navigator.serviceWorker.removeEventListener('message', onMessage);
}

/** Fire a reminder right now so the user can confirm notifications work on their device. */
export async function sendTestReminder(data: AppData): Promise<boolean> {
  if (getPermission() !== 'granted') return false;
  try {
    const reg = await getRegistration();
    const due = data.vehicles.filter((v) => dueCount(v) > 0);
    const total = due.reduce((sum, v) => sum + dueCount(v), 0);
    if (total > 0) {
      return showNotification(
        reg,
        `🔧 ${total} maintenance item${total > 1 ? 's' : ''} due`,
        due.map((v) => `${vehicleName(v)}: ${dueCount(v)} due`).join(' · '),
      );
    }
    return showNotification(reg, '🔔 Test reminder', "This is how reminders will look. You're all caught up right now.");
  } catch {
    return false;
  }
}
