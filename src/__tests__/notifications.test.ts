import * as api from 'expo-notifications';
import { addNotificationResponseListener, syncAllReminders } from '../notifications';
import { newVehicleRecord, DEFAULT_DATA } from '../core/storage';
import { attentionAt, completeTask, computeTasks, serviceDueAt } from '../features/maintenance/logic';
import { buildSnapshot } from '../webNotifications';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DAILY: 'daily', WEEKLY: 'weekly', TIME_INTERVAL: 'interval', DATE: 'date' },
  setNotificationHandler: jest.fn(), setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: false })),
  getAllScheduledNotificationsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(), cancelScheduledNotificationAsync: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(), clearLastNotificationResponse: jest.fn(),
}));

const start = Date.parse('2026-01-01T10:00:00.000Z');
const day = 86400000;
const rec = newVehicleRecord({ id: 'a', currentMileage: 1500, maintenanceCadence: 'monthly',
  vehicle: { year: 2020, make: 'Honda', model: 'Civic', trim: 'Sport', engine: '2L' },
  mileageUpdatedAt: new Date(start).toISOString() });
const pending = new Map<string, api.NotificationRequestInput>();
const sync = (car = rec) => syncAllReminders({ ...DEFAULT_DATA, vehicles: [car] });
beforeEach(() => {
  jest.useFakeTimers({ now: start });
  jest.clearAllMocks();
  pending.clear();
  jest.mocked(api.getAllScheduledNotificationsAsync).mockImplementation(async () =>
    Array.from(pending.values()) as api.NotificationRequest[]);
  jest.mocked(api.scheduleNotificationAsync).mockImplementation(async (req) => {
    pending.set(req.identifier!, req);
    return req.identifier!;
  });
  jest.mocked(api.cancelScheduledNotificationAsync).mockImplementation(async (id) => { pending.delete(id); });
});
afterEach(() => { jest.useRealTimers(); });

it('serializes overlapping edits and keeps the original 30-day repeat on day 20', async () => {
  const car = { ...rec, currentMileage: 5100 };
  await Promise.all([sync(car), sync(car)]);
  const key = 'mt:a:service:oil-change';
  expect(pending.get(key)?.trigger).toMatchObject({ seconds: 30 * 86400, repeats: true, channelId: 'maintenance-reminders' });
  expect(api.scheduleNotificationAsync).toHaveBeenCalledTimes(3); // oil, rotation and mileage
  jest.setSystemTime(start + 20 * day);
  await sync({ ...car, currentMileage: 5200 });
  expect(api.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
  expect(api.scheduleNotificationAsync).toHaveBeenCalledTimes(3);
  expect(pending.get('mt:a:mileage')?.trigger).toMatchObject({ date: new Date(start + 30 * day) });
  await sync(completeTask(car, 'oil-change', car.currentMileage));
  expect(api.cancelScheduledNotificationAsync).toHaveBeenCalledWith(key);
  expect(pending.get(key)?.trigger).toMatchObject({ type: 'date' });
});

it('arms native and web reminders before the car ages into due soon without an odometer edit', async () => {
  const car = completeTask({ ...rec, maintenanceCadence: 'weekly' as const }, 'oil-change', 1500);
  const oil = (now: number) => computeTasks(car, now).find((t) => t.item.id === 'oil-change')!;
  const task = oil(start);
  const first = attentionAt(task)!;
  const due = serviceDueAt(task.item, task.state)!;
  expect(oil(first - 1).status).toBe('ok');
  expect(oil(first).status).toBe('due-soon');
  expect(oil(due).status).toBe('overdue');
  await sync(car);
  expect(pending.get('mt:a:service:oil-change')?.trigger).toMatchObject({
    date: new Date(first), channelId: 'maintenance-reminders',
  });
  expect(pending.get('mt:a:service:oil-change:due')?.trigger).toMatchObject({ date: new Date(due) });
  expect(buildSnapshot({ ...DEFAULT_DATA, vehicles: [car] }, start).vehicles[0]).toMatchObject({
    due: 0, attention: [first],
  });
  await syncAllReminders(DEFAULT_DATA);
  expect(pending.size).toBe(0);
});

it('does not schedule when permission is denied', async () => {
  jest.mocked(api.getPermissionsAsync).mockResolvedValueOnce({ granted: false } as api.NotificationPermissionsStatus);
  await sync();
  expect(api.scheduleNotificationAsync).not.toHaveBeenCalled();
});

it('consumes the last native response when the app starts', () => {
  const handler = jest.fn();
  const data = { vehicleId: 'a', kind: 'mileage' };
  jest.mocked(api.getLastNotificationResponse).mockReturnValueOnce({
    actionIdentifier: 'default', notification: { date: start, request: {
      identifier: 'mt:a:mileage', trigger: null, content: { title: 'Mileage', body: null, subtitle: null, sound: null, categoryIdentifier: null, image: null, threadIdentifier: null, data },
    } },
  } as api.NotificationResponse);
  const remove = addNotificationResponseListener(handler);
  expect(handler).toHaveBeenCalledWith(data);
  expect(api.clearLastNotificationResponse).toHaveBeenCalled();
  remove();
});
