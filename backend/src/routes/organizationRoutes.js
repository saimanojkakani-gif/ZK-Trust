import express from 'express';
import {
  getOrganizations,
  getIssuers,
  getIssuerById,
  registerIssuer,
} from '../controllers/organizationController.js';

import { optionalRbac } from '../middleware/auth.js';

const router = express.Router();

router.get('/organizations', getOrganizations);
router.get('/issuers', getIssuers);
router.get('/issuers/:id', getIssuerById);
router.post('/issuers/register', optionalRbac('ISSUER', 'ADMIN'), registerIssuer);

export default router;
