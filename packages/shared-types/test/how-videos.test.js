const test = require('node:test');
const assert = require('node:assert/strict');
const { youtubeId, YOUTUBE_LINK_PATTERN, SETTINGS_REGISTRY } = require('../dist');

const ID = 'aB3_-dEfGh1';
const good = [
  `https://www.youtube.com/watch?v=${ID}`,
  `https://youtube.com/watch?app=desktop&v=${ID}&t=12s`,
  `https://m.youtube.com/watch?v=${ID}`,
  `https://youtu.be/${ID}?si=Qw12-xyz`,
  `https://www.youtube.com/shorts/${ID}?feature=share`,
  `https://www.youtube.com/live/${ID}`,
];
const bad = [
  'https://www.youtube.com/@fatanpurbazaar',
  'https://www.youtube.com/playlist?list=PL123',
  `http://www.youtube.com/watch?v=${ID}`,
  `https://youtube.com.example.in/watch?v=${ID}`,
  `https://example.in/?u=https://youtu.be/${ID}`,
  `https://youtu.be/${ID}x`,
  'javascript:alert(1)',
  `<iframe src="https://www.youtube.com/embed/${ID}">`,
];

test('every way YouTube shares one video is understood', () => {
  for (const link of good) assert.equal(youtubeId(link), ID, link);
});
test('channels, playlists, other sites and code are refused', () => {
  for (const link of bad) assert.equal(youtubeId(link), null, link);
});
test('the settings field says the same as the page', () => {
  const field = new RegExp(YOUTUBE_LINK_PATTERN);
  assert.equal(SETTINGS_REGISTRY.how_video_1_url.pattern, YOUTUBE_LINK_PATTERN);
  assert.ok(field.test(''));
  for (const link of good) assert.ok(field.test(link), link);
  for (const link of bad) assert.ok(!field.test(link), link);
});
