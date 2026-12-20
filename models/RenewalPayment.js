'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const RenewalPayment = sequelize.define('RenewalPayment', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  subscriptionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  txRef: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  flutterwaveTransactionId: { type: DataTypes.STRING(80), allowNull: true, unique: true },
  currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'NGN' },
  renewalAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  feeEstimate: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  expectedTotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  chargedAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
  status: {
    type: DataTypes.ENUM('pending', 'successful', 'failed'),
    allowNull: false,
    defaultValue: 'pending',
  },
  customerName: { type: DataTypes.STRING(160), allowNull: true },
  customerEmail: { type: DataTypes.STRING(190), allowNull: false },
  paymentType: { type: DataTypes.STRING(40), allowNull: true },
  gatewayResponse: { type: DataTypes.JSON, allowNull: true },
  verifiedAt: { type: DataTypes.DATE, allowNull: true },
  renewedAt: { type: DataTypes.DATE, allowNull: true },
}, {
  tableName: 'renewal_payments',
  timestamps: true,
  indexes: [
    { fields: ['subscriptionId', 'status'] },
    { fields: ['createdAt'] },
  ],
});

module.exports = RenewalPayment;
