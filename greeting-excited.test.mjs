import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { greet } from './greeting.mjs';

test('excited: greets a given name', () => {
  assert.equal(greet('Sam'), 'HELLO SAM!');
});

test('excited: hello.txt matches the default greeting', () => {
  const text = readFileSync(new URL('./hello.txt', import.meta.url), 'utf8').trim();
  assert.equal(text, greet());
});
