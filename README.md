# Finance

Next.js app with Prisma, PostgreSQL, Tailwind CSS and shadcn/ui.

## Setup

```bash
cp .env.example .env
# Set DATABASE_URL in .env to the existing accounting database.
npm install
npx prisma generate
npm run dev
```

The Prisma models map to tables in the existing `finance` PostgreSQL schema.
The bundled Docker database is empty and does not contain those tables. The
existing migration predates these models; do not run `prisma migrate dev` against
the accounting database without first establishing an appropriate migration baseline.

Add shadcn components with `npx shadcn@latest add <component>`.

## Authentication

Authentication uses email and password, and registration is by invitation only.
Configure `BETTER_AUTH_URL` (the public origin), a random `BETTER_AUTH_SECRET`
of at least 32 characters, and the SMTP settings in `.env`. SMTP requires
authentication and TLS (implicit TLS with `SMTP_SECURE=true`, otherwise STARTTLS).
Use HTTPS for the public origin in production.

The existing migration history is not a baseline for the accounting schema. After
backing up the database, apply the separate authentication tables **once** with:

```bash
npx prisma db execute --file prisma/auth.sql
npx prisma generate
```

This script does not modify accounting tables. For future Prisma migrations,
first establish an appropriate baseline for the existing database.

Create the first administrator by emailing an invitation:

```bash
npm run auth:bootstrap -- admin@example.com
```

This command only works while there are no registered users and no unexpired
administrator invitation. The link expires after 48 hours. Once signed in, the
administrator can invite users from the home page. Users can request a password
reset from the sign-in page; resetting a password revokes existing sessions.
Reset and invitation emails require a working SMTP service. If a bootstrap
invitation expires, run the command again.

Better Auth's default rate limiter is process-local; use shared rate limiting at
the reverse proxy or shared storage in multi-instance deployments.
Password-reset responses are intentionally generic; delivery failures are logged
server-side rather than revealing whether an account exists.

To run the authentication integration test, start the app against a dedicated
database whose name ends in `_test`, apply `prisma/auth.sql` to that database,
and set `AUTH_TEST_DATABASE_URL` and `AUTH_TEST_BASE_URL` to that database and
running app. Configure a test SMTP server, then run:

```bash
node --test tests/auth.integration.mjs
```
