import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { validateProductionEnv } from "../src/lib/env.ts";
import { isValidCsrfRequest } from "../src/lib/csrf.ts";

const keys = [
  "NODE_ENV",
  "MONGODB_URI",
  "JWT_SECRET",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
  "ACCOUNT_ENCRYPTION_KEY",
  "CRON_SECRET",
  "SMM_API_KEY",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "FRONTEND_URL",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "NEXT_PUBLIC_RAZORPAY_KEY_ID",
];
const previous = new Map(keys.map((key) => [key, process.env[key]]));

after(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function configureProduction() {
  process.env.NODE_ENV = "production";
  process.env.MONGODB_URI = "mongodb+srv://example.invalid/panel";
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.ADMIN_PASSWORD = "not-a-real-password";
  process.env.ACCOUNT_ENCRYPTION_KEY = randomBytes(48).toString("hex");
  process.env.CRON_SECRET = randomBytes(32).toString("hex");
  process.env.SMM_API_KEY = "provider-key";
  process.env.SMTP_HOST = "smtp.example.test";
  process.env.SMTP_PORT = "587";
  process.env.SMTP_USER = "mailer@example.test";
  process.env.SMTP_PASS = "mailer-password";
  process.env.FRONTEND_URL = "https://panel.example.test";
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  delete process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
}

test("production preflight accepts complete non-payment configuration", () => {
  configureProduction();
  assert.deepEqual(validateProductionEnv(), []);
});

test("production preflight rejects missing operational config and partial Razorpay keys", () => {
  configureProduction();
  delete process.env.MONGODB_URI;
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  delete process.env.SMM_API_KEY;
  delete process.env.SMTP_PASS;
  process.env.RAZORPAY_KEY_ID = "rzp_test";

  const problems = validateProductionEnv().join("\n");
  assert.match(problems, /MONGODB_URI is missing/);
  assert.match(problems, /ADMIN_EMAIL must be configured/);
  assert.match(problems, /ADMIN_PASSWORD is missing/);
  assert.match(problems, /SMM_API_KEY is missing/);
  assert.match(problems, /SMTP_HOST, SMTP_USER, and SMTP_PASS are required/);
  assert.match(problems, /RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together/);
  assert.match(problems, /NEXT_PUBLIC_RAZORPAY_KEY_ID is required/);
  assert.doesNotMatch(problems, /NEXT_PUBLIC_RAZORPAY_KEY_ID must match/);
});

test("CSRF validation requires same-origin plus a matching cookie/header token", () => {
  assert.equal(isValidCsrfRequest(true, "token-value", "token-value"), true);
  assert.equal(isValidCsrfRequest(true, "token-value", null), false);
  assert.equal(isValidCsrfRequest(false, "token-value", "token-value"), false);
  assert.equal(isValidCsrfRequest(true, undefined, "token-value"), false);
});
