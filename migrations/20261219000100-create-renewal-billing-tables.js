'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('renewal_subscriptions', {
      id: { type: Sequelize.INTEGER.UNSIGNED, primaryKey: true, allowNull: false, defaultValue: 1 },
      name: { type: Sequelize.STRING(120), allowNull: false, defaultValue: 'Princess Salon POS' },
      currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'NGN' },
      renewalAmount: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 650000 },
      gatewayFeeEstimate: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 5000 },
      renewalMonths: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 12 },
      expiresAt: { type: Sequelize.DATE, allowNull: false },
      isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('renewal_payments', {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true, allowNull: false },
      subscriptionId: {
        type: Sequelize.INTEGER.UNSIGNED, allowNull: false,
        references: { model: 'renewal_subscriptions', key: 'id' },
        onUpdate: 'CASCADE', onDelete: 'RESTRICT',
      },
      txRef: { type: Sequelize.STRING(100), allowNull: false, unique: true },
      flutterwaveTransactionId: { type: Sequelize.STRING(80), allowNull: true, unique: true },
      currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'NGN' },
      renewalAmount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      feeEstimate: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      expectedTotal: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      chargedAmount: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      status: { type: Sequelize.ENUM('pending', 'successful', 'failed'), allowNull: false, defaultValue: 'pending' },
      customerName: { type: Sequelize.STRING(160), allowNull: true },
      customerEmail: { type: Sequelize.STRING(190), allowNull: false },
      paymentType: { type: Sequelize.STRING(40), allowNull: true },
      gatewayResponse: { type: Sequelize.JSON, allowNull: true },
      verifiedAt: { type: Sequelize.DATE, allowNull: true },
      renewedAt: { type: Sequelize.DATE, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('renewal_histories', {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true, allowNull: false },
      subscriptionId: {
        type: Sequelize.INTEGER.UNSIGNED, allowNull: false,
        references: { model: 'renewal_subscriptions', key: 'id' },
        onUpdate: 'CASCADE', onDelete: 'RESTRICT',
      },
      paymentId: {
        type: Sequelize.BIGINT.UNSIGNED, allowNull: false, unique: true,
        references: { model: 'renewal_payments', key: 'id' },
        onUpdate: 'CASCADE', onDelete: 'RESTRICT',
      },
      previousExpiry: { type: Sequelize.DATE, allowNull: false },
      newExpiry: { type: Sequelize.DATE, allowNull: false },
      renewalMonths: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false },
      amountPaid: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'NGN' },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('renewal_payments', ['subscriptionId', 'status']);
    await queryInterface.addIndex('renewal_payments', ['createdAt']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('renewal_histories');
    await queryInterface.dropTable('renewal_payments');
    await queryInterface.dropTable('renewal_subscriptions');
  },
};
