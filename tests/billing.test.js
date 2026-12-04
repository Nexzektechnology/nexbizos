import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import { createBilling, nextMonth } from '../billing.mjs';

function fixture(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE businesses(id TEXT PRIMARY KEY); INSERT INTO businesses VALUES('one'),('two')");
  t.after(() => db.close());
  let now = Date.parse('2026-12-04T10:00:00Z');
  const secret = 'sk_test_fixture';
  const plan = 'PLN_fixture';
  const payments = new Map();
  const calls = [];
  const definition = { plan_code: plan, amount: 1000000, currency: 'NGN', interval: 'monthly' };
  const user = { tenant: 'one', role: 'owner', email: 'one@example.test' };
  const other = { tenant: 'two', role: 'owner', email: 'two@example.test' };
  const request = async (url, init) => {
    assert.equal(init.headers.Authorization, `Bearer ${secret}`);
    const path = new URL(url).pathname;
    const body = init.body && JSON.parse(init.body);
    calls.push({ path, body });
    let data;
    if (path.startsWith('/plan/')) data = definition;
    else if (path === '/transaction/initialize') data = { reference: body.reference, authorization_url: 'https://checkout.paystack.com/fixture' };
    else if (path.startsWith('/transaction/verify/')) data = payments.get(path.split('/').pop());
    else if (path.endsWith('/manage/link')) data = { link: 'https://paystack.com/manage/fixture' };
    else if (path === '/subscription/SUB_fixture') data = { subscription_code: 'SUB_fixture', plan: { plan_code: plan }, customer: { customer_code: 'CUS_fixture' }, status: 'active', email_token: 'token' };
    else if (path === '/subscription/disable') data = {};
    else throw new Error(`Unexpected provider call ${path}`);
    return { ok: Boolean(data), json: async () => ({ status: Boolean(data), data }) };
  };
  const create = () => createBilling({ db, origin: 'https://example.test', secret, plan, clock: () => now, request, ...options });
  const billing = create();
  function payment(ref, extra = {}) { const value = { reference: ref, status: 'success', amount: 1000000, currency: 'NGN', domain: 'test', plan_object: { plan_code: plan }, customer: { customer_code: 'CUS_fixture', email: user.email }, paid_at: new Date(now).toISOString(), ...extra }; payments.set(ref, value); return value; }
  function webhook(event) { const raw = Buffer.from(JSON.stringify(event)); return billing.webhook(raw, createHmac('sha512', secret).update(raw).digest('hex')); }
  return { db, user, other, billing, create, payment, webhook, calls, definition, advance: ms => now += ms };
}

test('trial lasts exactly seven days and survives a restart without renewal', t => {
  const f = fixture(t);
  assert.equal(f.billing.status(f.user).status, 'trial');
  f.advance(7 * 86400000 - 1);
  assert.equal(f.billing.status(f.user).active, true);
  f.advance(1);
  assert.equal(f.create().status(f.user).active, false);
  f.billing.enroll('one');
  assert.equal(f.billing.status(f.user).status, 'expired');
});

test('checkout uses fixed pricing and serializes duplicate clicks; only owners can pay', async t => {
  const f = fixture(t);
  const [first, second] = await Promise.all([f.billing.checkout(f.user), f.billing.checkout(f.user)]);
  assert.deepEqual(first, second);
  assert.deepEqual(await f.billing.checkout(f.user), first);
  const initializations = f.calls.filter(call => call.path === '/transaction/initialize');
  assert.equal(initializations.length, 1);
  assert.equal(initializations[0].body.amount, 1000000);
  assert.deepEqual(initializations[0].body.channels, ['card']);
  await assert.rejects(f.billing.checkout({ ...f.user, role: 'cashier' }), { status: 403 });
  f.definition.amount = 100;
  await assert.rejects(f.billing.checkout(f.other), { status: 503 });
});

test('verified payment grants one month; duplicate and late webhooks never stack access', async t => {
  const f = fixture(t);
  const checkout = await f.billing.checkout(f.user);
  const payment = f.payment(checkout.reference);
  await f.billing.verify(checkout.reference, f.user);
  const until = f.billing.status(f.user).paidUntil;
  assert.equal(until, Date.parse('2027-01-04T10:00:00Z'));
  await f.webhook({ event: 'charge.success', data: payment });
  assert.equal(f.billing.status(f.user).paidUntil, until);
  await assert.rejects(f.billing.verify(checkout.reference, f.other), { status: 404 });
  await assert.rejects(f.billing.checkout(f.user), { status: 409 });
  f.advance(31 * 86400000);
  assert.equal(f.billing.status(f.user).active, false);
  await f.webhook({ event: 'invoice.payment_failed', data: {} });
  assert.equal(f.billing.status(f.user).active, false);
  const renewal = f.payment('renewal-one');
  await f.webhook({ event: 'charge.success', data: renewal });
  assert.equal(f.billing.status(f.user).paidUntil, Date.parse('2027-02-04T10:00:00Z'));
  await f.billing.verify(checkout.reference, f.user);
  assert.equal(f.billing.status(f.user).paidUntil, Date.parse('2027-02-04T10:00:00Z'));
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM billing_payments').get().count, 2);
});

test('reject forged notifications, wrong amount/currency/plan/customer/mode and unsuccessful charges', async t => {
  const f = fixture(t);
  const checkout = await f.billing.checkout(f.user);
  await assert.rejects(f.billing.webhook(Buffer.from('{}'), '0'.repeat(128)), { status: 401 });
  const invalid = [{ amount: 1 }, { currency: 'USD' }, { plan_object: { plan_code: 'PLN_wrong' } }, { customer: { email: f.other.email, customer_code: 'CUS_other' } }, { status: 'failed' }, { domain: 'live' }, { paid_at: 'bad' }, { reference: 'different' }];
  for (const change of invalid) {
    f.payment(checkout.reference, change);
    await assert.rejects(f.billing.verify(checkout.reference, f.user));
    assert.equal(f.billing.status(f.user).paidUntil, 0);
  }
  f.payment('unbound');
  await assert.rejects(f.billing.verify('unbound'), { status: 409 });
});

test('subscription creation never grants access; early events retry and management is owner-only', async t => {
  const f = fixture(t);
  const event = { event: 'subscription.create', data: { plan: { plan_code: 'PLN_fixture' }, customer: { customer_code: 'CUS_fixture' }, subscription_code: 'SUB_fixture' } };
  await assert.rejects(f.webhook(event), { status: 503 });
  assert.equal(f.billing.status(f.user).paidUntil, 0);
  const checkout = await f.billing.checkout(f.user);
  f.payment(checkout.reference);
  await f.billing.verify(checkout.reference, f.user);
  await f.webhook(event);
  assert.equal(f.billing.status(f.user).hasSubscription, true);
  assert.equal((await f.billing.manage(f.user)).url, 'https://paystack.com/manage/fixture');
  await assert.rejects(f.billing.manage({ ...f.user, role: 'manager' }), { status: 403 });
});

test('production rejects test keys and calendar month handles late-month dates', t => {
  const f = fixture(t, { production: true });
  assert.equal(f.billing.status(f.user).configured, false);
  assert.equal(new Date(nextMonth(Date.parse('2026-12-31T10:00:00Z'))).toISOString(), '2027-01-28T10:00:00.000Z');
});
