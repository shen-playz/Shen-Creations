import test from 'node:test';
import assert from 'node:assert/strict';
import {applyTextUpdate, parseSavedState, resetTextState, sanitizeSingleLine} from './textEditor';

test('parseSavedState handles empty or malformed JSON gracefully', () => {
  assert.deepEqual(parseSavedState(null), {fields: {}, cards: {}});
  assert.deepEqual(parseSavedState('not-json'), {fields: {}, cards: {}});
  assert.deepEqual(parseSavedState('{"fields":{"l1":"HELLO"},"cards":{"0":"Car"}}'), {
    fields: {l1: 'HELLO'},
    cards: {'0': 'Car'},
  });
});

test('applyTextUpdate normalizes single-line fields and preserves multi-line fields', () => {
  const initial = resetTextState();
  const s1 = applyTextUpdate(initial, 'l1', 'NEW\nTITLE', false);
  assert.equal(s1.fields.l1, 'NEW TITLE');

  const s2 = applyTextUpdate(s1, 'cap', 'Line one\r\nLine two', true);
  assert.equal(s2.fields.cap, 'Line one\nLine two');
  assert.equal(sanitizeSingleLine('A\nB', false), 'A B');
});
