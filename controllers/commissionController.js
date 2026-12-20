const Commission = require('../models/Commission')
const Staff = require('../models/Staff')
const User = require('../models/User')
const Sale = require('../models/Sale')
const SaleItem = require('../models/saleItem')
const SalesReturn = require('../models/SalesReturn')
const SalesReturnItem = require('../models/SalesReturnItem')

// ADDED: approved staff-penalty deduction support
const StaffPenalty = require('../models/StaffPenalty')
const { applyApprovedPenalties } = require('../service/staffPenaltyDeductionService')

/**
 * ============================================================
 * COMMISSION CALCULATION HELPER
 * ============================================================
 *
 * This is the SINGLE source of truth for commission calculation.
 *
 * Every commission represents ONE staff commission for ONE
 * service SaleItem.
 *
 * Calculation:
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
 * IMPORTANT:
 *
 * commissionAmount is historical.
 *
 * We NEVER recalculate the commission using the current
 * Service commission settings.
 *
 * ============================================================
 */

const calculateCommission = (
  commission,
  sale
) => {

  const data =
    commission?.toJSON
      ? commission.toJSON()
      : commission

  const saleData =
    sale?.toJSON
      ? sale.toJSON()
      : sale

  // ============================================================
  // BASIC DATA
  // ============================================================

  const commissionRate =
    Number(
      data?.commissionRate || 0
    )

  const serviceId =
    Number(
      data?.ServiceId || 0
    )

  const saleItemId =
    Number(
      data?.SaleItemId || 0
    )

  const storedCommissionAmount =
    Number(
      data?.commissionAmount || 0
    )

  const paidAmount =
    Number(
      data?.paidAmount || 0
    )

  // ============================================================
  // SALE ITEMS
  // ============================================================

  const saleItems =
    saleData?.SaleItems || []

  // ============================================================
  // FIND EXACT SALE ITEM
  // ============================================================

  let commissionSaleItem = null

  // ------------------------------------------------------------
  // FIRST: SaleItemId
  // ------------------------------------------------------------

  if (saleItemId > 0) {

    commissionSaleItem =
      saleItems.find(
        (item) =>
          Number(item.id || 0) ===
          saleItemId
      ) || null

  }

  // ------------------------------------------------------------
  // SECOND: ServiceId
  // ------------------------------------------------------------
  //
  // Used only for old/legacy commission records.
  //
  // ------------------------------------------------------------

  if (
    !commissionSaleItem &&
    serviceId > 0
  ) {

    commissionSaleItem =
      saleItems.find(
        (item) => {

          const itemType =
            String(
              item.itemType || ''
            ).toLowerCase()

          if (
            itemType !== 'service'
          ) {
            return false
          }

          const itemServiceId =
            Number(
              item.ServiceId ??
              item.serviceId ??
              0
            )

          return (
            itemServiceId ===
            serviceId
          )
        }
      ) || null

  }

  // ============================================================
  // ORIGINAL SERVICE TOTAL
  // ============================================================

  let originalServiceTotal = 0

  if (
    commissionSaleItem
  ) {

    originalServiceTotal =
      Number(
        commissionSaleItem.subtotal ||
        0
      )

  } else if (
    serviceId > 0
  ) {

    /*
     * Legacy fallback.
     *
     * If there is no exact SaleItemId, use the matching
     * service items.
     */

    originalServiceTotal =
      saleItems
        .filter(
          (item) => {

            const itemType =
              String(
                item.itemType || ''
              ).toLowerCase()

            if (
              itemType !== 'service'
            ) {
              return false
            }

            const itemServiceId =
              Number(
                item.ServiceId ??
                item.serviceId ??
                0
              )

            return (
              itemServiceId ===
              serviceId
            )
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
        )

  }

  // ============================================================
  // ORIGINAL COMMISSION
  // ============================================================
  //
  // Stored commission amount ALWAYS wins.
  //
  // Historical legacy records with a zero amount may use
  // the historical commissionRate as a fallback.
  //
  // ============================================================

  let originalCommission =
    storedCommissionAmount

  if (
    originalCommission <= 0 &&
    originalServiceTotal > 0 &&
    commissionRate > 0
  ) {

    originalCommission =
      (
        originalServiceTotal *
        commissionRate
      ) / 100

  }

  originalCommission =
    Math.max(
      originalCommission,
      0
    )

  // ============================================================
  // APPROVED RETURNS
  // ============================================================

  const salesReturns =
    saleData?.SalesReturns || []

  let returnedServiceTotal = 0

  for (
    const returnRecord of salesReturns
  ) {

    const returnItems =
      returnRecord.ReturnItems || []

    for (
      const returnItem of returnItems
    ) {

      const itemType =
        String(
          returnItem.itemType || ''
        ).toLowerCase()

      if (
        itemType !== 'service'
      ) {
        continue
      }

      // ========================================================
      // RETURN SALE ITEM ID
      // ========================================================

      const returnSaleItemId =
        Number(
          returnItem.SaleItemId ??
          returnItem.saleItemId ??
          0
        )

      // ========================================================
      // RETURN SERVICE ID
      // ========================================================

      const returnServiceId =
        Number(
          returnItem.ServiceId ??
          returnItem.serviceId ??
          0
        )

      // ========================================================
      // EXACT SALE ITEM MATCH
      // ========================================================

      if (
        saleItemId > 0 &&
        returnSaleItemId > 0
      ) {

        if (
          returnSaleItemId ===
          saleItemId
        ) {

          /*
           * Use subtotal when it exists.
           *
           * This is preferable because it represents the
           * actual returned value.
           */

          let returnedValue =
            Number(
              returnItem.subtotal || 0
            )

          /*
           * Legacy return records may have quantity but
           * no subtotal.
           */

          if (
            returnedValue <= 0 &&
            commissionSaleItem
          ) {

            const quantity =
              Number(
                commissionSaleItem.quantity ||
                0
              )

            const subtotal =
              Number(
                commissionSaleItem.subtotal ||
                0
              )

            const unitPrice =
              quantity > 0
                ? subtotal / quantity
                : 0

            returnedValue =
              Number(
                returnItem.quantity || 0
              ) *
              unitPrice

          }

          returnedServiceTotal +=
            returnedValue
        }

        continue
      }

      // ========================================================
      // LEGACY SERVICE MATCH
      // ========================================================

      if (
        serviceId > 0 &&
        returnServiceId ===
        serviceId
      ) {

        let returnedValue =
          Number(
            returnItem.subtotal || 0
          )

        /*
         * Legacy fallback if subtotal is not available.
         */

        if (
          returnedValue <= 0
        ) {

          const matchingItems =
            saleItems.filter(
              (item) => {

                const itemType =
                  String(
                    item.itemType || ''
                  ).toLowerCase()

                if (
                  itemType !== 'service'
                ) {
                  return false
                }

                const itemServiceId =
                  Number(
                    item.ServiceId ??
                    item.serviceId ??
                    0
                  )

                return (
                  itemServiceId ===
                  serviceId
                )
              }
            )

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
            )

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
            )

          const unitPrice =
            totalQuantity > 0
              ? totalSubtotal /
                totalQuantity
              : 0

          returnedValue =
            Number(
              returnItem.quantity || 0
            ) *
            unitPrice

        }

        returnedServiceTotal +=
          returnedValue

      }

    }

  }

  // ============================================================
  // SAFETY CAP
  // ============================================================

  returnedServiceTotal =
    Math.min(
      Math.max(
        returnedServiceTotal,
        0
      ),
      originalServiceTotal
    )

  // ============================================================
  // REMAINING SERVICE TOTAL
  // ============================================================

  const remainingServiceTotal =
    Math.max(
      originalServiceTotal -
      returnedServiceTotal,
      0
    )

  // ============================================================
  // RETURNED COMMISSION
  // ============================================================
  //
  // Commission is reduced proportionally according to the
  // percentage of service value returned.
  //
  // ============================================================

  let returnedCommission = 0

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
      originalCommission

  }

  returnedCommission =
    Math.min(
      Math.max(
        returnedCommission,
        0
      ),
      originalCommission
    )

  // ============================================================
  // CURRENT COMMISSION
  // ============================================================

  const currentCommission =
    Math.max(
      originalCommission -
      returnedCommission,
      0
    )

  // ============================================================
  // NORMALIZE PAID AMOUNT
  // ============================================================
  //
  // Never allow paid amount to mathematically exceed the
  // current commission when calculating outstanding.
  //
  // We do NOT modify the database value here.
  //
  // ============================================================

  const effectivePaidAmount =
    Math.min(
      Math.max(
        paidAmount,
        0
      ),
      currentCommission
    )

  // ============================================================
  // OUTSTANDING COMMISSION
  // ============================================================

  const outstandingCommission =
    Math.max(
      currentCommission -
      effectivePaidAmount,
      0
    )

  // ============================================================
  // SERVICE TYPE
  // ============================================================

  const serviceType =
    commissionSaleItem?.serviceType ??
    commissionSaleItem?.ServiceType ??
    null

  // ============================================================
  // RETURN RESULT
  // ============================================================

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

  }

}

/**
 * ============================================================
 * GET COMMISSIONS
 * ============================================================
 *
 * IMPORTANT:
 *
 * The frontend should use:
 *
 * currentCommissionAmount
 * ------------------------
 * Total commission currently earned after returns.
 *
 * outstandingCommission
 * ---------------------
 * Amount still owed to the staff after payments.
 *
 * paidAmount
 * ----------
 * Amount already paid.
 *
 * ============================================================
 */

exports.getCommissions = async (
  req,
  res
) => {

  try {

    // ========================================================
    // FILTER
    // ========================================================

    const where = {}

    if (
      req.query.status
    ) {

      where.status =
        req.query.status

    }

    // ========================================================
    // GET COMMISSIONS
    // ========================================================

    const commissions =
      await Commission.findAll({

        where,

        include: [

          // ==================================================
          // STAFF
          // ==================================================

          {
            model: Staff,
            as: 'Staff',
            required: false,
            attributes: ['id'],
            include: [{
                model: User,
                as: 'User',
                required: false,
                attributes: ['id', 'fullname']
            }]
        },
          // ==================================================
          // SALE
          // ==================================================

          {
            model: Sale,

            as: 'Sale',

            required: false,

            include: [

              // ==============================================
              // SALE ITEMS
              // ==============================================

              {
                model: SaleItem,

                as: 'SaleItems',

                required: false,
              },

              // ==============================================
              // APPROVED RETURNS
              // ==============================================

              {
                model: SalesReturn,

                required: false,

                where: {
                  status: 'approved',
                },

                include: [

                  {
                    model: SalesReturnItem,

                    as: 'ReturnItems',

                    required: false,
                  },

                ],
              },

            ],
          },

          // ==================================================
          // EXACT SALE ITEM
          // ==================================================

          {
            model: SaleItem,

            as: 'SaleItem',

            required: false,
          },

        ],

        order: [
          ['createdAt', 'DESC'],
        ],

      })

    // ========================================================
    // FORMAT COMMISSIONS
    // ========================================================

    const formattedCommissions =
      commissions.map(
        (commission) => {

          const data =
            commission.toJSON()

          const calculated =
            calculateCommission(
              commission,
              data.Sale
            )

          

            const saleData = data.Sale
            ? {
                id: data.Sale.id,
                receiptNumber: data.Sale.receiptNumber,
                ReceiptNumber: data.Sale.ReceiptNumber,
                status: data.Sale.status,
            }
            : null;
        
        return {
            // Keep the commission's original fields
            ...data,
        
            // Replace the large nested Sale object
            Sale: saleData,
        
            // Keep the direct SaleItem association
            SaleItem: data.SaleItem || null,
        
            // Preserve the staff information used by the frontend
            Staff: data.Staff || null,
        
            // Preserve calculated service information
            ServiceId: calculated.serviceId || null,
            SaleItemId: calculated.saleItemId || null,
            serviceType: calculated.serviceType,
            serviceItemCount: calculated.saleItem ? 1 : 0,
        
            originalServiceTotal: Number(
                calculated.originalServiceTotal.toFixed(2)
            ),
        
            remainingServiceTotal: Number(
                calculated.remainingServiceTotal.toFixed(2)
            ),
        
            returnedServiceTotal: Number(
                calculated.returnedServiceTotal.toFixed(2)
            ),
        
            originalCommissionAmount: Number(
                calculated.originalCommissionAmount.toFixed(2)
            ),
        
            returnedCommissionAmount: Number(
                calculated.returnedCommissionAmount.toFixed(2)
            ),
        
            currentCommissionAmount: Number(
                calculated.currentCommissionAmount.toFixed(2)
            ),
        
            commissionAmount: Number(
                calculated.currentCommissionAmount.toFixed(2)
            ),
        
            paidAmount: Number(
                calculated.paidAmount.toFixed(2)
            ),
        
            outstandingCommission: Number(
                calculated.outstandingCommission.toFixed(2)
            ),
        
            returned: calculated.returned
        };          }

      
      )

      console.log('[COMMISSION DIAGNOSTIC] Checking response records');

let totalBytes = 0;
let largestRecord = {
    id: null,
    bytes: 0
};

for (const commission of formattedCommissions) {
    try {
        const json = JSON.stringify(commission);
        const bytes = Buffer.byteLength(json, 'utf8');

        totalBytes += bytes;

        if (bytes > largestRecord.bytes) {
            largestRecord = {
                id: commission.id,
                bytes
            };
        }
    } catch (error) {
        console.error('[COMMISSION SERIALIZATION FAILURE]', {
            commissionId: commission.id,
            error: error.message
        });

        throw error;
    }
}

console.log('[COMMISSION DIAGNOSTIC RESULT]', {
    records: formattedCommissions.length,
    totalMB: (totalBytes / 1024 / 1024).toFixed(2),
    largestRecordId: largestRecord.id,
    largestRecordKB: (largestRecord.bytes / 1024).toFixed(2)
});

console.log("[COMMISSION PAYLOAD BREAKDOWN]");

const propertySizes = {};
const largestRecords = [];

for (const commission of formattedCommissions) {
    const recordSizes = {};

    for (const [key, value] of Object.entries(commission)) {
        try {
            const json = JSON.stringify(value);
            const size = Buffer.byteLength(json || "", "utf8");

            propertySizes[key] = (propertySizes[key] || 0) + size;
            recordSizes[key] = size;
        } catch (error) {
            console.error("[PROPERTY SERIALIZATION ERROR]", {
                commissionId: commission.id,
                property: key,
                error: error.message
            });
        }
    }

    largestRecords.push({
        id: commission.id,
        totalKB: Object.values(recordSizes).reduce(
            (sum, size) => sum + size, 0
        ) / 1024,
        properties: Object.entries(recordSizes)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([key, size]) => ({
                field: key,
                sizeKB: Number((size / 1024).toFixed(2))
            }))
    });
}

console.log(
    "[COMMISSION FIELD SIZES]",
    Object.entries(propertySizes)
        .sort((a, b) => b[1] - a[1])
        .map(([field, bytes]) => ({
            field,
            totalMB: Number((bytes / 1024 / 1024).toFixed(2))
        }))
);

console.log(
    "[TOP 5 LARGEST COMMISSION RECORDS]",
    largestRecords
        .sort((a, b) => b.totalKB - a.totalKB)
        .slice(0, 5)
);

    // ADDED: approved penalty balance for KPI display (not yet deducted)
    const approvedPenaltyRows = await StaffPenalty.findAll({
      where: { status: 'approved', deductionSource: 'commission' },
      attributes: ['penaltyAmount', 'deductedAmount'],
    })

    const approvedPenaltyTotal = approvedPenaltyRows.reduce((sum, penalty) => {
      const remaining = Math.max(
        Number(penalty.penaltyAmount || 0) - Number(penalty.deductedAmount || 0),
        0
      )
      return sum + remaining
    }, 0)

    // ========================================================
    // SUMMARY
    // ========================================================
    //
    // This summary uses outstandingCommission rather than
    // status so the KPI remains mathematically correct.
    //
    // ========================================================

    const totalCommission =
      formattedCommissions.reduce(
        (
          sum,
          commission
        ) =>
          sum +
          Number(
            commission.currentCommissionAmount ||
            0
          ),
        0
      )

    const totalPaid =
      formattedCommissions.reduce(
        (
          sum,
          commission
        ) =>
          sum +
          Number(
            commission.paidAmount ||
            0
          ),
        0
      )

    const totalOutstanding =
      formattedCommissions.reduce(
        (
          sum,
          commission
        ) =>
          sum +
          Number(
            commission.outstandingCommission ||
            0
          ),
        0
      )

    // ========================================================
    // RESPONSE
    // ========================================================

    return res.status(200).json({

      success: true,

      commissions:
        formattedCommissions,

      summary: {

        totalCommission:
          Number(
            totalCommission.toFixed(2)
          ),

        totalPaid:
          Number(
            totalPaid.toFixed(2)
          ),

        totalOutstanding:
          Number(
            totalOutstanding.toFixed(2)
          ),

        // ADDED: penalties awaiting deduction at commission payout
        approvedPenaltyTotal: Number(approvedPenaltyTotal.toFixed(2)),
        estimatedNetOutstanding: Number(
          Math.max(totalOutstanding - approvedPenaltyTotal, 0).toFixed(2)
        ),

      },

    })

  } catch (error) {

    console.error(
      'GET COMMISSIONS ERROR:',
      error
    )

    return res.status(500).json({

      success: false,

      message:
        error.message,

    })

  }

}

/**
 * ============================================================
 * MARK COMMISSION AS PAID
 * ============================================================
 *
 * IMPORTANT:
 *
 * This endpoint calculates the CURRENT outstanding commission
 * before allowing payment.
 *
 * It prevents:
 *
 * - Overpayment
 * - Double payment
 * - Paying a returned commission amount
 *
 * ============================================================
 */

exports.markAsPaid = async (
  req,
  res
) => {

  try {

    // ========================================================
    // FIND COMMISSION
    // ========================================================

    const commission =
      await Commission.findByPk(
        req.params.id,
        {
          include: [
            {
              model: Sale,

              as: 'Sale',

              required: false,

              include: [

                {
                  model: SaleItem,

                  as: 'SaleItems',

                  required: false,
                },

                {
                  model: SalesReturn,

                  required: false,

                  where: {
                    status: 'approved',
                  },

                  include: [

                    {
                      model: SalesReturnItem,

                      as: 'ReturnItems',

                      required: false,
                    },

                  ],
                },

              ],
            },
          ],
        }
      )

    if (!commission) {

      return res.status(404).json({

        success: false,

        message:
          'Commission not found',

      })

    }

    // ========================================================
    // CALCULATE CURRENT COMMISSION
    // ========================================================

    const calculated =
      calculateCommission(
        commission,
        commission.Sale
      )

    // ========================================================
    // CURRENT OUTSTANDING
    // ========================================================

    const outstanding =
      Number(
        calculated.outstandingCommission ||
        0
      )

    // ========================================================
    // ALREADY FULLY PAID
    // ========================================================

    if (
      outstanding <= 0
    ) {

      return res.status(400).json({

        success: false,

        message:
          'There is no outstanding commission to pay.',

        outstandingCommission:
          0,

      })

    }

    // ========================================================
    // REQUESTED PAYMENT
    // ========================================================

    let requestedAmount

    if (
      req.body &&
      req.body.amount !== undefined
    ) {

      requestedAmount =
        Number(
          req.body.amount
        )

    } else {

      requestedAmount =
        outstanding

    }

    // ========================================================
    // VALIDATE PAYMENT
    // ========================================================

    if (
      !Number.isFinite(
        requestedAmount
      ) ||
      requestedAmount <= 0
    ) {

      return res.status(400).json({

        success: false,

        message:
          'Invalid commission payment amount.',

      })

    }

    // ========================================================
    // PREVENT OVERPAYMENT
    // ========================================================

    if (
      requestedAmount >
      outstanding
    ) {

      return res.status(400).json({

        success: false,

        message:
          `Payment amount cannot exceed the outstanding commission of ₦${outstanding.toLocaleString()}.`,

        outstandingCommission:
          outstanding,

      })

    }

    // ADDED: automatically offset approved penalties against this payout.
    // Commission paidAmount remains the gross amount settled (cash + penalty offset).
    const penaltyDeduction = await applyApprovedPenalties(
      commission.StaffId,
      requestedAmount
    )
    const netPayoutAmount = Math.max(requestedAmount - penaltyDeduction.totalDeducted, 0)

    // ========================================================
    // EXISTING PAID AMOUNT
    // ========================================================

    const existingPaidAmount =
      Number(
        commission.paidAmount || 0
      )

    const newPaidAmount =
      existingPaidAmount +
      requestedAmount

    // ========================================================
    // DETERMINE STATUS
    // ========================================================

    const remainingAfterPayment =
      Math.max(
        outstanding -
        requestedAmount,
        0
      )

    const newStatus =
      remainingAfterPayment <= 0
        ? 'paid'
        : 'pending'

    // ========================================================
    // UPDATE COMMISSION
    // ========================================================

    await commission.update({

      status:
        newStatus,

      paidAmount:
        newPaidAmount,

      paidAt:
        newStatus === 'paid'
          ? new Date()
          : commission.paidAt,

    })

    // ========================================================
    // RESPONSE
    // ========================================================

    return res.status(200).json({

      success: true,

      message:
        newStatus === 'paid'
          ? 'Commission paid successfully'
          : 'Commission payment recorded successfully',

      commission: {

        id:
          commission.id,

        status:
          newStatus,

        originalCommissionAmount:
          Number(
            calculated.originalCommissionAmount
          ),

        currentCommissionAmount:
          Number(
            calculated.currentCommissionAmount
          ),

        paidAmount:
          Number(
            newPaidAmount
          ),

        // ADDED: transparent gross/net payout breakdown
        grossPayoutAmount: Number(requestedAmount.toFixed(2)),
        penaltyDeducted: Number(penaltyDeduction.totalDeducted.toFixed(2)),
        netPayoutAmount: Number(netPayoutAmount.toFixed(2)),
        penaltyDeductions: penaltyDeduction.items,

        outstandingCommission:
          Number(
            remainingAfterPayment
          ),

        paidAt:
          newStatus === 'paid'
            ? commission.paidAt
            : null,

      },

    })

  } catch (error) {

    console.error(
      'MARK COMMISSION PAID ERROR:',
      error
    )

    return res.status(500).json({

      success: false,

      message:
        error.message,

    })

  }

}

/**
 * ============================================================
 * BULK PAY COMMISSIONS
 * ============================================================
 *
 * Pays multiple pending commissions at once.
 *
 * IMPORTANT:
 *
 * This uses the SAME calculateCommission() helper used by
 * markAsPaid().
 *
 * Therefore:
 *
 * Original Commission
 *        ↓
 * Less approved returns
 *        ↓
 * Current Commission
 *        ↓
 * Less existing paid amount
 *        ↓
 * Outstanding Commission
 *        ↓
 * Pay outstanding amount
 *
 * The original commission calculation logic is NOT changed.
 *
 * Expected request:
 *
 * PUT /api/v1/commissions/pay-bulk
 *
 * Body:
 *
 * {
 *   "commissionIds": [1, 2, 3, 4]
 * }
 *
 * ============================================================
 */

exports.bulkMarkAsPaid = async (
  req,
  res
) => {

  try {

    // ========================================================
    // GET COMMISSION IDS
    // ========================================================

    const {
      commissionIds
    } = req.body || {}

    // ========================================================
    // VALIDATE IDS
    // ========================================================

    if (
      !Array.isArray(
        commissionIds
      ) ||
      commissionIds.length === 0
    ) {

      return res.status(400).json({

        success: false,

        message:
          'Please provide at least one commission ID.',

      })

    }

    // ========================================================
    // CLEAN IDS
    // ========================================================

    const ids = [
      ...new Set(

        commissionIds
          .map(
            (id) =>
              Number(id)
          )
          .filter(
            (id) =>
              Number.isInteger(id) &&
              id > 0
          )

      ),
    ]

    if (
      ids.length === 0
    ) {

      return res.status(400).json({

        success: false,

        message:
          'No valid commission IDs were provided.',

      })

    }

    // ========================================================
    // GET COMMISSIONS
    // ========================================================
    //
    // We deliberately load the Sale, SaleItems and approved
    // returns because calculateCommission() needs them.
    //
    // ========================================================

    const commissions =
      await Commission.findAll({

        where: {

          id: ids,

        },

        include: [

          // ==================================================
          // SALE
          // ==================================================

          {
            model: Sale,

            as: 'Sale',

            required: false,

            include: [

              // ==============================================
              // SALE ITEMS
              // ==============================================

              {
                model: SaleItem,

                as: 'SaleItems',

                required: false,
              },

              // ==============================================
              // APPROVED RETURNS
              // ==============================================

              {
                model: SalesReturn,

                required: false,

                where: {

                  status:
                    'approved',

                },

                include: [

                  {
                    model: SalesReturnItem,

                    as: 'ReturnItems',

                    required: false,

                  },

                ],

              },

            ],

          },

        ],

      })

    // ========================================================
    // CHECK FOUND COMMISSIONS
    // ========================================================

    if (
      commissions.length === 0
    ) {

      return res.status(404).json({

        success: false,

        message:
          'No matching commissions were found.',

      })

    }

    // ========================================================
    // TRACK PAYMENT
    // ========================================================

    let totalPaid =
      0

    // ADDED: bulk payout penalty accounting
    let totalPenaltyDeducted = 0
    let totalNetPaid = 0

    let paidCount =
      0

    let skippedCount =
      0

    const paidCommissions =
      []

    const skippedCommissions =
      []

    // ========================================================
    // PROCESS EACH COMMISSION
    // ========================================================

    for (
      const commission of commissions
    ) {

      // ======================================================
      // CALCULATE USING ORIGINAL LOGIC
      // ======================================================

      const calculated =
        calculateCommission(
          commission,
          commission.Sale
        )

      // ======================================================
      // CURRENT OUTSTANDING
      // ======================================================

      const outstanding =
        Number(
          calculated.outstandingCommission ||
          0
        )

      // ======================================================
      // NOTHING TO PAY
      // ======================================================

      if (
        outstanding <= 0
      ) {

        skippedCount++

        skippedCommissions.push({

          id:
            commission.id,

          reason:
            'No outstanding commission to pay.',

        })

        continue

      }

      // ADDED: automatically deduct this staff member's approved penalties.
      // If several commissions belong to the same staff member, the oldest
      // approved penalties are allocated first and cannot be deducted twice.
      const penaltyDeduction = await applyApprovedPenalties(
        commission.StaffId,
        outstanding
      )
      const netPayoutAmount = Math.max(
        outstanding - penaltyDeduction.totalDeducted,
        0
      )
      totalPenaltyDeducted += penaltyDeduction.totalDeducted
      totalNetPaid += netPayoutAmount

      // ======================================================
      // EXISTING PAID AMOUNT
      // ======================================================

      const existingPaidAmount =
        Number(
          commission.paidAmount || 0
        )

      // ======================================================
      // NEW PAID AMOUNT
      // ======================================================

      const newPaidAmount =
        existingPaidAmount +
        outstanding

      // ======================================================
      // UPDATE COMMISSION
      // ======================================================

      await commission.update({

        status:
          'paid',

        paidAmount:
          newPaidAmount,

        paidAt:
          new Date(),

      })

      // ======================================================
      // TOTAL
      // ======================================================

      totalPaid +=
        outstanding

      paidCount++

      // ======================================================
      // RESPONSE RECORD
      // ======================================================

      paidCommissions.push({

        id:
          commission.id,

        paidAmount:
          Number(
            outstanding.toFixed(2)
          ),

        // ADDED: gross/net payout breakdown
        grossPayoutAmount: Number(outstanding.toFixed(2)),
        penaltyDeducted: Number(penaltyDeduction.totalDeducted.toFixed(2)),
        netPayoutAmount: Number(netPayoutAmount.toFixed(2)),
        penaltyDeductions: penaltyDeduction.items,

        totalPaidAmount:
          Number(
            newPaidAmount.toFixed(2)
          ),

        originalCommissionAmount:
          Number(
            calculated
              .originalCommissionAmount
              .toFixed(2)
          ),

        currentCommissionAmount:
          Number(
            calculated
              .currentCommissionAmount
              .toFixed(2)
          ),

        returnedCommissionAmount:
          Number(
            calculated
              .returnedCommissionAmount
              .toFixed(2)
          ),

        outstandingCommission:
          0,

        status:
          'paid',

        paidAt:
          commission.paidAt,

      })

    }

    // ========================================================
    // RESPONSE
    // ========================================================

    return res.status(200).json({

      success: true,

      message:
        paidCount > 0
          ? `${paidCount} commission${paidCount === 1 ? '' : 's'} paid successfully.`
          : 'No commissions were paid.',

      updatedCount:
        paidCount,

      skippedCount:
        skippedCount,

      totalPaid:
        Number(
          totalPaid.toFixed(2)
        ),

      // ADDED: total cash actually payable after penalty offsets
      totalPenaltyDeducted: Number(totalPenaltyDeducted.toFixed(2)),
      totalNetPaid: Number(totalNetPaid.toFixed(2)),

      paidCommissions:
        paidCommissions,

      skippedCommissions:
        skippedCommissions,

    })

  } catch (error) {

    console.error(
      'BULK COMMISSION PAYMENT ERROR:',
      error
    )

    return res.status(500).json({

      success: false,

      message:
        error.message,

    })

  }

}