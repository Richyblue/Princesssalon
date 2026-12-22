const { Op } = require("sequelize");

const Sale = require("../models/Sale");
const SaleItem = require("../models/saleItem");
const Product = require("../models/Product");
const Service = require("../models/Service");
const Customer = require("../models/Customer");
const Staff = require("../models/Staff");
const User = require("../models/User");
const SalesReturn = require("../models/SalesReturn");

const cashierReportService = async (where = {}) => {

    const sales = await Sale.findAll({

        where,

        // The My Sales screen only needs summary fields. Selecting
        // these columns avoids transferring full Sale rows.
        attributes: [
            "id",
            "receiptNumber",
            "totalAmount",
            "paymentMethod",
            "approvalStatus",
            "saleType",
            "CardNumber",
            "StandTag",
            "CustomerId",
            "RecordedById",
            "ServiceProviderId",
            "createdAt",
            "transactionDate",
        ],
    
        include: [
    
            {
                model: Customer,
                attributes: [
                    "id",
                    "fullname",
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
                model: SaleItem,
                as: "SaleItems",
                attributes: [
                    "id",
                    "SaleId",
                    "quantity",
                    "subtotal",
                    "itemType",
                ],
                // Sale items are loaded in a separate query to prevent
                // row multiplication with customer/provider joins.
                separate: true,
                required: false,
            },
    
        ],
    
        order: [["transactionDate", "DESC"], ["createdAt", "DESC"]],
    
    });
    /*
    RETURNS
    */

 

    let grossSales = 0;

    let totalReturns = 0;

    let netSales = 0;

    let totalServiceSales = 0;

    let cashSales = 0;

    let transferSales = 0;

    let posSales = 0;

    let mixedSales = 0;

    let totalItemsSold = 0;

    const customers = new Set();

       /*
RETURNS
*/

const returnWhere = {
    status: "approved",
};

if (where.transactionDate) {
    // Convert DATEONLY report bounds to full-day timestamps for recorded refund dates.
    const filter = where.transactionDate;
    if (filter[Op.eq]) {
        const day = filter[Op.eq];
        returnWhere.createdAt = { [Op.between]: [new Date(`${day}T00:00:00`), new Date(`${day}T23:59:59.999`)] };
    } else if (filter[Op.between]) {
        const [from, to] = filter[Op.between];
        returnWhere.createdAt = { [Op.between]: [new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59.999`)] };
    } else if (filter[Op.gte]) {
        returnWhere.createdAt = { [Op.gte]: new Date(`${filter[Op.gte]}T00:00:00`) };
    }
}

const returns = await SalesReturn.findAll({

    where: returnWhere,

    attributes: ["id", "SaleId", "totalRefund", "createdAt"],

    include: [
        {
            model: Sale,

            where: where.RecordedById
                ? { RecordedById: where.RecordedById }
                : {},

            attributes: [],
        },
    ],
});

// Don't redeclare it
totalReturns = returns.reduce(
    (sum, item) => sum + Number(item.totalRefund || 0),
    0
);

    sales.forEach((sale) => {

        const amount = Number(sale.totalAmount || 0);

        grossSales += amount;

        if (sale.CustomerId) {

            customers.add(sale.CustomerId);

        }

        switch (sale.paymentMethod) {

            case "cash":
                cashSales += amount;
                break;

            case "transfer":
                transferSales += amount;
                break;

            case "pos":
                posSales += amount;
                break;

            case "mixed":
                mixedSales += amount;
                break;

        }

        (sale.SaleItems || []).forEach((item) => {

            totalItemsSold += Number(item.quantity || 0);

            if (item.itemType === "service") {

                totalServiceSales += Number(item.subtotal || 0);

            }

        });

    });

    totalReturns = returns.reduce(

        (sum, item) => sum + Number(item.totalRefund || 0),

        0

    );

    netSales = grossSales - totalReturns;

    const averageSale =

        sales.length > 0

            ? netSales / sales.length

            : 0;

            return {

                grossSales,
            
                totalReturns,
            
                netSales,
            
                totalTransactions: sales.length,
            
                customersServed: customers.size,
            
                itemsSold: totalItemsSold,
            
                averageSale: Number(
                    averageSale.toFixed(2)
                ),
            
                cashSales,
            
                transferSales,
            
                posSales,
            
                mixedSales,
            
                totalServiceSales,
            
                sales: sales || [],
            
            };
};

module.exports = cashierReportService;