const { Op } = require("sequelize")
const managementReportService = require("../service/managementReportService");
const cashierReportService = require("../service/cashierReportService");
const SalesReturn = require("../models/SalesReturn");
const Product = require("../models/Product");
const Service = require("../models/Service");
const Sale = require("../models/Sale")
const saleItem = require("../models/saleItem")
const Customer = require("../models/Customer")
const Staff = require("../models/Staff")
const User = require("../models/User")

exports.getSalesReport = async (req, res) => {
  try {

    const {
      startDate,
      endDate,
      status,
    } = req.query;

    const where = {};

    /*
    DATE FILTER
    */

    if (startDate && endDate) {

      where.createdAt = {

        [Op.between]: [

          new Date(startDate),

          new Date(`${endDate}T23:59:59`),

        ],

      };

    }

    /*
    STATUS FILTER
    */

    if (status) {

      where.approvalStatus = status;

    }

    /*
    GET REPORT
    */

    const report = await managementReportService(where);

    return res.status(200).json({

      success: true,

      ...report,

    });

  } catch (error) {

    console.error("MANAGEMENT REPORT ERROR:", error);

    return res.status(500).json({

      success: false,

      message: error.message,

    });

  }
};
exports.mySalesReport = async (req, res) => {
  try {
    const userId = req.user.id;

    const {
      period = "today",
      startDate,
      endDate,
    } = req.query;

    let where = {};

    // Cashier only sees their own sales
    if (
      req.user.role !== "admin" &&
      req.user.role !== "manager"
    ) {
      where.RecordedById = userId;
    }

    const now = new Date();

    if (period === "today") {
      const start = new Date();
      start.setHours(0, 0, 0, 0);

      const end = new Date();
      end.setHours(23, 59, 59, 999);

      where.createdAt = {
        [Op.between]: [start, end],
      };
    }

    if (period === "yesterday") {
      const start = new Date();
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);

      const end = new Date();
      end.setDate(end.getDate() - 1);
      end.setHours(23, 59, 59, 999);

      where.createdAt = {
        [Op.between]: [start, end],
      };
    }

    if (period === "week") {
      const start = new Date();
      start.setDate(start.getDate() - 7);
      start.setHours(0, 0, 0, 0);

      where.createdAt = {
        [Op.gte]: start,
      };
    }

    if (period === "month") {
      const start = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      );

      where.createdAt = {
        [Op.gte]: start,
      };
    }

    if (
      period === "custom" &&
      startDate &&
      endDate
    ) {
      where.createdAt = {
        [Op.between]: [
          new Date(startDate),
          new Date(`${endDate}T23:59:59`),
        ],
      };
    }

    const report = await cashierReportService(where);

return res.status(200).json({

    success: true,

    ...report,

    sales: report.sales.map((sale) => ({

        id: sale.id,

        receiptNumber: sale.receiptNumber,

        customer:
            sale.Customer?.fullname ||
            "Walk-in Customer",

        amount: sale.totalAmount,

        paymentMethod: sale.paymentMethod,

        approvalStatus: sale.approvalStatus,

        saleType: sale.saleType,

        CardNumber: sale.CardNumber,

        StandTag: sale.StandTag,

        serviceProvider:
            sale.ServiceProvider?.User?.fullname || "-",

        createdAt: sale.createdAt,

    })),

});
  } catch (error) {
    console.error(
      "MY SALES REPORT ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
exports.getSingleSale = async (req, res) => {
  try {
    const { id } = req.params;

    const sale = await Sale.findByPk(id, {
      include: [
        {
          model: Customer,
          attributes: [
            "id",
            "fullname",
            "phone",
          ],
          required: false,
        },

        {
          model: User,
          as: "RecordedBy",
          attributes: [
            "id",
            "fullname",
          ],
          required: false,
        },

        {
          model: Staff,
          as: "ServiceProvider",
          required: false,
          include: [
            {
              model: User,
              attributes: [
                "id",
                "fullname",
              ],
            },
          ],
        },

        {
          model: saleItem,
          as: "SaleItems",
          include: [
            {
              model: Product,
              required: false,
            },
            {
              model: Service,
              required: false,
            },
          ],
        },
      ],
    });

    if (!sale) {
      return res.status(404).json({
        success: false,
        message: "Sale not found",
      });
    }

    return res.status(200).json({
      success: true,
      sale,
    });
  } catch (error) {
    console.error("GET SINGLE SALE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
