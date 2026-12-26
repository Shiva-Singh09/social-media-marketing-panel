import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

globalThis.__SMM_TEST_DB__ = {};
process.env.GOOGLE_CLIENT_ID = "google-client-test";
process.env.ADMIN_EMAIL = "bootstrap-admin@example.test";
process.env.ADMIN_PASSWORD = "Bootstrap-Admin-Pass1!";

const { publicKey, privateKey } = await generateKeyPair("RS256", { modulusLength: 2048 });
const jwk = await exportJWK(publicKey);
Object.assign(jwk, { kid: "google-test-key", alg: "RS256", use: "sig" });

const jwksServer = createServer((_req, res) => {
  res.writeHead(200, {
    "content-type": "application/json",
    "cache-control": "public, max-age=3600",
  });
  res.end(JSON.stringify({ keys: [jwk] }));
});
await new Promise((resolve, reject) => {
  jwksServer.once("error", reject);
  jwksServer.listen(0, "127.0.0.1", resolve);
});
const address = jwksServer.address();
if (!address || typeof address === "string") throw new Error("Local JWKS test server did not bind");
process.env.GOOGLE_JWKS_URL = `http://127.0.0.1:${address.port}/keys`;

const { POST } = await import("@/app/api/auth/google/route");
const db = await import("@/db");
const { ensureSeeded } = await import("@/lib/seed");
await ensureSeeded();

after(async () => {
  await new Promise((resolve, reject) =>
    jwksServer.close((error) => (error ? reject(error) : resolve())),
  );
});

async function signedCredential({
  subject = "google-subject-1",
  email = "person@example.test",
  emailVerified = true,
} = {}) {
  return new SignJWT({
    email,
    email_verified: emailVerified,
    name: "Test Person",
  })
    .setProtectedHeader({ alg: "RS256", kid: "google-test-key" })
    .setIssuer("https://accounts.google.com")
    .setAudience(process.env.GOOGLE_CLIENT_ID)
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

async function signIn(credential) {
  const response = await POST(
    new Request("http://localhost/api/auth/google", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credential }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

test("Google login rejects unverified email claims and non-boolean claims", async () => {
  for (const emailVerified of [false, "true"]) {
    db.__resetDb({ users: [], categories: [], services: [] });
    const result = await signIn(await signedCredential({ emailVerified }));
    assert.equal(result.status, 403);
    assert.equal(db.__db().users.size, 0, "an unverified identity must not create/link a user");
  }
});

test("Google login does not replace a different linked Google identity", async () => {
  const user = {
    _id: "64c0000000000000000000c1",
    email: "person@example.test",
    name: "Test Person",
    googleId: "different-google-subject",
    role: "user",
    status: "active",
    emailVerified: true,
    sessionVersion: 0,
  };
  db.__resetDb({ users: [user], categories: [], services: [] });

  const result = await signIn(await signedCredential());
  assert.equal(result.status, 403);
  assert.equal(db.__db().users.get(user._id).googleId, "different-google-subject");
});

test("Google login accepts a verified new identity", async () => {
  db.__resetDb({ users: [], categories: [], services: [] });

  const result = await signIn(await signedCredential());
  assert.equal(result.status, 200);
  assert.equal(result.body.data.user.email, "person@example.test");
  assert.equal(result.body.data.user.googleId, "google-subject-1");
});
