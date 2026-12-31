const test = require('node:test');
const assert = require('node:assert/strict');
const { sayWhen, sayTime, laterDays, laterTimes, istIso, dayWord } = require('../dist');
test('dates and times in plain words', () => {
  assert.equal(sayWhen('2026-12-28', '17:15', 'hi'), '28 दिसंबर · शाम 5:15');
  assert.equal(sayWhen('2027-01-02', '09:00', 'en'), '2 Jan · 9:00 am');
  assert.deepEqual(['00:05', '12:00', '15:30', '21:45'].map((x) => sayTime(x, 'hi')), ['रात 12:05', 'दोपहर 12:00', 'दोपहर 3:30', 'रात 9:45']);
});
test('a ride for later: today only while a time is left, half an hour ahead at the least', () => {
  const at = (hhmm) => Date.parse(`2026-12-31T${hhmm}:00+05:30`);
  assert.equal(laterTimes('2026-12-31', at('10:00'))[0], '11:00');
  assert.equal(laterTimes('2026-12-31', at('09:55'))[0], '10:30');
  assert.deepEqual(laterDays(3, at('10:00')), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(laterDays(2, at('23:10')), ['2027-01-01']);
  assert.deepEqual(laterDays(0), []);
  assert.equal(istIso('2027-01-01', '06:30'), '2027-01-01T01:00:00.000Z');
  assert.deepEqual([dayWord('2026-12-31', 'hi', at('10:00')), dayWord('2027-01-01', 'hi', at('10:00')), dayWord('2027-01-02', 'en', at('10:00'))], ['आज', 'कल', '2 Jan']);
});
