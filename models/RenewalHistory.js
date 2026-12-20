'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const RenewalHistory = sequelize.define('RenewalHistory', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  subscriptionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  paymentId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
  previousExpiry: { type: DataTypes.DATE, allowNull: false },
  newExpiry: { type: DataTypes.DATE, allowNull: false },
  renewalMonths: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  amountPaid: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'NGN' },
}, {
  tableName: 'renewal_histories',
  timestamps: true,
});

module.exports = RenewalHistory;
