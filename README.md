# Finance

Next.js app with Prisma, PostgreSQL, Tailwind CSS and shadcn/ui.

## Setup

```bash
cp .env.example .env
docker compose up -d        # PostgreSQL
npm install
npx prisma migrate dev      # create tables
npm run dev
```

Add shadcn components with `npx shadcn@latest add <component>`.
