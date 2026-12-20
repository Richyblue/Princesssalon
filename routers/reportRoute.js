const express = require("express");
const router = express.Router()
const authMiddleware =
require('../middlewares/authMiddleware')

const reportController =
require('../controllers/reportController')

router.get(
    '/report',
    authMiddleware,
    reportController.getSalesReport
  )

router.get(
  '/reports/my-sales',
  authMiddleware,
  reportController.mySalesReport
)

router.get(
  '/report/:id',
  authMiddleware,
  reportController.getSingleSale
)

module.exports=router;
