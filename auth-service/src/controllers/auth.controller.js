const authService = require('../services/auth.service');
const passwordRecoveryService = require('../services/passwordRecovery.service');
const emailVerificationService = require('../services/emailVerification.service');

async function register(req, res, next) {
  try {
    const result = await authService.register(req.body, req.ip);
    res.status(201).json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function verifyEmail(req, res, next) {
  try {
    const result = await emailVerificationService.verifyEmail(req.body);
    res.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function resendVerification(req, res, next) {
  try {
    const result = await emailVerificationService.resendVerification(req.body, req.ip);
    res.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function login(req, res, next) {
  try {
    const result = await authService.login(req.body);
    res.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function refresh(req, res, next) {
  try {
    const result = await authService.refresh(req.body);
    res.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.sub);
    res.json({
      data: {
        user
      }
    });
  } catch (error) {
    next(error);
  }
}

async function logout(req, res, next) {
  try {
    await authService.logout(req.body);
    res.json({
      data: {
        message: 'Logged out successfully'
      }
    });
  } catch (error) {
    next(error);
  }
}

async function changePassword(req, res, next) {
  try {
    const result = await authService.changePassword(req.user.sub, req.body);
    res.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function forgotPassword(req, res, next) {
  try {
    const result = await passwordRecoveryService.forgotPassword(req.body, req.ip);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function verifyResetOtp(req, res, next) {
  try {
    const result = await passwordRecoveryService.verifyResetOtp(req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function resetPassword(req, res, next) {
  try {
    const result = await passwordRecoveryService.resetPassword(req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  register,
  verifyEmail,
  resendVerification,
  login,
  refresh,
  me,
  logout,
  changePassword,
  forgotPassword,
  verifyResetOtp,
  resetPassword
};
