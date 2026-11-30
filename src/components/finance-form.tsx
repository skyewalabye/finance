"use client";

import { startTransition, useActionState, useId } from "react";
import { saveFinanceRecord, reverseJournal } from "@/app/finance/actions";
import type { Field, FinanceFormKey } from "@/lib/finance-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type Option = { value: number; label: string };
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

function Fields({ fields, options }: { fields: Field[]; options: Record<string, Option[]> }) {
  const prefix = useId();
  return fields.map((field) => (
    <div key={field.name} className={field.type === "checkbox" ? "flex items-center gap-2" : "space-y-2"}>
      {field.type === "checkbox" ? (
        <>
          <input id={`${prefix}-${field.name}`} name={field.name} type="checkbox" defaultChecked={field.name === "is_active" || field.name === "display_on_chart"} className="size-4 accent-primary" />
          <Label htmlFor={`${prefix}-${field.name}`}>{field.label}</Label>
        </>
      ) : (
        <>
          <Label htmlFor={`${prefix}-${field.name}`}>{field.label}{field.required && <span aria-hidden="true"> *</span>}</Label>
          {field.type === "select" ? (
            <select id={`${prefix}-${field.name}`} name={field.name} required={field.required} defaultValue="" className={selectClass}>
              <option value="">{field.required ? "Select an option" : "None"}</option>
              {(options[field.relation ?? ""] ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          ) : (
            <Input id={`${prefix}-${field.name}`} name={field.name} type={field.type ?? "text"} required={field.required} maxLength={field.type === "text" || !field.type || field.type === "email" ? 500 : undefined} min={field.type === "number" ? 0 : undefined} max={field.type === "number" ? 1_000_000_000 : undefined} step={field.type === "number" ? field.name === "dollar_conversion_rate" ? "0.00000001" : field.name === "journal_entry_id" ? "1" : "0.01" : undefined} />
          )}
          {field.relation && !options[field.relation]?.length && <p className="text-xs text-muted-foreground">No options available yet. Create the related records first.</p>}
          {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
        </>
      )}
    </div>
  ));
}

function Status({ state }: { state: { error?: string; success?: string } }) {
  return <>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-green-700 dark:text-green-400">{state.success}</p>}</>;
}

export function FinanceForm({ formKey, fields, options }: { formKey: FinanceFormKey; fields: Field[]; options: Record<string, Option[]> }) {
  const [state, action, pending] = useActionState(saveFinanceRecord.bind(null, formKey), {});
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => action(data));
    }} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2"><Fields fields={fields} options={options} /></div>
      <Status state={state} />
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : formKey === "journals" || formKey === "billings" ? "Post entry" : "Save record"}</Button>
    </form>
  );
}

export function ReversalForm({ periods }: { periods: Option[] }) {
  const [state, action, pending] = useActionState(reverseJournal, {});
  const fields: Field[] = [
    { name: "journal_entry_id", label: "Posted entry ID", type: "number", required: true },
    { name: "accounting_period_id", label: "Reversal period", type: "select", relation: "periods", required: true },
    { name: "posting_date", label: "Reversal date", type: "date", required: true },
  ];
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => action(data));
    }} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2"><Fields fields={fields} options={{ periods }} /></div>
      <Status state={state} />
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Posting..." : "Post reversal"}</Button>
    </form>
  );
}
