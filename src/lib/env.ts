import { isStrongAdminPassword } from "./validators";

/**
 * Central environment validation for P0 secret hygiene.
 *
 * This module NEVER returns secret values for logging and NEVER prints them.
 * All error messages describe WHAT is missing and HOW to generate it, without
 * echoing the configured value.
 *
 * Classification used by `.env.example`:
 *   REQUIRED in production  — MONGODB_URI, JWT_SECRET, ADMIN_EMAIL/ADMIN_PASSWORD,
 *                             ACCOUNT_ENCRYPTION_KEY, CRON_SECRET, SMM_API_KEY,
 *                             SMTP_HOST/SMTP_USER/SMTP_PASS/SMTP_FROM
 *   OPTIONAL                — Razorpay keys (required only for live payments),
 *                             Google OAuth, HEALTH_SECRET, trusted-proxy and
 *                             worker tuning settings
 *   DEVELOPMENT ONLY        — demo checkout fallback (non-production only)
 *   PUBLIC/PUBLISHABLE      — NEXT_PUBLIC_RAZORPAY_KEY_ID only (publishable Key ID)
 */

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Heuristic strength check for high-entropy secrets.
 * Requires length AND charset diversity AND rejects well-known placeholders.
 * Does not inspect the real secret beyond boolean checks and never logs it.
 */
function looksWeakSecret(value: string): boolean {
  const v = value.trim();
  if (v.length < 32) return true;
  const lower = v.toLowerCase();
  const weakSubstrings = [
    "changethis",
    "change-this",
    "change_this",
    "gen_",
    "placeholder",
    "replace",
    "insert",
    "password",
    "secret",
    "test",
    "development",
    "example",
    "sample",
    "123456",
    "yourpanel",
    "smmpanel",
  ];
  if (weakSubstrings.some((w) => lower.includes(w))) return true;
  // A JWT *header* prefix (e.g. the well-known base64 for {"alg":...}) is not
  // a random secret — reject it explicitly.
  if (v.startsWith("eyJhbGciOi")) return true;
  // Require reasonable charset diversity so "aaaaaaaaaaaaaaaa..." fails.
  const unique = new Set(v).size;
  if (unique < 12) return true;
  return false;
}

/**
 * Validates JWT_SECRET without ever returning or logging the value.
 * Throws a clear operator-facing error in every environment when missing;
 * in production additionally rejects low-entropy/placeholder values.
 */
export function assertJwtSecretConfigured(): void {
  const secret = (process.env.JWT_SECRET ?? process.env.NEXTAUTH_SECRET)?.trim() ?? "";
  if (!secret) {
    throw new Error(
      "JWT_SECRET (or NEXTAUTH_SECRET) environment variable is required. " +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\" " +
        "and set it in the environment. Refusing to sign or verify sessions without it.",
    );
  }
  if (secret.length < 32) {
    throw new Error(
      "JWT_SECRET must be at least 32 characters long (256-bit minimum entropy). " +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\".",
    );
  }
  if (isProduction() && looksWeakSecret(secret)) {
    throw new Error(
      "JWT_SECRET is not cryptographically strong for production. " +
        "Set a 96-character hex value generated with: " +
        "node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\". " +
        "Do not use placeholders, passwords, or JWT header fragments.",
    );
  }
}

/** True when an explicit per-purpose secret is configured (non-empty after trim). */
function hasExplicit(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

/**
 * Production readiness check for security-critical variables.
 * Returns a list of human-readable problems WITHOUT secret values.
 * Call at boot (seed/settings) or from a health check in production.
 */
export function validateProductionEnv(): string[] {
  if (!isProduction()) return [];
  const problems: string[] = [];
  if (!process.env.MONGODB_URI?.trim()) problems.push("MONGODB_URI is missing (required in production).");
  const adminEmail = process.env.ADMIN_EMAIL?.trim() ?? "";
  if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || adminEmail.endsWith("@yourpanel.com")) {
    problems.push("ADMIN_EMAIL must be configured with the real bootstrap administrator email.");
  }
  const adminPassword = process.env.ADMIN_PASSWORD ?? "";
  if (!isStrongAdminPassword(adminPassword, adminEmail)) {
    problems.push("ADMIN_PASSWORD must be a non-placeholder password of at least 12 characters using at least three character classes.");
  }
  const frontendUrl = process.env.FRONTEND_URL?.trim() ?? "";
  if (!frontendUrl) {
    problems.push("FRONTEND_URL is missing (required in production for account email links).");
  } else {
    try {
      if (new URL(frontendUrl).protocol !== "https:") {
        problems.push("FRONTEND_URL must use HTTPS in production.");
      }
    } catch {
      problems.push("FRONTEND_URL must be a valid HTTPS URL.");
    }
  }
  const mongoUri = process.env.MONGODB_URI?.trim() ?? "";
  if (mongoUri && !/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
    problems.push("MONGODB_URI must use the mongodb:// or mongodb+srv:// scheme.");
  }
  if (mongoUri && /^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
    try {
      const parsedMongoUri = new URL(mongoUri);
      if (!parsedMongoUri.hostname) {
        problems.push("MONGODB_URI must include a MongoDB host.");
      }
      if (!parsedMongoUri.pathname || parsedMongoUri.pathname === "/") {
        problems.push("Production MONGODB_URI must include an explicit database name.");
      }
    } catch {
      problems.push("MONGODB_URI must be a valid MongoDB connection URI.");
    }
  }
  if (
    mongoUri &&
    !/^mongodb\+srv:\/\//i.test(mongoUri) &&
    !/[?&]replicaSet=[^&]+/i.test(mongoUri)
  ) {
    problems.push("Production MONGODB_URI must identify a replica set (replicaSet=...) or use an Atlas SRV URI.");
  }
  const jwt = (process.env.JWT_SECRET ?? process.env.NEXTAUTH_SECRET)?.trim() ?? "";
  if (!jwt) problems.push("JWT_SECRET is missing (required in production).");
  else if (jwt.length < 32 || looksWeakSecret(jwt))
    problems.push("JWT_SECRET must be a strong random value (see .env.example for generation).");
  if (!hasExplicit("ACCOUNT_ENCRYPTION_KEY"))
    problems.push("ACCOUNT_ENCRYPTION_KEY is missing (required in production; no fallback to JWT_SECRET).");
  else if (looksWeakSecret(process.env.ACCOUNT_ENCRYPTION_KEY?.trim() ?? ""))
    problems.push("ACCOUNT_ENCRYPTION_KEY must be a strong random value (see .env.example for generation).");
  if (!hasExplicit("CRON_SECRET"))
    problems.push("CRON_SECRET is missing (required in production for /api/orders/process and /api/posts/process).");
  else if (looksWeakSecret(process.env.CRON_SECRET?.trim() ?? ""))
    problems.push("CRON_SECRET must be a strong random value (see .env.example for generation).");
  if (!hasExplicit("SMM_API_KEY"))
    problems.push("SMM_API_KEY is missing (required in production to process social-media orders).");
  const providerUrl = process.env.SMM_API_URL?.trim();
  if (providerUrl) {
    try {
      const parsedProviderUrl = new URL(providerUrl);
      if (
        parsedProviderUrl.protocol !== "https:" ||
        parsedProviderUrl.username ||
        parsedProviderUrl.password
      ) {
        problems.push("SMM_API_URL must use HTTPS and must not contain credentials in production.");
      }
    } catch {
      problems.push("SMM_API_URL must be a valid HTTPS URL.");
    }
  }
  if (hasExplicit("GOOGLE_JWKS_URL") || hasExplicit("GOOGLE_TOKEN_URL")) {
    problems.push("GOOGLE_JWKS_URL and GOOGLE_TOKEN_URL are test-only overrides and must not be set in production.");
  }
  if (hasExplicit("GOOGLE_CLIENT_ID") !== hasExplicit("GOOGLE_CLIENT_SECRET")) {
    problems.push("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together.");
  }
  const smtpConfigured = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"].every(hasExplicit);
  if (!smtpConfigured)
    problems.push("SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM are required in production for account verification and recovery emails.");
  const smtpFrom = process.env.SMTP_FROM?.trim() ?? "";
  if (smtpFrom && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(smtpFrom))
    problems.push("SMTP_FROM must be a valid Brevo-verified sender email address.");
  const smtpPort = process.env.SMTP_PORT?.trim();
  if (smtpPort && (!/^\d+$/.test(smtpPort) || ![465, 587].includes(Number(smtpPort))))
    problems.push("SMTP_PORT must be either 465 or 587.");
  // Razorpay: keys are optional overall (payments disabled without them), but a
  // webhook secret must never be implicitly derived in production.
  if (hasExplicit("RAZORPAY_KEY_ID") !== hasExplicit("RAZORPAY_KEY_SECRET"))
    problems.push("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together.");
  if (hasExplicit("RAZORPAY_KEY_ID") && !hasExplicit("NEXT_PUBLIC_RAZORPAY_KEY_ID"))
    problems.push("NEXT_PUBLIC_RAZORPAY_KEY_ID is required when Razorpay is configured.");
  if (
    hasExplicit("NEXT_PUBLIC_RAZORPAY_KEY_ID") &&
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim() !== process.env.RAZORPAY_KEY_ID?.trim()
  )
    problems.push("NEXT_PUBLIC_RAZORPAY_KEY_ID must match RAZORPAY_KEY_ID.");
  if ((hasExplicit("RAZORPAY_KEY_ID") || hasExplicit("RAZORPAY_KEY_SECRET")) && !hasExplicit("RAZORPAY_WEBHOOK_SECRET"))
    problems.push("RAZORPAY_WEBHOOK_SECRET must be set explicitly in production (no fallback to the key secret).");
  return problems;
}
