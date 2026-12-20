"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn(
      "StaffPenalties",
      "deductionSource",
      {
        type: Sequelize.ENUM(
          "salary",
          "commission"
        ),
        allowNull: true,
      }
    );
  },

  async down(queryInterface) {
    await queryInterface.removeColumn(
      "StaffPenalties",
      "deductionSource"
    );
  },
};