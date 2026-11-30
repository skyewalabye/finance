import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowRight, BookOpen, Building2, CalendarDays, Layers3 } from "lucide-react";
import { auth } from "@/lib/auth";
import { financeForms, type FinanceFormKey } from "@/lib/finance-forms";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignOutButton } from "@/components/sign-out-button";

export const instant = false;

const sections: { title: string; description: string; icon: typeof BookOpen; forms: FinanceFormKey[] }[] = [
  { title: "Transactions", description: "Record activity in your ledger.", icon: BookOpen, forms: ["journals", "billings", "balances"] },
  { title: "Chart of accounts", description: "Build and organize your accounts.", icon: Layers3, forms: ["accounts", "account-types", "account-subtypes", "account-categories", "account-groups", "account-mappings"] },
  { title: "Accounting setup", description: "Configure periods and currencies.", icon: CalendarDays, forms: ["fiscal-years", "periods", "currencies", "journal-types"] },
  { title: "Suppliers", description: "Maintain supplier information.", icon: Building2, forms: ["suppliers", "supplier-types"] },
];

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-6">
        <div><p className="text-sm font-medium text-muted-foreground">FINANCE WORKSPACE</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Finance</h1><p className="mt-1 text-sm text-muted-foreground">Welcome, {session.user.name}.</p></div>
        <div className="flex items-center gap-2">{session.user.isAdmin && <Button variant="outline" asChild><Link href="/invite">Invite a user</Link></Button>}<SignOutButton /></div>
      </header>
      <div className="mt-8"><h2 className="text-xl font-semibold">Your workspace</h2><p className="mt-1 text-sm text-muted-foreground">Choose a record to get started. Create setup records before posting transactions.</p></div>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {sections.map(({ title, description, icon: Icon, forms }) => (
          <Card key={title}>
            <CardHeader><div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-secondary"><Icon className="size-5" aria-hidden="true" /></div><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
            <CardContent><ul className="divide-y">{forms.map((form) => <li key={form}><Link href={`/finance/${form}`} className="flex items-center justify-between gap-3 py-3 text-sm font-medium hover:text-muted-foreground">{financeForms[form].title}<ArrowRight className="size-4" aria-hidden="true" /></Link></li>)}</ul></CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
