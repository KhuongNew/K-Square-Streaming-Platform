const express = require('express');

const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const profileController = require('../controllers/profile.controller');
const avatarUpload = require('../middlewares/avatarUpload.middleware');

const router = express.Router();

router.post('/register', authController.register);
router.post('/verify-email', authController.verifyEmail);
router.post('/resend-verification', authController.resendVerification);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);
router.post('/forgot-password', authController.forgotPassword);
router.post('/verify-reset-otp', authController.verifyResetOtp);
router.post('/reset-password', authController.resetPassword);
router.post('/change-password', authenticate, authController.changePassword);
router.get('/me', authenticate, authController.me);
router.get('/profile', authenticate, profileController.get);
router.patch('/profile', authenticate, profileController.update);
router.post('/profile/avatar', authenticate, avatarUpload, profileController.uploadAvatar);
router.get('/profile/avatar', authenticate, profileController.getAvatar);
router.delete('/profile/avatar', authenticate, profileController.deleteAvatar);
router.post('/logout', authController.logout);

module.exports = router;
