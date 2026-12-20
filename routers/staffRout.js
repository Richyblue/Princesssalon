
const express = require("express");
const router = express.Router();

const authorize = require("../middlewares/roleMiddleware");
const authMiddleware = require("../middlewares/authMiddleware");
const staffController = require("../controllers/staffController");
const upload = require("../middlewares/upload");

// Upload fields for staff photograph and signature
const staffMediaUpload = upload.fields([
  { name: "photo", maxCount: 1 },
  { name: "signature", maxCount: 1 },
]);

// Create Staff
router.post(
  "/staff",
  authMiddleware,
  authorize("admin", "manager", "staff"),
  staffMediaUpload,
  staffController.createStaff
);

// Get All Staff
router.get(
  "/staffs",
  authMiddleware,
  authorize("admin", "manager", "cashier"),
  staffController.getStaff
);

// Get Staff QR Code
router.get(
  "/:id/qrcode",
  authMiddleware,
  authorize("admin", "manager"),
  staffController.getStaffQRCode
);

// Get Single Staff (For Edit)
router.get(
  "/staff/:id",
  authMiddleware,
  staffController.getSingleStaff
);

// Update Staff
router.put(
  "/staff/:id",
  authMiddleware,
  authorize("admin", "manager"),
  staffMediaUpload,
  staffController.updateStaff
);

// Update Staff Status
router.put(
  "/staff/:id/status",
  authMiddleware,
  authorize("admin", "manager"),
  staffController.updateStaffStatus
);

// Get Staff Photograph and Signature
router.get(
  "/staff/:id/media",
  authMiddleware,
  authorize("admin", "manager"),
  staffController.getStaffMedia
);

// Delete Staff Photograph
router.delete(
  "/staff/:id/photo",
  authMiddleware,
  authorize("admin", "manager"),
  staffController.deleteStaffPhoto
);

// Delete Staff Signature
router.delete(
  "/staff/:id/signature",
  authMiddleware,
  authorize("admin", "manager"),
  staffController.deleteStaffSignature
);

module.exports = router;
