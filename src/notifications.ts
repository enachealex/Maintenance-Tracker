import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AppData } from './core/types';
import { attentionAt, computeTasks, serviceDueAt, vehicleName } from './features/maintenance/logic';
import { cadenceDays, cadenceLabel, maintenanceCadenceDays } from './features/maintenance/cadence';

const supported = Platform.OS !== 'web';

export type NotificationKind = 'maintenance' | 'mileage';

export interface NotificationTap {
  vehicleId: string;
  kind: NotificationKind;
}

if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!supported) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('maintenance-reminders', {
      name: 'Maintenance & mileage reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const settings = await Notifications.getPermissionsAsync();
  if (settings.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

const androidChannel =
  Platform.OS === 'android' ? { channelId: 'maintenance-reminders' } : {};

const DAY = 86_400_000;

function repeat(days: number, hour: number): Notifications.NotificationTriggerInput {
  const types = Notifications.SchedulableTriggerInputTypes;
  if (days === 1) return { type: types.DAILY, hour, minute: 0, ...androidChannel };
  if (days === 7) {
    return { type: types.WEEKLY, weekday: new Date().getDay() + 1, hour, minute: 0, ...androidChannel };
  }
  return { type: types.TIME_INTERVAL, seconds: days * 86400, repeats: true, ...androidChannel };
}

function plan(data: AppData, now: number) {
  const requests = new Map<string, Notifications.NotificationRequestInput>();
  for (const rec of data.vehicles) {
    const label = vehicleName(rec);
    const days = maintenanceCadenceDays(rec);
    const add = (key: string, kind: NotificationKind, title: string, body: string,
      revision: unknown[], at?: number) => {
      const identifier = `mt:${encodeURIComponent(rec.id)}:${key}`;
      const scheduleKey = JSON.stringify([title, body, ...revision, at]);
      requests.set(identifier, {
        identifier,
        content: { title, body, data: { vehicleId: rec.id, kind, scheduleKey } },
        trigger: at === undefined ? repeat(days, data.reminderHour)
          : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), ...androidChannel },
      });
    };

    for (const task of computeTasks(rec, now)) {
      const key = 'service:' + encodeURIComponent(task.item.id);
      const title = `🔧 ${task.item.name}`;
      const body = `Check the maintenance schedule for your ${label}. Mark this service complete when it's done.`;
      const revision = [days, data.reminderHour, task.state.lastDoneDate, task.nextDueMileage];
      if (task.status !== 'ok') {
        // Preserve the OS's existing repeat anchor through unrelated edits.
        add(key, 'maintenance', title, body, revision);
      } else {
        const start = attentionAt(task);
        if (start === null) continue;
        add(key, 'maintenance', title, body, revision, start);
        // Follow up on the selected cadence even if the app stays closed.
        const step = days * DAY;
        add(key + ':next', 'maintenance', title, body, revision, start + step);
        const due = serviceDueAt(task.item, task.state)!;
        if (start + step < due) {
          add(key + ':due', 'maintenance', title, body, revision, start + Math.ceil((due - start) / step) * step);
        }
      }
    }

    const updated = Date.parse(rec.mileageUpdatedAt ?? rec.createdAt);
    const interval = cadenceDays(rec) * DAY;
    const staleAt = updated + interval;
    const next = staleAt > now ? staleAt : staleAt + (Math.floor((now - staleAt) / interval) + 1) * interval;
    add('mileage', 'mileage', '🧭 Update your mileage',
      `Time to refresh the odometer on your ${label} (${cadenceLabel(rec)}). Tap to update it.`,
      [updated, interval], next);
  }
  return requests;
}

async function reconcile(data: AppData) {
  if (!(await requestNotificationPermission())) return;
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  const wanted = plan(data, Date.now());
  for (const old of pending) {
    const next = wanted.get(old.identifier);
    const info = old.content.data;
    if (next && info?.scheduleKey === next.content.data?.scheduleKey) {
      wanted.delete(old.identifier);
    } else if (old.identifier.startsWith('mt:') ||
        (info?.vehicleId && (info.kind === 'maintenance' || info.kind === 'mileage'))) {
      // Also retire the previous version's randomly identified reminders.
      await Notifications.cancelScheduledNotificationAsync(old.identifier);
    }
  }
  for (const request of wanted.values()) await Notifications.scheduleNotificationAsync(request);
}

let syncQueue = Promise.resolve();

export function syncAllReminders(data: AppData): Promise<void> {
  if (!supported) return Promise.resolve();
  const work = syncQueue.then(() => reconcile(data));
  syncQueue = work.catch(() => {});
  return work;
}

export function addNotificationResponseListener(handler: (tap: NotificationTap) => void): () => void {
  if (!supported) return () => {};
  const handle = (response: Notifications.NotificationResponse) => {
    const data = response.notification.request.content.data;
    if (typeof data?.vehicleId === 'string' && (data.kind === 'mileage' || data.kind === 'maintenance')) {
      handler({ vehicleId: data.vehicleId, kind: data.kind });
      Notifications.clearLastNotificationResponse();
    }
  };
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  const initial = Notifications.getLastNotificationResponse();
  if (initial) handle(initial);
  return () => sub.remove();
}
