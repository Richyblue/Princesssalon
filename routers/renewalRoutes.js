'use strict';

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const renewalController = require('../controllers/renewalController');

// Public Flutterwave webhook and redirect callback; both independently verify payments.
router.post('/webhook', renewalController.handleWebhook);
router.get('/callback', renewalController.handleReturn);

// Authenticated POS endpoints.
router.get('/status', authMiddleware, renewalController.getStatus);
router.post('/checkout', authMiddleware, renewalController.createCheckout);
router.get('/history', authMiddleware, renewalController.getHistory);

module.exports = router;
