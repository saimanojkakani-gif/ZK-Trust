import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT Bearer token when user has signed in via R4 auth
api.interceptors.request.use((config) => {
  try {
    const token = typeof window !== 'undefined' ? window.localStorage.getItem('zktrust_auth_token') : null;
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore storage errors
  }
  return config;
});

// Dispatch global event on HTTP 401 for expired/invalid JWT auto-logout
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      const url = error.config?.url || '';
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        const hadToken = Boolean(window.localStorage.getItem('zktrust_auth_token'));
        if (hadToken) {
          window.dispatchEvent(new CustomEvent('zktrust:auth-expired'));
        }
      }
    }
    return Promise.reject(error);
  }
);

export const apiService = {
  // R4 Authentication & Admin Audit APIs
  loginUser: async (payload) => {
    const res = await api.post('/auth/login', payload);
    return res.data;
  },

  registerUser: async (payload) => {
    const res = await api.post('/auth/register', payload);
    return res.data;
  },

  logoutUser: async () => {
    const res = await api.post('/auth/logout');
    return res.data;
  },

  getCurrentUser: async () => {
    const res = await api.get('/auth/me');
    return res.data;
  },

  forgotPassword: async (payload) => {
    // payload: { email }
    const res = await api.post('/auth/forgot-password', payload);
    return res.data;
  },

  verifyResetOtp: async (payload) => {
    // payload: { email, otp }
    const res = await api.post('/auth/verify-reset-otp', payload);
    return res.data;
  },

  resetPassword: async (payload) => {
    // payload: { email, resetToken, newPassword, confirmPassword }
    const res = await api.post('/auth/reset-password', payload);
    return res.data;
  },

  getAdminAuditLogs: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/audit-logs${query ? '?' + query : ''}`);
    return res.data;
  },

  getAdminUsers: async () => {
    const res = await api.get('/admin/users');
    return res.data;
  },

  updateUserStatus: async (userId, isActive) => {
    const res = await api.patch(`/admin/users/${userId}/status`, { isActive });
    return res.data;
  },

  updateUserRole: async (userId, role) => {
    const res = await api.patch(`/admin/users/${userId}/role`, { role });
    return res.data;
  },

  getAdminOverview: async () => {
    const res = await api.get('/admin/overview');
    return res.data;
  },

  getAdminVerifiers: async () => {
    const res = await api.get('/admin/verifiers');
    return res.data;
  },

  getSystemHealth: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/system-health${query ? '?' + query : ''}`);
    return res.data;
  },

  getPerformanceMetrics: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/performance-metrics${query ? '?' + query : ''}`);
    return res.data;
  },

  getAuthenticationMetrics: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/authentication-metrics${query ? '?' + query : ''}`);
    return res.data;
  },

  getCredentialMetrics: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/credential-metrics${query ? '?' + query : ''}`);
    return res.data;
  },

  getVerificationAnalytics: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/admin/verification-analytics${query ? '?' + query : ''}`);
    return res.data;
  },

  // Health
  checkHealth: async () => {
    const res = await api.get('/health');
    return res.data;
  },

  // Organizations & Issuers
  getOrganizations: async () => {
    const res = await api.get('/organizations');
    return res.data;
  },

  getIssuers: async () => {
    const res = await api.get('/issuers');
    return res.data;
  },

  getIssuerById: async (id) => {
    const res = await api.get(`/issuers/${id}`);
    return res.data;
  },

  registerIssuer: async (payload) => {
    const res = await api.post('/issuers/register', payload);
    return res.data;
  },

  checkUniversityEmail: async (payload) => {
    // payload: { email, officialDomain }
    const res = await api.post('/issuer/email/check', payload);
    return res.data;
  },

  sendUniversityEmailOtp: async (payload) => {
    // payload: { email, officialDomain, universityName }
    const res = await api.post('/issuer/email/send-otp', payload);
    return res.data;
  },

  verifyUniversityEmailOtp: async (payload) => {
    // payload: { email, otp, officialDomain }
    const res = await api.post('/issuer/email/verify-otp', payload);
    return res.data;
  },

  registerUniversity: async (payload) => {
    // payload: { universityName, officialDomain, contactEmail, verificationToken }
    const res = await api.post('/issuer/university/register', payload);
    return res.data;
  },

  listColleges: async () => {
    const res = await api.get('/issuer/colleges');
    return res.data;
  },

  getIssuerDashboard: async (issuerId) => {
    const res = await api.get(`/issuer/dashboard/${encodeURIComponent(issuerId)}`);
    return res.data;
  },

  rotateIssuerKey: async (payload) => {
    const res = await api.post('/issuer/rotate-key', payload);
    return res.data;
  },

  getIssuerProfile: async (issuerId = null) => {
    const url = issuerId ? `/issuer/public-key?issuerId=${encodeURIComponent(issuerId)}` : '/issuer/public-key';
    const res = await api.get(url);
    return res.data;
  },

  // Credential Issuance
  issueCredential: async (payload) => {
    // payload: { fullName, age, dateOfBirth, secret, issuerId }
    const res = await api.post('/issuer/issue-credential', payload);
    return res.data;
  },

  issueStudentCredential: async (payload) => {
    // payload: { studentId, fullName, collegeName, department, course, graduationYear, enrollmentStatus, issuerId, secret }
    const res = await api.post('/issuer/issue-student-credential', payload);
    return res.data;
  },

  issueKycCredential: async (payload) => {
    // payload: { fullName, kycTier, jurisdiction, idType, issuerId, secret }
    const res = await api.post('/issuer/issue-kyc-credential', payload);
    return res.data;
  },

  issueHumanCredential: async (payload) => {
    // payload: { fullName, livenessScore, sybilResistanceLevel, issuerId, secret }
    const res = await api.post('/issuer/issue-human-credential', payload);
    return res.data;
  },

  getCredentialStatus: async (credentialId) => {
    const res = await api.get(`/issuer/credentials/${credentialId}/status`);
    return res.data;
  },

  listIssuerCredentials: async (issuerId = null, credentialType = null) => {
    const params = new URLSearchParams();
    if (issuerId) params.append('issuerId', issuerId);
    if (credentialType) params.append('credentialType', credentialType);
    const res = await api.get(`/issuer/credentials?${params.toString()}`);
    return res.data;
  },

  // Credential Revocation (Feature 6)
  revokeCredential: async (payload) => {
    // payload: { credentialId, issuerId, reason }
    const res = await api.post('/credentials/revoke', payload);
    return res.data;
  },

  batchCheckStatus: async (credentialIds) => {
    const res = await api.post('/credentials/batch-status', { credentialIds });
    return res.data;
  },

  getRevocationStatus: async (credentialId) => {
    const res = await api.get(`/credentials/${credentialId}/revocation-status`);
    return res.data;
  },

  listRevocations: async () => {
    const res = await api.get('/credentials/revocations');
    return res.data;
  },

  // Credential Renewal Workflow & Admin Expiration/Reminder Stats
  requestCredentialRenewal: async (payload) => {
    // payload: { credentialId, reason, holderEmail? }
    const res = await api.post('/credentials/renewal-request', payload);
    return res.data;
  },

  listRenewalRequests: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/credentials/renewal-requests${query ? '?' + query : ''}`);
    return res.data;
  },

  resolveRenewalRequest: async (requestId, payload) => {
    // payload: { action: 'APPROVED' | 'REJECTED' | 'FULFILLED', resolutionNote?, replacementCredentialId? }
    const res = await api.post(`/credentials/renewal-requests/${encodeURIComponent(requestId)}/resolve`, payload);
    return res.data;
  },

  getExpirationReminderStats: async () => {
    const res = await api.get('/admin/expiration-reminder-stats');
    return res.data;
  },

  // Verifier APIs
  getVerifierEvents: async () => {
    const res = await api.get('/verifier/events');
    return res.data;
  },

  createChallenge: async (payload) => {
    // payload: { verifierId, verifierName, purpose, minAge, credentialType, requiredClaims, eventId }
    const res = await api.post('/verifier/request-challenge', payload);
    return res.data;
  },

  getChallenge: async (requestId) => {
    const res = await api.get(`/verifier/requests/${requestId}`);
    return res.data;
  },

  verifyProof: async (payload) => {
    // payload: { requestId, proof, publicSignals, credentialPayload, issuerSignature }
    const res = await api.post('/verifier/verify-proof', payload);
    return res.data;
  },

  verifySelectiveDisclosure: async (payload) => {
    // payload: { credentialType, credentialPayload, issuerSignature, disclosedClaims, verifierId, verifierName }
    const res = await api.post('/verifier/verify-selective-disclosure', payload);
    return res.data;
  },

  // QR-Based Identity Verification (Feature 4)
  createQrSession: async (payload) => {
    // payload: { verifierId, verifierName, credentialType, requiredClaims, expirySeconds }
    const res = await api.post('/verifier/qr-session', payload);
    return res.data;
  },

  getQrSession: async (sessionId) => {
    const res = await api.get(`/verifier/qr-session/${sessionId}`);
    return res.data;
  },

  scanQrSession: async (sessionId) => {
    const res = await api.patch(`/verifier/qr-session/${sessionId}/scan`);
    return res.data;
  },

  submitQrProof: async (sessionId, payload) => {
    // payload: { proof, publicSignals, credentialPayload, issuerSignature, disclosedClaims, rejectedClaims, credentialBundles }
    const res = await api.post(`/verifier/qr-session/${sessionId}/submit`, payload);
    return res.data;
  },

  rejectQrSession: async (sessionId, payload = {}) => {
    // payload: { reason, credentialId }
    const res = await api.post(`/verifier/qr-session/${sessionId}/reject`, payload);
    return res.data;
  },

  getConsentRecords: async () => {
    const res = await api.get('/verifier/consent-records');
    return res.data;
  },

  // Privacy-Preserving Audit Logs (Feature 10)
  getAuditLogs: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const res = await api.get(`/verifier/audit-logs${query ? '?' + query : ''}`);
    return res.data;
  },

  // Blockchain Issuer Registry (Feature 7)
  getBlockchainStatus: async () => {
    const res = await api.get('/blockchain/status');
    return res.data;
  },

  getAllOnchainIssuers: async () => {
    const res = await api.get('/blockchain/issuers');
    return res.data;
  },

  getOnchainIssuer: async (id) => {
    const res = await api.get(`/blockchain/issuers/${id}`);
    return res.data;
  },

  syncBlockchain: async () => {
    const res = await api.post('/blockchain/sync');
    return res.data;
  },
};

export default apiService;
