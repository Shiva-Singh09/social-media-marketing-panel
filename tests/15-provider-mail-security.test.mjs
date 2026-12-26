import test, { after } from "node:test";
import assert from "node:assert/strict";
import { smtpTransportOptions } from "../src/lib/mailer.ts";
import { SmmApiError, getServices } from "../src/lib/smm-client.ts";

const originalEnv = new Map(
  ["NODE_ENV", "SMM_API_URL", "SMM_API_KEY"].map((key) => [key, process.env[key]]),
);

after(() => {
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("SMTP requires STARTTLS except when using implicit TLS on port 465", () => {
  assert.equal(smtpTransportOptions("smtp.example.test", "user", "pass", 587).requireTLS, true);
  assert.equal(smtpTransportOptions("smtp.example.test", "user", "pass", 465).secure, true);
  assert.equal(smtpTransportOptions("smtp.example.test", "user", "pass", 465).requireTLS, false);
});

test("production provider requests reject non-HTTPS and credential-bearing URLs", async () => {
  process.env.NODE_ENV = "production";
  process.env.SMM_API_KEY = "provider-key";

  for (const url of ["http://provider.example/api", "https://user:pass@provider.example/api"]) {
    process.env.SMM_API_URL = url;
    await assert.rejects(
      getServices(),
      (error) => error instanceof SmmApiError && error.kind === "config",
    );
  }
});
