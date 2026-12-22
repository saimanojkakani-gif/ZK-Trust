import express from 'express';
import {
  getVerifierEvents,
  createVerificationChallenge,
  getVerificationChallenge,
  verifyProof,
  verifySelectiveDisclosure,
  getAuditLogs,
} from '../controllers/verifierController.js';
import { requireVerifierAuth } from '../middleware/verifierAuth.js';
import { optionalRbac } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

const challengeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many verification challenge requests.',
});

const verifyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many verification requests.',
});

// Event discovery (R3)
router.get('/events', getVerifierEvents);

// Challenge management (preserves existing paths + R3 aliases)
router.post('/request-challenge', requireVerifierAuth, optionalRbac('VERIFIER', 'ADMIN'), challengeLimiter, createVerificationChallenge);
router.post('/challenge', requireVerifierAuth, optionalRbac('VERIFIER', 'ADMIN'), challengeLimiter, createVerificationChallenge);
router.get('/requests/:id', requireVerifierAuth, getVerificationChallenge);

// Proof verification (preserves existing paths + R3 aliases)
router.post('/verify-proof', requireVerifierAuth, optionalRbac('VERIFIER', 'HOLDER', 'ADMIN'), verifyLimiter, verifyProof);
router.post('/verify', requireVerifierAuth, optionalRbac('VERIFIER', 'HOLDER', 'ADMIN'), verifyLimiter, verifyProof);
router.post('/verify-selective-disclosure', requireVerifierAuth, optionalRbac('VERIFIER', 'HOLDER', 'ADMIN'), verifyLimiter, verifySelectiveDisclosure);

// Privacy-preserving audit logs
router.get('/audit-logs', requireVerifierAuth, getAuditLogs);

export default router;
