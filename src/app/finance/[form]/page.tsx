import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { financeForms, isFinanceFormKey, type Field } from "@/lib/finance-forms";
import { FinanceForm, ReversalForm, type Option } from "@/components/finance-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const instant = false;

async function getOptions(source: string): Promise<Option[]> {
  switch (source) {
    case "accountTypes": return (await prisma.accountType.findMany({ orderBy: { account_type_name: "asc" } })).map((r) => ({ value: r.account_type_id, label: r.account_type_name ?? `Type ${r.account_type_id}` }));
    case "accountSubtypes": return (await prisma.accountSubType.findMany({ orderBy: { account_sub_type_name: "asc" } })).map((r) => ({ value: r.account_sub_type_id, label: r.account_sub_type_name ?? `Subtype ${r.account_sub_type_id}` }));
    case "accountCategories": return (await prisma.accountCategory.findMany({ orderBy: { account_category_name: "asc" } })).map((r) => ({ value: r.account_category_id, label: r.account_category_name ?? `Category ${r.account_category_id}` }));
    case "accountGroups": return (await prisma.accountGroup.findMany({ orderBy: { account_group_name: "asc" } })).map((r) => ({ value: r.account_group_id, label: r.account_group_name ?? `Group ${r.account_group_id}` }));
    case "accounts":
    case "activeAccounts": return (await prisma.account.findMany({ where: source === "activeAccounts" ? { is_active: true } : {}, orderBy: { account_name: "asc" } })).map((r) => ({ value: r.account_id, label: `${r.account_code ? `${r.account_code} — ` : ""}${r.account_name ?? `Account ${r.account_id}`}` }));
    case "baseCurrencies": return (await prisma.currency.findMany({ where: { is_base_currency: true }, orderBy: { currency_name: "asc" } })).map((r) => ({ value: r.currency_id, label: `${r.currency_name ?? "Currency"} (${r.currency_symbol ?? r.currency_id})` }));
    case "fiscalYears": return (await prisma.fiscalYear.findMany({ where: { is_closed: false }, orderBy: { start_date: "desc" } })).map((r) => ({ value: r.fiscal_year_id, label: r.fiscal_year_name ?? `Fiscal year ${r.fiscal_year_id}` }));
    case "periods": return (await prisma.fyAccountingPeriod.findMany({ where: { is_closed: false, fiscal_year: { is_closed: false } }, orderBy: { period_start_date: "desc" } })).map((r) => ({ value: r.accounting_period_id, label: `${r.accounting_period_name ?? r.accounting_period_code}${r.period_start_date && r.period_close_date ? ` (${r.period_start_date.toISOString().slice(0, 10)} to ${r.period_close_date.toISOString().slice(0, 10)})` : ""}` }));
    case "journalTypes": return (await prisma.journalType.findMany({ orderBy: { journal_type_name: "asc" } })).map((r) => ({ value: r.journal_type_id, label: r.journal_type_name ?? `Journal type ${r.journal_type_id}` }));
    case "supplierTypes": return (await prisma.supplierType.findMany({ orderBy: { supplier_type_name: "asc" } })).map((r) => ({ value: r.supplier_type_id, label: r.supplier_type_name ?? `Supplier type ${r.supplier_type_id}` }));
    default: throw new Error(`Unknown finance relation: ${source}`);
  }
}

export default async function FinancePage({ params }: { params: Promise<{ form: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  const { form } = await params;
  if (!isFinanceFormKey(form)) notFound();
  const definition = financeForms[form];
  const fields: Field[] = definition.fields;
  const sources = [...new Set(fields.flatMap((f) => f.relation ? [f.relation] : []))];
  const options = Object.fromEntries(await Promise.all(sources.map(async (source) => [source, await getOptions(source)] as const)));
  const entries = form === "journals" ? await prisma.journalEntry.findMany({
    where: { is_posted: true }, orderBy: { journal_entry_id: "desc" }, take: 100,
    select: { journal_entry_id: true, journal_reference: true, posting_date: true, amount: true },
  }) : [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">← Back to finance</Link>
      <div className="mt-6 mb-8"><p className="text-sm font-medium text-muted-foreground">FINANCE / RECORDS</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{definition.title}</h1><p className="mt-2 text-muted-foreground">{definition.description}</p></div>
      <Card><CardHeader><CardTitle>New record</CardTitle><CardDescription>Fields marked with * are required.</CardDescription></CardHeader><CardContent><FinanceForm formKey={form} fields={fields} options={options} /></CardContent></Card>
      {form === "journals" && <Card className="mt-6"><CardHeader><CardTitle>Reverse a posted entry</CardTitle><CardDescription>A reversal posts an equal and opposite entry. Enter its ID below.</CardDescription></CardHeader><CardContent><ReversalForm periods={options.periods ?? []} />{entries.length > 0 && <div className="mt-8"><h3 className="text-sm font-semibold">Recent posted entries</h3><ul className="mt-2 divide-y text-sm">{entries.map((e) => <li key={e.journal_entry_id} className="py-2">#{e.journal_entry_id} · {e.journal_reference ?? "No reference"} · {e.posting_date?.toISOString().slice(0, 10) ?? "No date"} · {e.amount ?? "No amount"}</li>)}</ul></div>}</CardContent></Card>}
    </main>
  );
}
