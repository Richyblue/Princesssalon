'use strict';

const axios = require('axios');
const { Op } = require('sequelize');
const sequelize = require('../config/db');
const RenewalSubscription = require('../models/RenewalSubscription');
const RenewalPayment = require('../models/RenewalPayment');
const RenewalHistory = require('../models/RenewalHistory');

const money = (value) => Number(Number(value).toFixed(2));

function addMonths(date, months) {
  const result = new Date(date);
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + Number(months));
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

async function getOrCreateSubscription(transaction) {
  let subscription = await RenewalSubscription.findByPk(1, {
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });

  if (!subscription) {
    const configuredExpiry = process.env.RENEWAL_INITIAL_EXPIRES_AT;
    const expiry = configuredExpiry
      ? new Date(configuredExpiry)
      : new Date(Date.now() + (16 * 24 * 60 * 60 * 1000));

    if (Number.isNaN(expiry.getTime())) {
      throw new Error('RENEWAL_INITIAL_EXPIRES_AT must be a valid ISO date.');
    }

    subscription = await RenewalSubscription.create({
      id: 1,
      name: process.env.RENEWAL_SUBSCRIPTION_NAME || 'Princess Salon POS',
      currency: 'NGN',
      renewalAmount: money(process.env.RENEWAL_AMOUNT || 650000),
      gatewayFeeEstimate: money(process.env.RENEWAL_GATEWAY_FEE_ESTIMATE || 5000),
      renewalMonths: Number(process.env.RENEWAL_MONTHS || 12),
      expiresAt: expiry,
      isActive: true,
    }, { transaction });
  }

  return subscription;
}

async function verifyFlutterwaveTransaction(transactionId) {
  if (!process.env.FLW_SECRET_KEY) throw new Error('Flutterwave secret key is not configured.');

  const response = await axios.get(
    `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(transactionId))}/verify`,
    { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` }, timeout: 20000 }
  );

  if (!response.data || response.data.status !== 'success' || !response.data.data) {
    throw new Error('Flutterwave could not verify this transaction.');
  }
  return response.data.data;
}

async function confirmAndApplyRenewal({ txRef, transactionId }) {
  const payment = await RenewalPayment.findOne({ where: { txRef } });
  if (!payment) throw new Error('Renewal payment reference was not found.');

  // Verify directly with Flutterwave. Never trust redirect or webhook body as proof of payment.
  const verified = await verifyFlutterwaveTransaction(transactionId);

  const expected = money(payment.expectedTotal);
  const verifiedAmount = money(verified.amount);
  if (
    verified.status !== 'successful' ||
    String(verified.tx_ref) !== String(payment.txRef) ||
    String(verified.currency).toUpperCase() !== payment.currency ||
    verifiedAmount < expected
  ) {
    await payment.update({
      status: verified.status === 'failed' ? 'failed' : 'pending',
      flutterwaveTransactionId: String(verified.id || transactionId),
      gatewayResponse: verified,
      verifiedAt: new Date(),
    });
    throw new Error('Payment verification did not match the expected amount, reference, currency or status.');
  }

  return sequelize.transaction(async (dbTransaction) => {
    const lockedPayment = await RenewalPayment.findByPk(payment.id, {
      transaction: dbTransaction,
      lock: dbTransaction.LOCK.UPDATE,
    });

    if (lockedPayment.status === 'successful' && lockedPayment.renewedAt) {
      return { payment: lockedPayment, alreadyProcessed: true };
    }

    const subscription = await RenewalSubscription.findByPk(lockedPayment.subscriptionId, {
      transaction: dbTransaction,
      lock: dbTransaction.LOCK.UPDATE,
    });

    if (!subscription) throw new Error('Renewal subscription record is missing.');

    const now = new Date();
    const oldExpiry = new Date(subscription.expiresAt);
    const baseDate = oldExpiry > now ? oldExpiry : now;
    const newExpiry = addMonths(baseDate, subscription.renewalMonths);

    await lockedPayment.update({
      status: 'successful',
      flutterwaveTransactionId: String(verified.id || transactionId),
      chargedAmount: verified.charged_amount || verified.amount,
      paymentType: verified.payment_type || null,
      gatewayResponse: verified,
      verifiedAt: now,
      renewedAt: now,
    }, { transaction: dbTransaction });

    await subscription.update({ expiresAt: newExpiry, isActive: true }, { transaction: dbTransaction });

    await RenewalHistory.create({
      subscriptionId: subscription.id,
      paymentId: lockedPayment.id,
      previousExpiry: oldExpiry,
      newExpiry,
      renewalMonths: subscription.renewalMonths,
      amountPaid: verifiedAmount,
      currency: subscription.currency,
    }, { transaction: dbTransaction });

    return { payment: lockedPayment, subscription, alreadyProcessed: false };
  });
}

module.exports = { getOrCreateSubscription, verifyFlutterwaveTransaction, confirmAndApplyRenewal };
