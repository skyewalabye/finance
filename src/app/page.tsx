import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-semibold">Finance</h1>
      <p>Next.js, Prisma, PostgreSQL, Tailwind and shadcn/ui.</p>
      <Button>Get started</Button>
    </main>
  );
}
