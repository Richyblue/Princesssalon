const express=require("express");
const router=express.Router();
const auth=require("../middlewares/authMiddleware");
const controller=require("../controllers/manualSalesController");
router.post("/manual-sales",auth,controller.create);
router.get("/manual-sales",auth,controller.list);
router.post("/manual-sales/:id/approve",auth,controller.approve);
router.post("/manual-sales/:id/reject",auth,controller.reject);
module.exports=router;
