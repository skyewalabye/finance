import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { hashPassword } from "better-auth/crypto";

test("invitation-only accounts, authorization, and password reset", async () => {
  const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
  const baseUrl = process.env.AUTH_TEST_BASE_URL;
  if (!databaseUrl || !baseUrl || !new URL(databaseUrl).pathname.endsWith("_test")) {
    throw new Error("Set AUTH_TEST_DATABASE_URL to a dedicated database ending in _test and AUTH_TEST_BASE_URL to its running app.");
  }
  const db = new pg.Client({ connectionString: databaseUrl });
  const id = randomUUID();
  const email = `${id}@example.test`;
  const password = "original-test-password";
  const replacement = "replacement-test-password";
  const request = (path, body, cookie) => fetch(new URL(path, baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  await db.connect();
  try {
    await db.query(
      'INSERT INTO "finance"."auth_user" ("id", "name", "email", "emailVerified", "updatedAt") VALUES ($1, $2, $3, true, now())',
      [id, "Test user", email],
    );
    await db.query(
      'INSERT INTO "finance"."auth_account" ("id", "accountId", "providerId", "userId", "password", "updatedAt") VALUES ($1, $2, $3, $2, $4, now())',
      [randomUUID(), id, "credential", await hashPassword(password)],
    );
    const signup = await request("/api/auth/sign-up/email", { name: "Unexpected", email: `other-${email}`, password });
    assert.equal(signup.ok, false);

    const login = await request("/api/auth/sign-in/email", { email, password });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.match(cookie, /session_token=/);
    const invitePage = await fetch(new URL("/invite", baseUrl), { headers: { cookie }, redirect: "manual" });
    if (invitePage.status === 307) {
      assert.equal(invitePage.headers.get("location"), "/");
    } else {
      assert.equal(invitePage.status, 200);
      const html = await invitePage.text();
      assert.match(html, /NEXT_REDIRECT;replace;\/;307;/);
      assert.doesNotMatch(html, /Send an invitation to join Finance/);
    }

    await request("/api/auth/update-user", { isAdmin: true }, cookie);
    const user = await db.query('SELECT "isAdmin" FROM "finance"."auth_user" WHERE "id" = $1', [id]);
    assert.equal(user.rows[0].isAdmin, false);

    const resetRequest = await request("/api/auth/request-password-reset", { email, redirectTo: "/reset-password" });
    assert.equal(resetRequest.status, 200);
    const verification = await db.query('SELECT "identifier" FROM "finance"."auth_verification" WHERE "value" = $1 AND "identifier" LIKE $2 ORDER BY "createdAt" DESC LIMIT 1', [id, "reset-password:%"]);
    assert.equal(verification.rowCount, 1);
    const token = verification.rows[0].identifier.slice("reset-password:".length);
    const reset = await request("/api/auth/reset-password", { token, newPassword: replacement });
    assert.equal(reset.status, 200);
    const reused = await request("/api/auth/reset-password", { token, newPassword: password });
    assert.equal(reused.ok, false);
    const session = await fetch(new URL("/api/auth/get-session", baseUrl), { headers: { cookie } });
    assert.equal(await session.json(), null);
    assert.equal((await request("/api/auth/sign-in/email", { email, password })).ok, false);
    assert.equal((await request("/api/auth/sign-in/email", { email, password: replacement })).status, 200);
  } finally {
    await db.query('DELETE FROM "finance"."auth_verification" WHERE "value" = $1', [id]);
    await db.query('DELETE FROM "finance"."auth_user" WHERE "id" = $1', [id]);
    await db.end();
  }
});
