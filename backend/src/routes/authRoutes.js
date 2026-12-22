import express from 'express';
import {
  registerUser,
  loginUser,
  logoutUser,
  getCurrentUser,
  getAdminAuditLogs,
  getAdminUsers,
  updateUserStatus,
  updateUserRole,
  getAdminOverview,
  getAdminVerifiers,
  getRoleGateResponse,
} from '../controllers/authController.js';
import {
  getPerformanceMetrics,
  getAuthenticationMetrics,
  getCredentialMetrics,
  getVerificationAnalytics,
  getEnhancedSystemHealth,
  recordClientTiming,
} from '../controllers/analyticsController.js';
import {
  forgotPassword,
  verifyResetOtp,
  resetPassword,
} from '../controllers/passwordResetController.js';
import { getExpirationReminderStats } from '../controllers/renewalController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateLoginInput, validateRegisterInput } from '../middleware/validateInput.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || req.body?.username || '').trim().toLowerCase()}`,
  message: 'Too many authentication attempts.',
});

const adminLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many admin API requests.',
});

const forgotPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many password recovery requests.',
});

const verifyResetOtpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many OTP verification attempts.',
});

const resetPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many password reset attempts.',
});

// Authentication endpoints
router.post('/register', authLimiter, validateRegisterInput, registerUser);
router.post('/login', authLimiter, validateLoginInput, loginUser);
router.post('/logout', requireAuth, logoutUser);
router.get('/me', requireAuth, getCurrentUser);

// Password recovery with Email OTP (all 4 roles: ADMIN, ISSUER, HOLDER, VERIFIER)
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);
router.post('/verify-reset-otp', verifyResetOtpLimiter, verifyResetOtp);
router.post('/reset-password', resetPasswordLimiter, resetPassword);

// Strict Role-Based Access Control (RBAC) endpoints
router.get('/rbac/issuer-panel', requireAuth, requireRole('ISSUER', 'ADMIN'), getRoleGateResponse('ISSUER'));
router.get('/rbac/holder-vault', requireAuth, requireRole('HOLDER', 'ADMIN'), getRoleGateResponse('HOLDER'));
router.get('/rbac/verifier-desk', requireAuth, requireRole('VERIFIER', 'ADMIN'), getRoleGateResponse('VERIFIER'));
router.get('/rbac/admin-console', requireAuth, requireRole('ADMIN'), getRoleGateResponse('ADMIN'));

// Admin-only endpoints (mounted at both /api/auth/* and /api/admin/* via server.js)
router.get('/audit-logs', adminLimiter, requireAuth, requireRole('ADMIN'), getAdminAuditLogs);
router.get('/users', adminLimiter, requireAuth, requireRole('ADMIN'), getAdminUsers);
router.patch('/users/:id/status', adminLimiter, requireAuth, requireRole('ADMIN'), updateUserStatus);
router.patch('/users/:id/role', adminLimiter, requireAuth, requireRole('ADMIN'), updateUserRole);
router.get('/overview', adminLimiter, requireAuth, requireRole('ADMIN'), getAdminOverview);
router.get('/verifiers', adminLimiter, requireAuth, requireRole('ADMIN'), getAdminVerifiers);
router.get('/system-health', adminLimiter, requireAuth, requireRole('ADMIN'), getEnhancedSystemHealth);
router.get('/performance-metrics', adminLimiter, requireAuth, requireRole('ADMIN'), getPerformanceMetrics);
router.post('/performance-metrics/client', adminLimiter, requireAuth, requireRole('ADMIN'), recordClientTiming);
router.get('/authentication-metrics', adminLimiter, requireAuth, requireRole('ADMIN'), getAuthenticationMetrics);
router.get('/credential-metrics', adminLimiter, requireAuth, requireRole('ADMIN'), getCredentialMetrics);
router.get('/verification-analytics', adminLimiter, requireAuth, requireRole('ADMIN'), getVerificationAnalytics);
router.get('/expiration-reminder-stats', adminLimiter, requireAuth, requireRole('ADMIN'), getExpirationReminderStats);

export default router;
