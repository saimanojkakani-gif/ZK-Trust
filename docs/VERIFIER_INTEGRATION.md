# ZK-Trust Verifier Integration Guide (R3)

Integrate a new relying-party verifier (event gate, portal, or API service) with **ZK-Trust** in **under 30 minutes** using the existing Node.js + Express REST APIs, Circom/Groth16 proof verifier, and privacy-preserving audit log.

---

## 1. Project Architecture

```text
+------------------+       1. Issue Signed Credential       +------------------+
|  Trusted Issuer  | -------------------------------------> |   User Wallet    |
|  (Ed25519 Keys)  |   Poseidon(attr, secret) + Signature   |  (Client Local)  |
+------------------+                                        +--------+---------+
                                                                     |
                                  2. Challenge (requestId, nonce)    | 3. Local Groth16 Proof
                                 <-----------------------------------|    (Witness stays private)
+------------------+                                                 |
|  Your Verifier   | ------------------------------------------------+
|  (Event Gate /   |   4. POST /api/verifier/verify (proof, signals,
|   Web / Mobile)  |      credentialPayload, issuerSignature)
+--------+---------+
         |
         v
+--------------------------------------------------------------------+
| ZK-Trust Backend (http://localhost:5001/api)                       |
|  1. Challenge status & expiry check                                |
|  2. Issuer registry & active key lookup                            |
|  3. Fast-fail revocation check (credential_revocations)            |
|  4. Ed25519 canonical signature & credential expiry check          |
|  5. Public signal binding (nullifier, commitment, minAge, nonce)   |
|  6. Nullifier uniqueness check                                     |
|  7. Real SnarkJS Groth16 BN254 pairing verification                |
|  8. Atomic challenge consumption (anti-replay, concurrent-safe)    |
|  9. Privacy-preserving audit entry (zero PII / zero proof payload) |
+--------------------------------------------------------------------+
```

---

## 2. Existing Verifier Integration Architecture

| Component | Path | Responsibility |
|---|---|---|
| Routes | `backend/src/routes/verifierRoutes.js` | Exposes challenge, verification, events, and audit endpoints |
| Controller | `backend/src/controllers/verifierController.js` | Nonce generation, checks, atomic replay prevention, audit logging |
| ZK Verifier | `backend/src/services/zkVerifier.js` | Runs `snarkjs.groth16.verify` with `circuits/build/verification_key.json` |
| Crypto Service | `backend/src/services/cryptoService.js` | CSPRNG nonce (`128-bit` BN254 scalar) & Ed25519 signature check |
| Auth Middleware | `backend/src/middleware/verifierAuth.js` | Optional `VERIFIER_API_KEY` header authentication |
| Rate Limiter | `backend/src/middleware/rateLimit.js` | Sliding-window request protection |
| Revocation | `backend/src/controllers/revocationController.js` | Active/revoked checks against `credential_revocations` |
| QR Sessions | `backend/src/controllers/qrController.js` | QR-based verification session workflow |
| Audit Table | `database/schema.sql` (`verification_logs`) | Metadata-only compliance log (`event_id`, `nonce_status`, `reason_code`) |

---

## 3. Prerequisites

- **Node.js** 18+ (tested with Node 24)
- **Running ZK-Trust backend** on `http://localhost:5001` (default embedded `pg-mem` DB works zero-config; external PostgreSQL optional via `DATABASE_URL`)
- **Compiled Circom artifacts** present in `circuits/build/` (`verification_key.json`, `age_verification_final.zkey`, `age_verification_js/age_verification.wasm`)
- *(Optional for frontend wallet proving)* `frontend/` running on `http://localhost:5173`

Start the backend:

```bash
cd backend
npm install
npm run dev
# Listening on http://localhost:5001
```

Confirm health:

```bash
curl http://localhost:5001/api/health
```

---

## 4. Verifier Registration & Setup (Authentication)

1. Choose a unique `verifierId` (e.g. `verifier:my-event-gate`), `verifierName`, and optional `eventId`.
2. **Optional API-Key Authentication:** Set `VERIFIER_API_KEY` in `backend/.env` to protect verifier endpoints in staging/production:
   ```env
   VERIFIER_API_KEY=your-strong-random-api-key
   CHALLENGE_EXPIRY_SECONDS=300
   ```
   When `VERIFIER_API_KEY` is set, every request to verifier endpoints must include:
   ```http
   x-verifier-api-key: your-strong-random-api-key
   ```
   *(Or `Authorization: Bearer your-strong-random-api-key`.)* When unset in local development, requests proceed without an API key so demo flows work out of the box.
3. Discover preset events via `GET /api/verifier/events`.

---

## 5. Actual API Endpoints

Base URL: `http://localhost:5001/api`

| Method | Endpoint | Alias (backward-compatible) | Purpose |
|---|---|---|---|
| `GET` | `/verifier/events` | — | List available event definitions (`eventId`, required claims, verifier metadata) |
| `POST` | `/verifier/challenge` | `/verifier/request-challenge` | Create a single-use verification challenge with CSPRNG `nonce` |
| `GET` | `/verifier/requests/:id` | — | Fetch challenge metadata and current status (`PENDING`, `CONSUMED`, `EXPIRED`) |
| `POST` | `/verifier/verify` | `/verifier/verify-proof` | Verify a nonce-bound Groth16 age proof + issuer signature + revocation |
| `POST` | `/verifier/verify-selective-disclosure` | — | Verify `STUDENT`, `KYC`, or `HUMAN` credential signature + revocation + optional nonce |
| `GET` | `/verifier/audit-logs` | — | Query privacy-preserving audit entries |
| `GET` | `/credentials/:id/revocation-status` | — | Check live revocation status of a credential |
| `POST` | `/verifier/qr-session` | — | Create a QR challenge session (`qrPayload`, `qrDeepLink`) |
| `GET` | `/verifier/qr-session/:id` | — | Poll QR session status |
| `PATCH` | `/verifier/qr-session/:id/scan` | — | Mark QR session `SCANNED` |
| `POST` | `/verifier/qr-session/:id/submit` | — | Submit proof / credential presentation to fulfill a QR session |
| `POST` | `/verifier/qr-session/:id/reject` | — | Record user consent rejection |

---

## 6. Step-by-Step Integration Walkthrough (< 30 Minutes)

### Step A — Request Available Events (Optional, ~1 min)

```bash
curl http://localhost:5001/api/verifier/events
```

Response (`200 OK`):

```json
{
  "events": [
    {
      "eventId": "evt_hackwithaditya_2026",
      "name": "HackWithAditya 2026 – Main Hall",
      "venue": "Aditya University Auditorium",
      "verifierId": "verifier:hackwithaditya-2026",
      "verifierName": "HackWithAditya 2026 Event Gate",
      "requiredCredentialType": "STUDENT",
      "requiredClaims": { "enrollmentStatus": "ENROLLED" },
      "minAge": 18
    }
  ]
}
```

### Step B — Request a Verification Challenge (~3 min)

```bash
curl -X POST http://localhost:5001/api/verifier/challenge \
  -H "Content-Type: application/json" \
  -H "x-verifier-api-key: $VERIFIER_API_KEY" \
  -d '{
    "eventId": "evt_campus_hackathon",
    "verifierId": "verifier:my-event-gate",
    "verifierName": "My Demo Event Gate",
    "purpose": "Confirm attendee is 18+",
    "minAge": 18
  }'
```

Response (`201 Created`):

```json
{
  "requestId": "req_8c6a1f2d-...",
  "eventId": "evt_campus_hackathon",
  "nonce": "24891234019283746501928374650192837465",
  "minAge": 18,
  "credentialType": "AGE",
  "requiredClaims": { "minAge": 18 },
  "verifierId": "verifier:my-event-gate",
  "verifierName": "My Demo Event Gate",
  "purpose": "Confirm attendee is 18+",
  "status": "PENDING",
  "expiresAt": "2026-12-19T10:05:00.000Z"
}
```

### Step C — Obtain a Nonce-Bound Groth16 Proof from the Wallet (~5 min)

On the **client side** (never send `privateAge` or `privateSecret` to the verifier!), use `snarkjs.groth16.fullProve` (see `frontend/src/services/zkProver.js`):

```js
import { generateAgeProof } from './services/zkProver';

const { proof, publicSignals } = await generateAgeProof({
  privateAge: walletPrivateData.age,
  privateSecret: walletPrivateData.secret,
  publicCommitment: credential.commitment,
  minAge: challenge.minAge,
  nonce: challenge.nonce,
});
```

`publicSignals` order produced by `circuits/age_verification.circom`:

| Index | Signal | Description |
|---|---|---|
| `0` | `nullifier` | `Poseidon(privateSecret, nonce)` — unique per request |
| `1` | `publicCommitment` | `Poseidon(privateAge, privateSecret)` — must match issuer-signed commitment |
| `2` | `minAge` | Policy threshold proved — must match challenge `minAge` |
| `3` | `nonce` | Verifier challenge nonce — must match active challenge `nonce` |

### Step D — Submit Proof for Verification (~5 min)

```bash
curl -X POST http://localhost:5001/api/verifier/verify \
  -H "Content-Type: application/json" \
  -H "x-verifier-api-key: $VERIFIER_API_KEY" \
  -d '{
    "requestId": "req_8c6a1f2d-...",
    "eventId": "evt_campus_hackathon",
    "proof": { "pi_a": [...], "pi_b": [...], "pi_c": [...] },
    "publicSignals": ["<nullifier>", "<commitment>", "18", "<nonce>"],
    "credentialPayload": {
      "credentialId": "cred_age_...",
      "issuerId": "did:zktrust:issuer:gov-demo-1",
      "commitment": "<commitment>",
      "issuedAt": "2026-12-19T09:50:00.000Z",
      "expiresAt": "2027-12-19T09:50:00.000Z"
    },
    "issuerSignature": "<ed25519-hex-signature>"
  }'
```

Success Response (`200 OK`):

```json
{
  "verified": true,
  "accessDecision": "ACCESS_GRANTED",
  "message": "Access Granted – Proof cryptographically verified. Age requirement satisfied.",
  "claim": "Age >= 18",
  "verifierName": "My Demo Event Gate",
  "eventId": "evt_campus_hackathon",
  "requestId": "req_8c6a1f2d-...",
  "verificationRefId": "req_8c6a1f2d-...",
  "nullifier": "<nullifier>",
  "nonceStatus": "VALID",
  "reasonCode": "VERIFIED_OK",
  "timestamp": "2026-12-19T10:01:12.412Z",
  "details": {
    "issuerSignatureValid": true,
    "commitmentMatches": true,
    "groth16ProofValid": true,
    "antiReplayVerified": true,
    "credentialActive": true
  }
}
```

### Step E — Student / KYC / Human Credential Verification (Selective Disclosure)

For student event entry (e.g. from an exported student credential QR code):

```bash
curl -X POST http://localhost:5001/api/verifier/verify-selective-disclosure \
  -H "Content-Type: application/json" \
  -d '{
    "credentialType": "STUDENT",
    "eventId": "evt_hackwithaditya_2026",
    "verifierId": "verifier:hackwithaditya-2026",
    "verifierName": "HackWithAditya 2026 Event Gate",
    "credentialPayload": {
      "credentialId": "cred_stu_...",
      "issuerId": "did:zktrust:issuer:mit-edu",
      "commitment": "<commitment>",
      "issuedAt": "...",
      "expiresAt": "..."
    },
    "issuerSignature": "<ed25519-hex-signature>",
    "disclosedClaims": { "enrollmentStatus": "ENROLLED" }
  }'
```

*(Optionally include `"nonce": "<challenge-nonce>"` to bind and atomically consume a challenge created via `POST /api/verifier/challenge`.)*

### Step F — Inspect Privacy-Preserving Audit Logs (~2 min)

```bash
curl "http://localhost:5001/api/verifier/audit-logs?eventId=evt_campus_hackathon&result=VALID"
```

Supported query parameters: `eventId`, `verifierId`, `issuerId`, `claimType`, `result` (`VALID` | `REJECTED`), `dateFrom`, `dateTo`, `limit` (max `100`), `offset`.

Audit rows store **only**: `request_id`, `event_id`, `verifier_id`, `verifier_name`, `issuer_id`, `credential_type`, `requested_claim`, `nullifier`, `commitment`, `result`, `nonce_status`, `reason_code`, `rejection_reason`, `verified_at`.
They **never** store names, emails, phones, DOB, government IDs, raw credentials, private keys, secret salts, or full ZK proofs.

---

## 7. How Nonce-Based Replay Prevention Works

1. `POST /api/verifier/challenge` generates a 128-bit CSPRNG nonce (`crypto.randomBytes(16)`) stored with a SQL `UNIQUE` constraint and `expires_at` (default 300s).
2. The Circom circuit enforces `nullifier <== Poseidon(privateSecret, nonce)` and exposes `nonce` as public input `publicSignals[3]`.
3. `POST /api/verifier/verify` rejects missing, mismatched, expired, or previously consumed nonces **and** previously consumed nullifiers.
4. On valid Groth16 verification, the backend acquires an in-process lock and runs an **atomic conditional SQL update**:
   ```sql
   UPDATE verification_requests
   SET status = 'CONSUMED'
   WHERE request_id = $1 AND status = 'PENDING'
   RETURNING request_id
   ```
5. If two concurrent requests submit the exact same proof simultaneously, **strictly one** receives `200 ACCESS_GRANTED` and the other receives `400 ACCESS_DENIED` with:
   `"Replay Attack Detected – Verification Challenge Already Used."`

---

## 8. Error Codes & HTTP Status Reference

| HTTP | `reasonCode` | `nonceStatus` | Meaning |
|---:|---|---|---|
| `401` | `UNAUTHORIZED_VERIFIER` | — | `VERIFIER_API_KEY` is configured and header is missing/invalid |
| `404` | `CHALLENGE_NOT_FOUND` | `INVALID` | `requestId` does not exist |
| `400` | `MISSING_PARAMETERS` | `N/A` | Required request fields missing |
| `400` | `MISSING_NONCE` | `MISSING` | `publicSignals[3]` nonce missing or empty |
| `400` | `INVALID_NONCE` | `INVALID` | Proof nonce does not match active challenge nonce |
| `400` | `EXPIRED_NONCE` | `EXPIRED` | Challenge exceeded its TTL window |
| `400` | `REPLAY_DETECTED` | `ALREADY_CONSUMED` | Challenge or nullifier was already consumed (including concurrent race) |
| `400` | `UNTRUSTED_ISSUER` | `VALID` | Issuer ID not found in trusted registry |
| `400` | `INACTIVE_ISSUER` | `VALID` | Issuer is deactivated |
| `400` | `CREDENTIAL_REVOKED` | `VALID` | Credential appears in `credential_revocations` or has status `REVOKED` |
| `400` | `CREDENTIAL_EXPIRED` | `VALID` | Credential `expiresAt` is in the past |
| `400` | `INVALID_SIGNATURE` | `VALID` | Ed25519 signature over canonical credential failed |
| `400` | `COMMITMENT_MISMATCH` | `VALID`/`INVALID` | Signed commitment differs from `publicSignals[1]` |
| `400` | `POLICY_MISMATCH` | `VALID`/`INVALID` | Proof `minAge` (`publicSignals[2]`) differs from challenge `minAge` |
| `400` | `INVALID_PROOF` | `VALID` | SnarkJS Groth16 BN254 pairing check failed |
| `429` | `RATE_LIMITED` | — | Exceeded sliding-window request limit (`Retry-After` returned) |

---

## 9. Minimal Node.js Integration Example (Timed Test)

```js
// Run against a live backend: node my_verifier_check.js
const BASE = 'http://localhost:5001/api';

async function checkIntegration() {
  // 1. Discover events
  const eventsRes = await fetch(`${BASE}/verifier/events`);
  const { events } = await eventsRes.json();
  console.log('Available events:', events.map((e) => e.eventId));

  // 2. Request challenge
  const chalRes = await fetch(`${BASE}/verifier/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: events[0].eventId,
      verifierId: 'verifier:demo-external',
      verifierName: 'External Partner Gate',
      purpose: 'Hackathon entry check',
      minAge: 18,
    }),
  });
  const challenge = await chalRes.json();
  console.log('Issued challenge:', challenge.requestId, 'status:', challenge.status);

  // 3. Submit proof (obtain proof + publicSignals from wallet/snarkjs)
  //    Then POST to `${BASE}/verifier/verify` with challenge.requestId.

  // 4. Inspect privacy-preserving audit logs
  const auditRes = await fetch(`${BASE}/verifier/audit-logs?eventId=${events[0].eventId}`);
  const { logs } = await auditRes.json();
  console.log('Audit records:', logs.length);
}

checkIntegration();
```

---

## 10. Automated Verification & Testing

Run the R3 automated integration suite from project root:

```bash
node tests/r3_verifier_integration.test.js
```

Run existing R1/R2 regression suites:

```bash
node tests/circuit_age_scenarios.test.js
node tests/qr_payload_and_session.test.js
node tests/wallet_multi_credential.test.js
node tests/revocation_integration.test.js
node tests/phase2_backend.test.js
node tests/phase3_advanced.test.js
```

---

## 11. Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| `401 UNAUTHORIZED_VERIFIER` | `VERIFIER_API_KEY` is set in `backend/.env`; pass matching `x-verifier-api-key` header. |
| `400 Replay Attack Detected` | Expected on reuse! Request a fresh challenge via `POST /api/verifier/challenge`. |
| `400 CREDENTIAL_REVOKED` | Credential was revoked in `/credentials`; issue a fresh credential to pass. |
| `400 INVALID_NONCE` | The proof was generated with a different nonce than the challenge passed in `requestId`. |
| `400 POLICY_MISMATCH` | Challenge requires e.g. `minAge: 21`, but proof was computed for `minAge: 18`. |
| `400 INVALID_SIGNATURE` | Issuer keypair rotated or `credentialPayload` fields (`credentialId`, `issuerId`, `commitment`, `issuedAt`, `expiresAt`) were modified after issuance. |
| `Verification key not found` | Ensure `circuits/build/verification_key.json` exists. |
| `EADDRINUSE` / `EACCES` on port `5000` | Windows Hyper-V reserves port `5000`; ZK-Trust defaults to port **`5001`**. |
