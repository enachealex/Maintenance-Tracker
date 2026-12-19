import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldWake, sendToAll } from '../src/index.ts';

const tick = Date.parse('2026-01-05T15:00:00Z'); // Monday
const day = 86_400_000;

test('legacy subscriptions run Mondays, empty schedules remain quiet', () => {
  assert.equal(shouldWake(undefined, tick), true);
  assert.equal(shouldWake(undefined, tick + day), false);
  assert.equal(shouldWake([], tick), false);
  assert.equal(shouldWake([null, { days: 0, from: tick }], tick), false);
});

test('rounds up to a daily cron tick and honors daily and custom schedules', () => {
  const twiceWeekly = [{ from: tick + 100, days: 3 }];
  assert.equal(shouldWake(twiceWeekly, tick), false);
  assert.equal(shouldWake(twiceWeekly, tick + day), true);
  assert.equal(shouldWake(twiceWeekly, tick + 2 * day), false);
  assert.equal(shouldWake(twiceWeekly, tick + 4 * day), true);
  assert.equal(shouldWake([...twiceWeekly, { from: tick, days: 1 }], tick + 2 * day), true);
});

test('counts provider acceptances and removes only expired subscriptions across pages', async () => {
  const removed = [];
  const env = { SUBSCRIPTIONS: {
    list: async ({ cursor }) => cursor
      ? { keys: [{ name: '503' }, { name: '404' }], list_complete: true }
      : { keys: [{ name: '201' }, { name: '410' }], cursor: 'more', list_complete: false },
    get: async (name) => JSON.stringify({ endpoint: name, wakes: [] }),
    delete: async (name) => removed.push(name),
  } };
  const build = async () => ({});
  const send = async (name) => new Response(null, { status: Number(name) });
  assert.equal(await sendToAll(env, 'reminder', build, send), 0);
  assert.deepEqual(removed, []);
  assert.equal(await sendToAll(env, 'test', build, send), 1);
  assert.deepEqual(removed, ['410', '404']);
});
