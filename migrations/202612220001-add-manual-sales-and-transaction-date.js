module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const tableNames = tables.map((table) =>
      typeof table === "string" ? table : (table.tableName || table.TABLE_NAME || Object.values(table)[0])
    ).map((name) => String(name).toLowerCase());
    const saleColumns = await queryInterface.describeTable("Sales");
    if (!saleColumns.transactionDate) {
      await queryInterface.addColumn("Sales", "transactionDate", { type: Sequelize.DATEONLY, allowNull: true });
    }
    // Backfill legacy POS rows and enforce the non-null invariant even when
    // the column was added manually before Sequelize recorded this migration.
    await queryInterface.sequelize.query("UPDATE `Sales` SET `transactionDate` = DATE(`createdAt`) WHERE `transactionDate` IS NULL");
    await queryInterface.changeColumn("Sales", "transactionDate", { type: Sequelize.DATEONLY, allowNull: false });
    if (!saleColumns.sourceManualSaleId) await queryInterface.addColumn("Sales", "sourceManualSaleId", { type: Sequelize.BIGINT, allowNull: true, unique: true });
    if (!tableNames.includes("manualsales")) {
      await queryInterface.createTable("ManualSales", {
        id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        transactionDate: { type: Sequelize.DATEONLY, allowNull: false },
        saleData: { type: Sequelize.JSON, allowNull: false },
        status: { type: Sequelize.ENUM("pending", "processing", "approved", "rejected"), allowNull: false, defaultValue: "pending" },
        // User IDs are retained as application-managed references. This keeps
        // the migration compatible with the current TiDB deployment, where
        // these FK actions caused the manual SQL table creation to fail.
        submittedById: { type: Sequelize.BIGINT, allowNull: false },
        approvedById: { type: Sequelize.BIGINT, allowNull: true },
        rejectedById: { type: Sequelize.BIGINT, allowNull: true },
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
