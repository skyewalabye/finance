"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { financeForms, isFinanceFormKey, type FinanceFormKey } from "@/lib/finance-forms";
import type { Prisma } from "@/generated/prisma/client";
import type { FormState } from "@/app/actions";

class ValidationError extends Error {}

type Values = Record<string, string | number | boolean | Date | null>;

function parseValues(key: FinanceFormKey, form: FormData): Values {
  const values: Values = {};
  for (const field of financeForms[key].fields) {
    if (field.type === "checkbox") {
      values[field.name] = form.get(field.name) === "on";
      continue;
    }
    const raw = form.get(field.name);
    if (raw !== null && typeof raw !== "string") throw new ValidationError(`Invalid ${field.label}.`);
    const value = raw?.trim() ?? "";
    if (!value) {
      if (field.required) throw new ValidationError(`${field.label} is required.`);
      values[field.name] = null;
    } else if (field.type === "date") {
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new ValidationError(`Enter a valid ${field.label.toLowerCase()}.`);
      }
      values[field.name] = parsed;
    } else if (field.type === "select") {
      const parsed = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1) throw new ValidationError(`Select a valid ${field.label.toLowerCase()}.`);
      values[field.name] = parsed;
    } else if (field.type === "number") {
      const parsed = Number(value);
      const precision = field.name === "dollar_conversion_rate" ? 8 : 2;
      if (!(precision === 8 ? /^\d+(\.\d{1,8})?$/ : /^\d+(\.\d{1,2})?$/).test(value) || !Number.isFinite(parsed) || parsed > 1_000_000_000) {
        throw new ValidationError(`${field.label} must be a non-negative number of at most 1,000,000,000 with up to ${precision} decimal places.`);
      }
      values[field.name] = parsed;
    } else {
      if (value.length > 500) throw new ValidationError(`${field.label} must be at most 500 characters.`);
      if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new ValidationError("Enter a valid email address.");
      values[field.name] = value;
    }
  }
  return values;
}

function str(v: Values, name: string): string { return v[name] as string; }
function optionalStr(v: Values, name: string): string | null { return v[name] as string | null; }
function num(v: Values, name: string): number { return v[name] as number; }
function optionalNum(v: Values, name: string): number | null { return v[name] as number | null; }
function day(v: Values, name: string): Date { return v[name] as Date; }
function optionalDay(v: Values, name: string): Date | null { return v[name] as Date | null; }
function flag(v: Values, name: string): boolean { return v[name] as boolean; }

async function lock(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(706133001)`;
}

async function openPeriod(tx: Prisma.TransactionClient, id: number, date: Date) {
  const period = await tx.fyAccountingPeriod.findUnique({ where: { accounting_period_id: id }, include: { fiscal_year: true } });
  if (!period || period.is_closed !== false || period.fiscal_year.is_closed !== false || !period.period_start_date || !period.period_close_date ||
      !period.fiscal_year.start_date || !period.fiscal_year.close_date ||
      date < period.period_start_date || date > period.period_close_date ||
      date < period.fiscal_year.start_date || date > period.fiscal_year.close_date) {
    throw new ValidationError("Choose an open period and fiscal year containing the posting date.");
  }
  const start = period.fiscal_year.start_date, close = period.fiscal_year.close_date;
  if (start.getUTCMonth() !== 6 || start.getUTCDate() !== 1 || close.getUTCFullYear() !== start.getUTCFullYear() + 1 || close.getUTCMonth() !== 5 || close.getUTCDate() !== 30) {
    throw new ValidationError("The fiscal year must run from July 1 to June 30 of the following year.");
  }
}

function cents(value: number): number {
  const result = Math.round(value * 100);
  if (!Number.isSafeInteger(result) || Math.abs(value * 100 - result) > 0.00001) {
    throw new ValidationError("An existing balance cannot be represented in cents.");
  }
  return result;
}

async function addBalance(tx: Prisma.TransactionClient, accountId: number, periodId: number, date: Date, debit: number, credit: number) {
  const latest = await tx.accountBalancing.findFirst({ where: { account_id: accountId }, orderBy: { balance_date: "desc" } });
  if (latest && (!latest.balance_date || latest.balance_date > date)) {
    throw new ValidationError("Backdated postings are not supported when a later balance exists for an account.");
  }
  if (latest && (!["opening", "cumulative"].includes(latest.balance_type ?? "") || latest.debit_balance === null || latest.credit_balance === null)) {
    throw new ValidationError("An existing account balance is not a compatible cumulative balance. Reconcile it before posting.");
  }
  if (!latest) {
    const existing = await tx.journalEntry.findFirst({
      where: { is_posted: true, OR: [{ debit_account_id: accountId }, { credit_account_id: accountId }] },
      select: { journal_entry_id: true },
    });
    if (existing) throw new ValidationError("This account has posted entries but no cumulative balance. Reconcile it before posting.");
  }
  const debitCents = cents(latest?.debit_balance ?? 0) + cents(debit);
  const creditCents = cents(latest?.credit_balance ?? 0) + cents(credit);
  if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents)) throw new ValidationError("The cumulative balance is too large.");
  const data = { debit_balance: debitCents / 100, credit_balance: creditCents / 100, accounting_period_id: periodId, balance_type: "cumulative", updated_at: new Date() };
  if (latest?.balance_date?.getTime() === date.getTime()) {
    await tx.accountBalancing.update({ where: { account_balancing_id: latest.account_balancing_id }, data });
  } else {
    await tx.accountBalancing.create({ data: { ...data, account_id: accountId, balance_date: date } });
  }
}

type Posting = {
  reference: string; journalNumber: string | null; transactionReference: string | null; secondReference: string | null;
  typeId: number; periodId: number; transactionDate: Date; postingDate: Date; debitId: number; creditId: number;
  currencyId: number; amount: number; person: string | null; particulars: string | null;
};

async function post(tx: Prisma.TransactionClient, p: Posting) {
  if (p.debitId === p.creditId) throw new ValidationError("Debit and credit accounts must be different.");
  if (p.amount <= 0) throw new ValidationError("Amount must be greater than zero.");
  await openPeriod(tx, p.periodId, p.postingDate);
  const [accounts, currency, baseCount] = await Promise.all([
    tx.account.findMany({ where: { account_id: { in: [p.debitId, p.creditId] } } }),
    tx.currency.findUnique({ where: { currency_id: p.currencyId } }),
    tx.currency.count({ where: { is_base_currency: true } }),
  ]);
  if (accounts.length !== 2 || accounts.some((a) => !a.is_active ||
    (a.account_opening_date && a.account_opening_date > p.postingDate) ||
    (a.account_closing_date && a.account_closing_date < p.postingDate))) {
    throw new ValidationError("Both accounts must be active and open on the posting date.");
  }
  if (!currency?.is_base_currency || baseCount !== 1) throw new ValidationError("Exactly one base currency must be configured for posting.");
  await addBalance(tx, p.debitId, p.periodId, p.postingDate, p.amount, 0);
  await addBalance(tx, p.creditId, p.periodId, p.postingDate, 0, p.amount);
  return tx.journalEntry.create({ data: {
    journal_reference: p.reference, journal_number: p.journalNumber, transaction_reference: p.transactionReference,
    second_reference: p.secondReference, journal_type_id: p.typeId, accounting_period_id: p.periodId,
    transaction_date: p.transactionDate, posting_date: p.postingDate, debit_account_id: p.debitId,
    credit_account_id: p.creditId, currency_id: p.currencyId, amount: p.amount, reference_person: p.person,
    particulars: p.particulars, is_posted: true,
  } });
}

async function createRecord(tx: Prisma.TransactionClient, key: FinanceFormKey, v: Values) {
  const codeNameDescription = (prefix: string) => ({
    [`${prefix}_code`]: str(v, `${prefix}_code`),
    [`${prefix}_name`]: str(v, `${prefix}_name`),
    [`${prefix}_description`]: optionalStr(v, `${prefix}_description`),
  });
  switch (key) {
    case "account-types":
      return tx.accountType.create({ data: { account_type_code: str(v, "account_type_code"), account_type_name: str(v, "account_type_name"), account_type_description: optionalStr(v, "account_type_description"), is_permanent_account: flag(v, "is_permanent_account") } });
    case "account-subtypes":
      return tx.accountSubType.create({ data: { account_sub_type_code: str(v, "account_sub_type_code"), account_sub_type_name: str(v, "account_sub_type_name"), account_sub_type_description: optionalStr(v, "account_sub_type_description"), account_type_id: num(v, "account_type_id") } });
    case "account-categories":
      return tx.accountCategory.create({ data: { account_category_code: str(v, "account_category_code"), account_category_name: str(v, "account_category_name"), account_category_description: optionalStr(v, "account_category_description"), account_sub_type_id: num(v, "account_sub_type_id") } });
    case "account-groups":
      return tx.accountGroup.create({ data: codeNameDescription("account_group") });
    case "journal-types":
      return tx.journalType.create({ data: codeNameDescription("journal_type") });
    case "accounts": {
      const opening = optionalDay(v, "account_opening_date");
      const closing = optionalDay(v, "account_closing_date");
      if (opening && closing && closing < opening) throw new ValidationError("Closing date cannot precede opening date.");
      return tx.account.create({ data: { account_code: str(v, "account_code"), account_name: str(v, "account_name"), account_description: optionalStr(v, "account_description"), account_group_id: num(v, "account_group_id"), account_category_id: num(v, "account_category_id"), account_opening_date: opening, account_closing_date: closing, display_on_chart: flag(v, "display_on_chart"), is_active: flag(v, "is_active") } });
    }
    case "account-mappings":
      if (num(v, "summary_account_id") === num(v, "control_account_id")) throw new ValidationError("Select two different accounts.");
      return tx.accountMapping.create({ data: { summary_account_id: num(v, "summary_account_id"), control_account_id: num(v, "control_account_id") } });
    case "currencies":
      if (optionalNum(v, "dollar_conversion_rate") === 0) throw new ValidationError("Conversion rate must be greater than zero.");
      if (flag(v, "is_base_currency") && await tx.currency.findFirst({ where: { is_base_currency: true } })) throw new ValidationError("A base currency already exists.");
      return tx.currency.create({ data: { currency_symbol: str(v, "currency_symbol"), currency_name: str(v, "currency_name"), dollar_conversion_rate: optionalNum(v, "dollar_conversion_rate"), is_base_currency: flag(v, "is_base_currency") } });
    case "fiscal-years": {
      const start = day(v, "start_date"), close = day(v, "close_date");
      if (start.getUTCMonth() !== 6 || start.getUTCDate() !== 1 || close.getUTCFullYear() !== start.getUTCFullYear() + 1 || close.getUTCMonth() !== 5 || close.getUTCDate() !== 30) throw new ValidationError("A fiscal year must run from July 1 to June 30 of the following year.");
      if (await tx.fiscalYear.findFirst({ where: { start_date: { lte: close }, close_date: { gte: start } } })) throw new ValidationError("Fiscal years cannot overlap.");
      return tx.fiscalYear.create({ data: { fiscal_year_code: str(v, "fiscal_year_code"), fiscal_year_name: str(v, "fiscal_year_name"), start_date: start, close_date: close, fiscal_year_type: optionalStr(v, "fiscal_year_type"), is_closed: false } });
    }
    case "periods": {
      const start = day(v, "period_start_date"), close = day(v, "period_close_date"), yearId = num(v, "fiscal_year_id");
      const year = await tx.fiscalYear.findUnique({ where: { fiscal_year_id: yearId } });
      if (!year || year.is_closed !== false || !year.start_date || !year.close_date || start < year.start_date || close > year.close_date || close < start) throw new ValidationError("The period must be within an open fiscal year and end on or after its start.");
      if (await tx.fyAccountingPeriod.findFirst({ where: { period_start_date: { lte: close }, period_close_date: { gte: start } } })) throw new ValidationError("Accounting periods cannot overlap.");
      return tx.fyAccountingPeriod.create({ data: { accounting_period_code: str(v, "accounting_period_code"), accounting_period_name: str(v, "accounting_period_name"), fiscal_year_id: yearId, period_start_date: start, period_close_date: close, is_closed: false } });
    }
    case "supplier-types":
      return tx.supplierType.create({ data: { supplier_type_code: str(v, "supplier_type_code"), supplier_type_name: str(v, "supplier_type_name"), description: optionalStr(v, "description") } });
    case "suppliers":
      return tx.supplierData.create({ data: { supplier_code: str(v, "supplier_code"), supplier_name: str(v, "supplier_name"), supplier_type_id: optionalNum(v, "supplier_type_id"), joining_date: optionalDay(v, "joining_date"), tin_business_number: optionalStr(v, "tin_business_number"), email_address: optionalStr(v, "email_address"), telephone: optionalStr(v, "telephone"), other_telephone: optionalStr(v, "other_telephone"), physical_address: optionalStr(v, "physical_address"), postal_address: optionalStr(v, "postal_address"), additional_information: optionalStr(v, "additional_information"), is_active: flag(v, "is_active") } });
    case "balances": {
      const accountId = num(v, "account_id"), date = day(v, "balance_date"), periodId = num(v, "accounting_period_id");
      await openPeriod(tx, periodId, date);
      const [balance, entries] = await Promise.all([
        tx.accountBalancing.findFirst({ where: { account_id: accountId } }),
        tx.journalEntry.findFirst({ where: { is_posted: true, OR: [{ debit_account_id: accountId }, { credit_account_id: accountId }] } }),
      ]);
      if (balance || entries) throw new ValidationError("Opening balances can only be set before an account has balances or posted entries.");
      return tx.accountBalancing.create({ data: { account_id: accountId, balance_date: date, accounting_period_id: periodId, debit_balance: num(v, "debit_balance"), credit_balance: num(v, "credit_balance"), balance_type: "opening" } });
    }
    case "journals":
    case "billings": {
      const reference = str(v, "journal_reference");
      if (/^REV-\d+$/i.test(reference)) throw new ValidationError("References in the form REV-<id> are reserved for reversals.");
      const bill = key === "billings";
      const entry = await post(tx, {
        reference, journalNumber: bill ? null : optionalStr(v, "journal_number"), transactionReference: bill ? null : optionalStr(v, "transaction_reference"),
        secondReference: bill ? null : optionalStr(v, "second_reference"), typeId: num(v, "journal_type_id"), periodId: num(v, "accounting_period_id"),
        transactionDate: day(v, bill ? "bill_date" : "transaction_date"), postingDate: day(v, bill ? "bill_date" : "posting_date"),
        debitId: num(v, bill ? "item_account_id" : "debit_account_id"), creditId: num(v, bill ? "bill_account_id" : "credit_account_id"),
        currencyId: num(v, "currency_id"), amount: num(v, bill ? "amount_billed" : "amount"), person: bill ? null : optionalStr(v, "reference_person"), particulars: optionalStr(v, "particulars"),
      });
      if (bill) return tx.billings.create({ data: { journal_entry_id: entry.journal_entry_id, bill_date: day(v, "bill_date"), bill_account_id: num(v, "bill_account_id"), item_account_id: num(v, "item_account_id"), amount_billed: num(v, "amount_billed"), amount_paid: 0, bill_status: "Unpaid" } });
      return entry;
    }
  }
}

export async function saveFinanceRecord(key: string, _: FormState, form: FormData): Promise<FormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { error: "Sign in to save finance records." };
  if (!isFinanceFormKey(key)) return { error: "Unknown finance form." };
  try {
    const values = parseValues(key, form);
    await prisma.$transaction(async (tx) => { await lock(tx); await createRecord(tx, key, values); });
    revalidatePath("/finance", "layout");
    return { success: "Record saved successfully." };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    console.error("Could not save finance record:", error);
    return { error: "Could not save the record. Check for duplicate values or invalid selections and try again." };
  }
}

export async function reverseJournal(_: FormState, form: FormData): Promise<FormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { error: "Sign in to reverse journal entries." };
  try {
    const id = Number(form.get("journal_entry_id"));
    const periodId = Number(form.get("accounting_period_id"));
    const raw = form.get("posting_date");
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(periodId) || periodId < 1 || typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new ValidationError("Select an entry, period and valid posting date.");
    const date = new Date(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) throw new ValidationError("Enter a valid posting date.");
    await prisma.$transaction(async (tx) => {
      await lock(tx);
      const entry = await tx.journalEntry.findUnique({ where: { journal_entry_id: id }, include: { billings: true } });
      if (!entry?.is_posted || !entry.journal_type_id || !entry.debit_account_id || !entry.credit_account_id || !entry.currency_id || !entry.amount || !entry.posting_date || /^REV-\d+$/i.test(entry.journal_reference ?? "")) throw new ValidationError("This entry cannot be reversed.");
      if (date < entry.posting_date) throw new ValidationError("A reversal cannot precede the original posting date.");
      if (entry.billings && entry.billings.amount_paid !== 0) throw new ValidationError("Only bills with a known zero amount paid can be reversed.");
      if (await tx.journalEntry.findUnique({ where: { journal_reference: `REV-${id}` } })) throw new ValidationError("This entry has already been reversed.");
      await post(tx, { reference: `REV-${id}`, journalNumber: null, transactionReference: entry.journal_reference, secondReference: null, typeId: entry.journal_type_id, periodId, transactionDate: date, postingDate: date, debitId: entry.credit_account_id, creditId: entry.debit_account_id, currencyId: entry.currency_id, amount: entry.amount, person: null, particulars: `Reversal of journal entry ${id}` });
      if (entry.billings) await tx.billings.update({ where: { bill_id: entry.billings.bill_id }, data: { bill_status: "Reversed", updated_at: new Date() } });
    });
    revalidatePath("/finance", "layout");
    return { success: "Reversal posted successfully." };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    console.error("Could not reverse journal entry:", error);
    return { error: "Could not reverse this entry. Check the selections and try again." };
  }
}
