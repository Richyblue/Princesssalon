const sequelize = require("../config/db");

const Sale = require("../models/Sale");
const SaleItem = require("../models/saleItem");

const Product = require("../models/Product");
const Service = require("../models/Service");

const Customer = require("../models/Customer");
const Staff = require("../models/Staff");

const Commission = require("../models/Commission");
const ServiceCommission = require("../models/ServiceCommission");

const LoyaltyCard = require("../models/loyaltyCard");
const LoyaltyTransaction = require("../models/loyaltyTransaction");

const getLagosDate = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Lagos",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

exports.createPOSSale = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const {
      customerId,
      serviceProviderId,
      standTag,
      cardNumber,
      items,
      discount = 0,
      paymentMethod = "cash",
      usePoints = false,
      redeemPoints = 0,
      note = "",

      // ==========================================
      // SERVICE TYPE
      // ==========================================
      // in_salon = normal salon service
      // home_service = service rendered at customer's location
      serviceType = "in_salon",
    } = req.body;

    // ==========================================
    // VALIDATE ITEMS
    // ==========================================

    if (!items || !Array.isArray(items) || items.length === 0) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: "No items selected",
      });
    }

    // ==========================================
    // VALIDATE SERVICE TYPE
    // ==========================================

    const allowedServiceTypes = [
      "in_salon",
      "home_service",
    ];

    if (!allowedServiceTypes.includes(serviceType)) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: "Invalid service type",
      });
    }

    // ==========================================
    // HOME SERVICE REQUIRES SERVICE PROVIDER
    // ==========================================

    if (
      serviceType === "home_service" &&
      !serviceProviderId
    ) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message:
          "Please select a service provider for home service.",
      });
    }

    // ==========================================
    // RECEIPT NUMBER
    // ==========================================

    const receiptNumber = `SAL-${Date.now()}`;

    // ==========================================
    // INITIAL VALUES
    // ==========================================

    let subtotal = 0;
    let totalAmount = 0;
    let pointsUsed = 0;
    let serviceTotal = 0;

    let saleType = "mixed";

    const saleItems = [];

    // ==========================================
    // COMMISSION TRACKING
    // ==========================================

    /*
     * Each service is stored separately here.
     *
     * This is important because:
     *
     * Haircut       = 30%
     * Beard         = 40%
     * Hair Treatment = 35%
     *
     * They cannot all be calculated using one
     * commission percentage.
     */

    const commissionItems = [];

    let totalStaffCommission = 0;

    // ==========================================
    // CUSTOMER
    // ==========================================

    const customer = customerId
      ? await Customer.findByPk(customerId, {
          transaction,
        })
      : null;

    // ==========================================
    // DETERMINE SALE TYPE
    // ==========================================

    const hasProduct = items.some(
      (item) => item.type === "product"
    );

    const hasService = items.some(
      (item) => item.type === "service"
    );

    if (hasProduct && hasService) {
      saleType = "mixed";
    } else if (hasProduct) {
      saleType = "product";
    } else {
      saleType = "service";
    }

    // ==========================================
    // CREATE SALE
    // ==========================================

    const sale = await Sale.create(
      {
        CustomerId: customerId || null,

        RecordedById: req.user.id,

        ServiceProviderId:
          serviceProviderId || null,

        receiptNumber,

        saleType,

        StandTag: standTag,

        CardNumber: cardNumber,

        subtotal: 0,

        discount,

        pointsUsed: 0,

        paymentMethod,

        totalAmount: 0,

        approvalStatus: "approved",
        transactionDate: req.manualTransactionDate || getLagosDate(),
        sourceManualSaleId: req.manualSaleId || null,
      },
      {
        transaction,
      }
    );

    // ==========================================
    // PROCESS SALE ITEMS
    // ==========================================

    for (const item of items) {
      let price = 0;
      let itemSubtotal = 0;

      // ==========================================
      // SERVICE
      // ==========================================

      if (item.type === "service") {
        const service = await Service.findByPk(
          item.serviceId || item.id,
          {
            transaction,
          }
        );

        if (!service) {
          throw new Error("Service not found");
        }

        // ==========================================
        // VALIDATE QUANTITY
        // ==========================================

        const quantity = Number(
          item.quantity || 1
        );

        if (quantity <= 0) {
          throw new Error(
            `Invalid quantity for ${service.name}`
          );
        }

        // ==========================================
        // USE EDITED POS PRICE IF PROVIDED
        //
        // This does NOT change Service.price.
        // It only stores the actual price charged
        // for this sale.
        // ==========================================

        price =
          item.price !== undefined &&
          item.price !== null &&
          item.price !== ""
            ? Number(item.price)
            : Number(service.price);

        if (price < 0) {
          throw new Error(
            `Invalid price for ${service.name}`
          );
        }

        // ==========================================
        // ITEM SUBTOTAL
        // ==========================================

        itemSubtotal =
          price * quantity;

        // ==========================================
        // ADD TO SERVICE TOTAL
        // ==========================================

        serviceTotal += itemSubtotal;

        // ==========================================
        // CREATE SALE ITEM
        // ==========================================

        await SaleItem.create(
          {
            SaleId: sale.id,

            ServiceId: service.id,

            itemType: "service",

            quantity,

            // Actual transaction price
            price,

            // Actual transaction subtotal
            subtotal: itemSubtotal,
          },
          {
            transaction,
          }
        );

        // ==========================================
        // FIND SERVICE COMMISSION
        // ==========================================

        const serviceCommission =
          await ServiceCommission.findOne({
            where: {
              service_id: service.id,
              is_active: true,
            },
            transaction,
          });

        // ==========================================
        // DETERMINE COMMISSION RATE
        // ==========================================

        let commissionRate;

        /*
         * CUSTOM SERVICE RULE
         *
         * If this service has its own commission
         * setting, use it.
         */

        if (serviceCommission) {
          if (serviceType === "home_service") {
            commissionRate = Number(
              serviceCommission.home_service_staff_percentage
            );
          } else {
            commissionRate = Number(
              serviceCommission.in_salon_staff_percentage
            );
          }
        }

        /*
         * DEFAULT RULE
         *
         * If there is no custom rule:
         *
         * In-salon = 30%
         * Home service = 50%
         *
         * These defaults can later be moved to
         * CommissionSetting in the database.
         */

        if (
          commissionRate === undefined ||
          commissionRate === null ||
          Number.isNaN(commissionRate)
        ) {
          commissionRate =
            serviceType === "home_service"
              ? 50
              : 30;
        }

        // ==========================================
        // CALCULATE COMMISSION FOR THIS SERVICE
        // ==========================================

        const commissionAmount =
          (itemSubtotal * commissionRate) /
          100;

        // ==========================================
        // ADD TO TOTAL STAFF COMMISSION
        // ==========================================

        totalStaffCommission +=
          commissionAmount;

        // ==========================================
        // STORE COMMISSION SNAPSHOT
        //
        // This protects historical sales.
        //
        // If Settings changes from 40% to 50%
        // tomorrow, this sale remains at 40%.
        // ==========================================

        commissionItems.push({
          serviceId: service.id,

          serviceName: service.name,

          serviceAmount: itemSubtotal,

          serviceType,

          commissionRate,

          commissionAmount,
        });

        // ==========================================
        // ADD TO RESPONSE ITEMS
        // ==========================================

        saleItems.push({
          id: service.id,

          name: service.name,

          quantity,

          price,

          subtotal: itemSubtotal,

          type: "service",

          serviceType,

          commissionRate,

          staffCommission:
            commissionAmount,
        });
      }

      // ==========================================
      // PRODUCT
      // ==========================================

      if (item.type === "product") {
        const product = await Product.findByPk(
          item.productId || item.id,
          {
            transaction,
          }
        );

        if (!product) {
          throw new Error("Product not found");
        }

        // ==========================================
        // VALIDATE QUANTITY
        // ==========================================

        const quantity = Number(
          item.quantity || 1
        );

        if (quantity <= 0) {
          throw new Error(
            `Invalid quantity for ${product.name}`
          );
        }

        // ==========================================
        // CHECK STOCK
        // ==========================================

        if (
          Number(product.quantity) <
          quantity
        ) {
          throw new Error(
            `${product.name} out of stock`
          );
        }

        // ==========================================
        // PRODUCT PRICE
        // ==========================================

        price = Number(
          product.sellingPrice
        );

        itemSubtotal =
          price * quantity;

        // ==========================================
        // CREATE SALE ITEM
        // ==========================================

        await SaleItem.create(
          {
            SaleId: sale.id,

            ProductId: product.id,

            itemType: "product",

            quantity,

            price,

            subtotal: itemSubtotal,
          },
          {
            transaction,
          }
        );

        // ==========================================
        // REDUCE STOCK
        // ==========================================

        product.quantity =
          Number(product.quantity) -
          quantity;

        await product.save({
          transaction,
        });

        // ==========================================
        // ADD TO RESPONSE ITEMS
        // ==========================================

        saleItems.push({
          id: product.id,

          name: product.name,

          quantity,

          price,

          subtotal: itemSubtotal,

          type: "product",
        });
      }

      // ==========================================
      // ADD TO SALE SUBTOTAL
      // ==========================================

      subtotal += itemSubtotal;
    }

    // ==========================================
    // CALCULATE TOTAL
    // ==========================================

    totalAmount =
      subtotal -
      Number(discount || 0);

    if (totalAmount < 0) {
      throw new Error(
        "Discount cannot be greater than subtotal"
      );
    }

    // ==========================================
    // LOYALTY POINTS
    // ==========================================

    let earnedPoints = 0;

    if (customer) {
      earnedPoints = Math.floor(
        totalAmount / 1000
      );

      customer.loyaltyPoints =
        Number(
          customer.loyaltyPoints || 0
        ) + earnedPoints;

      await customer.save({
        transaction,
      });

      await LoyaltyTransaction.create(
        {
          CustomerId: customer.id,

          type: "earn",

          points: earnedPoints,

          reference: receiptNumber,
        },
        {
          transaction,
        }
      );
    }

    // ==========================================
    // UPDATE SALE
    // ==========================================

    sale.subtotal = subtotal;

    sale.discount = discount;

    sale.pointsUsed = pointsUsed;

    sale.paymentMethod =
      paymentMethod;

    sale.totalAmount =
      totalAmount;

    await sale.save({
      transaction,
    });

    // ==========================================
    // STAFF COMMISSION
    // ==========================================

    if (serviceProviderId) {
      const staff = await Staff.findByPk(
        serviceProviderId,
        {
          transaction,
        }
      );

      if (staff) {
        const employmentType =
          staff.employmentType;

        // ==========================================
        // STAFF MUST BE ELIGIBLE FOR COMMISSION
        // ==========================================

        if (
          employmentType === "commission" ||
          employmentType ===
            "salary_and_commission"
        ) {
          // ==========================================
          // CREATE COMMISSION RECORDS
          // ==========================================

          /*
           * We create one Commission record per
           * service.
           *
           * This is important because each service
           * can have a different percentage.
           */

          for (const commissionItem of commissionItems) {
            await Commission.create(
              {
                StaffId: staff.id,

                SaleId: sale.id,

                /*
                 * IMPORTANT:
                 * Add ServiceId to Commission model
                 * if you have added that column.
                 */
                ServiceId:
                  commissionItem.serviceId,

                commissionRate:
                  commissionItem.commissionRate,

                commissionAmount:
                  commissionItem.commissionAmount,

                commissionDate:
                  req.manualTransactionDate ? new Date(`${req.manualTransactionDate}T12:00:00`) : new Date(),

                status: "pending",
              },
              {
                transaction,
              }
            );
          }
        }
      }
    }

    // ==========================================
    // COMMIT TRANSACTION
    // ==========================================

    await transaction.commit();

    // ==========================================
    // SUCCESS RESPONSE
    // ==========================================

    return res.status(201).json({
      success: true,

      message:
        "Sale completed successfully",

      sale: {
        id: sale.id,

        receiptNumber,

        customer:
          customer?.fullname ||
          "Walk-in Customer",

        serviceProviderId,

        serviceType,

        StandTag:
          sale.StandTag,

        CardNumber:
          sale.CardNumber,

        items: saleItems,

        subtotal,

        discount,

        pointsUsed,

        paymentMethod,

        totalAmount,

        serviceTotal,

        staffCommission:
          totalStaffCommission,

        commissionItems,

        loyaltyPointsEarned:
          earnedPoints,

        remainingPoints:
          customer?.loyaltyPoints ||
          0,
      },
    });
  } catch (error) {
    // ==========================================
    // ROLLBACK TRANSACTION
    // ==========================================

    if (!transaction.finished) {
      await transaction.rollback();
    }

    console.error(
      "CREATE POS SALE ERROR:",
      error
    );

    return res.status(500).json({
      success: false,

      message: error.message,
    });
  }
};
