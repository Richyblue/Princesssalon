"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const tableName = "CompanySettings";
    const tables = await queryInterface.showAllTables();
    const tableExists = tables.some((table) =>
      table === tableName ||
      table?.tableName === tableName ||
      String(table?.tableName || table).toLowerCase() === tableName.toLowerCase()
    );

    if (!tableExists) {
      throw new Error(`Table "${tableName}" does not exist.`);
    }

    const columns = await queryInterface.describeTable(tableName);
    if (!columns.faceVerificationEnabled) {
      await queryInterface.addColumn(tableName, "faceVerificationEnabled", {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      });
    }
  },

  async down(queryInterface) {
    // Intentionally retain the setting column and its data on rollback.
  },
};
