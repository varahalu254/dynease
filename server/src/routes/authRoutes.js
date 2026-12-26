const express = require('express');
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: { success: false, message: 'Too many authentication attempts. Please try again later.' }
});

router.post('/register', authLimiter, authController.registerRestaurantOwner);
router.post('/setup-password', authLimiter, async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ success: false, message: 'Use at least 8 characters and at most 72 bytes.' });
    }
    const ok = await require('../services/PasswordSetupService').redeem(token, password);
    res.status(ok ? 200 : 400).json({ success: ok, message: ok ? 'Password saved.' : 'This setup link is invalid or expired.' });
  } catch (error) { next(error); }
});
router.post('/handoff', authLimiter, async (req, res, next) => {
  try {
    const user = await require('../services/LoginHandoff').consume(req.body.code, req.headers.origin);
    if (!user) return res.status(401).json({ success: false, message: 'Sign-in link expired. Please sign in again.' });
    require('../utils/jwt').createSendToken(user, 200, res);
  } catch (error) { next(error); }
});
router.post('/login', authLimiter, authController.login);
router.get('/me', protect, authController.getMe);
router.put('/change-password', protect, authController.changePassword);

module.exports = router;
