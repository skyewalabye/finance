export type Field = {
  name: string;
  label: string;
  type?: "text" | "date" | "number" | "email" | "checkbox" | "select";
  required?: boolean;
  relation?: string;
  help?: string;
};

type FormDefinition = { title: string; description: string; fields: Field[] };

const text = (name: string, label: string, required = false): Field => ({ name, label, required });
const date = (name: string, label: string, required = false): Field => ({ name, label, type: "date", required });
const number = (name: string, label: string, required = false): Field => ({ name, label, type: "number", required });
const check = (name: string, label: string): Field => ({ name, label, type: "checkbox" });
const relation = (name: string, label: string, source: string, required = true): Field => ({ name, label, type: "select", relation: source, required });
const classification = (prefix: string): Field[] => [
  text(`${prefix}_code`, "Code", true),
  text(`${prefix}_name`, "Name", true),
  text(`${prefix}_description`, "Description"),
];

export const financeForms = {
  "account-types": { title: "Account types", description: "Define the top level of the chart of accounts.", fields: [...classification("account_type"), check("is_permanent_account", "Permanent account")] },
  "account-subtypes": { title: "Account subtypes", description: "Organize account categories under an account type.", fields: [...classification("account_sub_type"), relation("account_type_id", "Account type", "accountTypes")] },
  "account-categories": { title: "Account categories", description: "Classify accounts under a subtype.", fields: [...classification("account_category"), relation("account_sub_type_id", "Account subtype", "accountSubtypes")] },
  "account-groups": { title: "Account groups", description: "Create groups for the chart of accounts.", fields: classification("account_group") },
  accounts: { title: "Accounts", description: "Add an account to the chart of accounts.", fields: [...classification("account"), relation("account_group_id", "Account group", "accountGroups"), relation("account_category_id", "Account category", "accountCategories"), date("account_opening_date", "Opening date"), date("account_closing_date", "Closing date"), check("display_on_chart", "Display on chart"), check("is_active", "Active")] },
  "account-mappings": { title: "Account mappings", description: "Link a summary account to a control account.", fields: [relation("summary_account_id", "Summary account", "accounts"), relation("control_account_id", "Control account", "accounts")] },
  currencies: { title: "Currencies", description: "Maintain currencies and their dollar conversion rates.", fields: [text("currency_symbol", "Symbol", true), text("currency_name", "Name", true), number("dollar_conversion_rate", "Dollar conversion rate"), check("is_base_currency", "Base currency")] },
  "fiscal-years": { title: "Fiscal years", description: "Fiscal years run from July 1 through June 30.", fields: [text("fiscal_year_code", "Code", true), text("fiscal_year_name", "Name", true), date("start_date", "Start date", true), date("close_date", "Close date", true), text("fiscal_year_type", "Type")] },
  periods: { title: "Accounting periods", description: "Add non-overlapping periods within a fiscal year.", fields: [text("accounting_period_code", "Code", true), text("accounting_period_name", "Name", true), relation("fiscal_year_id", "Fiscal year", "fiscalYears"), date("period_start_date", "Start date", true), date("period_close_date", "Close date", true)] },
  "journal-types": { title: "Journal types", description: "Classify journal entries.", fields: classification("journal_type") },
  journals: { title: "Journal entries", description: "Post a balanced debit and credit in the base currency.", fields: [text("journal_number", "Journal number"), text("journal_reference", "Journal reference", true), text("transaction_reference", "Transaction reference"), text("second_reference", "Second reference"), relation("journal_type_id", "Journal type", "journalTypes"), relation("accounting_period_id", "Accounting period", "periods"), date("transaction_date", "Transaction date", true), date("posting_date", "Posting date", true), relation("debit_account_id", "Debit account", "activeAccounts"), relation("credit_account_id", "Credit account", "activeAccounts"), relation("currency_id", "Base currency", "baseCurrencies"), number("amount", "Amount", true), text("reference_person", "Reference person"), text("particulars", "Particulars")] },
  billings: { title: "Bills", description: "Post a bill by debiting the item account and crediting the bill account.", fields: [text("journal_reference", "Journal reference", true), relation("journal_type_id", "Journal type", "journalTypes"), relation("accounting_period_id", "Accounting period", "periods"), date("bill_date", "Bill and posting date", true), relation("item_account_id", "Item (debit) account", "activeAccounts"), relation("bill_account_id", "Bill (credit) account", "activeAccounts"), relation("currency_id", "Base currency", "baseCurrencies"), number("amount_billed", "Amount billed", true), text("particulars", "Particulars")] },
  balances: { title: "Opening balances", description: "Set opening cumulative totals for an account before its first posting.", fields: [relation("account_id", "Account", "accounts"), relation("accounting_period_id", "Accounting period", "periods"), date("balance_date", "Balance date", true), number("debit_balance", "Opening debit total", true), number("credit_balance", "Opening credit total", true)] },
  "supplier-types": { title: "Supplier types", description: "Group suppliers by type.", fields: [text("supplier_type_code", "Code", true), text("supplier_type_name", "Name", true), text("description", "Description")] },
  suppliers: { title: "Suppliers", description: "Add supplier contact information.", fields: [text("supplier_code", "Code", true), text("supplier_name", "Name", true), relation("supplier_type_id", "Supplier type", "supplierTypes", false), date("joining_date", "Joining date"), text("tin_business_number", "Tax / business number"), { name: "email_address", label: "Email address", type: "email" }, text("telephone", "Telephone"), text("other_telephone", "Other telephone"), text("physical_address", "Physical address"), text("postal_address", "Postal address"), text("additional_information", "Additional information"), check("is_active", "Active")] },
} satisfies Record<string, FormDefinition>;

export type FinanceFormKey = keyof typeof financeForms;
export function isFinanceFormKey(value: string): value is FinanceFormKey {
  return Object.prototype.hasOwnProperty.call(financeForms, value);
}
