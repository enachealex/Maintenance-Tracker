import { buildSnapshot, registerServiceWorker, sendTestReminder, syncWebReminders } from '../webNotifications';
import { DEFAULT_DATA, newVehicleRecord } from '../core/storage';
import { completeTask } from '../features/maintenance/logic';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../pushConfig', () => ({ PUSH_SERVER_URL: 'https://example.test', VAPID_PUBLIC_KEY: 'test' }));

const start = Date.parse('2026-01-01T10:00:00Z');
const day = 86400000;
const vehicle = { year: 2016, make: 'Ford', model: 'Focus', trim: 'SE', engine: '2L' };
const data = { ...DEFAULT_DATA, vehicles: [newVehicleRecord({
  id: 'car', vehicle, currentMileage: 1500, mileageCadence: 'custom', mileageCustomDays: 365,
  mileageUpdatedAt: new Date(start).toISOString(),
})] };

const cache = new Map<string, Response>();
const cacheKey = (req: string | Request) => typeof req === 'string' ? req : req.url;
const storage = {
  open: async () => ({
    put: async (key: string, value: Response) => { cache.set(cacheKey(key), value); },
    match: async (key: string) => cache.get(cacheKey(key))?.clone(),
  }),
};

function loadWorker(now: () => number, network = jest.fn()) {
  const showNotification = jest.fn(async (_title: string, _options: NotificationOptions) => {});
  const events: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: 'https://garage.test' },
    registration: { showNotification },
    addEventListener(name: string, run: (event: unknown) => void) { events[name] = run; },
  };
  const source = require('node:fs').readFileSync('public/sw.js', 'utf8');
  require('node:vm').runInNewContext(source, {
    self, caches: storage, Response, URL, fetch: network, Date: { now, parse: Date.parse },
  });
  function dispatch(name: string, options = {}): Promise<Response> {
    let work!: Promise<Response>;
    const wait = (pending: Promise<Response>) => { work = pending; };
    events[name]({ waitUntil: wait, respondWith: wait, ...options });
    return work;
  }
  return { dispatch, showNotification };
}

beforeEach(() => { cache.clear(); });

it('ages a saved snapshot offline and respects cadence on repeated events', async () => {
  jest.useFakeTimers({ now: start });
  const car = completeTask(data.vehicles[0], 'oil-change', 1500);
  jest.useRealTimers();
  const snapshot = buildSnapshot({ ...data, vehicles: [car] }, start);
  cache.set('/snapshot.json', new Response(JSON.stringify(snapshot)));
  let clock = start;
  const { dispatch, showNotification } = loadWorker(() => clock);
  const check = () => dispatch('periodicsync', { tag: 'maintenance-check' });
  await check();
  expect(showNotification).not.toHaveBeenCalled();
  clock += day * 200;
  await dispatch('push');
  expect(showNotification.mock.calls[0][0]).toContain('1 maintenance item');
  expect(showNotification.mock.calls[0][1].data.url).toContain('vehicle=car');
  await check();
  expect(showNotification).toHaveBeenCalledTimes(1);
  clock += day * 7;
  await check();
  expect(showNotification).toHaveBeenCalledTimes(2);
});

it('serves a previously controlled navigation and bundle when offline', async () => {
  const network = jest.fn().mockResolvedValueOnce(new Response('shell')).mockResolvedValueOnce(new Response('bundle'))
    .mockRejectedValue(new Error('offline'));
  const { dispatch } = loadWorker(Date.now, network);
  const load = (path: string, mode: string) => dispatch('fetch', {
    request: { url: 'https://garage.test' + path, method: 'GET', mode },
  }).then((res) => res.text());
  const bundle = () => load('/_expo/static/js/web/index.js', 'cors');
  expect(await load('/', 'navigate')).toBe('shell');
  expect(await bundle()).toBe('bundle');
  expect(await load('/?vehicle=car', 'navigate')).toBe('shell');
  expect(await bundle()).toBe('bundle');
});

it('registers offline support without Notification and reports rejected display and subscription requests', async () => {
  const sub = { toJSON: () => ({ endpoint: 'device' }) };
  const reg = {
    active: {}, showNotification: jest.fn().mockRejectedValue(new Error('denied')),
    pushManager: { getSubscription: async () => sub },
  };
  const register = jest.fn().mockResolvedValue(reg);
  const send = jest.fn().mockResolvedValue({ ok: false });
  const overrides = { navigator: { serviceWorker: { register } }, window: {}, caches: storage, fetch: send };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const replace = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, configurable: true });
  try {
    for (const [key, value] of Object.entries(overrides)) replace(key, value);
    await registerServiceWorker();
    expect(register).toHaveBeenCalledWith('/sw.js');
    const notification = { permission: 'granted' };
    replace('window', { Notification: notification });
    replace('Notification', notification);
    expect(await sendTestReminder(data)).toBe(false);
    await expect(syncWebReminders(data)).rejects.toThrow('register reminder schedule');
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
      endpoint: 'device', wakes: [{ from: start + day * 365, days: 365 }],
    });
  } finally {
    for (const key of [...Object.keys(overrides), 'Notification']) {
      const old = previous[key as keyof typeof previous];
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
