import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import nodemailer from "nodemailer";

const email = process.argv[2]?.trim().toLowerCase();
const { DATABASE_URL, BETTER_AUTH_URL, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("Usage: npm run auth:bootstrap -- admin@example.com");
}
if (!DATABASE_URL || !BETTER_AUTH_URL || !SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) {
  throw new Error("DATABASE_URL, BETTER_AUTH_URL, and all SMTP settings are required.");
}
const port = Number(SMTP_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid SMTP_PORT.");
const url = new URL("/signup", BETTER_AUTH_URL);
const token = randomBytes(32).toString("base64url");
url.searchParams.set("token", token);
const id = randomUUID();
const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
let inTransaction = false;
try {
  await db.query("BEGIN");
  inTransaction = true;
  await db.query("SELECT pg_advisory_xact_lock(711225441)");
  const existing = await db.query('SELECT 1 FROM "finance"."auth_user" LIMIT 1');
  const pending = await db.query('SELECT 1 FROM "finance"."auth_invitation" WHERE "isAdmin" = true AND "expiresAt" > now() LIMIT 1');
  if (existing.rowCount || pending.rowCount) {
    throw new Error("Bootstrap is only available before the first account and when no administrator invitation is pending.");
  }
  await db.query(
    'INSERT INTO "finance"."auth_invitation" ("id", "email", "tokenHash", "isAdmin", "expiresAt") VALUES ($1, $2, $3, true, $4)',
    [id, email, createHash("sha256").update(token).digest("hex"), new Date(Date.now() + 48 * 60 * 60 * 1000)],
  );
  await db.query("COMMIT");
  inTransaction = false;
  try {
    const transport = nodemailer.createTransport({
      host: SMTP_HOST, port, secure: SMTP_SECURE === "true",
      requireTLS: SMTP_SECURE !== "true", auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    });
    await transport.sendMail({
      from: SMTP_FROM, to: email, subject: "Your Finance administrator invitation",
      text: `Create your administrator account within 48 hours:\n\n${url}`,
    });
  } catch (error) {
    await db.query('DELETE FROM "finance"."auth_invitation" WHERE "id" = $1', [id]);
    throw error;
  }
  console.log(`Administrator invitation sent to ${email}.`);
} catch (error) {
  if (inTransaction) await db.query("ROLLBACK");
  throw error;
} finally {
  await db.end();
}
