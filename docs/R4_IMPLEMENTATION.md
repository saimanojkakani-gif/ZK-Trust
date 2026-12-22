# ZK-Trust — R4 Implementation: Role-Based Access and Protection of Credentials

HackWithAditya 2026 — Phase 2 (Requirement **R4**)

This document describes the minimal, backward-compatible R4 security enhancement added to **ZK-Trust** without altering the existing R1 (Credential Issuance & Wallet), R2 (Circom/Groth16 ZK Proof Generation & Verification), or R3 (Verifier Integration, Replay Prevention & Privacy Audit Logs) architecture or UI design.

---

## 1. Security Architecture Overview

- **Four Roles:** `ISSUER`, `HOLDER`, `VERIFIER`, and `ADMIN`.
- **Authentication:** HMAC-SHA256 signed JWT Bearer tokens (`Authorization: Bearer <token>`) issued on login or self-registration, verified with `crypto.timingSafeEqual`.
- **Password Storage:** OWASP-recommended memory-hard `scrypt` (`N=16384, r=8, p=1`, 64-byte derived key, 16-byte random per-user salt). Stored format: `scrypt$N$r$p$<saltHex>$<derivedKeyHex>`. Plaintext passwords are never stored, logged, or returned.
- **Authorization:**
  - Unauthenticated requests to protected routes return **HTTP `401`** (`UNAUTHENTICATED` / `INVALID_TOKEN`).
  - Authenticated requests with an insufficient role return **HTTP `403`** (`FORBIDDEN`).
  - Self-registration as `ADMIN` is strictly blocked with **HTTP `403`** (`FORBIDDEN_ROLE`).
- **Backward Compatibility (`optionalRbac`):** Existing R1/R2/R3 routes keep working unchanged for local demos and legacy clients when `ENFORCE_RBAC=false` and no token is sent. Whenever a Bearer token **is** provided — or when `ENFORCE_RBAC=true` — strict JWT authentication (`401`) and role checks (`403`) are enforced.
- **Input Validation & Rate Limiting:** Dedicated middleware validates login/registration bodies (`400 INVALID_INPUT`) and applies sliding-window rate limiting (`429 RATE_LIMITED` with `Retry-After` header).
- **Secrets & Git Hygiene:** All secrets are read from environment variables (`backend/.env.example`), `.env` is ignored in `.gitignore`, and if `AUTH_JWT_SECRET` is omitted in local dev, a runtime 48-byte CSPRNG secret is generated instead of using a weak hardcoded value.
- **Admin Security Audit Log:** All critical security events (`USER_LOGIN`, `USER_LOGOUT`, `USER_REGISTER`, `AUTH_REQUIRED`, `INVALID_TOKEN`, `FORBIDDEN_ACCESS`, `VIEW_ADMIN_AUDIT_LOGS`) are persisted in `admin_audit_logs` with recursive redaction of sensitive fields (`password`, `token`, `privateKey`, `secret`, `dob`, `studentId`, `otp`, `Bearer ...`, and PEM private key blocks).

---

## 2. Role-Based Access Control (RBAC) Matrix

| Endpoint / Resource | `ISSUER` | `HOLDER` | `VERIFIER` | `ADMIN` | Unauthenticated |
| --- | :---: | :---: | :---: | :---: | :---: |
| `POST /api/auth/register` (roles: `HOLDER`/`ISSUER`/`VERIFIER` only) | Allow | Allow | Allow | `403` blocked | Allow (public) |
| `POST /api/auth/login` | Allow | Allow | Allow | Allow | Allow (public) |
| `POST /api/auth/logout` | `200` | `200` | `200` | `200` | `401` |
| `GET /api/auth/me` | `200` | `200` | `200` | `200` | `401` |
| `GET /api/auth/rbac/issuer-panel` | `200` | `403` | `403` | `200` | `401` |
| `GET /api/auth/rbac/holder-vault` | `403` | `200` | `403` | `200` | `401` |
| `GET /api/auth/rbac/verifier-desk` | `403` | `403` | `200` | `200` | `401` |
| `GET /api/auth/rbac/admin-console` | `403` | `403` | `403` | `200` | `401` |
| `GET /api/admin/audit-logs` | `403` | `403` | `403` | `200` | `401` |
| `GET /api/admin/users` | `403` | `403` | `403` | `200` | `401` |
| Issuer write/dashboard routes (`/api/issuer/dashboard/:issuerId`, `/rotate-key`, `/issue-*`) | `200` | `403`* | `403`* | `200` | `401` if `ENFORCE_RBAC=true`* |
| `POST /api/credentials/revoke` | `200` | `403`* | `403`* | `200` | `401` if `ENFORCE_RBAC=true`* |
| `POST /api/verifier/request-challenge`, `/challenge` | `403`* | `403`* | `200` | `200` | `401` if `ENFORCE_RBAC=true`* |
| `POST /api/verifier/verify-proof`, `/verify`, `/verify-selective-disclosure` | `403`* | `200` | `200` | `200` | `401` if `ENFORCE_RBAC=true`* |

*\*Enforced via `optionalRbac`: always returns `401`/`403` when a Bearer token is supplied or when `ENFORCE_RBAC=true`.*

---

## 3. API Endpoints

Both `/api/auth` and `/api/admin` mount `backend/src/routes/authRoutes.js`:

- `POST /api/auth/register` — Rate-limited (`15 req / 15 min`), validates username/email/password/role, blocks `ADMIN` self-registration (`403`), returns `201` with safe `user` and JWT `token` (duplicate email/username returns `409`).
- `POST /api/auth/login` — Rate-limited (`15 req / 15 min`), verifies password with timing-safe `scrypt`, returns `200` with safe `user` and JWT `token` (invalid credentials return `401`, deactivated account returns `403`).
- `POST /api/auth/logout` — Requires valid JWT (`401`), records `USER_LOGOUT` in `admin_audit_logs`.
- `GET /api/auth/me` — Requires valid JWT (`401`), returns safe user profile (`id`, `username`, `email`, `role`, `isActive`, `createdAt`).
- `GET /api/auth/rbac/{issuer-panel|holder-vault|verifier-desk|admin-console}` — Strict RBAC verification gates.
- `GET /api/admin/audit-logs` — Rate-limited (`60 req / min`), `ADMIN` only (`403` for other roles). Supports query filters `role`, `action`, `status`, `userId`, `limit` (1–100), and `offset`.
- `GET /api/admin/users` — Rate-limited (`60 req / min`), `ADMIN` only. Returns user directory without `password_hash`.

---

## 4. Database Schema Additions (Non-Destructive)

Added to `database/schema.sql` without modifying or dropping existing tables:

- **`users`**: `id`, `username` (UNIQUE), `email` (UNIQUE), `password_hash`, `role` (`CHECK (role IN ('ISSUER','HOLDER','VERIFIER','ADMIN'))`), `is_active`, `created_at`
- **`admin_audit_logs`**: `id`, `user_id`, `user_role`, `action`, `resource`, `status`, `details`, `created_at`
- **Indexes**: `idx_users_email`, `idx_users_role`, `idx_admin_audit_role`, `idx_admin_audit_created_at`

---

## 5. Environment Variables & Default Demo Accounts

Defined in `backend/.env.example` (never commit `.env`; verified present in `.gitignore`):

```env
AUTH_JWT_SECRET=
AUTH_TOKEN_TTL_SECONDS=3600
ENFORCE_RBAC=false
DEMO_ISSUER_PASSWORD=
DEMO_HOLDER_PASSWORD=
DEMO_VERIFIER_PASSWORD=
DEMO_ADMIN_PASSWORD=
```

At server startup, `initDefaultUsers()` seeds four accounts (if absent) with `scrypt`-hashed passwords:

| Role | Email | Default Dev Password (Override via env) |
| --- | --- | --- |
| `ISSUER` | `issuer@zktrust.local` | `Issuer@ZK2026!` (`DEMO_ISSUER_PASSWORD`) |
| `HOLDER` | `holder@zktrust.local` | `Holder@ZK2026!` (`DEMO_HOLDER_PASSWORD`) |
| `VERIFIER` | `verifier@zktrust.local` | `Verifier@ZK2026!` (`DEMO_VERIFIER_PASSWORD`) |
| `ADMIN` | `admin@zktrust.local` | `Admin@ZK2026!` (`DEMO_ADMIN_PASSWORD`) |

---

## 6. Files Created & Modified

### Created
- `backend/src/services/authService.js` — `scrypt` password hashing, JWT sign/verify, `sanitizeDetails`, `logAdminAction`, `initDefaultUsers`
- `backend/src/middleware/auth.js` — `requireAuth`, `requireRole`, `optionalRbac`
- `backend/src/middleware/validateInput.js` — `validateLoginInput`, `validateRegisterInput`
- `backend/src/controllers/authController.js` — auth, profile, role gates, admin audit logs, admin users
- `backend/src/routes/authRoutes.js` — `/api/auth` and `/api/admin` routes with rate limiting
- `tests/r4_rbac_security.test.js` — 14 automated R4 security & RBAC tests
- `docs/R4_IMPLEMENTATION.md` — this documentation

### Modified (Minimal, Backward-Compatible)
- `database/schema.sql` — added `users`, `admin_audit_logs`, and indexes
- `backend/src/config/index.js` — added `config.auth`
- `backend/.env.example` — documented R4 env vars
- `backend/src/server.js` — mounted `/api/auth` & `/api/admin`, called `initDefaultUsers()` on startup
- `backend/src/routes/issuerRoutes.js` — added `optionalRbac('ISSUER', 'ADMIN')`
- `backend/src/routes/credentialRoutes.js` — added `optionalRbac('ISSUER', 'ADMIN')`
- `backend/src/routes/verifierRoutes.js` — added `optionalRbac(...)`
- `frontend/src/services/api.js` — Bearer token request interceptor + auth/admin API helpers
- `frontend/src/pages/Settings.jsx` — minimal Role-Based Authentication (login/logout) & Admin Security Audit Logs viewer preserving existing design

---

## 7. Automated Test & Verification Results

Run from repository root:

```powershell
node backend/src/db/migrate.js
node tests/r4_rbac_security.test.js
```

| Suite | Result |
| --- | --- |
| `backend/src/db/migrate.js` | Passed (`SQL schema syntax validated`) |
| `tests/r4_rbac_security.test.js` | **14 / 14 passed** |
| `tests/r3_verifier_integration.test.js` (R3) | **15 / 15 passed** |
| `tests/revocation_integration.test.js` (R1) | **8 / 8 passed** |
| `tests/wallet_multi_credential.test.js` (R1) | **8 / 8 passed** |
| `tests/qr_payload_and_session.test.js` (R1) | **11 / 11 passed** |
| `tests/circuit_age_scenarios.test.js` (R2) | **3 / 3 passed** |
| `tests/phase2_backend.test.js` | **22 / 22 passed** |
| `tests/phase3_advanced.test.js` | **12 / 12 passed** |
| `tests/university_email_verification.test.js` | **23 / 23 passed** |

---

## 8. Judge / Mentor Demonstration Steps

1. Start the backend (`PORT=5001`) and frontend (`npm run dev` in `frontend/`).
2. Navigate to **Settings** (`/settings`) in the existing dashboard.
3. **Demo Non-Admin Access Denial (`403`):**
   - Sign in as **Holder** (`holder@zktrust.local` / `Holder@ZK2026!`).
   - Confirm the **Admin Security Audit Logs** section shows an unauthorized access (`403`) message.
4. **Demo Admin Audit Log Access (`200`):**
   - Sign out and sign in as **Admin** (`admin@zktrust.local` / `Admin@ZK2026!`).
   - Confirm the **Admin Security Audit Logs** table loads with `USER_LOGIN`, `USER_LOGOUT`, and `FORBIDDEN_ACCESS` entries containing only `user_id`, `user_role`, `action`, `status`, and `created_at` (no passwords, tokens, keys, or raw credentials).
5. **Demo Invalid Input & Strict Mode (optional API demo):**
   - Send `POST /api/auth/login` with empty body → HTTP `400 INVALID_INPUT`.
   - Send `GET /api/admin/audit-logs` without `Authorization` header → HTTP `401 UNAUTHENTICATED`.
   - Send `POST /api/auth/register` with `"role": "ADMIN"` → HTTP `403 FORBIDDEN_ROLE`.
   - Set `ENFORCE_RBAC=true` and restart backend to enforce strict JWT RBAC across all R1/R2/R3 write/verify endpoints.
6. **Confirm R1, R2, R3 Preservation:**
   - Issue a credential, generate a Groth16 proof, scan QR, verify with replay protection, and check privacy-preserving verification audit logs — all unchanged.
