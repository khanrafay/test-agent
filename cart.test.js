import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cartTotal } from './cart.js';

test('adds up prices and quantities', () => {
  assert.equal(cartTotal([{ price: 2.5, quantity: 2 }, { price: 1, quantity: 3 }]), 8);
});

test('applies a discount', () => {
  assert.equal(cartTotal([{ price: 50, quantity: 2 }], 10), 90);
});
