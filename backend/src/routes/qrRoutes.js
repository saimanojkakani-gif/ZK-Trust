import express from 'express';
import {
  createQrSession,
  getQrSession,
  scanQrSession,
  submitQrProof,
  rejectQrSession,
  getConsentRecords,
} from '../controllers/qrController.js';

import { optionalRbac } from '../middleware/auth.js';

const router = express.Router();

// QR-Based Identity Verification (Feature 4 & 9)
router.post('/qr-session', optionalRbac('VERIFIER', 'ADMIN'), createQrSession);
router.get('/qr-session/:id', getQrSession);
router.patch('/qr-session/:id/scan', scanQrSession);
router.post('/qr-session/:id/submit', optionalRbac('HOLDER', 'VERIFIER', 'ADMIN'), submitQrProof);
router.post('/qr-session/:id/reject', optionalRbac('HOLDER', 'ADMIN'), rejectQrSession);
router.get('/consent-records', optionalRbac('HOLDER', 'ADMIN'), getConsentRecords);

export default router;
