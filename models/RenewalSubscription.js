'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const RenewalSubscription = sequelize.define('RenewalSubscription', {
  id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, defaultValue: 1 },
  name: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'Princess Salon POS' },
  currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'NGN' },
  renewalAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 650000 },
  gatewayFeeEstimate: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 5000 },
  renewalMonths: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 12 },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, {
  tableName: 'renewal_subscriptions',
  timestamps: true,
  indexes: [{ unique: true, fields: ['id'] }],
});

module.exports = RenewalSubscription;
