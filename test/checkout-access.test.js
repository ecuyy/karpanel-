'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { decision } = require('../checkout-access');

const pending = { total: 1500, currency: 'TRY', basketId: 'basket', conversationId: 'attempt' };
const result = { status: 'success', paymentStatus: 'SUCCESS', paymentId: 'payment', fraudStatus: 1,
  conversationId: 'attempt', basketId: 'basket', price: '1500.00', paidPrice: 1500, currency: 'TRY' };

test('approve a confirmed checkout, including an installment with a surcharge', () => {
  assert.equal(decision(pending, result), 'approved');
  assert.equal(decision(pending, { ...result, paidPrice: '1550.00', fraudStatus: '1' }), 'approved');
});

test('do not activate for a rejected payment or a pending or absent risk decision', () => {
  for (const fraudStatus of [0, '0', undefined, null, true, '01', 2]) {
    assert.equal(decision(pending, { ...result, fraudStatus }), 'review');
  }
  for (const fraudStatus of [-1, '-1']) {
    assert.equal(decision(pending, { ...result, fraudStatus }), 'failed');
  }
  assert.equal(decision(pending, { ...result, paymentStatus: 'FAILURE' }), 'failed');
});

test('a lookup error, incomplete checkout or mismatched receipt cannot enable access', () => {
  for (const change of [
    { status: 'failure' }, { paymentStatus: 'INIT_THREEDS' }, { paymentStatus: undefined },
    { paymentId: ' ' }, { conversationId: 'different' }, { basketId: 'other' },
    { currency: 'EUR' }, { price: '1499.99' }, { paidPrice: '1499.99' }, { paidPrice: Infinity },
    { paidPrice: 'NaN' }, { paidPrice: [1500] }, { price: null }
  ]) assert.equal(decision(pending, { ...result, ...change }), 'unknown');
  assert.equal(decision(pending, null), 'unknown');
});

test('delayed review must confirm the original payment', () => {
  const review = { ...pending, paymentId: result.paymentId };
  assert.equal(decision(review, { ...result, paymentId: 'unrelated' }), 'unknown');
  assert.equal(decision(review, result), 'approved');
});
