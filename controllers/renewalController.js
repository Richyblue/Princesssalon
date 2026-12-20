'use strict';

const crypto = require('crypto');
const axios = require('axios');
const { Op } = require('sequelize');
const RenewalPayment = require('../models/RenewalPayment');
const {
  getOrCreateSubscription,
  confirmAndApplyRenewal,
} = require('../services/renewalService');

const FRONTEND_URL = process.env.RENEWAL_FRONTEND_URL || 'https://posfrontend-4v9e.vercel.app';

function isAdmin(req) {
  return req.user && String(req.user.role || '').toLowerCase() === 'admin';
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

exports.getStatus = async (req, res) => {
  try {
    const subscription = await getOrCreateSubscription();
    const now = new Date();
    const expiresAt = new Date(subscription.expiresAt);
    const remainingMs = Math.max(0, expiresAt.getTime() - now.getTime());

    return res.json({
      success: true,
      data: {
        name: subscription.name,
        currency: subscription.currency,
        renewalAmount: Number(subscription.renewalAmount),
        gatewayFeeEstimate: Number(subscription.gatewayFeeEstimate),
        expectedTotal: Number(subscription.renewalAmount) + Number(subscription.gatewayFeeEstimate),
        renewalMonths: subscription.renewalMonths,
        expiresAt: subscription.expiresAt,
        isActive: subscription.isActive && remainingMs > 0,
        remainingMs,
        remainingDays: Math.ceil(remainingMs / 86400000),
      },
    });
  } catch (error) {
    console.error('Renewal status error:', error);
    return res.status(500).json({ success: false, message: 'Unable to load renewal status.' });
  }
};

exports.createCheckout = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ success: false, message: 'Only an administrator can initiate renewal payment.' });
    }
    if (!process.env.FLW_SECRET_KEY || !process.env.RENEWAL_BACKEND_URL) {
      return res.status(503).json({ success: false, message: 'Renewal payment is not fully configured on the server.' });
    }

    const subscription = await getOrCreateSubscription();
    const customerEmail = String(req.user.email || req.body.email || '').trim();
    if (!customerEmail) return res.status(400).json({ success: false, message: 'An administrator email is required.' });

    const customerName = String(req.user.fullname || req.body.name || 'Princess Salon').trim();
    const renewalAmount = Number(subscription.renewalAmount);
    const feeEstimate = Number(subscription.gatewayFeeEstimate);
    const expectedTotal = Number((renewalAmount + feeEstimate).toFixed(2));
    const txRef = `PRINCESS-RENEW-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;

    const payment = await RenewalPayment.create({
      subscriptionId: subscription.id,
      txRef,
      currency: subscription.currency,
      renewalAmount,
      feeEstimate,
      expectedTotal,
      status: 'pending',
      customerName,
      customerEmail,
    });

    const response = await axios.post('https://api.flutterwave.com/v3/payments', {
      tx_ref: txRef,
      amount: expectedTotal,
      currency: subscription.currency,
      redirect_url: `${process.env.RENEWAL_BACKEND_URL.replace(/\\/$/, '')}/api/v1/renewal/callback`,
      customer: { email: customerEmail, name: customerName },
      customizations: {
        title: 'Princess Salon POS Renewal',
        description: `${subscription.renewalMonths}-month system renewal`,
      },
      meta: { purpose: 'pos_renewal', local_payment_id: payment.id },
      session_duration: 30,
      max_retry_attempt: 3,
    }, {
      headers: {
        Authorization: `Bearer ${process.env.FLW_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: 20000,
    });

    const checkoutUrl = response.data && response.data.data && response.data.data.link;
    if (response.data.status !== 'success' || !checkoutUrl) {
      await payment.update({ status: 'failed', gatewayResponse: response.data });
      return res.status(502).json({ success: false, message: 'Flutterwave did not return a checkout link.' });
    }

    return res.status(201).json({
      success: true,
      message: 'Renewal checkout created.',
      data: { txRef, checkoutUrl, renewalAmount, feeEstimate, expectedTotal, currency: subscription.currency },
    });
  } catch (error) {
    console.error('Renewal checkout error:', error.response?.data || error.message);
    return res.status(500).json({ success: false, message: 'Unable to start renewal payment.' });
  }
};

exports.handleReturn = async (req, res) => {
  const { status, tx_ref: txRef, transaction_id: transactionId } = req.query;
  try {
    if (status === 'successful' && txRef && transactionId) {
      await confirmAndApplyRenewal({ txRef, transactionId });
      return res.redirect(`${FRONTEND_URL}/renewal?payment=successful`);
    }
    return res.redirect(`${FRONTEND_URL}/renewal?payment=not_completed`);
  } catch (error) {
    console.error('Renewal return verification error:', error.message);
    return res.redirect(`${FRONTEND_URL}/renewal?payment=verification_pending`);
  }
};

exports.handleWebhook = async (req, res) => {
  const expectedHash = process.env.FLW_SECRET_HASH;
  const receivedHash = req.get('verif-hash');

  if (!expectedHash || !safeEqual(receivedHash, expectedHash)) {
    return res.status(401).json({ success: false });
  }

  // Acknowledge quickly; the browser return also verifies, and pending payments can be retried.
  res.status(200).json({ received: true });

  const data = req.body && req.body.data;
  if (!data || !data.id || !data.tx_ref) return;

  try {
    const payment = await RenewalPayment.findOne({ where: { txRef: String(data.tx_ref) } });
    if (!payment || payment.status === 'successful') return;
    await confirmAndApplyRenewal({ txRef: String(data.tx_ref), transactionId: data.id });
  } catch (error) {
    console.error('Renewal webhook processing error:', error.message);
  }
};

exports.getHistory = async (req, res) => {
  try {
    if (!isAdmin(req)) return res.status(403).json({ success: false, message: 'Administrator access required.' });
    const rows = await RenewalPayment.findAll({
      where: { status: { [Op.in]: ['pending', 'successful', 'failed'] } },
      order: [['createdAt', 'DESC']],
      limit: 100,
    });
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error('Renewal history error:', error);
    return res.status(500).json({ success: false, message: 'Unable to load renewal history.' });
  }
};
