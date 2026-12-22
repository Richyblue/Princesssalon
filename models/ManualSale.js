const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");
const User = require("./User");

const ManualSale = sequelize.define("ManualSale", {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  transactionDate: { type: DataTypes.DATEONLY, allowNull: false },
  saleData: { type: DataTypes.JSON, allowNull: false },
  status: { type: DataTypes.ENUM("pending", "processing", "approved", "rejected"), defaultValue: "pending", allowNull: false },
  submittedById: { type: DataTypes.BIGINT, allowNull: false },
  approvedById: { type: DataTypes.BIGINT, allowNull: true },
  rejectedById: { type: DataTypes.BIGINT, allowNull: true },
  approvedAt: { type: DataTypes.DATE, allowNull: true },
  rejectedAt: { type: DataTypes.DATE, allowNull: true },
  rejectionReason: { type: DataTypes.TEXT, allowNull: true },
  linkedSaleId: { type: DataTypes.BIGINT, allowNull: true, unique: true },
}, { indexes: [{ fields: ["status", "transactionDate"] }, { fields: ["submittedById"] }] });

ManualSale.belongsTo(User, { as: "SubmittedBy", foreignKey: "submittedById" });
ManualSale.belongsTo(User, { as: "ApprovedBy", foreignKey: "approvedById" });
ManualSale.belongsTo(User, { as: "RejectedBy", foreignKey: "rejectedById" });
module.exports = ManualSale;
