import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";
import { hashPassword } from "better-auth/crypto";

test("posting, billing, and reversals preserve cumulative balances", async () => {
  const databaseUrl = process.env.FINANCE_TEST_DATABASE_URL;
  const baseUrl = process.env.FINANCE_TEST_BASE_URL;
  if (!databaseUrl || !baseUrl || !new URL(databaseUrl).pathname.endsWith("_test")) {
    throw new Error("Set FINANCE_TEST_DATABASE_URL to a dedicated database ending in _test and FINANCE_TEST_BASE_URL to its running production app.");
  }
  const manifest = JSON.parse(await readFile(".next/server/server-reference-manifest.json", "utf8"));
  const actionId = (name) => {
    const entry = Object.entries(manifest.node).find(([, value]) => value.filename === "src/app/finance/actions.ts" && value.exportedName === name);
    if (!entry) throw new Error(`Missing server action ${name}. Build the app first.`);
    return entry[0];
  };
  const db = new pg.Client({ connectionString: databaseUrl });
  const tag = randomUUID();
  const email = `${tag}@example.test`;
  const password = "finance-integration-password";
  const ids = {};
  await db.connect();
  const insert = async (sql, params = []) => (await db.query(sql, params)).rows[0].id;
  try {
    await db.query('INSERT INTO finance.auth_user (id,name,email,"emailVerified","updatedAt") VALUES ($1,$2,$3,true,now())', [tag, "Finance test", email]);
    await db.query('INSERT INTO finance.auth_account (id,"accountId","providerId","userId",password,"updatedAt") VALUES ($1,$2,$3,$2,$4,now())', [randomUUID(), tag, "credential", await hashPassword(password)]);
    ids.type = await insert("INSERT INTO finance.account_type (account_type_code,account_type_name) VALUES ($1,$1) RETURNING account_type_id AS id", [tag]);
    ids.subtype = await insert("INSERT INTO finance.account_sub_type (account_sub_type_code,account_sub_type_name,account_type_id) VALUES ($1,$1,$2) RETURNING account_sub_type_id AS id", [tag, ids.type]);
    ids.category = await insert("INSERT INTO finance.account_category (account_category_code,account_category_name,account_sub_type_id) VALUES ($1,$1,$2) RETURNING account_category_id AS id", [tag, ids.subtype]);
    ids.group = await insert("INSERT INTO finance.account_group (account_group_code,account_group_name) VALUES ($1,$1) RETURNING account_group_id AS id", [tag]);
    ids.debit = await insert("INSERT INTO finance.account (account_code,account_name,account_group_id,account_category_id,is_active) VALUES ($1,$1,$2,$3,true) RETURNING account_id AS id", [`${tag}-debit`, ids.group, ids.category]);
    ids.credit = await insert("INSERT INTO finance.account (account_code,account_name,account_group_id,account_category_id,is_active) VALUES ($1,$1,$2,$3,true) RETURNING account_id AS id", [`${tag}-credit`, ids.group, ids.category]);
    ids.expense = await insert("INSERT INTO finance.account (account_code,account_name,account_group_id,account_category_id,is_active) VALUES ($1,$1,$2,$3,true) RETURNING account_id AS id", [`${tag}-expense`, ids.group, ids.category]);
    ids.opening = await insert("INSERT INTO finance.account (account_code,account_name,account_group_id,account_category_id,is_active) VALUES ($1,$1,$2,$3,true) RETURNING account_id AS id", [`${tag}-opening`, ids.group, ids.category]);
    const bases = await db.query("SELECT currency_id FROM finance.currency WHERE is_base_currency = true");
    if (bases.rowCount > 1) throw new Error("The test database must have at most one base currency.");
    ids.currency = bases.rows[0]?.currency_id;
    if (!ids.currency) {
      ids.currency = await insert("INSERT INTO finance.currency (currency_symbol,currency_name,is_base_currency) VALUES ($1,$1,true) RETURNING currency_id AS id", [tag]);
      ids.ownedCurrency = ids.currency;
    }
    ids.year = await insert("INSERT INTO finance.fiscal_year (fiscal_year_code,fiscal_year_name,start_date,close_date,is_closed) VALUES ($1,$1,'2035-07-01','2036-06-30',false) RETURNING fiscal_year_id AS id", [tag]);
    ids.period = await insert("INSERT INTO finance.fy_accounting_period (accounting_period_code,accounting_period_name,period_start_date,period_close_date,fiscal_year_id,is_closed) VALUES ($1,$1,'2035-07-01','2036-06-30',$2,false) RETURNING accounting_period_id AS id", [tag, ids.year]);
    ids.journalType = await insert("INSERT INTO finance.journal_type (journal_type_code,journal_type_name) VALUES ($1,$1) RETURNING journal_type_id AS id", [tag]);
    const login = await fetch(new URL("/api/auth/sign-in/email", baseUrl), { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: JSON.stringify({ email, password }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const invoke = async (name, key, values, authenticated = true) => {
      const body = new FormData();
      for (const [field, value] of Object.entries(values)) body.set(`_1_${field}`, String(value));
      body.set("0", JSON.stringify(key ? [key, {}, "$K1"] : [{}, "$K1"]));
      const response = await fetch(new URL(`/finance/${key ?? "journals"}`, baseUrl), {
        method: "POST", headers: { "next-action": actionId(name), origin: baseUrl, ...(authenticated ? { cookie } : {}) }, body,
      });
      assert.equal(response.status, 200);
      return response.text();
    };
    const journal = {
      journal_reference: `${tag}-journal`, journal_type_id: ids.journalType, accounting_period_id: ids.period,
      transaction_date: "2035-07-10", posting_date: "2035-07-10", debit_account_id: ids.debit,
      credit_account_id: ids.credit, currency_id: ids.currency, amount: "123.45",
    };
    const newGroup = { account_group_code: `${tag}-created`, account_group_name: `${tag}-created` };
    assert.match(await invoke("saveFinanceRecord", "account-groups", newGroup), /Record saved successfully/);
    ids.createdGroup = (await db.query("SELECT account_group_id FROM finance.account_group WHERE account_group_code=$1", [newGroup.account_group_code])).rows[0].account_group_id;
    assert.match(await invoke("saveFinanceRecord", "account-groups", newGroup), /Could not save/);
    const opening = { account_id: ids.opening, accounting_period_id: ids.period, balance_date: "2035-07-01", debit_balance: "15.25", credit_balance: "0" };
    assert.match(await invoke("saveFinanceRecord", "balances", opening), /Record saved successfully/);
    assert.match(await invoke("saveFinanceRecord", "balances", opening), /only be set before/);
    assert.match(await invoke("saveFinanceRecord", "journals", journal, false), /Sign in to save/);
    assert.match(await invoke("saveFinanceRecord", "journals", { ...journal, credit_account_id: ids.debit }), /must be different/);
    await db.query("UPDATE finance.fy_accounting_period SET is_closed=true WHERE accounting_period_id=$1", [ids.period]);
    assert.match(await invoke("saveFinanceRecord", "journals", journal), /Choose an open period/);
    await db.query("UPDATE finance.fy_accounting_period SET is_closed=false WHERE accounting_period_id=$1", [ids.period]);
    assert.match(await invoke("saveFinanceRecord", "journals", journal), /Record saved successfully/);
    assert.match(await invoke("saveFinanceRecord", "journals", { ...journal, journal_reference: `${tag}-later`, posting_date: "2035-07-12", amount: "10.10" }), /Record saved successfully/);
    assert.match(await invoke("saveFinanceRecord", "journals", { ...journal, journal_reference: `${tag}-backdated`, posting_date: "2035-07-11" }), /Backdated postings are not supported/);
    const original = await db.query("SELECT journal_entry_id FROM finance.journal_entry WHERE journal_reference=$1", [journal.journal_reference]);
    const reversal = { journal_entry_id: original.rows[0].journal_entry_id, accounting_period_id: ids.period, posting_date: "2035-07-13" };
    assert.match(await invoke("reverseJournal", null, reversal), /Reversal posted successfully/);
    assert.match(await invoke("reverseJournal", null, reversal), /already been reversed/);
    const bill = { journal_reference: `${tag}-bill`, journal_type_id: ids.journalType, accounting_period_id: ids.period, bill_date: "2035-07-14", item_account_id: ids.expense, bill_account_id: ids.credit, currency_id: ids.currency, amount_billed: "75.55" };
    assert.match(await invoke("saveFinanceRecord", "billings", bill), /Record saved successfully/);
    assert.match(await invoke("saveFinanceRecord", "billings", bill), /Could not save/);
    const balances = await db.query("SELECT account_id,balance_date::text,debit_balance,credit_balance FROM finance.account_balancing WHERE account_id=ANY($1::int[]) ORDER BY account_id,balance_date", [[ids.debit, ids.credit, ids.expense]]);
    assert.deepEqual(balances.rows.map((r) => [r.account_id, r.balance_date, r.debit_balance, r.credit_balance]), [
      [ids.debit, "2035-07-10", 123.45, 0], [ids.debit, "2035-07-12", 133.55, 0], [ids.debit, "2035-07-13", 133.55, 123.45],
      [ids.credit, "2035-07-10", 0, 123.45], [ids.credit, "2035-07-12", 0, 133.55], [ids.credit, "2035-07-13", 123.45, 133.55], [ids.credit, "2035-07-14", 123.45, 209.1],
      [ids.expense, "2035-07-14", 75.55, 0],
    ]);
    const bills = await db.query("SELECT b.amount_billed,b.amount_paid,b.bill_status,j.is_posted FROM finance.billings b JOIN finance.journal_entry j ON j.journal_entry_id=b.journal_entry_id WHERE j.journal_reference=$1", [bill.journal_reference]);
    assert.deepEqual(bills.rows, [{ amount_billed: 75.55, amount_paid: 0, bill_status: "Unpaid", is_posted: true }]);
    const billEntry = await db.query("SELECT journal_entry_id FROM finance.journal_entry WHERE journal_reference=$1", [bill.journal_reference]);
    assert.match(await invoke("reverseJournal", null, { journal_entry_id: billEntry.rows[0].journal_entry_id, accounting_period_id: ids.period, posting_date: "2035-07-15" }), /Reversal posted successfully/);
    const reversedBill = await db.query("SELECT bill_status FROM finance.billings WHERE journal_entry_id=$1", [billEntry.rows[0].journal_entry_id]);
    assert.equal(reversedBill.rows[0].bill_status, "Reversed");
    const concurrent = await Promise.all(["5.00", "7.00"].map((amount, index) => invoke("saveFinanceRecord", "journals", { ...journal, journal_reference: `${tag}-concurrent-${index}`, posting_date: "2035-07-16", amount })));
    for (const result of concurrent) assert.match(result, /Record saved successfully/);
    const final = await db.query("SELECT account_id,debit_balance,credit_balance FROM finance.account_balancing WHERE account_id=ANY($1::int[]) AND balance_date='2035-07-16' ORDER BY account_id", [[ids.debit, ids.credit]]);
    assert.deepEqual(final.rows, [{ account_id: ids.debit, debit_balance: 145.55, credit_balance: 123.45 }, { account_id: ids.credit, debit_balance: 199, credit_balance: 221.1 }]);
  } finally {
    const accounts = [ids.debit, ids.credit, ids.expense, ids.opening].filter(Boolean);
    await db.query("DELETE FROM finance.journal_entry WHERE debit_account_id=ANY($1::int[]) OR credit_account_id=ANY($1::int[])", [accounts]);
    await db.query("DELETE FROM finance.account_balancing WHERE account_id=ANY($1::int[])", [accounts]);
    await db.query("DELETE FROM finance.account WHERE account_id=ANY($1::int[])", [accounts]);
    if (ids.period) await db.query("DELETE FROM finance.fy_accounting_period WHERE accounting_period_id=$1", [ids.period]);
    if (ids.year) await db.query("DELETE FROM finance.fiscal_year WHERE fiscal_year_id=$1", [ids.year]);
    if (ids.ownedCurrency) await db.query("DELETE FROM finance.currency WHERE currency_id=$1", [ids.ownedCurrency]);
    if (ids.journalType) await db.query("DELETE FROM finance.journal_type WHERE journal_type_id=$1", [ids.journalType]);
    if (ids.category) await db.query("DELETE FROM finance.account_category WHERE account_category_id=$1", [ids.category]);
    if (ids.subtype) await db.query("DELETE FROM finance.account_sub_type WHERE account_sub_type_id=$1", [ids.subtype]);
    if (ids.type) await db.query("DELETE FROM finance.account_type WHERE account_type_id=$1", [ids.type]);
    if (ids.group) await db.query("DELETE FROM finance.account_group WHERE account_group_id=$1", [ids.group]);
    if (ids.createdGroup) await db.query("DELETE FROM finance.account_group WHERE account_group_id=$1", [ids.createdGroup]);
    await db.query('DELETE FROM finance.auth_user WHERE id=$1', [tag]);
    await db.end();
  }
});
