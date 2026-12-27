import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDue, type CronTask } from '../../src/modules/jobs/cron.service';

/** C221 — the API runs a fast task itself; the 5-minute tick steps in only when the API has been silent. */
test('CRON-01 a fast task is the tick’s work only after two quiet minutes', () => {
  const t: CronTask = { name: 'x', schedule: { fast: true }, run: async () => undefined };
  const now = new Date('2026-12-27T12:00:00Z');
  const ago = (s: number): Date => new Date(now.getTime() - s * 1000);
  assert.deepEqual([null, ago(30), ago(119), ago(120), ago(600)].map((l) => isDue(t, l, now)), [true, false, false, true, true]);
});
