const test = require('node:test');
const assert = require('node:assert/strict');
const { monthEnd } = require('../dist');

test('monthEnd: a strip marked 08/2027 is good till the last day of that month', () => {
  assert.deepEqual(['2027-08', '2028-02', '2027-02', '2026-12'].map(monthEnd), ['2027-08-31', '2028-02-29', '2027-02-28', '2026-12-31']);
});

test('careLawPapers: ultrasound and X-ray ask for the law’s own paper', () => {
  const { careLawPapers } = require('../dist');
  assert.deepEqual([careLawPapers(['LAB', 'ECG']), careLawPapers(['ULTRASOUND', 'LAB']), careLawPapers(['XRAY', 'CT', 'ULTRASOUND'])], [[], ['PCPNDT'], ['PCPNDT', 'AERB']]);
});
