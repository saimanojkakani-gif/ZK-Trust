import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { newDb } from 'pg-mem';
import { config } from '../config/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let poolInstance = null;
let isInMemory = false;

/**
 * Initializes the database connection and creates required tables.
 */
export async function initDatabase() {
  const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  if (config.databaseUrl) {
    try {
      console.log('Connecting to PostgreSQL database...');
      const { Pool } = pg;
      const pool = new Pool({ connectionString: config.databaseUrl });
      // Test connection
      await pool.query('SELECT 1');
      console.log('Connected to external PostgreSQL successfully.');
      await pool.query(schemaSql);
      // Safe idempotent migrations for existing PostgreSQL installations
      await pool.query(`
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS registrar_email VARCHAR(255);
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS institutional_domain VARCHAR(255);
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP WITH TIME ZONE;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_registrar_email ON organizations(registrar_email);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_email_otp_token_hash ON email_otp_verifications(verification_token_hash);
        ALTER TABLE verification_requests ADD COLUMN IF NOT EXISTS event_id VARCHAR(64);
        ALTER TABLE verification_logs ADD COLUMN IF NOT EXISTS event_id VARCHAR(64);
        ALTER TABLE verification_logs ADD COLUMN IF NOT EXISTS nonce_status VARCHAR(32);
        ALTER TABLE verification_logs ADD COLUMN IF NOT EXISTS reason_code VARCHAR(64);
        ALTER TABLE email_otp_verifications ADD COLUMN IF NOT EXISTS university_name VARCHAR(255);
        ALTER TABLE email_otp_verifications ADD COLUMN IF NOT EXISTS verification_status VARCHAR(32) DEFAULT 'PENDING';
        ALTER TABLE email_otp_verifications ADD COLUMN IF NOT EXISTS status_notification_sent BOOLEAN DEFAULT FALSE;
        ALTER TABLE email_otp_verifications ADD COLUMN IF NOT EXISTS status_notification_key VARCHAR(128);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 0;
        ALTER TABLE credentials ADD COLUMN IF NOT EXISTS holder_user_id INTEGER;
        ALTER TABLE credentials ADD COLUMN IF NOT EXISTS holder_email VARCHAR(255);
        ALTER TABLE credential_renewal_requests ADD COLUMN IF NOT EXISTS resolution_note TEXT;
        ALTER TABLE credential_renewal_requests ADD COLUMN IF NOT EXISTS resolved_by INTEGER;
        ALTER TABLE credential_renewal_requests ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITH TIME ZONE;
        UPDATE credentials SET expires_at = issued_at + INTERVAL '1 month' WHERE expires_at IS NULL AND issued_at IS NOT NULL;
      `);
      console.log('Database tables migrated successfully.');
      poolInstance = pool;
      isInMemory = false;
      return;
    } catch (err) {
      console.warn('Failed to connect to PostgreSQL, falling back to embedded pg-mem store:', err.message);
    }
  }

  // Fallback / Default: Embedded in-memory Postgres emulator (pg-mem)
  console.log('Initializing embedded in-memory PostgreSQL engine (pg-mem)...');
  const db = newDb();
  
  // Register custom Postgres functions if needed
  db.public.none(schemaSql);

  const { Pool } = db.adapters.createPg();
  poolInstance = new Pool();
  isInMemory = true;
  console.log('Embedded database initialized and schema applied successfully.');
}

/**
 * Executes a parameterized SQL query.
 */
export async function query(text, params = []) {
  if (!poolInstance) {
    await initDatabase();
  }
  return poolInstance.query(text, params);
}

/**
 * Returns whether the database is running in-memory or on external Postgres.
 */
export function isUsingInMemoryDb() {
  return isInMemory;
}
