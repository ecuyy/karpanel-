'use strict';

const { createHash } = require('node:crypto');
const { paidPanelAccess } = require('./member-security');

const RETRY_MS = 20000;

function money(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  return typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value))
    ? Number(value) : NaN;
}

// Only a server-side lookup can authorize access. A form token identifies the
// attempt, not an authenticated account and not a successful payment.
function decision(p, result) {
  if (!result) return 'unknown';
  if (result.conversationId != null && result.conversationId !== p.conversationId) return 'unknown';
  if (p.paymentId && result.paymentId !== p.paymentId) return 'unknown';
  if (result.basketId != null && result.basketId !== p.basketId) return 'unknown';
  if (result.paymentStatus === 'FAILURE' || [-1, '-1'].includes(result.fraudStatus)) return 'failed';
  if (result.status !== 'success') return 'unknown';
  if (result.paymentStatus !== 'SUCCESS' || typeof result.paymentId !== 'string' ||
      !result.paymentId.trim() || result.basketId !== p.basketId || !p.basketId ||
      result.currency !== p.currency || p.currency !== 'TRY' || !(p.total > 0) ||
      money(result.price) !== p.total || !(money(result.paidPrice) >= p.total)) return 'unknown';
  return [1, '1'].includes(result.fraudStatus) ? 'approved' : 'review';
}

function lookup(resource, params) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), 12000);
    function finish(error, data) {
      clearTimeout(timer);
      resolve(error ? null : data);
    }
    try { resource.retrieve({ locale: 'tr', ...params }, finish); }
    catch (error) { finish(error); }
  });
}

function createCheckoutAccess({ getDb, iyzipay, onGrant }) {
  const attempts = () => getDb().collection('pendingPayments');
  const users = () => getDb().collection('users');
  const receipts = () => getDb().collection('paymentReceipts');

  function reviewFor(user) {
    return attempts().findOne({ memberId: String(user._id), email: user.email, processed: false, review: true });
  }

  async function finish(p, user, result) {
    const memberId = String(user._id);
    const where = { _id: p._id, email: user.email, processed: false };
    const state = decision(p, result);
    if (state === 'failed') {
      await attempts().updateOne(where, { $set: { review: false, rejected: true } });
      return 'failed';
    }
    if (state !== 'approved') {
      // A transient retrieval error must never turn into a second charge.
      // With no payment id, the next read can use our own conversation id.
      const update = { review: true, memberId, nextCheckAt: new Date(Date.now() + RETRY_MS) };
      if (state === 'review') update.paymentId = result.paymentId;
      await attempts().updateOne({ ...where, rejected: { $ne: true } }, { $set: update });
      return 'review';
    }

    const paymentId = result.paymentId;
    const owned = await attempts().updateOne({
      ...where, rejected: { $ne: true },
      $or: [{ paymentId: { $exists: false } }, { paymentId }]
    }, { $set: { memberId, paymentId } });
    if (!owned.matchedCount) return completed(p._id, user);

    // A repeated callback must reuse the same term and must not send two emails.
    const now = new Date();
    await receipts().updateOne({ _id: paymentId }, { $setOnInsert: {
      email: user.email, memberId, pendingId: p._id, paidAt: now,
      expiresAt: new Date(now.getTime() + 365 * 86400000),
      total: p.total, paidTotal: money(result.paidPrice), currency: p.currency,
      legalVersion: p.legalVersion, fraudStatus: 1
    } }, { upsert: true });
    const receipt = await receipts().findOne({ _id: paymentId, memberId, pendingId: p._id,
      email: user.email, fraudStatus: 1, expiresAt: { $gt: now } });
    if (!receipt) return 'unknown';
    const updated = await users().updateOne({ _id: user._id, email: user.email,
      $or: [{ odemeTarihi: { $exists: false } }, { odemeTarihi: null },
            { odemeTarihi: { $lte: receipt.paidAt } }, { premium: { $ne: true } }]
    }, { $set: { premium: true, odemeTarihi: receipt.paidAt, uyelikBitis: receipt.expiresAt,
      iyzicoPaymentId: paymentId } });
    if (!updated.matchedCount) return 'unknown';
    const marked = await attempts().updateOne({ ...where, memberId, paymentId }, {
      $set: { processed: true, review: false, processedAt: new Date() }
    });
    if (marked.matchedCount) onGrant(user, receipt);
    return 'approved';
  }

  async function completed(id, user) {
    const p = await attempts().findOne({ _id: id, processed: true, email: user.email });
    if (!p || !p.paymentId) return 'unknown';
    const current = await users().findOne({ _id: user._id, email: user.email, iyzicoPaymentId: p.paymentId });
    return paidPanelAccess(current) ? 'approved' : 'unknown';
  }

  async function callback(token) {
    if (typeof token !== 'string' || !token || token.length > 1024) return 'invalid';
    const id = createHash('sha256').update(token).digest('hex');
    const p = await attempts().findOne({ _id: id });
    if (!p || !p.email || !p.conversationId) return 'invalid';
    const user = await users().findOne({ email: p.email });
    if (!user || (p.memberId ? p.memberId !== String(user._id) :
        !(new Date(user.kayitTarihi).getTime() <= new Date(p.createdAt).getTime()))) return 'invalid';
    if (p.processed) return completed(id, user);
    if (p.rejected) return 'failed';
    if (p.review) return recheck(user);
    const r = await lookup(iyzipay.checkoutForm, { conversationId: p.conversationId, token });
    if (r && r.token != null && r.token !== token) return 'unknown';
    if (r && r.status === 'failure' && !r.paymentId && r.paymentStatus !== 'SUCCESS') return 'failed';
    return finish(p, user, r);
  }

  async function recheck(user) {
    if (paidPanelAccess(user)) return 'approved';
    const p = await reviewFor(user);
    if (!p) {
      const current = await users().findOne({ _id: user._id, email: user.email });
      return paidPanelAccess(current) ? 'approved' : 'none';
    }
    const result = await attempts().updateOne({ _id: p._id, memberId: String(user._id),
      review: true, processed: false, nextCheckAt: { $lte: new Date() }
    }, { $set: { nextCheckAt: new Date(Date.now() + RETRY_MS) } });
    if (!result.matchedCount) return 'review';
    const params = p.paymentId ? { paymentId: p.paymentId } : { paymentConversationId: p.conversationId };
    const r = await lookup(iyzipay.payment, { conversationId: p.conversationId, ...params });
    return finish(p, user, r);
  }

  return { callback, recheck, reviewFor };
}

module.exports = { createCheckoutAccess, decision };
