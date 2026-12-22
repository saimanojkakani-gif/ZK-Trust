-- ============================================================================
-- ZK-Trust Extended Database Schema (PostgreSQL & pg-mem compatible)
-- Privacy-Preserving Digital Identity Verification
--
-- CRITICAL PRIVACY PRINCIPLE:
-- Under NO circumstances does this schema store:
-- - Exact user age or date of birth
-- - Plaintext student ID numbers, passport/national ID numbers
-- - Cryptographic secrets (salts / blinding factors)
-- - Private witness signals
-- ============================================================================

-- 1. Organizations Table (Universities, Banks, KYC Providers, Attesters)
CREATE TABLE IF NOT EXISTS organizations (
    org_id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    org_type VARCHAR(64) NOT NULL, -- 'UNIVERSITY', 'GOVERNMENT', 'KYC_PROVIDER', 'HUMAN_ATTESTER'
    contact_email VARCHAR(255),
    registrar_email VARCHAR(255) UNIQUE, -- Normalized lowercase institutional registrar email
    institutional_domain VARCHAR(255),   -- Normalized official institutional domain (e.g. cmu.edu)
    email_verified BOOLEAN DEFAULT FALSE,
    email_verified_at TIMESTAMP WITH TIME ZONE,
    website VARCHAR(255),
    is_verified BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 1b. Email OTP Verifications (Never stores plaintext OTPs)
CREATE TABLE IF NOT EXISTS email_otp_verifications (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,          -- Normalized lowercase email
    institutional_domain VARCHAR(255),    -- Normalized institutional domain at OTP request time
    university_name VARCHAR(255),         -- Optional institution name for status emails
    otp_hash VARCHAR(255) NOT NULL,       -- scrypt hash of OTP (never plaintext)
    otp_salt VARCHAR(64) NOT NULL,        -- Random per-OTP salt
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 5,
    is_consumed BOOLEAN DEFAULT FALSE,
    verification_status VARCHAR(32) DEFAULT 'PENDING', -- 'PENDING', 'VERIFIED', 'FAILED', 'REJECTED'
    status_notification_sent BOOLEAN DEFAULT FALSE,
    status_notification_key VARCHAR(128),
    verified_at TIMESTAMP WITH TIME ZONE,
    verification_token_hash VARCHAR(255), -- SHA-256 hash of single-use registration proof token
    token_expires_at TIMESTAMP WITH TIME ZONE,
    token_consumed BOOLEAN DEFAULT FALSE,
    last_sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Trusted Issuers Table (Multi-Issuer System)
CREATE TABLE IF NOT EXISTS issuers (
    issuer_id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    public_key TEXT NOT NULL,          -- Ed25519 public key in PEM format
    org_id VARCHAR(64) REFERENCES organizations(org_id),
    issuer_type VARCHAR(64) DEFAULT 'GOVERNMENT', -- 'GOVERNMENT', 'UNIVERSITY', 'KYC_PROVIDER', 'HUMAN_PROVIDER'
    description TEXT,
    onchain_address VARCHAR(128),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Base Credentials Registry (Metadata & Commitments only)
CREATE TABLE IF NOT EXISTS credentials (
    credential_id VARCHAR(64) PRIMARY KEY,
    issuer_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    credential_type VARCHAR(64) DEFAULT 'AGE', -- 'AGE', 'STUDENT', 'KYC', 'HUMAN'
    holder_user_id INTEGER,            -- Optional link to authenticated holder account
    holder_email VARCHAR(255),         -- Optional registered email for expiry reminders
    commitment TEXT NOT NULL,          -- Poseidon(attributes, secret)
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(32) DEFAULT 'ACTIVE', -- 'ACTIVE', 'REVOKED', 'EXPIRED'
    issuer_signature TEXT NOT NULL,    -- Ed25519 signature over canonical payload
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3b. Credential Expiration Email Reminders (Prevents duplicate emails across restarts)
CREATE TABLE IF NOT EXISTS credential_email_reminders (
    id SERIAL PRIMARY KEY,
    credential_id VARCHAR(64) NOT NULL REFERENCES credentials(credential_id),
    reminder_type VARCHAR(32) NOT NULL, -- 'REMINDER_7_DAYS', 'REMINDER_2_DAYS', 'EXPIRED'
    recipient_email VARCHAR(255) NOT NULL,
    scheduled_date VARCHAR(32) NOT NULL,
    sent_at TIMESTAMP WITH TIME ZONE,
    delivery_status VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- 'SENT', 'FAILED'
    attempts INTEGER DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (credential_id, reminder_type)
);

-- 3c. Credential Renewal Requests (Holder -> Authorized Issuer)
CREATE TABLE IF NOT EXISTS credential_renewal_requests (
    id SERIAL PRIMARY KEY,
    request_id VARCHAR(64) NOT NULL UNIQUE,
    credential_id VARCHAR(64) NOT NULL REFERENCES credentials(credential_id),
    holder_user_id INTEGER,
    holder_email VARCHAR(255),
    issuer_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    credential_type VARCHAR(64) DEFAULT 'AGE',
    reason TEXT,
    status VARCHAR(32) DEFAULT 'PENDING', -- 'PENDING', 'APPROVED', 'REJECTED', 'FULFILLED'
    replacement_credential_id VARCHAR(64),
    resolution_note TEXT,
    resolved_by INTEGER,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. Student Credentials Registry
CREATE TABLE IF NOT EXISTS student_credentials (
    credential_id VARCHAR(64) PRIMARY KEY REFERENCES credentials(credential_id),
    institution_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    student_id_hash TEXT NOT NULL,
    department VARCHAR(128) NOT NULL,
    course VARCHAR(128) NOT NULL,
    graduation_year INTEGER NOT NULL,
    enrollment_status VARCHAR(32) DEFAULT 'ENROLLED', -- 'ENROLLED', 'GRADUATED', 'SUSPENDED'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. KYC Credentials Registry
CREATE TABLE IF NOT EXISTS kyc_credentials (
    credential_id VARCHAR(64) PRIMARY KEY REFERENCES credentials(credential_id),
    provider_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    kyc_tier INTEGER NOT NULL CHECK (kyc_tier >= 1 AND kyc_tier <= 3),
    jurisdiction VARCHAR(64) NOT NULL,
    id_type_hash TEXT NOT NULL,
    verification_standard VARCHAR(128) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6. Proof of Human Attestations
CREATE TABLE IF NOT EXISTS human_credentials (
    credential_id VARCHAR(64) PRIMARY KEY REFERENCES credentials(credential_id),
    attester_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    liveness_score NUMERIC(5,2) NOT NULL,
    sybil_resistance_level VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 7. Credential Revocations Registry
CREATE TABLE IF NOT EXISTS credential_revocations (
    id SERIAL PRIMARY KEY,
    credential_id VARCHAR(64) NOT NULL REFERENCES credentials(credential_id),
    issuer_id VARCHAR(64) NOT NULL REFERENCES issuers(issuer_id),
    reason TEXT NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 8. Verification Requests (Challenges & Nonces)
CREATE TABLE IF NOT EXISTS verification_requests (
    request_id VARCHAR(64) PRIMARY KEY,
    event_id VARCHAR(64),                -- Optional event identifier for event entry verifiers (R3)
    verifier_id VARCHAR(64) NOT NULL,
    verifier_name VARCHAR(255) NOT NULL,
    purpose TEXT NOT NULL,
    credential_type VARCHAR(64) DEFAULT 'AGE',
    min_age INTEGER CHECK (min_age >= 0 AND min_age <= 150),
    required_claims TEXT,
    nonce TEXT NOT NULL UNIQUE,        -- Unique cryptographic challenge
    status VARCHAR(32) DEFAULT 'PENDING', -- 'PENDING', 'CONSUMED', 'REJECTED', 'EXPIRED'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);

-- 9. QR Verification Sessions
CREATE TABLE IF NOT EXISTS qr_verification_sessions (
    session_id VARCHAR(64) PRIMARY KEY,
    verifier_id VARCHAR(64) NOT NULL,
    verifier_name VARCHAR(255) NOT NULL,
    credential_type VARCHAR(64) NOT NULL, -- 'AGE', 'STUDENT', 'KYC', 'HUMAN', 'MULTI_CLAIM'
    required_claims TEXT NOT NULL,        -- JSON serialized claims
    nonce TEXT NOT NULL UNIQUE,
    status VARCHAR(32) DEFAULT 'PENDING', -- 'PENDING', 'SCANNED', 'VERIFIED', 'EXPIRED', 'REJECTED'
    result_payload TEXT,                  -- JSON serialized verification outcome
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);

-- 10. User Consent Records (Selective Disclosure History)
CREATE TABLE IF NOT EXISTS user_consent_records (
    id SERIAL PRIMARY KEY,
    session_or_request_id VARCHAR(64) NOT NULL,
    verifier_id VARCHAR(64) NOT NULL,
    credential_id VARCHAR(64) NOT NULL,
    approved_attributes TEXT NOT NULL,   -- JSON string of approved claims
    rejected_attributes TEXT,            -- JSON string of rejected claims
    consent_action VARCHAR(32) NOT NULL, -- 'APPROVED', 'REJECTED', 'PARTIAL_APPROVAL'
    consented_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 11. Privacy-Preserving Verification Audit Logs
CREATE TABLE IF NOT EXISTS verification_logs (
    id SERIAL PRIMARY KEY,
    request_id VARCHAR(64) NOT NULL,
    event_id VARCHAR(64),                -- Event ID for event entry verification (R3)
    verifier_id VARCHAR(64) NOT NULL,
    verifier_name VARCHAR(255) NOT NULL,
    issuer_id VARCHAR(64),
    credential_type VARCHAR(64) DEFAULT 'AGE',
    requested_claim VARCHAR(128) NOT NULL, -- e.g., 'Age >= 18', 'Student Enrolled', 'KYC Tier >= 2'
    nullifier TEXT NOT NULL,             -- Unique nullifier from ZK circuit to prevent double-spending
    commitment TEXT NOT NULL,            -- Associated public commitment
    result VARCHAR(32) NOT NULL,         -- 'VALID', 'REJECTED'
    nonce_status VARCHAR(32),            -- 'VALID', 'MISSING', 'INVALID', 'EXPIRED', 'ALREADY_CONSUMED', 'N/A'
    reason_code VARCHAR(64),             -- e.g., 'VERIFIED_OK', 'REPLAY_DETECTED', 'INVALID_PROOF', 'CREDENTIAL_REVOKED'
    rejection_reason TEXT,
    verified_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indices for performance and anti-replay lookups
CREATE INDEX IF NOT EXISTS idx_requests_nonce ON verification_requests(nonce);
CREATE INDEX IF NOT EXISTS idx_qr_nonce ON qr_verification_sessions(nonce);
CREATE INDEX IF NOT EXISTS idx_logs_nullifier ON verification_logs(nullifier);
CREATE INDEX IF NOT EXISTS idx_credentials_commitment ON credentials(commitment);
CREATE INDEX IF NOT EXISTS idx_revocations_cred_id ON credential_revocations(credential_id);
CREATE INDEX IF NOT EXISTS idx_logs_verified_at ON verification_logs(verified_at);
CREATE INDEX IF NOT EXISTS idx_logs_claim_type ON verification_logs(requested_claim);
CREATE INDEX IF NOT EXISTS idx_logs_result ON verification_logs(result);
CREATE INDEX IF NOT EXISTS idx_email_otp_email ON email_otp_verifications(email);
CREATE INDEX IF NOT EXISTS idx_email_otp_expires ON email_otp_verifications(expires_at);

-- 12. Platform Users for R4 Role-Based Access Control (Passwords hashed with scrypt + salt)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,         -- Format: scrypt$N$r$p$<saltHex>$<hashHex> (NEVER plaintext)
    role VARCHAR(32) NOT NULL CHECK (role IN ('ISSUER', 'HOLDER', 'VERIFIER', 'ADMIN')),
    is_active BOOLEAN DEFAULT TRUE,
    token_version INTEGER DEFAULT 0,     -- Incremented on password reset to invalidate old JWTs
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 12b. Password Reset OTPs (Never stores plaintext OTPs or reset tokens)
CREATE TABLE IF NOT EXISTS password_reset_otps (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    email VARCHAR(255) NOT NULL,
    otp_hash VARCHAR(255) NOT NULL,
    otp_salt VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 5,
    is_consumed BOOLEAN DEFAULT FALSE,
    verified_at TIMESTAMP WITH TIME ZONE,
    reset_token_hash VARCHAR(255),
    reset_token_expires_at TIMESTAMP WITH TIME ZONE,
    reset_token_consumed BOOLEAN DEFAULT FALSE,
    last_sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pwd_reset_email ON password_reset_otps(email);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_expires ON password_reset_otps(expires_at);

-- 13. Admin Security Audit Logs (R4 — NEVER stores passwords, tokens, private keys, or raw credentials)
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(64),
    user_role VARCHAR(32) NOT NULL,
    action VARCHAR(128) NOT NULL,
    resource VARCHAR(128),
    status VARCHAR(32) NOT NULL,         -- 'SUCCESS', 'FAILURE', 'DENIED'
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_admin_audit_role ON admin_audit_logs(user_role);

-- 14. Performance & Cryptographic Telemetry (NEVER stores witness data, proof payloads, passwords, or JWTs)
CREATE TABLE IF NOT EXISTS performance_metrics (
    id SERIAL PRIMARY KEY,
    metric_type VARCHAR(64) NOT NULL,     -- 'PROOF_GEN_MS', 'PROOF_VERIFY_MS', 'API_RESPONSE_MS', 'INVALID_PROOF_CHECK'
    metric_value NUMERIC(12,2) NOT NULL,
    operation_id VARCHAR(128),            -- Safe request ID or route path (never PII)
    outcome VARCHAR(32) DEFAULT 'OK',     -- 'VALID', 'INVALID', 'REJECTED', 'ACCEPTED', 'OK', 'ERROR'
    credential_type VARCHAR(32),          -- 'AGE', 'STUDENT', 'KYC', 'HUMAN', or NULL
    data_source VARCHAR(32) DEFAULT 'PRODUCTION', -- 'PRODUCTION' | 'BENCHMARK'
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 15. Authentication Events Telemetry (NEVER stores passwords, emails, or tokens)
CREATE TABLE IF NOT EXISTS authentication_events (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(64),
    event_type VARCHAR(32) NOT NULL,      -- 'LOGIN'
    status VARCHAR(32) NOT NULL,          -- 'SUCCESS', 'FAILURE', 'ERROR'
    failure_category VARCHAR(64) DEFAULT 'NONE', -- 'NONE', 'INVALID_CREDENTIALS', 'ACCOUNT_DISABLED', 'SERVER_ERROR'
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 16. Periodic System Health Monitoring Logs (True availability calculation)
CREATE TABLE IF NOT EXISTS system_health_logs (
    id SERIAL PRIMARY KEY,
    service_name VARCHAR(64) NOT NULL,    -- 'API_CORE', 'DATABASE', 'BLOCKCHAIN_REGISTRY'
    status VARCHAR(32) NOT NULL,          -- 'UP', 'DOWN', 'DEGRADED'
    response_time_ms NUMERIC(10,2) DEFAULT 0,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_perf_metric_type ON performance_metrics(metric_type);
CREATE INDEX IF NOT EXISTS idx_perf_timestamp ON performance_metrics(timestamp);
CREATE INDEX IF NOT EXISTS idx_perf_cred_type ON performance_metrics(credential_type);
CREATE INDEX IF NOT EXISTS idx_auth_events_timestamp ON authentication_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_auth_events_status ON authentication_events(status);
CREATE INDEX IF NOT EXISTS idx_health_logs_timestamp ON system_health_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_health_logs_service ON system_health_logs(service_name);
