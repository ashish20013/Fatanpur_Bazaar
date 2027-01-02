const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BOARD_KINDS, BOARD_PARTS, BOARD_TOPICS, boardBody, boardDraft, boardFields, boardGoesOn, boardHref, boardIdOf, boardMissing, boardWords, jobStage, landPrice, officialLink, plainCode } = require('../dist');

const days = { khad: 30, result: 30, land: 0 };
const post = (o) => ({ kind: 'JOB', part: 'GOVT', lastDate: '2027-01-10', examDate: null, resultDate: null, ...o });

test('a job goes 30 days after its result, and not before', () => {
  assert.equal(boardGoesOn(post({ examDate: '2027-02-20', resultDate: '2027-04-01' }), '2026-12-30', days), '2027-05-01');
  assert.equal(boardGoesOn(post({ examDate: '2027-02-20' }), '2026-12-30', days), '2028-02-20');
  assert.equal(boardGoesOn(post({ part: 'PRIVATE' }), '2026-12-30', days), '2027-02-09');
});
test('fertiliser news goes after 30 days, a scheme the day after its last date, land only if the owner sets days', () => {
  assert.equal(boardGoesOn(post({ kind: 'KHAD' }), '2026-12-30', days), '2027-01-29');
  assert.equal(boardGoesOn(post({ kind: 'SCHEME' }), '2026-12-30', days), '2027-01-11');
  assert.equal(boardGoesOn(post({ kind: 'SCHEME', lastDate: null }), '2026-12-30', days), null);
  assert.equal(boardGoesOn(post({ kind: 'LAND' }), '2026-12-30', days), null);
  assert.equal(boardGoesOn(post({ kind: 'LAWYER' }), '2026-12-30', days), null);
});
test('the stage of a job follows its dates', () => {
  assert.equal(jobStage({ lastDate: '2027-01-10', resultDate: null }, '2027-01-10'), 'OPEN');
  assert.equal(jobStage({ lastDate: '2027-01-10', resultDate: '2027-04-01' }, '2027-01-11'), 'EXAM');
  assert.equal(jobStage({ lastDate: '2027-01-10', resultDate: '2027-04-01' }, '2027-04-01'), 'RESULT');
});
test('only official websites are linked; look-alikes are not', () => {
  const list = 'gov.in,nic.in,ibps.in';
  for (const ok of ['https://pmkisan.gov.in/', 'https://ssc.gov.in/apply?x=1', 'https://ibps.in/']) assert.ok(officialLink(ok, list), ok);
  for (const no of ['http://pmkisan.gov.in/', 'https://pmkisan-gov.in/', 'https://gov.in.example.com/', 'https://pmkisan.gov.in@evil.example/', 'https://x.gov.in:8443/', 'https://notibps.in/', 'javascript:alert(1)', 'pmkisan.gov.in']) assert.ok(!officialLink(no, list), no);
});
test('address of a post', () => {
  assert.equal(boardHref({ kind: 'JOB', id: 41, slug: 'police-bharti-2026' }), '/naukri/police-bharti-2026-41');
  assert.equal(boardIdOf('police-bharti-2026-41'), 41);
  assert.equal(boardIdOf('police'), null);
});
test('every tab and chip has words in both languages', () => {
  for (const l of ['hi', 'en']) for (const k of BOARD_KINDS) {
    for (const p of BOARD_PARTS[k]) assert.ok(boardWords[l].part[p], p);
    for (const p of BOARD_TOPICS[k]) assert.ok(boardWords[l].topic[p], p);
    assert.ok(boardWords[l].name[k] && boardWords[l].empty[k]);
  }
  assert.equal(plainCode('PENDING'), 'Pending');
});

test('board form: every question of a category is sent, empty ones as null, and an official link is needed only for government posts', () => {
  const w = boardWords.hi;
  const d = { ...boardDraft('JOB'), title: 'क्लर्क', org: 'बैंक', body: 'दस पद, बीस हज़ार', topic: 'P12' };
  assert.equal(boardMissing(boardFields('JOB', w, d), d).key, 'lastDate');
  d.lastDate = '2027-01-10';
  assert.equal(boardMissing(boardFields('JOB', w, d), d).key, 'linkUrl');
  d.part = 'PRIVATE';
  const fields = boardFields('JOB', w, d);
  assert.equal(boardMissing(fields, d), null);
  const sent = boardBody(fields, d);
  assert.deepEqual([sent.linkUrl, sent.examDate, sent.part, sent.lastDate], [null, null, 'PRIVATE', '2027-01-10']);
  const land = { ...boardDraft('LAND'), title: 'दो बीघा', area: '2.5', villageId: '7', villageText: 'x' };
  assert.deepEqual(boardBody(boardFields('LAND', w, land), land), { part: 'KHET', title: 'दो बीघा', villageId: 7, villageText: null, area: 2.5, unit: 'BIGHA', price: null, body: null });
});

test('land prices as people say them', () => {
  assert.deepEqual([1850000, 12500000, 95000, 999].map((n) => landPrice(n, 'hi')), ['₹18.5 लाख', '₹1.25 करोड़', '₹95,000', '₹999']);
});
