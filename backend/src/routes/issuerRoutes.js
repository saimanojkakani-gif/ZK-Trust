import express from 'express';
import {
  getIssuerProfile,
  issueCredential,
  issueStudentCredential,
  issueKycCredential,
  issueHumanCredential,
  getCredentialStatus,
  listCredentials,
  registerUniversity,
  listColleges,
  getIssuerDashboard,
  rotateIssuerKey,
} from '../controllers/issuerController.js';
import {
  checkUniversityEmail,
  sendUniversityEmailOtp,
  verifyUniversityEmailOtp,
} from '../controllers/universityEmailController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { optionalRbac, attachAuthIfPresent } from '../middleware/auth.js';

const router = express.Router();

const emailCheckLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many email validation requests.',
});

const sendOtpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many OTP requests.',
});

const verifyOtpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many OTP verification attempts.',
});

const registerUniversityLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many university registration attempts.',
});

// Public key & profile
router.get('/public-key', getIssuerProfile);

// University Registrar Email Validation & OTP Verification
router.post('/email/check', emailCheckLimiter, checkUniversityEmail);
router.post('/email/send-otp', sendOtpLimiter, attachAuthIfPresent, sendUniversityEmailOtp);
router.post('/email/verify-otp', verifyOtpLimiter, attachAuthIfPresent, verifyUniversityEmailOtp);

// Collegiate Registration & Directory (Feature 1 & 5)
router.post('/university/register', registerUniversityLimiter, registerUniversity);
router.get('/colleges', listColleges);

// Issuer Management Dashboard & Key Rotation (Feature 5)
router.get('/dashboard/:issuerId', optionalRbac('ISSUER', 'ADMIN'), getIssuerDashboard);
router.post('/rotate-key', optionalRbac('ISSUER', 'ADMIN'), rotateIssuerKey);

// Credential Issuance Endpoints
router.post('/issue-credential', attachAuthIfPresent, optionalRbac('ISSUER', 'ADMIN'), issueCredential); // Age Credential
router.post('/issue-student-credential', attachAuthIfPresent, optionalRbac('ISSUER', 'ADMIN'), issueStudentCredential); // Feature 1: Student Credential
router.post('/issue-kyc-credential', attachAuthIfPresent, optionalRbac('ISSUER', 'ADMIN'), issueKycCredential); // Feature 3: KYC Credential
router.post('/issue-human-credential', attachAuthIfPresent, optionalRbac('ISSUER', 'ADMIN'), issueHumanCredential); // Feature 8: Proof of Human

// Credential Status & Listing
router.get('/credentials/:id/status', getCredentialStatus);
router.get('/credentials', listCredentials);

export default router;
