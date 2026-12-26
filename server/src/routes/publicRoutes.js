const express = require('express');
const publicController = require('../controllers/publicController');
const rateLimit = require('express-rate-limit');
const { checkSubscription } = require('../middlewares/subscriptionMiddleware');

const { customerSessionAuth } = require('../middlewares/customerSessionAuth');
const router = express.Router();

// Strict rate limit for service requests (anti-spam)
const serviceRequestLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 15,
  message: { success: false, message: 'Too many service requests. Please wait a moment.' }
});

// Rate limit for public advertisement inquiries
const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many inquiries submitted. Please try again later.' }
});

// Strict rate limit for order creation (anti-spam)
const orderLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 10,
  message: { success: false, message: 'Too many orders placed. Please wait a moment.' }
});

// Rate limit for table allocation & verification attempts
const allocationLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Too many table allocation attempts. Please wait a moment.' }
});

// QR resolution & Table Occupation
router.get('/qr/:qrToken', publicController.getTableByQR);
router.get('/table/:tableNumber', publicController.getTableByNumber);
router.post('/tables/verify-location', allocationLimiter, publicController.verifyTableLocation);
router.post('/tables/start-session', allocationLimiter, publicController.startTableSession);

// Active Dining Visit Bill & Orders
router.get('/visit/bill', publicController.getVisitBill);
router.get('/visit/orders', publicController.getVisitOrders);

// Menu (subdomain-based) - check subscription
router.get('/menu', checkSubscription, publicController.getMenu);

// Legacy: menu by slug - check subscription
router.get('/restaurant/:slug/menu', checkSubscription, publicController.getRestaurantMenu);

// Orders - check subscription
router.post('/orders', orderLimiter, checkSubscription, (req, res, next) => {
  // Native waiters enter orders on behalf of a table using their staff login.
  if (req.cookies?.dynease_table_session || req.headers['x-table-session-token'] || !req.headers.authorization?.startsWith('Bearer ')) {
    return customerSessionAuth(req, res, next);
  }
  return require('../middleware/auth').protect(req, res, next);
}, publicController.createOrder);

// Only the authenticated dining visit can read its order history.
router.get('/orders', customerSessionAuth, publicController.getCustomerOrders);

router.get('/orders/:orderId', customerSessionAuth, publicController.getOrder);

// Customer Service Requests (Call waiter, water, bill, cutlery)
router.post('/service-requests', serviceRequestLimiter, checkSubscription, customerSessionAuth, publicController.createServiceRequest);

// Public active subscription plans
router.get('/plans', (req, res) => {
  const { getPublicPlans } = require('../config/plans');
  res.status(200).json({ success: true, data: { plans: getPublicPlans() } });
});

// Advertisement Inquiry
router.post('/advertise', inquiryLimiter, publicController.createAdInquiry);

// Public Menu Banners / Ads
router.get('/banners', publicController.getBanners);
router.get('/ads', publicController.getBanners);

module.exports = router;
