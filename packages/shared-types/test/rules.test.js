// v2 P2.5a — A30 / A31 / A53 rules (pure). Times are IST wall clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../dist');
const at = (hhmm, day = 3) => ({ day, minute: r.toMinute(hhmm) });

test('RULES-01 A31 window 20:00–22:00: edges 19:59 out, 20:00 in, 21:59 in, 22:00 out', () => {
  const w = { start: '20:00', end: '22:00' };
  assert.equal(r.inWindow(at('19:59'), w), false);
  assert.equal(r.inWindow(at('20:00'), w), true);
  assert.equal(r.inWindow(at('21:59'), w), true);
  assert.equal(r.inWindow(at('22:00'), w), false);
});

test('RULES-02 A31 across midnight 22:00–02:00; days_mask belongs to the day the window starts', () => {
  const w = { start: '22:00', end: '02:00', daysMask: 1 << 5 }; // Friday only
  assert.equal(r.inWindow(at('23:30', 5), w), true, 'Fri 23:30');
  assert.equal(r.inWindow(at('01:30', 6), w), true, 'Sat 01:30 = Friday night');
  assert.equal(r.inWindow(at('01:30', 5), w), false, 'Fri 01:30 = Thursday night (not listed)');
  assert.equal(r.inWindow(at('02:00', 6), w), false);
  assert.equal(r.inWindow(at('21:59', 5), w), false);
});

test('RULES-03 A30 priority ilaka > gaon > zone > settings; NULL = above, 0 = nothing', () => {
  const settings = { etaMinutes: 45, minOrder: 99, deliveryFee: 20, codEnabled: true };
  const zone = { deliveryFee: 30 };
  const village = { minOrder: 0, deliveryFee: null };
  const locality = { etaMinutes: 90 };
  const x = r.resolveAreaRules([locality, village, zone, settings]);
  assert.deepEqual(x, { etaMinutes: 90, minOrder: 0, deliveryFee: 30, codEnabled: true });
  assert.equal(r.resolveAreaRules([{ codEnabled: false }, settings]).codEnabled, false);
  assert.equal(r.resolveAreaRules([{ etaMinutes: 5000 }]).etaMinutes, 1440, '24 h cap');
});

test('RULES-04 legacy village/zone columns: 0 means "use the default", >0 is a real value', () => {
  assert.equal(r.legacyPositive('0.00'), null);
  assert.equal(r.legacyPositive(0), null);
  assert.equal(r.legacyPositive('25.00'), 25);
  assert.equal(r.legacyPositive(null), null);
});

test('RULES-05 A53 item rules product → category → global; hours taken as a pair', () => {
  const x = r.resolveItemRules([{ codEnabled: null, openTime: '09:00', closeTime: null }, { codEnabled: false, etaMinutes: 480, openTime: '08:00', closeTime: '20:00' }]);
  assert.equal(x.codEnabled, false);
  assert.equal(x.etaMinutes, 480);
  assert.deepEqual(x.hours, { start: '08:00', end: '20:00', daysMask: null });
  assert.deepEqual(r.resolveItemRules([{}, {}]), { codEnabled: true, etaMinutes: null, hours: null });
});

test('RULES-06 openState: closed before opening → opensAt; open inside', () => {
  const h = { start: '08:00', end: '20:00' };
  assert.deepEqual(r.openState(at('07:00'), h), { open: false, opensAt: '08:00' });
  assert.deepEqual(r.openState(at('12:00'), h), { open: true, opensAt: null });
  assert.deepEqual(r.openState(at('20:30'), h), { open: false, opensAt: '08:00' });
  assert.deepEqual(r.openState(at('03:00'), null), { open: true, opensAt: null });
});

test('RULES-07 A31 evaluateCod: every reason, in order, one reason only', () => {
  const ok = { globalCod: true, items: [{ name: 'आलू', codEnabled: true, vertical: 'GROCERY' }], areaCod: true, windows: [], now: at('12:00'), trustOk: true, riskOk: true };
  assert.deepEqual(r.evaluateCod(ok), { allowed: true });
  assert.equal(r.evaluateCod({ ...ok, globalCod: false }).code, 'COD_OFF');
  assert.equal(r.evaluateCod({ ...ok, items: [{ name: 'ईंट', codEnabled: false }] }).code, 'ITEM_NO_COD');
  assert.equal(r.evaluateCod({ ...ok, items: [{ name: 'ईंट', codEnabled: true, vertical: 'BUILDING_MATERIAL' }] }).code, 'PREPAID_VERTICAL');
  assert.equal(r.evaluateCod({ ...ok, areaCod: false }).code, 'AREA_NO_COD');
  const w = r.evaluateCod({ ...ok, windows: [{ start: '11:00', end: '13:00' }] });
  assert.equal(w.code, 'COD_WINDOW');
  assert.equal(w.until, '13:00');
  assert.match(w.reasonHi, /13:00 बजे/);
  assert.equal(r.evaluateCod({ ...ok, trustOk: false }).code, 'TRUST');
  assert.equal(r.evaluateCod({ ...ok, riskOk: false }).code, 'RISK');
  // first failing wins: item before area before window
  assert.equal(r.evaluateCod({ ...ok, items: [{ name: 'x', codEnabled: false }], areaCod: false }).code, 'ITEM_NO_COD');
});

test('RULES-08 istNow: UTC 18:31 = IST 00:01 next day', () => {
  const n = r.istNow(new Date(Date.UTC(2026, 11, 11, 18, 31))); // Fri 11 Dec 2026 UTC
  assert.equal(n.minute, 1);
  assert.equal(n.day, 6); // Saturday in IST
});

test('RULES-09 displayEta = the longer of area time and item times', () => {
  assert.equal(r.displayEta(45, [null, 480, 30]), 480);
  assert.equal(r.displayEta(45, []), 45);
});
