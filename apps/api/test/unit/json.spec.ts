import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dbJson, JSON_BODY } from '../../src/common/utils/json';

test('dbJson: half an emoji is replaced, whole ones and typed backslashes stay', () => {
  assert.deepEqual(JSON.parse(dbJson({ note: 'धन्यवाद 🙏'.slice(0, -1), 'k\udc00': '\ud800\ud800' })), { note: 'धन्यवाद \ufffd', 'k\ufffd': '\ufffd\ufffd' });
  assert.deepEqual(JSON.parse(dbJson(['🙏', 'C:\\ud800', '\\\\ud83d'])), ['🙏', 'C:\\ud800', '\\\\ud83d']);
});

test('JSON_BODY: broken text is mended while the body is read', () => {
  assert.deepEqual(JSON.parse('{"a":"x\\ud83d","b":"🙏","n":1}', JSON_BODY.reviver), { a: 'x\ufffd', b: '🙏', n: 1 });
});
