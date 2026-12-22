const { Op } = require("sequelize");

const Sale = require("../models/Sale");
const SaleItem = require("../models/saleItem");
const Product = require("../models/Product");
const Service = require("../models/Service");
const Customer = require("../models/Customer");
const Staff = require("../models/Staff");
const User = require("../models/User");
const SalesReturn = require("../models/SalesReturn");
const SalesReturnItem = require("../models/SalesReturnItem");
const Commission = require("../models/Commission");
const Expense = require("../models/Expense");

/**
 * ============================================================
 * COMMISSION CALCULATION HELPER
 * ============================================================
 *
 * IMPORTANT:
 *
 * This calculation MUST remain synchronized with the
 * CommissionController.
 *
 * Commission calculation:
 *
 * Original Commission
 *        ↓
 * Less returned commission
 *        ↓
 * Current Commission
 *        ↓
 * Less paid amount
 *        ↓
 * Outstanding Commission
 *
 * commissionAmount is historical.
 *
 * We NEVER recalculate an existing commission using the
 * current Service commission settings.
 * ============================================================
 */

const calculateCommission = (
    commission,
    sale
) => {

    const data =
        commission?.toJSON
            ? commission.toJSON()
            : commission;

    const saleData =
        sale?.toJSON
            ? sale.toJSON()
            : sale;

    // ==========================================================
    // BASIC DATA
    // ==========================================================

    const commissionRate =
        Number(
            data?.commissionRate || 0
        );

    const serviceId =
        Number(
            data?.ServiceId || 0
        );

    const saleItemId =
        Number(
            data?.SaleItemId || 0
        );

    const storedCommissionAmount =
        Number(
            data?.commissionAmount || 0
        );

    const paidAmount =
        Number(
            data?.paidAmount || 0
        );

    // ==========================================================
    // SALE ITEMS
    // ==========================================================

    const saleItems =
        saleData?.SaleItems || [];

    // ==========================================================
    // FIND EXACT SALE ITEM
    // ==========================================================

    let commissionSaleItem = null;

    // ----------------------------------------------------------
    // FIRST: SaleItemId
    // ----------------------------------------------------------

    if (
        saleItemId > 0
    ) {

        commissionSaleItem =
            saleItems.find(
                (item) =>
                    Number(
                        item.id || 0
                    ) === saleItemId
            ) || null;
    }

    // ----------------------------------------------------------
    // SECOND: ServiceId
    // ----------------------------------------------------------
    //
    // Legacy fallback.
    // ----------------------------------------------------------

    if (
        !commissionSaleItem &&
        serviceId > 0
    ) {

        commissionSaleItem =
            saleItems.find(
                (item) => {

                    const itemType =
                        String(
                            item.itemType || ""
                        ).toLowerCase();

                    if (
                        itemType !== "service"
                    ) {
                        return false;
                    }

                    const itemServiceId =
                        Number(
                            item.ServiceId ??
                            item.serviceId ??
                            0
                        );

                    return (
                        itemServiceId ===
                        serviceId
                    );
                }
            ) || null;
    }

    // ==========================================================
    // ORIGINAL SERVICE TOTAL
    // ==========================================================

    let originalServiceTotal = 0;

    if (
        commissionSaleItem
    ) {

        originalServiceTotal =
            Number(
                commissionSaleItem.subtotal ||
                0
            );

    } else if (
        serviceId > 0
    ) {

        /**
         * Legacy fallback.
         *
         * If there is no exact SaleItemId,
         * use matching service items.
         */

        originalServiceTotal =
            saleItems
                .filter(
                    (item) => {

                        const itemType =
                            String(
                                item.itemType || ""
                            ).toLowerCase();

                        if (
                            itemType !== "service"
                        ) {
                            return false;
                        }

                        const itemServiceId =
                            Number(
                                item.ServiceId ??
                                item.serviceId ??
                                0
                            );

                        return (
                            itemServiceId ===
                            serviceId
                        );
                    }
                )
                .reduce(
                    (
                        sum,
                        item
                    ) =>
                        sum +
                        Number(
                            item.subtotal || 0
                        ),
                    0
                );
    }

    // ==========================================================
    // ORIGINAL COMMISSION
    // ==========================================================

    let originalCommission =
        storedCommissionAmount;

    /**
     * Legacy records with zero stored commission.
     */
    if (
        originalCommission <= 0 &&
        originalServiceTotal > 0 &&
        commissionRate > 0
    ) {

        originalCommission =
            (
                originalServiceTotal *
                commissionRate
            ) / 100;
    }

    originalCommission =
        Math.max(
            originalCommission,
            0
        );

    // ==========================================================
    // APPROVED RETURNS
    // ==========================================================

    const salesReturns =
        saleData?.SalesReturns || [];

    let returnedServiceTotal = 0;

    for (
        const returnRecord of salesReturns
    ) {

        /**
         * Safety check.
         *
         * The query already requests approved returns,
         * but we still verify the status just like the
         * CommissionController logic.
         */
        if (
            String(
                returnRecord.status || ""
            ).toLowerCase() !== "approved"
        ) {
            continue;
        }

        const returnItems =
            returnRecord.ReturnItems || [];

        for (
            const returnItem of returnItems
        ) {

            const itemType =
                String(
                    returnItem.itemType || ""
                ).toLowerCase();

            if (
                itemType !== "service"
            ) {
                continue;
            }

            // ==================================================
            // RETURN SALE ITEM ID
            // ==================================================

            const returnSaleItemId =
                Number(
                    returnItem.SaleItemId ??
                    returnItem.saleItemId ??
                    0
                );

            // ==================================================
            // RETURN SERVICE ID
            // ==================================================

            const returnServiceId =
                Number(
                    returnItem.ServiceId ??
                    returnItem.serviceId ??
                    0
                );

            // ==================================================
            // EXACT SALE ITEM MATCH
            // ==================================================

            if (
                saleItemId > 0 &&
                returnSaleItemId > 0
            ) {

                if (
                    returnSaleItemId ===
                    saleItemId
                ) {

                    /**
                     * Prefer actual returned subtotal.
                     */
                    let returnedValue =
                        Number(
                            returnItem.subtotal || 0
                        );

                    /**
                     * Legacy fallback:
                     *
                     * If subtotal is unavailable,
                     * calculate using original sale item
                     * unit price.
                     */
                    if (
                        returnedValue <= 0 &&
                        commissionSaleItem
                    ) {

                        const quantity =
                            Number(
                                commissionSaleItem.quantity ||
                                0
                            );

                        const subtotal =
                            Number(
                                commissionSaleItem.subtotal ||
                                0
                            );

                        const unitPrice =
                            quantity > 0
                                ? subtotal / quantity
                                : 0;

                        returnedValue =
                            Number(
                                returnItem.quantity || 0
                            ) *
                            unitPrice;
                    }

                    returnedServiceTotal +=
                        returnedValue;
                }

                continue;
            }

            // ==================================================
            // LEGACY SERVICE ID MATCH
            // ==================================================

            if (
                serviceId > 0 &&
                returnServiceId ===
                serviceId
            ) {

                let returnedValue =
                    Number(
                        returnItem.subtotal || 0
                    );

                /**
                 * Legacy fallback when return subtotal
                 * does not exist.
                 */
                if (
                    returnedValue <= 0
                ) {

                    const matchingItems =
                        saleItems.filter(
                            (item) => {

                                const itemType =
                                    String(
                                        item.itemType || ""
                                    ).toLowerCase();

                                if (
                                    itemType !== "service"
                                ) {
                                    return false;
                                }

                                const itemServiceId =
                                    Number(
                                        item.ServiceId ??
                                        item.serviceId ??
                                        0
                                    );

                                return (
                                    itemServiceId ===
                                    serviceId
                                );
                            }
                        );

                    const totalQuantity =
                        matchingItems.reduce(
                            (
                                sum,
                                item
                            ) =>
                                sum +
                                Number(
                                    item.quantity || 0
                                ),
                            0
                        );

                    const totalSubtotal =
                        matchingItems.reduce(
                            (
                                sum,
                                item
                            ) =>
                                sum +
                                Number(
                                    item.subtotal || 0
                                ),
                            0
                        );

                    const unitPrice =
                        totalQuantity > 0
                            ? totalSubtotal /
                              totalQuantity
                            : 0;

                    returnedValue =
                        Number(
                            returnItem.quantity || 0
                        ) *
                        unitPrice;
                }

                returnedServiceTotal +=
                    returnedValue;
            }
        }
    }

    // ==========================================================
    // SAFETY CAP
    // ==========================================================

    returnedServiceTotal =
        Math.min(
            Math.max(
                returnedServiceTotal,
                0
            ),
            Math.max(
                originalServiceTotal,
                0
            )
        );

    // ==========================================================
    // REMAINING SERVICE TOTAL
    // ==========================================================

    const remainingServiceTotal =
        Math.max(
            originalServiceTotal -
            returnedServiceTotal,
            0
        );

    // ==========================================================
    // RETURNED COMMISSION
    // ==========================================================

    let returnedCommission = 0;

    if (
        originalServiceTotal > 0 &&
        originalCommission > 0 &&
        returnedServiceTotal > 0
    ) {

        returnedCommission =
            (
                returnedServiceTotal /
                originalServiceTotal
            ) *
            originalCommission;
    }

    returnedCommission =
        Math.min(
            Math.max(
                returnedCommission,
                0
            ),
            originalCommission
        );

    // ==========================================================
    // CURRENT COMMISSION
    // ==========================================================

    const currentCommission =
        Math.max(
            originalCommission -
            returnedCommission,
            0
        );

    // ==========================================================
    // EFFECTIVE PAID AMOUNT
    // ==========================================================

    /**
     * Match CommissionController.
     *
     * This does NOT change the database.
     * It only prevents paidAmount from mathematically
     * exceeding current commission when calculating
     * outstanding commission.
     */
    const effectivePaidAmount =
        Math.min(
            Math.max(
                paidAmount,
                0
            ),
            currentCommission
        );

    // ==========================================================
    // OUTSTANDING COMMISSION
    // ==========================================================

    const outstandingCommission =
        Math.max(
            currentCommission -
            effectivePaidAmount,
            0
        );

    // ==========================================================
    // SERVICE TYPE
    // ==========================================================

    const serviceType =
        commissionSaleItem?.serviceType ??
        commissionSaleItem?.ServiceType ??
        null;

    // ==========================================================
    // RESULT
    // ==========================================================

    return {

        commissionRate,

        serviceId,

        saleItemId,

        serviceType,

        originalServiceTotal,

        remainingServiceTotal,

        returnedServiceTotal,

        originalCommissionAmount:
            originalCommission,

        returnedCommissionAmount:
            returnedCommission,

        currentCommissionAmount:
            currentCommission,

        paidAmount:
            effectivePaidAmount,

        outstandingCommission,

        returned:
            returnedServiceTotal > 0,

        saleItem:
            commissionSaleItem,
    };
};


/**
 * ============================================================
 * MANAGEMENT REPORT SERVICE
 * ============================================================
 */

const managementReportService = async (
    where = {}
) => {

    // ==========================================================
    // GET SALES
    // ==========================================================

    const sales =
        await Sale.findAll({

            where,

            include: [

                // =================================================
                // CUSTOMER
                // =================================================

                {
                    model: Customer,

                    attributes: [
                        "id",
                        "fullname",
                        "phone",
                    ],

                    required: false,
                },

                // =================================================
                // RECORDED BY
                // =================================================

                {
                    model: User,

                    as: "RecordedBy",

                    attributes: [
                        "id",
                        "fullname",
                    ],

                    required: false,
                },

                // =================================================
                // SERVICE PROVIDER
                // =================================================

                {
                    model: Staff,

                    as: "ServiceProvider",

                    attributes: [
                        "id",
                        "position",
                    ],

                    required: false,

                    include: [
                        {
                            model: User,

                            attributes: [
                                "id",
                                "fullname",
                            ],

                            required: false,
                        },
                    ],
                },

                // =================================================
                // SALE ITEMS
                // =================================================

                {
                    model: SaleItem,

                    as: "SaleItems",

                    required: false,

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

                // =================================================
                // APPROVED RETURNS
                // =================================================

                {
                    model: SalesReturn,

                    required: false,

                    where: {
                        status: "approved",
                    },

                    include: [

                        {
                            model: SalesReturnItem,

                            as: "ReturnItems",

                            required: false,
                        },

                    ],
                },

            ],

            order: [
                ["transactionDate", "DESC"],
            ],
        });


    // ==========================================================
    // GET EXPENSES
    // ==========================================================

    const expenseWhere = {};

    if (where.transactionDate) {
        // Keep expense reporting on its own recorded date while sales use transactionDate.
        const filter = where.transactionDate;
        if (filter[Op.eq]) {
            const day = filter[Op.eq];
            expenseWhere.createdAt = { [Op.between]: [new Date(`${day}T00:00:00`), new Date(`${day}T23:59:59.999`)] };
        } else if (filter[Op.between]) {
            const [from, to] = filter[Op.between];
            expenseWhere.createdAt = { [Op.between]: [new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59.999`)] };
        } else if (filter[Op.gte]) {
            expenseWhere.createdAt = { [Op.gte]: new Date(`${filter[Op.gte]}T00:00:00`) };
        }
    }

    const expenses =
        await Expense.findAll({
            where: expenseWhere,
        });


    // ==========================================================
    // GET COMMISSIONS
    // ==========================================================
    //
    // We intentionally fetch Commission directly.
    //
    // This avoids depending on whether Sale has a hasOne,
    // hasMany, or aliased Commission association.
    //
    // ==========================================================

    const saleIds =
        sales.map(
            (sale) =>
                Number(sale.id)
        );


    let commissions = [];


    if (
        saleIds.length > 0
    ) {

        commissions =
            await Commission.findAll({

                where: {
                    SaleId: {
                        [Op.in]: saleIds,
                    },
                },

                order: [
                    ["createdAt", "DESC"],
                ],

            });
    }


    // ==========================================================
    // SALES MAP
    // ==========================================================

    const salesMap =
        new Map();


    sales.forEach(
        (sale) => {

            salesMap.set(
                Number(sale.id),
                sale
            );
        }
    );


    // ==========================================================
    // COMMISSIONS BY SALE
    // ==========================================================

    const commissionsBySale =
        new Map();


    commissions.forEach(
        (commission) => {

            const saleId =
                Number(
                    commission.SaleId
                );

            if (
                !commissionsBySale.has(
                    saleId
                )
            ) {

                commissionsBySale.set(
                    saleId,
                    []
                );
            }

            commissionsBySale
                .get(saleId)
                .push(commission);
        }
    );


    // ==========================================================
    // KPI VARIABLES
    // ==========================================================

    let grossSales = 0;

    let totalReturns = 0;

    let netSales = 0;

    let serviceRevenue = 0;

    let productRevenue = 0;

    let ownerProfit = 0;

    let staffShare = 0;

    let productProfit = 0;

    let cashSales = 0;

    let transferSales = 0;

    let posSales = 0;

    let mixedSales = 0;

    let totalItemsSold = 0;

    let homeServiceRevenue = 0;

    let inSalonServiceRevenue = 0;

    let ownerServiceProfit = 0;

    let totalExpenses = 0;

    const customers =
        new Set();


    // ==========================================================
    // PROCESS SALES
    // ==========================================================

    sales.forEach(
        (sale) => {

            const amount =
                Number(
                    sale.totalAmount || 0
                );


            grossSales +=
                amount;


            // ==================================================
            // CUSTOMER
            // ==================================================

            if (
                sale.CustomerId
            ) {

                customers.add(
                    sale.CustomerId
                );
            }


            // ==================================================
            // PAYMENT METHOD
            // ==================================================

            switch (
                sale.paymentMethod
            ) {

                case "cash":

                    cashSales +=
                        amount;

                    break;

                case "transfer":

                    transferSales +=
                        amount;

                    break;

                case "pos":

                    posSales +=
                        amount;

                    break;

                case "mixed":

                    mixedSales +=
                        amount;

                    break;
            }


            // ==================================================
            // APPROVED RETURNS
            // ==================================================

            const saleReturns =
                sale.SalesReturns ||
                [];


            const returnedItems =
                saleReturns.flatMap(
                    (returnRecord) =>
                        returnRecord.ReturnItems ||
                        []
                );


            // ==================================================
            // SALE ITEMS
            // ==================================================

            (
                sale.SaleItems || []
            ).forEach(
                (item) => {

                    const originalQuantity =
                        Number(
                            item.quantity || 0
                        );


                    const originalSubtotal =
                        Number(
                            item.subtotal || 0
                        );


                    // ==========================================
                    // RETURNED QUANTITY
                    // ==========================================

                    const returnedQuantity =
                        returnedItems
                            .filter(
                                (returnItem) => {

                                    // ----------------------------
                                    // SERVICE
                                    // ----------------------------

                                    if (
                                        item.itemType ===
                                        "service"
                                    ) {

                                        return (
                                            String(
                                                returnItem.itemType ||
                                                ""
                                            ).toLowerCase() ===
                                            "service" &&

                                            Number(
                                                returnItem.ServiceId ??
                                                returnItem.serviceId ??
                                                0
                                            ) ===
                                            Number(
                                                item.ServiceId ??
                                                item.serviceId ??
                                                0
                                            )
                                        );
                                    }


                                    // ----------------------------
                                    // PRODUCT
                                    // ----------------------------

                                    if (
                                        item.itemType ===
                                        "product"
                                    ) {

                                        return (
                                            String(
                                                returnItem.itemType ||
                                                ""
                                            ).toLowerCase() ===
                                            "product" &&

                                            Number(
                                                returnItem.ProductId ??
                                                returnItem.productId ??
                                                0
                                            ) ===
                                            Number(
                                                item.ProductId ??
                                                item.productId ??
                                                0
                                            )
                                        );
                                    }


                                    return false;
                                }
                            )
                            .reduce(
                                (
                                    sum,
                                    returnItem
                                ) =>
                                    sum +
                                    Number(
                                        returnItem.quantity ||
                                        0
                                    ),
                                0
                            );


                    // ==========================================
                    // REMAINING QUANTITY
                    // ==========================================

                    const remainingQuantity =
                        Math.max(
                            originalQuantity -
                            returnedQuantity,
                            0
                        );


                    // ==========================================
                    // UNIT PRICE
                    // ==========================================

                    const unitPrice =
                        originalQuantity > 0
                            ? originalSubtotal /
                              originalQuantity
                            : 0;


                    // ==========================================
                    // REMAINING SUBTOTAL
                    // ==========================================

                    const remainingSubtotal =
                        remainingQuantity *
                        unitPrice;


                    totalItemsSold +=
                        remainingQuantity;


                    // ==========================================
                    // SERVICE REVENUE
                    // ==========================================

                    if (
                        String(
                            item.itemType || ""
                        ).toLowerCase() ===
                        "service"
                    ) {

                        serviceRevenue +=
                            remainingSubtotal;
                    }


                    // ==========================================
                    // PRODUCT REVENUE
                    // ==========================================

                    if (
                        String(
                            item.itemType || ""
                        ).toLowerCase() ===
                        "product"
                    ) {

                        const costPrice =
                            Number(
                                item.Product
                                    ?.costPrice || 0
                            );


                        productRevenue +=
                            remainingSubtotal;


                        productProfit +=
                            (
                                unitPrice -
                                costPrice
                            ) *
                            remainingQuantity;
                    }
                }
            );
        }
    );


    // ==========================================================
    // COMMISSION CALCULATION
    // ==========================================================
    //
    // This section now uses the same calculateCommission()
    // algorithm as CommissionController.
    //
    // ==========================================================

    let commissionServiceRevenue = 0;

    /**
     * Prevent the same SaleItem's service revenue from being
     * counted more than once when multiple commission records
     * reference the same SaleItem.
     */
    const countedServiceItems =
        new Set();


    /**
     * Store formatted commission data against each sale.
     */
    const formattedCommissionsBySale =
        new Map();


    commissions.forEach(
        (commission) => {

            const sale =
                salesMap.get(
                    Number(
                        commission.SaleId
                    )
                );


            if (
                !sale
            ) {
                return;
            }


            // ==================================================
            // CALCULATE USING COMMISSION CONTROLLER LOGIC
            // ==================================================

            const calculated =
                calculateCommission(
                    commission,
                    sale
                );


            // ==================================================
            // ORIGINAL COMMISSION DATA
            // ==================================================

            const commissionData =
                commission?.toJSON
                    ? commission.toJSON()
                    : commission;


            // ==================================================
            // FORMAT COMMISSION
            // ==================================================

            const formattedCommission = {

                ...commissionData,

                ServiceId:
                    calculated.serviceId ||
                    null,

                SaleItemId:
                    calculated.saleItemId ||
                    null,

                serviceType:
                    calculated.serviceType,

                serviceItemCount:
                    calculated.saleItem
                        ? 1
                        : 0,

                originalServiceTotal:
                    Number(
                        calculated
                            .originalServiceTotal
                            .toFixed(2)
                    ),

                remainingServiceTotal:
                    Number(
                        calculated
                            .remainingServiceTotal
                            .toFixed(2)
                    ),

                returnedServiceTotal:
                    Number(
                        calculated
                            .returnedServiceTotal
                            .toFixed(2)
                    ),

                originalCommissionAmount:
                    Number(
                        calculated
                            .originalCommissionAmount
                            .toFixed(2)
                    ),

                returnedCommissionAmount:
                    Number(
                        calculated
                            .returnedCommissionAmount
                            .toFixed(2)
                    ),

                currentCommissionAmount:
                    Number(
                        calculated
                            .currentCommissionAmount
                            .toFixed(2)
                    ),

                /**
                 * IMPORTANT:
                 *
                 * Same compatibility behavior as
                 * CommissionController.
                 *
                 * commissionAmount represents CURRENT
                 * commission after approved returns.
                 */
                commissionAmount:
                    Number(
                        calculated
                            .currentCommissionAmount
                            .toFixed(2)
                    ),

                paidAmount:
                    Number(
                        calculated
                            .paidAmount
                            .toFixed(2)
                    ),

                outstandingCommission:
                    Number(
                        calculated
                            .outstandingCommission
                            .toFixed(2)
                    ),

                returned:
                    calculated.returned,
            };


            // ==================================================
            // SAVE BY SALE
            // ==================================================

            const saleId =
                Number(
                    commission.SaleId
                );


            if (
                !formattedCommissionsBySale.has(
                    saleId
                )
            ) {

                formattedCommissionsBySale.set(
                    saleId,
                    []
                );
            }


            formattedCommissionsBySale
                .get(saleId)
                .push(
                    formattedCommission
                );


            // ==================================================
            // STAFF SHARE
            // ==================================================
            //
            // Management Report Staff Share is the PENDING
            // commission amount.
            //
            // This matches the Pending Commission concept
            // on the Commission page.
            //
            // ==================================================

            const commissionStatus =
                String(
                    commission.status || ""
                ).toLowerCase();


            if (
                commissionStatus ===
                "pending"
            ) {

                staffShare +=
                    calculated.currentCommissionAmount;
            }


            // ==================================================
            // COUNT SERVICE REVENUE ONCE
            // ==================================================

            let serviceKey = null;


            if (
                calculated.saleItemId > 0
            ) {

                serviceKey =
                    `saleItem-${calculated.saleItemId}`;

            } else if (
                calculated.serviceId > 0
            ) {

                serviceKey =
                    `sale-${commission.SaleId}-service-${calculated.serviceId}`;
            }


            if (
                serviceKey &&
                !countedServiceItems.has(
                    serviceKey
                )
            ) {

                countedServiceItems.add(
                    serviceKey
                );


                commissionServiceRevenue +=
                    calculated.remainingServiceTotal;


                // ==============================================
                // HOME SERVICE
                // ==============================================

                if (
                    calculated.commissionRate ===
                    50
                ) {

                    homeServiceRevenue +=
                        calculated.remainingServiceTotal;
                }


                // ==============================================
                // IN-SALON SERVICE
                // ==============================================

                else if (
                    calculated.commissionRate ===
                    30
                ) {

                    inSalonServiceRevenue +=
                        calculated.remainingServiceTotal;
                }
            }
        }
    );


    // ==========================================================
    // ATTACH COMMISSIONS TO SALES
    // ==========================================================
    //
    // The Report UI can now use:
    //
    // sale.Commissions
    //
    // instead of trying to calculate commission itself.
    //
    // We also expose sale.Commission for backward compatibility.
    //
    // ==========================================================

    sales.forEach(
        (sale) => {

            const saleId =
                Number(
                    sale.id
                );


            const saleCommissions =
                formattedCommissionsBySale.get(
                    saleId
                ) || [];


            sale.setDataValue(
                "Commissions",
                saleCommissions
            );


            /**
             * Backward compatibility.
             *
             * If old UI code still accesses:
             *
             * sale.Commission
             *
             * it will receive the first commission.
             *
             * The Report UI should eventually move to
             * sale.Commissions because a sale can contain
             * multiple commission records.
             */
            sale.setDataValue(
                "Commission",
                saleCommissions.length > 0
                    ? saleCommissions[0]
                    : null
            );
        }
    );


    // ==========================================================
    // OWNER SERVICE PROFIT
    // ==========================================================
    //
    // Keep the existing Management Report behavior:
    //
    // Remaining commissioned service revenue
    //        -
    // Pending staff share
    //
    // ==========================================================

    ownerServiceProfit =
        commissionServiceRevenue -
        staffShare;


    // ==========================================================
    // EXPENSES
    // ==========================================================

    totalExpenses =
        expenses.reduce(
            (
                sum,
                expense
            ) =>
                sum +
                Number(
                    expense.amount || 0
                ),
            0
        );


    // ==========================================================
    // TOTAL RETURNS
    // ==========================================================
    //
    // IMPORTANT:
    //
    // Only returns belonging to the sales in this report
    // are included.
    //
    // This prevents a return from another date/report period
    // from affecting this report.
    //
    // ==========================================================

    totalReturns =
        sales.reduce(
            (
                sum,
                sale
            ) => {

                const saleReturns =
                    sale.SalesReturns || [];


                return (
                    sum +
                    saleReturns.reduce(
                        (
                            returnSum,
                            returnRecord
                        ) =>
                            returnSum +
                            Number(
                                returnRecord.totalRefund ||
                                0
                            ),
                        0
                    )
                );
            },
            0
        );


    // ==========================================================
    // NET SALES
    // ==========================================================

    netSales =
        grossSales -
        totalReturns;


    // ==========================================================
    // OWNER PROFIT
    // ==========================================================

    ownerProfit =
        productProfit +
        ownerServiceProfit;


    // ==========================================================
    // NET PROFIT
    // ==========================================================

    const netProfit =
        ownerProfit -
        totalExpenses;


    // ==========================================================
    // AVERAGE SALE
    // ==========================================================

    const averageSale =
        sales.length > 0
            ? netSales /
              sales.length
            : 0;


    // ==========================================================
    // FINAL REPORT
    // ==========================================================

    return {

        grossSales,

        totalReturns,

        netSales,

        totalTransactions:
            sales.length,

        customersServed:
            customers.size,

        itemsSold:
            totalItemsSold,

        averageSale:
            Number(
                averageSale.toFixed(2)
            ),

        cashSales,

        transferSales,

        posSales,

        mixedSales,

        serviceRevenue,

        productRevenue,

        homeServiceRevenue,

        inSalonServiceRevenue,

        /**
         * IMPORTANT:
         *
         * Staff Share = CURRENT PENDING COMMISSION.
         *
         * This now uses the same commission calculation
         * as CommissionController.
         */
        staffShare:
            Number(
                staffShare.toFixed(2)
            ),

        ownerServiceProfit:
            Number(
                ownerServiceProfit.toFixed(2)
            ),

        ownerProfit:
            Number(
                ownerProfit.toFixed(2)
            ),

        totalExpenses,

        netProfit:
            Number(
                netProfit.toFixed(2)
            ),

        productProfit,

        /**
         * Sales now contain:
         *
         * sale.Commissions
         *
         * and for backward compatibility:
         *
         * sale.Commission
         */
        sales,
    };
};


module.exports =
    managementReportService;