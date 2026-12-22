import express from 'express';
import {
  revokeCredential,
  getRevocationStatus,
  batchCheckStatus,
  listRevocations,
} from '../controllers/revocationController.js';
import {
  requestRenewal,
  listRenewalRequests,
  resolveRenewalRequest,
} from '../controllers/renewalController.js';

import { optionalRbac, attachAuthIfPresent } from '../middleware/auth.js';

const router = express.Router();

// Credential Revocation (Feature 6)
router.post('/revoke', optionalRbac('ISSUER', 'ADMIN'), revokeCredential);
router.post('/batch-status', batchCheckStatus);
router.get('/:id/revocation-status', getRevocationStatus);
router.get('/revocations', listRevocations);

// Credential Renewal Workflow (Issuer-Authorized Only)
router.post('/renewal-request', attachAuthIfPresent, requestRenewal);
router.get('/renewal-requests', optionalRbac('ISSUER', 'ADMIN'), listRenewalRequests);
router.post('/renewal-requests/:requestId/resolve', optionalRbac('ISSUER', 'ADMIN'), resolveRenewalRequest);

export default router;
