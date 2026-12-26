const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const adminController = require('../controllers/adminController');
const { protect, restrictTo } = require('../middleware/auth');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(Object.assign(new Error('Only JPEG, PNG, WEBP, or GIF images are allowed.'), { status: 400 }));
    }
  }
});

const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many inquiries submitted. Please try again later.' }
});

// Public routes (ad inquiries submission from website)
router.post('/ad-inquiries', inquiryLimiter, adminController.createAdInquiry);

// Protected system admin routes
router.use(protect);
router.use(restrictTo('SUPER_ADMIN', 'SYSTEM_ADMIN'));

// Admin Profile & Settings
router.get('/profile', adminController.getAdminProfile);
router.put('/profile', adminController.updateAdminProfile);
router.put('/change-password', adminController.changeAdminPassword);

// Restaurants Management
router.post('/restaurants', adminController.createRestaurant);
router.get('/restaurants', adminController.getAllRestaurants);
router.put('/restaurants/:id', adminController.updateRestaurant);
router.patch('/restaurants/:id/assignment-mode', adminController.updateRestaurantAssignmentMode);
router.put('/restaurants/:id/billing', adminController.updateRestaurantBilling);
router.delete('/restaurants/:id', adminController.deleteRestaurant);

// Registration Requests
router.get('/requests', adminController.getPendingRequests);
router.post('/requests/:id/approve', adminController.approveRequest);
router.post('/requests/:id/reject', adminController.rejectRequest);
router.post('/requests/:id/suspend', adminController.suspendRestaurant);

// Send login credentials to restaurant owner via WhatsApp
router.post('/restaurants/:id/send-credentials', adminController.sendCredentials);

// Subscription Plans
router.get('/plans', adminController.getPlans);
router.post('/plans', adminController.createPlan);
router.put('/plans/:id', adminController.updatePlan);
router.delete('/plans/:id', adminController.deletePlan);

// Plan Change Requests
router.get('/plan-requests', adminController.getPlanRequests);
router.post('/plan-requests/:id/approve', adminController.approvePlanRequest);
router.post('/plan-requests/:id/reject', adminController.rejectPlanRequest);

// Ads Management
router.get('/ads', adminController.getAds);
router.post('/ads', upload.single('image'), adminController.createAd);
router.put('/ads/:id', upload.single('image'), adminController.updateAd);
router.delete('/ads/:id', adminController.deleteAd);

// Advertisement Inquiries
router.get('/ad-inquiries', adminController.getAdInquiries);
router.patch('/ad-inquiries/:id', adminController.updateAdInquiryStatus);
router.delete('/ad-inquiries/:id', adminController.deleteAdInquiry);

// Custom WhatsApp message
router.post('/whatsapp/send', adminController.sendCustomMessage);

// Users & Analytics
router.get('/users', adminController.getAllUsers);
router.get('/users/:id/orders', adminController.getUserOrders);
router.get('/analytics', adminController.getAnalytics);

module.exports = router;
