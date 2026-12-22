import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: process.env.PORT || 5001,
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  issuer: {
    id: process.env.ISSUER_ID || 'did:zktrust:issuer:gov-demo-1',
    name: process.env.ISSUER_NAME || 'Official Identity & Licensing Authority (Demo)',
    // Pre-configured Ed25519 demo private/public key if provided, or generated at runtime
    privateKeyPem: process.env.ISSUER_PRIVATE_KEY || '',
    publicKeyPem: process.env.ISSUER_PUBLIC_KEY || '',
  },
  verification: {
    challengeExpirySeconds: parseInt(process.env.CHALLENGE_EXPIRY_SECONDS || '300', 10), // 5 minutes
    verifierApiKey: (process.env.VERIFIER_API_KEY || '').trim(), // Optional API key for external verifier auth
    circuitVerificationKeyPath: path.resolve(
      __dirname,
      '../../../circuits/build/verification_key.json'
    ),
  },
  auth: {
    jwtSecret: (process.env.AUTH_JWT_SECRET || '').trim(),
    tokenTtlSeconds: parseInt(process.env.AUTH_TOKEN_TTL_SECONDS || '3600', 10), // 1 hour
    enforceRbac: process.env.ENFORCE_RBAC === 'true',
  },
  email: {
    smtpHost: (process.env.SMTP_HOST || '').trim(),
    smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
    smtpSecure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
    smtpUser: (process.env.SMTP_USER || '').trim(),
    smtpPass: process.env.SMTP_PASS || '',
    from: (process.env.EMAIL_FROM || '').trim(),
  },
  otp: {
    expirySeconds: parseInt(process.env.OTP_EXPIRY_SECONDS || '300', 10), // 5 minutes
    maxAttempts: parseInt(process.env.OTP_MAX_ATTEMPTS || '5', 10),
    resendCooldownSeconds: parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS || '60', 10),
    rateLimitMaxRequests: parseInt(process.env.OTP_RATE_LIMIT_MAX_REQUESTS || '5', 10),
    rateLimitWindowSeconds: parseInt(process.env.OTP_RATE_LIMIT_WINDOW_SECONDS || '900', 10), // 15 min
    verificationTokenTtlSeconds: parseInt(process.env.OTP_VERIFICATION_TOKEN_TTL_SECONDS || '900', 10), // 15 min
  },
};
