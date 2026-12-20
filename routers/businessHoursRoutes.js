const express = require("express");
const router = express.Router();

const businessHoursController = require("../controllers/businessHoursController");

// Register /today explicitly before the root schedule routes.
router.get("/today", businessHoursController.getTodayBusinessHours);
router.get("/", businessHoursController.getBusinessHours);
router.put("/", businessHoursController.updateBusinessHours);

module.exports = router;
