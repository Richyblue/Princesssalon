'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    // ============================================================
    // 1. SaleItemId ALREADY EXISTS
    // ============================================================
    //
    // The previous migration successfully created this column
    // before failing because it used the wrong table name.
    //
    // Therefore, we do NOT add SaleItemId again.
    //
    // ============================================================

    // Make sure SaleItemId has the exact same type as SaleItems.id
    await queryInterface.sequelize.query(`
      ALTER TABLE \`Commissions\`
      MODIFY COLUMN \`SaleItemId\` BIGINT NULL;
    `)

    // ============================================================
    // 2. ADD paidAmount IF IT DOES NOT ALREADY EXIST
    // ============================================================

    const [paidAmountColumn] =
      await queryInterface.sequelize.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'Commissions'
          AND COLUMN_NAME = 'paidAmount'
        LIMIT 1;
      `)

    if (paidAmountColumn.length === 0) {
      await queryInterface.addColumn(
        'Commissions',
        'paidAmount',
        {
          type: Sequelize.DECIMAL(12, 2),
          allowNull: true,
          defaultValue: null,
        }
      )
    }

    // ============================================================
    // 3. MAKE SURE BOTH TABLES USE INNODB
    // ============================================================

    await queryInterface.sequelize.query(`
      ALTER TABLE \`Commissions\`
      ENGINE=InnoDB;
    `)

    await queryInterface.sequelize.query(`
      ALTER TABLE \`SaleItems\`
      ENGINE=InnoDB;
    `)

    // ============================================================
    // 4. CHECK IF FOREIGN KEY ALREADY EXISTS
    // ============================================================

    const [foreignKeys] =
      await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'Commissions'
          AND COLUMN_NAME = 'SaleItemId'
          AND REFERENCED_TABLE_NAME = 'SaleItems'
          AND REFERENCED_COLUMN_NAME = 'id'
        LIMIT 1;
      `)

    // ============================================================
    // 5. ADD FOREIGN KEY IF IT DOES NOT EXIST
    // ============================================================

    if (foreignKeys.length === 0) {
      await queryInterface.sequelize.query(`
        ALTER TABLE \`Commissions\`
        ADD CONSTRAINT \`fk_commissions_sale_item\`
        FOREIGN KEY (\`SaleItemId\`)
        REFERENCES \`SaleItems\`(\`id\`)
        ON DELETE SET NULL
        ON UPDATE CASCADE;
      `)
    }
  },

  async down(queryInterface) {
    // ============================================================
    // REMOVE FOREIGN KEY IF IT EXISTS
    // ============================================================

    const [foreignKeys] =
      await queryInterface.sequelize.query(`
        SELECT CONSTRAINT_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'Commissions'
          AND COLUMN_NAME = 'SaleItemId'
          AND REFERENCED_TABLE_NAME = 'SaleItems'
          AND REFERENCED_COLUMN_NAME = 'id'
        LIMIT 1;
      `)

    if (foreignKeys.length > 0) {
      await queryInterface.sequelize.query(`
        ALTER TABLE \`Commissions\`
        DROP FOREIGN KEY \`${foreignKeys[0].CONSTRAINT_NAME}\`;
      `)
    }

    // ============================================================
    // REMOVE SaleItemId
    // ============================================================

    const [saleItemColumn] =
      await queryInterface.sequelize.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'Commissions'
          AND COLUMN_NAME = 'SaleItemId'
        LIMIT 1;
      `)

    if (saleItemColumn.length > 0) {
      await queryInterface.removeColumn(
        'Commissions',
        'SaleItemId'
      )
    }

    // ============================================================
    // REMOVE paidAmount
    // ============================================================

    const [paidAmountColumn] =
      await queryInterface.sequelize.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'Commissions'
          AND COLUMN_NAME = 'paidAmount'
        LIMIT 1;
      `)

    if (paidAmountColumn.length > 0) {
      await queryInterface.removeColumn(
        'Commissions',
        'paidAmount'
      )
    }
  },
}