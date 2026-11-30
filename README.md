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

## Finance records

Signed-in users can create chart-of-accounts classifications, accounts and
mappings, currencies, fiscal years, periods, journal types, suppliers, opening
balances, journal entries and bills from the home page. Create related setup
records first. Fiscal years run from July 1 to June 30; periods must be
non-overlapping and fall within an explicitly open year. Posting requires an
explicitly open period and year, two distinct active accounts, and exactly one
base currency. Only base-currency posting is supported; conversion rates are
stored for reference, not applied to entries.

Each journal posts one debit and one credit for the same positive amount. A bill
posts a debit to its item account and a credit to its bill account, with zero
paid and status `Unpaid`. Reversals post an equal and opposite journal in an
open period; reversing an unpaid bill marks it `Reversed`. A bill with a
nonzero or unknown amount paid cannot be reversed. Reversal references
`REV-<entry ID>` are reserved.

Balances are cumulative **gross debit and credit totals**, not net balances.
Opening totals can only be entered before an account has any balance or posted
entry; the operator must ensure that opening balances reconcile across accounts.
Posting creates or updates a snapshot on the posting date. Backdated postings
are rejected when a later snapshot exists. Existing accounts with posted entries
but no balance, or balances with types other than `opening` or `cumulative`,
must be reconciled before using these forms. Existing snapshots must represent
base-currency gross totals with at most two decimal places. Review and reconcile
legacy data before enabling posting.

Posting and balance updates are transactional and use a PostgreSQL advisory lock
to serialize writers in this app; external writers must use the same lock
(`706133001`) and maintain the same invariants. The existing schema stores
amounts as floating-point values, and does not link finance records to the
authentication user. These forms do not provide payment processing, editing,
period closing, reports, or a full audit trail; they are not a complete
accounting control system.

To run the finance integration test, use a dedicated database ending in `_test`
with the Prisma schema applied, build and start the app against it, and set
`FINANCE_TEST_DATABASE_URL` and `FINANCE_TEST_BASE_URL` to that database and
running production app. Then run:

```bash
node --test tests/finance.integration.mjs
```

To run the authentication integration test, start the app against a dedicated
database whose name ends in `_test`, apply `prisma/auth.sql` to that database,
and set `AUTH_TEST_DATABASE_URL` and `AUTH_TEST_BASE_URL` to that database and
running app. Configure a test SMTP server, then run:

```bash
node --test tests/auth.integration.mjs
```
