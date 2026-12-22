const { Op } = require("sequelize");
const sequelize = require("../config/db");
const ManualSale = require("../models/ManualSale");
const Sale = require("../models/Sale");
const User = require("../models/User");
const posController = require("./posController");

const isManager = (user) => ["admin", "manager"].includes(String(user?.role || "").toLowerCase());
const dateOnly = (value) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === value ? value : null;
};

exports.create = async (req, res) => {
  try {
    const transactionDate = dateOnly(req.body?.transactionDate);
    const saleData = req.body?.saleData;
    if (!transactionDate) return res.status(400).json({ success:false, message:"A valid actual transaction date is required (YYYY-MM-DD)." });
    if (!saleData || !Array.isArray(saleData.items) || !saleData.items.length) return res.status(400).json({ success:false, message:"Add at least one service or product." });
    if (!String(saleData.entryReason || "").trim()) return res.status(400).json({ success:false, message:"Select why this sale was not recorded at the time." });
    if (saleData.items.some(i => !["service", "product"].includes(i.type))) return res.status(400).json({ success:false, message:"Invalid sale item type." });
    if (saleData.items.some(i => !Number.isFinite(Number(i.quantity || 1)) || Number(i.quantity || 1) <= 0)) return res.status(400).json({ success:false, message:"Item quantity must be a valid number greater than zero." });
    const manualSale = await ManualSale.create({ transactionDate, saleData, submittedById:req.user.id, status:"pending" });
    return res.status(201).json({ success:true, message:"Missed sale submitted for management approval.", manualSale });
  } catch (error) {
    console.error("MANUAL SALE SUBMIT ERROR:", error);
    return res.status(500).json({ success:false, message:error.message });
  }
};

exports.list = async (req, res) => {
  try {
    const where = {};
    if (!isManager(req.user) || req.query.mine === "true") where.submittedById = req.user.id;
    if (req.query.status && req.query.status !== "all") where.status = req.query.status;
    const from = dateOnly(req.query.startDate); const to = dateOnly(req.query.endDate);
    if (from || to) where.transactionDate = { ...(from ? {[Op.gte]:from}:{}), ...(to ? {[Op.lte]:to}:{}) };
    const manualSales = await ManualSale.findAll({ where, include:[
      { model:User, as:"SubmittedBy", attributes:["id","fullname","email"] },
      { model:User, as:"ApprovedBy", attributes:["id","fullname"], required:false },
      { model:User, as:"RejectedBy", attributes:["id","fullname"], required:false },
    ], order:[["createdAt","DESC"]] });
    return res.json({ success:true, manualSales });
  } catch (error) { console.error("MANUAL SALES LIST ERROR:",error); return res.status(500).json({success:false,message:error.message}); }
};

exports.approve = async (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({success:false,message:"Only management can approve manual sales."});

  const record = await ManualSale.findByPk(req.params.id);
  if (!record) return res.status(404).json({success:false,message:"Manual sale not found."});

  // Reconcile an earlier successful post before attempting any new work.
  const existing = await Sale.findOne({where:{sourceManualSaleId:record.id}});
  if (existing) {
    record.status = "approved";
    record.linkedSaleId = existing.id;
    record.approvedById = record.approvedById || req.user.id;
    record.approvedAt = record.approvedAt || new Date();
    await record.save();
    return res.json({success:true,message:"Manual sale was already posted and has been reconciled.",sale:existing,manualSale:record});
  }

  // Conditional update is an atomic claim: only one manager can start posting.
  const staleProcessingBefore = new Date(Date.now() - 5 * 60 * 1000);
  const [claimed] = await ManualSale.update(
    { status: "processing" },
    { where: {
      id: record.id,
      [Op.or]: [
        { status: "pending" },
        { status: "processing", updatedAt: { [Op.lt]: staleProcessingBefore } },
      ],
    } }
  );
  if (!claimed) {
    const latest = await ManualSale.findByPk(record.id);
    if (latest?.status === "approved" && latest.linkedSaleId) {
      return res.json({success:true,message:"This manual sale has already been approved.",linkedSaleId:latest.linkedSaleId});
    }
    return res.status(409).json({success:false,message:`This submission is currently ${latest?.status || "unavailable"}. Refresh the queue before trying again.`});
  }

  try {
    const data = record.saleData || {};
    const submitter = await User.findByPk(record.submittedById);
    if (!submitter) throw new Error("Submitting user no longer exists.");

    const request = { body:{
      customerId:data.customerId || null,
      serviceProviderId:data.serviceProviderId || data.staffId || null,
      standTag:data.standTag || null,
      cardNumber:data.cardNumber || null,
      items:data.items,
      discount:Number(data.discount || 0),
      paymentMethod:data.paymentMethod || "cash",
      usePoints:false,
      redeemPoints:0,
      note:data.note || "",
      serviceType:data.serviceType || "in_salon",
    }, user:submitter, manualTransactionDate:record.transactionDate, manualSaleId:record.id };

    let statusCode=200, payload;
    const response = { status(code){statusCode=code;return this;}, json(body){payload=body;return body;} };
    await posController.createPOSSale(request,response);

    // The unique Sales.sourceManualSaleId index is the final duplicate-post guard.
    let postedSale = payload?.sale?.id ? await Sale.findByPk(payload.sale.id) : null;
    if (!postedSale) postedSale = await Sale.findOne({where:{sourceManualSaleId:record.id}});

    if (!postedSale || statusCode < 200 || statusCode >= 300 || !payload?.success) {
      const error = new Error(payload?.message || "Unable to post the approved sale.");
      error.statusCode = statusCode >= 400 ? statusCode : 500;
      throw error;
    }

    record.status="approved";
    record.linkedSaleId=postedSale.id;
    record.approvedById=req.user.id;
    record.approvedAt=new Date();
    await record.save();
    return res.json({success:true,message:"Manual sale approved and posted to official sales.",sale:postedSale,manualSale:record});
  } catch (error) {
    // Leave a retryable queue item if no official sale was created.
    const postedSale = await Sale.findOne({where:{sourceManualSaleId:record.id}}).catch(() => null);
    if (postedSale) {
      record.status="approved";
      record.linkedSaleId=postedSale.id;
      record.approvedById=req.user.id;
      record.approvedAt=record.approvedAt || new Date();
      await record.save();
      return res.json({success:true,message:"Manual sale was posted and its approval record was reconciled.",sale:postedSale,manualSale:record});
    }
    await ManualSale.update({status:"pending"},{where:{id:record.id,status:"processing"}});
    console.error("MANUAL SALE APPROVAL ERROR:",error);
    return res.status(error.statusCode || 500).json({success:false,message:error.message});
  }
};

exports.reject = async (req, res) => {
  if (!isManager(req.user)) return res.status(403).json({success:false,message:"Only management can reject manual sales."});
  const reason=String(req.body?.rejectionReason || "").trim();
  if (!reason) return res.status(400).json({success:false,message:"A rejection reason is required."});
  const record=await ManualSale.findByPk(req.params.id);
  if (!record) return res.status(404).json({success:false,message:"Manual sale not found."});
  if (record.status !== "pending" && record.status !== "processing") return res.status(409).json({success:false,message:`Cannot reject a ${record.status} submission.`});
  record.status="rejected"; record.rejectedById=req.user.id; record.rejectedAt=new Date(); record.rejectionReason=reason;
  await record.save();
  return res.json({success:true,message:"Manual sale rejected.",manualSale:record});
};
