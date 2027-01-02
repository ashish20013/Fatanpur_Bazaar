// v2 P9e (C160): the link-out is shown only with the switch on and a plain https link.
const test = require('node:test');
const assert = require('node:assert/strict');
const { otherBazaarLink } = require('../dist');

const on = { feature_other_bazaar_enabled: '1' };

test('switch off → no link, even with a good URL', () => {
  assert.equal(otherBazaarLink({ feature_other_bazaar_enabled: '0', other_bazaar_url: 'https://example.com' }), null);
  assert.equal(otherBazaarLink({ other_bazaar_url: 'https://example.com' }), null);
});

test('only plain https links pass', () => {
  for (const bad of ['', 'http://example.com', 'javascript:alert(1)', 'https://', 'https://localhost', '//example.com', 'https://user@example.com', 'https://exa mple.com', ' data:text/html,x']) {
    assert.equal(otherBazaarLink({ ...on, other_bazaar_url: bad }), null, bad);
  }
  assert.deepEqual(otherBazaarLink({ ...on, other_bazaar_url: ' https://shop.example.in/raniganj?x=1 ' }), {
    url: 'https://shop.example.in/raniganj?x=1',
    nameHi: 'दूसरे बाज़ार से खरीदें',
    nameEn: 'Shop at another bazaar',
  });
});

test('button text from settings, capped at 40', () => {
  const l = otherBazaarLink({ ...on, other_bazaar_url: 'https://a.in', other_bazaar_name_hi: 'प्रतापगढ़ बाज़ार', other_bazaar_name_en: 'x'.repeat(60) });
  assert.equal(l.nameHi, 'प्रतापगढ़ बाज़ार');
  assert.equal(l.nameEn.length, 40);
});
