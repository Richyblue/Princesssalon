const { DataTypes } = require('sequelize')
const sequelize = require('../config/db')

const CompanySettings = sequelize.define(
  'CompanySettings',
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    companyName: { type: DataTypes.STRING, allowNull: true },
    companyPhone: { type: DataTypes.STRING, allowNull: true },
    companyEmail: { type: DataTypes.STRING, allowNull: true },
    companyAddress: { type: DataTypes.TEXT, allowNull: true },
    currency: { type: DataTypes.STRING(10), defaultValue: 'NGN' },
    currencySymbol: { type: DataTypes.STRING(10), defaultValue: '₦' },
    defaultCommissionRate: { type: DataTypes.DECIMAL(5, 2), defaultValue: 10 },
    loyaltyPointRate: { type: DataTypes.DECIMAL(10, 2), defaultValue: 1 },
    lowStockThreshold: { type: DataTypes.INTEGER, defaultValue: 5 },
    allowNegativeStock: { type: DataTypes.BOOLEAN, defaultValue: false },
    taxRate: { type: DataTypes.DECIMAL(5, 2), defaultValue: 0 },
    autoApproveSales: { type: DataTypes.BOOLEAN, defaultValue: true },
    receiptFooter: { type: DataTypes.TEXT, allowNull: true },
    openingTime: { type: DataTypes.TIME, defaultValue: '08:00:00' },
    closingTime: { type: DataTypes.TIME, defaultValue: '17:00:00' },
    gracePeriod: { type: DataTypes.INTEGER, defaultValue: 15 },
    workingHours: { type: DataTypes.DECIMAL(5, 2), defaultValue: 8 },

    // ADDED: explicit penalty controls. No fallback to defaultCommissionRate.
    latePenaltyEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    absentPenaltyEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    movementOverstayPenaltyEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    overtimePenaltyEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    earlyClockoutPenaltyEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    penaltyBasis: {
      type: DataTypes.ENUM('fixed_amount', 'percentage'),
      allowNull: false,
      defaultValue: 'fixed_amount',
    },
    defaultPenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    latePenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    absentPenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    movementOverstayPenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    overtimePenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    earlyClockoutPenaltyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    penaltyRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
  },
  { tableName: 'CompanySettings', timestamps: true }
)

module.exports = CompanySettings
