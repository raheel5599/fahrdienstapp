import test from 'node:test';
import assert from 'node:assert/strict';
import { euroCents, sumupSolo } from '../supabase/functions/_shared/sumupSolo.js';

const settings = { apiKey: 'secret', merchantCode: 'M123', affiliateKey: 'affiliate', appId: 'fahrdienst' };
const expected = { transactionId: 'checkout-reference', amountCents: 2140 };
const transaction = {
  id: 'provider-id', client_transaction_id: expected.transactionId,
  merchant_code: 'M123', currency: 'EUR', amount: 21.4, payment_type: 'POS',
  status: 'SUCCESSFUL', timestamp: '2026-12-01T11:00:00Z',
};

test('sends the exact taxi fare in cents and treats checkout as a reference only', async () => {
  const api = sumupSolo({ ...settings, async fetchImpl(url, options) {
    assert.equal(url, 'https://api.sumup.com/v0.1/merchants/M123/readers/rdr_ABC/checkout');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body).total_amount, { currency: 'EUR', minor_unit: 2, value: 2140 });
    return Response.json({ data: { client_transaction_id: expected.transactionId } }, { status: 201 });
  } });
  assert.deepEqual(await api.start({
    readerId: 'rdr_ABC', amountCents: euroCents('21,40'), returnUrl: 'https://example.test/notify',
  }), { transactionId: expected.transactionId });
});

test('charges are verifiable only against the matched merchant, amount, reference and currency', async () => {
  async function verify(payment) {
    return sumupSolo({ ...settings, fetchImpl: async url => {
      assert.equal(new URL(url).searchParams.get('client_transaction_id'), expected.transactionId);
      return Response.json(payment);
    } }).verify(expected);
  }
  assert.equal((await verify(transaction)).providerId, 'provider-id');
  for (const diff of [{ currency: 'USD' }, { amount: 21.41 }, { payment_type: 'ECOM' },
    { merchant_code: 'OTHER' }, { client_transaction_id: 'other' }]) {
    await assert.rejects(verify({ ...transaction, ...diff }));
  }
  for (const status of ['PENDING', 'FAILED', 'CANCELLED', 'REFUNDED']) {
    assert.deepEqual(await verify({ ...transaction, status }), { status });
  }
});
