import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

const PRICE = 1_000_000;
const DAY = 86_400_000;
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function planCode(data) { return data?.plan_object?.plan_code || data?.plan?.plan_code || (typeof data?.plan === 'string' ? data.plan : null); }
function reference(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._=-]{1,120}$/.test(value)) fail('Invalid payment reference.');
  return value;
}
function paymentURL(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['checkout.paystack.com', 'paystack.com'].includes(url.hostname)) fail('Invalid payment provider response.', 502);
  return url.href;
}
// Paystack moves monthly billing dates after the 28th to the 28th.
export function nextMonth(timestamp) {
  const date = new Date(timestamp);
  const day = Math.min(date.getUTCDate(), 28);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(day);
  return date.getTime();
}

export function createBilling({ db, origin, secret = process.env.PAYSTACK_SECRET_KEY || '', plan = process.env.PAYSTACK_PLAN_CODE || '', production = false, request = fetch, clock = Date.now }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS subscriptions(tenant TEXT PRIMARY KEY REFERENCES businesses(id),trial_end INTEGER NOT NULL,paid_until INTEGER NOT NULL DEFAULT 0,customer TEXT UNIQUE,subscription TEXT);
    CREATE TABLE IF NOT EXISTS billing_checkouts(reference TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES businesses(id),email TEXT NOT NULL,created INTEGER NOT NULL,url TEXT);
    CREATE TABLE IF NOT EXISTS billing_payments(reference TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES businesses(id),paid_at INTEGER NOT NULL,paid_until INTEGER NOT NULL,amount INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS billing_checkout_tenant ON billing_checkouts(tenant,created);
  `);
  // One-time migration. Restarting or redeploying never renews a trial.
  db.prepare('INSERT OR IGNORE INTO subscriptions(tenant,trial_end) SELECT id,? FROM businesses').run(clock() + 7 * DAY);
  const configured = /^sk_(live|test)_/.test(secret) && /^PLN_[a-zA-Z0-9]+$/.test(plan) && (!production || secret.startsWith('sk_live_'));
  const locks = new Map();
  function enroll(tenant) { db.prepare('INSERT OR IGNORE INTO subscriptions(tenant,trial_end) VALUES(?,?)').run(tenant, clock() + 7 * DAY); }
  function row(tenant) {
    const value = db.prepare('SELECT * FROM subscriptions WHERE tenant=?').get(tenant);
    if (!value) fail('Subscription record is unavailable.', 503);
    return value;
  }
  function status(user) {
    const value = row(user.tenant);
    const active = value.paid_until > clock() || value.trial_end > clock();
    return { active, status: value.paid_until > clock() ? 'paid' : value.trial_end > clock() ? 'trial' : 'expired', trialEnd: value.trial_end, paidUntil: value.paid_until, accessUntil: Math.max(value.trial_end, value.paid_until), amount: PRICE, currency: 'NGN', interval: 'monthly', configured, canManage: user.role === 'owner', hasSubscription: Boolean(value.subscription), pendingReference: user.role === 'owner' ? db.prepare('SELECT reference FROM billing_checkouts WHERE tenant=? AND reference NOT IN (SELECT reference FROM billing_payments) ORDER BY created DESC LIMIT 1').get(user.tenant)?.reference : undefined };
  }
  function owner(user) { if (user.role !== 'owner') fail('Only the workspace owner can manage billing.', 403); }
  async function call(path, body) {
    if (!configured) fail('Payments are not activated yet. Contact NEXBIZOS support.', 503);
    let response, result;
    try {
      response = await request(`https://api.paystack.co${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(12000) });
      result = await response.json();
    } catch { fail('Paystack is temporarily unavailable. Please try again.', 503); }
    if (!response.ok || !result.status) fail('Paystack could not complete this request. Please try again.', 502);
    return result.data;
  }
  function matchingPlan(data) { return planCode(data) === plan; }
  async function checkout(user) {
    owner(user);
    if (locks.has(user.tenant)) return locks.get(user.tenant);
    const pending = (async () => {
      const current = row(user.tenant);
      if (current.paid_until > clock()) fail('Your subscription is already paid. Use Manage subscription.', 409);
      const definition = await call(`/plan/${encodeURIComponent(plan)}`);
      if (definition.plan_code !== plan || definition.amount !== PRICE || definition.currency !== 'NGN' || definition.interval !== 'monthly' || definition.is_deleted || definition.is_archived) fail('The payment plan must be NGN 10,000 monthly. Contact NEXBIZOS support.', 503);
      let saved = db.prepare('SELECT * FROM billing_checkouts WHERE tenant=? AND reference NOT IN (SELECT reference FROM billing_payments) ORDER BY created DESC LIMIT 1').get(user.tenant);
      if (saved?.url) return { url: saved.url, reference: saved.reference };
      // Stop an unpaid old recurring schedule before starting a replacement.
      if (current.subscription) {
        const subscription = await call(`/subscription/${encodeURIComponent(current.subscription)}`);
        if (!matchingPlan(subscription) || subscription.customer?.customer_code !== current.customer) fail('Subscription ownership could not be verified.', 409);
        if (!['cancelled', 'complete'].includes(subscription.status)) await call('/subscription/disable', { code: subscription.subscription_code, token: subscription.email_token });
      }
      if (!saved?.url) {
        saved = { reference: `nxb-${randomUUID()}`, tenant: user.tenant, email: user.email, created: clock() };
        db.prepare('INSERT INTO billing_checkouts(reference,tenant,email,created) VALUES(?,?,?,?)').run(saved.reference, saved.tenant, saved.email, saved.created);
      }
      const result = await call('/transaction/initialize', { email: saved.email, amount: PRICE, currency: 'NGN', plan, reference: saved.reference, channels: ['card'], callback_url: `${origin}/?billing=return`, metadata: { workspace: user.tenant } });
      if (result.reference !== saved.reference) fail('Unexpected payment reference.', 502);
      const url = paymentURL(result.authorization_url);
      db.prepare('UPDATE billing_checkouts SET url=? WHERE reference=?').run(url, saved.reference);
      return { url, reference: saved.reference };
    })();
    locks.set(user.tenant, pending);
    try { return await pending; } finally { locks.delete(user.tenant); }
  }
  async function verify(value, user) {
    const ref = reference(value);
    const saved = db.prepare('SELECT * FROM billing_checkouts WHERE reference=?').get(ref);
    if (user) {
      owner(user);
      if (!saved || saved.tenant !== user.tenant) fail('Payment was not found for this workspace.', 404);
    }
    const existing = db.prepare('SELECT tenant FROM billing_payments WHERE reference=?').get(ref);
    if (existing) return { ok: true };
    const payment = await call(`/transaction/verify/${encodeURIComponent(ref)}`);
    if (payment.reference !== ref || payment.status !== 'success') fail('Payment has not succeeded. Complete checkout, then check again.', 409);
    if (payment.amount !== PRICE || payment.currency !== 'NGN' || !matchingPlan(payment) || payment.domain !== (secret.startsWith('sk_live_') ? 'live' : 'test')) fail('Payment does not match this subscription.', 400);
    const customer = payment.customer?.customer_code;
    if (typeof customer !== 'string' || !customer.startsWith('CUS_')) fail('Payment customer is missing.', 400);
    const bound = db.prepare('SELECT * FROM subscriptions WHERE customer=?').get(customer);
    const tenant = saved?.tenant || bound?.tenant;
    if (!tenant) fail('Payment is not linked to a NEXBIZOS checkout.', 409);
    if (saved && (payment.customer.email?.toLowerCase() !== saved.email.toLowerCase() || (bound && bound.tenant !== tenant))) fail('Payment customer does not match the workspace.', 400);
    const current = row(tenant);
    if (current.customer && current.customer !== customer) fail('Payment customer has changed.', 400);
    const paidAt = Date.parse(payment.paid_at || payment.paidAt);
    if (!Number.isFinite(paidAt) || paidAt > clock() + 5 * 60000 || (saved && paidAt < saved.created - 60000)) fail('Invalid payment date.', 400);
    const until = nextMonth(paidAt);
    db.exec('BEGIN IMMEDIATE');
    try {
      const inserted = db.prepare('INSERT OR IGNORE INTO billing_payments VALUES(?,?,?,?,?)').run(ref, tenant, paidAt, until, PRICE);
      if (inserted.changes) db.prepare('UPDATE subscriptions SET paid_until=MAX(paid_until,?),customer=? WHERE tenant=?').run(until, customer, tenant);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return { ok: true };
  }
  async function webhook(raw, signature) {
    if (!configured) fail('Payments are not configured.', 503);
    if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/i.test(signature) || !timingSafeEqual(createHmac('sha512', secret).update(raw).digest(), Buffer.from(signature, 'hex'))) fail('Invalid webhook signature.', 401);
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { fail('Invalid webhook payload.'); }
    if (event.event === 'charge.success') {
      // Ignore unrelated merchant payments, but retry unbound renewals if events arrive out of order.
      const ref = reference(event.data?.reference);
      const saved = db.prepare('SELECT reference FROM billing_checkouts WHERE reference=?').get(ref);
      const customer = db.prepare('SELECT tenant FROM subscriptions WHERE customer=?').get(event.data?.customer?.customer_code || '');
      if (saved || matchingPlan(event.data) || customer) await verify(ref);
    }
    if (event.event === 'subscription.create' && matchingPlan(event.data)) {
      const bound = db.prepare('SELECT * FROM subscriptions WHERE customer=?').get(event.data.customer?.customer_code || '');
      if (!bound) fail('Awaiting verified initial payment.', 503);
      const subscription = await call(`/subscription/${encodeURIComponent(event.data.subscription_code)}`);
      if (matchingPlan(subscription) && subscription.customer?.customer_code === bound.customer) db.prepare('UPDATE subscriptions SET subscription=? WHERE tenant=?').run(subscription.subscription_code, bound.tenant);
    }
    return { ok: true };
  }
  async function manage(user) {
    owner(user);
    let current = row(user.tenant);
    if (!current.subscription && current.customer) {
      const customer = await call(`/customer/${encodeURIComponent(current.customer)}`);
      const subscriptions = (customer.subscriptions || []).filter(item => matchingPlan(item));
      if (subscriptions.length === 1) {
        db.prepare('UPDATE subscriptions SET subscription=? WHERE tenant=?').run(subscriptions[0].subscription_code, user.tenant);
        current = row(user.tenant);
      }
    }
    if (!current.subscription) fail('Subscription details are still being confirmed. Try again shortly.', 409);
    const result = await call(`/subscription/${encodeURIComponent(current.subscription)}/manage/link`);
    return { url: paymentURL(result.link) };
  }
  return { enroll, status, checkout, verify, webhook, manage };
}
