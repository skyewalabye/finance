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
