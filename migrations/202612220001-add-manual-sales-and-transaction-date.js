module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const saleColumns = await queryInterface.describeTable("Sales");
    if (!saleColumns.transactionDate) {
      await queryInterface.addColumn("Sales", "transactionDate", { type: Sequelize.DATEONLY, allowNull: true });
      await queryInterface.sequelize.query("UPDATE Sales SET transactionDate = DATE(createdAt) WHERE transactionDate IS NULL");
      await queryInterface.changeColumn("Sales", "transactionDate", { type: Sequelize.DATEONLY, allowNull: false });
    }
    if (!saleColumns.sourceManualSaleId) await queryInterface.addColumn("Sales", "sourceManualSaleId", { type: Sequelize.BIGINT, allowNull: true, unique: true });
    if (!tables.map(t => String(t).toLowerCase()).includes("manualsales")) {
      await queryInterface.createTable("ManualSales", {
        id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        transactionDate: { type: Sequelize.DATEONLY, allowNull: false },
        saleData: { type: Sequelize.JSON, allowNull: false },
        status: { type: Sequelize.ENUM("pending", "processing", "approved", "rejected"), allowNull: false, defaultValue: "pending" },
        submittedById: { type: Sequelize.BIGINT, allowNull: false, references: { model: "Users", key: "id" }, onUpdate: "CASCADE", onDelete: "RESTRICT" },
        approvedById: { type: Sequelize.BIGINT, allowNull: true, references: { model: "Users", key: "id" }, onUpdate: "CASCADE", onDelete: "SET NULL" },
        rejectedById: { type: Sequelize.BIGINT, allowNull: true, references: { model: "Users", key: "id" }, onUpdate: "CASCADE", onDelete: "SET NULL" },
        approvedAt: { type: Sequelize.DATE, allowNull: true }, rejectedAt: { type: Sequelize.DATE, allowNull: true },
        rejectionReason: { type: Sequelize.TEXT, allowNull: true },
        linkedSaleId: { type: Sequelize.BIGINT, allowNull: true, unique: true },
        createdAt: { type: Sequelize.DATE, allowNull: false }, updatedAt: { type: Sequelize.DATE, allowNull: false }
      });
      await queryInterface.addIndex("ManualSales", ["status", "transactionDate"]);
      await queryInterface.addIndex("ManualSales", ["submittedById"]);
    }
  },
  async down() {
    // Intentionally non-destructive: manual sales and historical transaction dates must not be dropped automatically.
  }
};
