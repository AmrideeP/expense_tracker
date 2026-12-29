/* Supabase Client & Data Layer (replaces local CSV backend for Vercel + Supabase) */

const SUPABASE_URL = "https://xywjrdiojxbngswphimi.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh5d2pyZGlvanhibmdzd3BoaW1pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NDE0MjksImV4cCI6MjExNDExNzQyOX0.Bt7jFRKfsD3ridh8FYqhtQYCAWagzX4k7KFPIFThGdY";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.supabaseClient = sb;

let lastDeletedTxId = null;
let lastDeletedJointTxId = null;

function sbRound(v) {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

function computeEmi(principal, annualRoi, months) {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return sbRound(principal / months);
  const factor = Math.pow(1 + r, months);
  return sbRound((principal * r * factor) / (factor - 1));
}

function computeMonthsLeft(principal, annualRoi, emi) {
  if (principal <= 0 || emi <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return Math.ceil(principal / emi);
  if (emi <= principal * r) return 999;
  return Math.ceil(-Math.log(1 - (principal * r) / emi) / Math.log(1 + r));
}

async function getCurrentUserId() {
  const { data, error } = await sb.auth.getUser();
  if (error || !data?.user) throw new Error("Please sign in to continue.");
  return data.user.id;
}

async function adjustBankBalance(accountId, txType, amount, multiplier) {
  if (!accountId || accountId === "cash") return;
  const delta =
    txType === "income"
      ? Number(amount) * multiplier
      : txType === "expense"
      ? -Number(amount) * multiplier
      : 0;
  if (!delta) return;

  const { data: acct } = await sb
    .from("assets")
    .select("id, amount")
    .eq("id", accountId)
    .eq("section", "bank")
    .maybeSingle();

  if (acct) {
    await sb
      .from("assets")
      .update({ amount: sbRound(Number(acct.amount) + delta) })
      .eq("id", acct.id);
  }
}

async function getTransactionsSummary() {
  const [{ data: allTx, error: txErr }, { data: banks, error: bankErr }] = await Promise.all([
    sb.from("transactions").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("assets").select("*").eq("section", "bank").order("created_at", { ascending: false }),
  ]);
  if (txErr) throw new Error(txErr.message);
  if (bankErr) throw new Error(bankErr.message);

  const active = (allTx || []).filter((t) => !t.deleted_at);
  const deleted = (allTx || []).filter((t) => Boolean(t.deleted_at));
  const bankAccounts = banks || [];
  const defaultAcct = bankAccounts.find((b) => b.is_default);

  const total_income = sbRound(active.filter((t) => t.type === "income").reduce((s, t) => s + Number(t.amount), 0));
  const total_expenses = sbRound(active.filter((t) => t.type === "expense").reduce((s, t) => s + Number(t.amount), 0));
  const total_withdrawals = sbRound(active.filter((t) => t.type === "withdrawal").reduce((s, t) => s + Number(t.amount), 0));

  return {
    transactions: active,
    deleted,
    deleted_retention_days: 90,
    bank_accounts: bankAccounts,
    default_account_id: defaultAcct ? defaultAcct.id : "",
    total_income,
    total_expenses,
    total_withdrawals,
    net_balance: sbRound(total_income - total_expenses),
  };
}

async function getAssetsSummary() {
  const [{ data: items, error: aErr }, { data: debts, error: dErr }] = await Promise.all([
    sb.from("assets").select("*").order("created_at", { ascending: false }),
    sb.from("debts").select("total_due"),
  ]);
  if (aErr) throw new Error(aErr.message);
  if (dErr) throw new Error(dErr.message);

  const list = items || [];
  const bank_accounts = list.filter((i) => i.section === "bank");
  const investments = list.filter((i) => i.section === "asset");
  const defaultAcct = bank_accounts.find((b) => b.is_default);
  const bank_total = sbRound(bank_accounts.reduce((s, i) => s + Number(i.amount), 0));
  const investments_total = sbRound(investments.reduce((s, i) => s + Number(i.amount), 0));
  const total_assets = sbRound(bank_total + investments_total);
  const total_debt = sbRound((debts || []).reduce((s, d) => s + Number(d.total_due), 0));

  return {
    bank_accounts,
    investments,
    default_account_id: defaultAcct ? defaultAcct.id : "",
    bank_total,
    investments_total,
    total_assets,
    total_debt,
    net_worth: sbRound(total_assets - total_debt),
  };
}

async function getDebtsSummary() {
  const { data: debts, error } = await sb.from("debts").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const list = (debts || []).map((d) => {
    const due = Number(d.total_due);
    const roi = Number(d.roi);
    const monthly_interest = sbRound(due * (roi / 12 / 100));
    const emi_amount = Number(d.emi_amount);
    return {
      ...d,
      monthly_interest,
      emi_warning: due > 0 && emi_amount > 0 && emi_amount <= monthly_interest,
    };
  });

  return {
    debts: list,
    total_due: sbRound(list.reduce((s, d) => s + Number(d.total_due), 0)),
    total_emi: sbRound(list.reduce((s, d) => s + Number(d.emi_amount), 0)),
  };
}

async function getFixedSummary(monthKey) {
  const mk = monthKey || new Date().toISOString().slice(0, 7);
  const [{ data: items, error: fErr }, { data: comps, error: cErr }] = await Promise.all([
    sb.from("fixed_expenses").select("*").order("due_day", { ascending: true }),
    sb.from("fixed_completions").select("*").eq("month", mk),
  ]);
  if (fErr) throw new Error(fErr.message);
  if (cErr) throw new Error(cErr.message);

  const compMap = new Map((comps || []).map((c) => [c.fixed_id, c]));
  const enriched = (items || []).map((item) => ({
    ...item,
    completed: compMap.has(item.id),
    completion: compMap.get(item.id) || null,
  }));

  return {
    month: mk,
    items: enriched,
    total_monthly: sbRound(enriched.reduce((s, i) => s + Number(i.amount), 0)),
    completed_total: sbRound(enriched.filter((i) => i.completed).reduce((s, i) => s + Number(i.amount), 0)),
  };
}

async function getWishlistSummary() {
  const { data: items, error } = await sb.from("wishlist_items").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return { items: items || [] };
}

async function getJointMembership() {
  const uid = await getCurrentUserId();
  const { data: member, error: mErr } = await sb
    .from("household_members")
    .select("household_id, display_name")
    .eq("user_id", uid)
    .limit(1)
    .maybeSingle();
  if (mErr) throw new Error(mErr.message);
  if (!member) return null;

  const { data: household, error: hErr } = await sb
    .from("households")
    .select("*")
    .eq("id", member.household_id)
    .maybeSingle();
  if (hErr) throw new Error(hErr.message);
  if (!household) return null;

  return {
    household,
    display_name: member.display_name || "",
    user_id: uid,
  };
}

async function getJointSummary(monthKey) {
  const membership = await getJointMembership();
  if (!membership) {
    return {
      linked: false,
      household: null,
      display_name: "",
      month: monthKey || new Date().toISOString().slice(0, 7),
      transactions: [],
      all_transactions: [],
      deleted: [],
      opening_rollover: 0,
      month_income: 0,
      month_expenses: 0,
      closing_balance: 0,
      total_income: 0,
      total_expenses: 0,
      total_balance: 0,
    };
  }

  const mk = monthKey || new Date().toISOString().slice(0, 7);
  const { data: rows, error } = await sb
    .from("joint_transactions")
    .select("*")
    .eq("household_id", membership.household.id)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const all = rows || [];
  const active = all.filter((r) => !r.deleted_at);
  const deleted = all.filter((r) => Boolean(r.deleted_at));

  const total_income = sbRound(active.filter((r) => r.type === "income").reduce((s, r) => s + Number(r.amount), 0));
  const total_expenses = sbRound(active.filter((r) => r.type === "expense").reduce((s, r) => s + Number(r.amount), 0));
  const total_balance = sbRound(total_income - total_expenses);

  let opening_rollover = 0;
  let periodTx = active;
  if (mk !== "all") {
    const startOfMonth = `${mk}-01`;
    const prior = active.filter((r) => String(r.date) < startOfMonth);
    opening_rollover = sbRound(
      prior.reduce((s, r) => s + (r.type === "income" ? Number(r.amount) : -Number(r.amount)), 0)
    );
    periodTx = active.filter((r) => String(r.date).startsWith(mk));
  }

  const month_income = sbRound(periodTx.filter((r) => r.type === "income").reduce((s, r) => s + Number(r.amount), 0));
  const month_expenses = sbRound(periodTx.filter((r) => r.type === "expense").reduce((s, r) => s + Number(r.amount), 0));
  const closing_balance = sbRound(opening_rollover + month_income - month_expenses);

  return {
    linked: true,
    household: membership.household,
    display_name: membership.display_name,
    month: mk,
    transactions: periodTx,
    all_transactions: active,
    deleted,
    opening_rollover,
    month_income,
    month_expenses,
    closing_balance,
    total_income,
    total_expenses,
    total_balance,
  };
}

window.SupabaseApi = {
  async request(url, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const parsed = new URL(url, window.location.origin);
    const path = parsed.pathname;

    // Profile
    if (path === "/api/profile" && method === "GET") {
      const uid = await getCurrentUserId();
      const { data, error } = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (error) throw new Error(error.message);
      return data || { name: "", monthly_budget: 0, updated_at: "" };
    }
    if (path === "/api/profile" && method === "POST") {
      const uid = await getCurrentUserId();
      const payload = {
        id: uid,
        name: String(body.name || "").trim(),
        monthly_budget: Number(body.monthly_budget || 0),
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await sb.from("profiles").upsert(payload).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    // Transactions
    if (path === "/api/transactions" && method === "GET") {
      return getTransactionsSummary();
    }
    if (path === "/api/transactions" && method === "POST") {
      const uid = await getCurrentUserId();
      let accountId = body.type === "withdrawal" ? "" : String(body.account_id || "");
      if (body.type !== "withdrawal" && !accountId) {
        const { data: def } = await sb.from("assets").select("id").eq("section", "bank").eq("is_default", true).maybeSingle();
        accountId = def ? def.id : "cash";
      }
      const { data: inserted, error } = await sb
        .from("transactions")
        .insert({
          user_id: uid,
          date: body.date,
          type: body.type,
          category: body.category || "Other",
          description: body.description,
          amount: Number(body.amount),
          account_id: accountId,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      await adjustBankBalance(accountId, body.type, body.amount, 1);
      return { transaction: inserted, ...(await getTransactionsSummary()) };
    }
    if (path === "/api/transactions/undo" && method === "POST") {
      if (!lastDeletedTxId) throw new Error("No deleted entries to undo.");
      return this.request(`/api/transactions/restore/${encodeURIComponent(lastDeletedTxId)}`, { method: "POST" });
    }
    if (path.startsWith("/api/transactions/restore/") && method === "POST") {
      const txId = decodeURIComponent(path.replace("/api/transactions/restore/", ""));
      const { data: tx, error } = await sb
        .from("transactions")
        .update({ deleted_at: null })
        .eq("id", txId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      await adjustBankBalance(tx.account_id, tx.type, tx.amount, 1);
      if (lastDeletedTxId === txId) lastDeletedTxId = null;
      return { restored: tx, ...(await getTransactionsSummary()) };
    }
    if (path === "/api/deleted" && method === "DELETE") {
      const { error } = await sb.from("transactions").delete().not("deleted_at", "is", null);
      if (error) throw new Error(error.message);
      return getTransactionsSummary();
    }
    if (path.startsWith("/api/transactions/month/") && method === "DELETE") {
      const mk = decodeURIComponent(path.replace("/api/transactions/month/", ""));
      const start = `${mk}-01`;
      const [y, m] = mk.split("-").map(Number);
      const next = new Date(y, m, 1).toISOString().slice(0, 10);
      const { data: rows, error } = await sb
        .from("transactions")
        .update({ deleted_at: new Date().toISOString() })
        .is("deleted_at", null)
        .gte("date", start)
        .lt("date", next)
        .select();
      if (error) throw new Error(error.message);
      for (const r of rows || []) {
        await adjustBankBalance(r.account_id, r.type, r.amount, -1);
      }
      return { deleted_count: (rows || []).length, ...(await getTransactionsSummary()) };
    }
    if (path.startsWith("/api/transactions/") && method === "DELETE") {
      const txId = decodeURIComponent(path.replace("/api/transactions/", ""));
      const { data: tx, error } = await sb
        .from("transactions")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", txId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      lastDeletedTxId = txId;
      await adjustBankBalance(tx.account_id, tx.type, tx.amount, -1);
      return { deleted_entry: tx, ...(await getTransactionsSummary()) };
    }

    // Assets
    if (path === "/api/assets" && method === "GET") return getAssetsSummary();
    if (path === "/api/assets" && method === "POST") {
      const uid = await getCurrentUserId();
      if (body.section === "bank" && body.is_default) {
        await sb.from("assets").update({ is_default: false }).eq("section", "bank");
      }
      const { data: asset, error } = await sb
        .from("assets")
        .insert({
          user_id: uid,
          section: body.section,
          category: body.category || "Savings",
          name: body.name,
          institution: body.institution || "",
          amount: Number(body.amount),
          notes: body.notes || "",
          is_default: Boolean(body.section === "bank" && body.is_default),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { asset, ...(await getAssetsSummary()) };
    }
    if (path.startsWith("/api/assets/update/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/assets/update/", ""));
      if (body.section === "bank" && body.is_default) {
        await sb.from("assets").update({ is_default: false }).eq("section", "bank");
      }
      const { data: asset, error } = await sb
        .from("assets")
        .update({
          section: body.section,
          category: body.category,
          name: body.name,
          institution: body.institution || "",
          amount: Number(body.amount),
          notes: body.notes || "",
          is_default: Boolean(body.section === "bank" && body.is_default),
        })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { asset, ...(await getAssetsSummary()) };
    }
    if (path.startsWith("/api/assets/") && method === "DELETE") {
      const id = decodeURIComponent(path.replace("/api/assets/", ""));
      const { error } = await sb.from("assets").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return getAssetsSummary();
    }

    // Debts
    if (path === "/api/debts" && method === "GET") return getDebtsSummary();
    if (path === "/api/debts" && method === "POST") {
      const uid = await getCurrentUserId();
      const total_due = Number(body.total_due);
      const roi = Number(body.roi);
      let months = body.remaining_months ? Number(body.remaining_months) : 60;
      let emi = body.emi_amount ? Number(body.emi_amount) : computeEmi(total_due, roi, months);
      if (!body.remaining_months && body.emi_amount) {
        months = computeMonthsLeft(total_due, roi, emi);
      }
      const { data: debt, error } = await sb
        .from("debts")
        .insert({
          user_id: uid,
          name: body.name,
          lender: body.lender || "",
          total_due,
          roi,
          remaining_months: months,
          emi_amount: emi,
          notes: body.notes || "",
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { debt, ...(await getDebtsSummary()) };
    }
    if (path.startsWith("/api/debts/update/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/debts/update/", ""));
      const total_due = Number(body.total_due);
      const roi = Number(body.roi);
      const months = body.remaining_months ? Number(body.remaining_months) : 60;
      const emi = body.emi_amount ? Number(body.emi_amount) : computeEmi(total_due, roi, months);
      const { data: debt, error } = await sb
        .from("debts")
        .update({
          name: body.name,
          lender: body.lender || "",
          total_due,
          roi,
          remaining_months: months,
          emi_amount: emi,
        })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { debt, ...(await getDebtsSummary()) };
    }
    if (path.startsWith("/api/debts/payments/") && method === "POST") {
      const debtId = decodeURIComponent(path.replace("/api/debts/payments/", ""));
      const uid = await getCurrentUserId();
      const amount = Number(body.amount);
      const { data: debt, error: dErr } = await sb.from("debts").select("*").eq("id", debtId).single();
      if (dErr) throw new Error(dErr.message);

      const txRes = await this.request("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          type: "expense",
          date: body.date,
          category: "Loan Payment",
          description: `${debt.name} Payment`,
          amount,
          account_id: "",
        }),
      });

      await sb.from("debt_payments").insert({
        user_id: uid,
        debt_id: debtId,
        amount,
        date: body.date,
        expense_tx_id: txRes.transaction.id,
      });

      const nextDue = Math.max(0, sbRound(Number(debt.total_due) - amount));
      await sb.from("debts").update({ total_due: nextDue }).eq("id", debtId);
      return getDebtsSummary();
    }
    if (path.startsWith("/api/debts/") && method === "DELETE") {
      const id = decodeURIComponent(path.replace("/api/debts/", ""));
      const { error } = await sb.from("debts").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return getDebtsSummary();
    }

    // Fixed Expenses
    if (path === "/api/fixed" && method === "GET") {
      return getFixedSummary(parsed.searchParams.get("month"));
    }
    if (path === "/api/fixed" && method === "POST") {
      const uid = await getCurrentUserId();
      const { error } = await sb.from("fixed_expenses").insert({
        user_id: uid,
        name: body.name,
        category: body.category || "Bills",
        amount: Number(body.amount),
        due_day: Number(body.due_day || 1),
        account_id: body.account_id || "",
        notes: body.notes || "",
      });
      if (error) throw new Error(error.message);
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/complete/") && method === "POST") {
      const fixedId = decodeURIComponent(path.replace("/api/fixed/complete/", ""));
      const uid = await getCurrentUserId();
      const { data: item, error: fErr } = await sb.from("fixed_expenses").select("*").eq("id", fixedId).single();
      if (fErr) throw new Error(fErr.message);

      const txRes = await this.request("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          type: "expense",
          date: body.date,
          category: item.category || "Bills",
          description: item.name,
          amount: Number(item.amount),
          account_id: item.account_id || "",
        }),
      });

      const { error: cErr } = await sb.from("fixed_completions").insert({
        user_id: uid,
        fixed_id: fixedId,
        month: body.month,
        expense_tx_id: txRes.transaction.id,
      });
      if (cErr) throw new Error(cErr.message);
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/uncomplete/") && method === "POST") {
      const fixedId = decodeURIComponent(path.replace("/api/fixed/uncomplete/", ""));
      const { data: comp } = await sb
        .from("fixed_completions")
        .select("*")
        .eq("fixed_id", fixedId)
        .eq("month", body.month)
        .maybeSingle();
      if (comp) {
        if (comp.expense_tx_id) {
          await this.request(`/api/transactions/${encodeURIComponent(comp.expense_tx_id)}`, { method: "DELETE" });
        }
        await sb.from("fixed_completions").delete().eq("id", comp.id);
      }
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/") && method === "DELETE") {
      const id = decodeURIComponent(path.replace("/api/fixed/", ""));
      const { error } = await sb.from("fixed_expenses").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return getFixedSummary(parsed.searchParams.get("month"));
    }

    // Wishlist
    if (path === "/api/wishlist" && method === "GET") return getWishlistSummary();
    if (path === "/api/wishlist" && method === "POST") {
      const uid = await getCurrentUserId();
      const { error } = await sb.from("wishlist_items").insert({
        user_id: uid,
        name: body.name,
        category: body.category || "Shopping",
        estimated_amount: Number(body.estimated_amount),
        notes: body.notes || "",
      });
      if (error) throw new Error(error.message);
      return getWishlistSummary();
    }
    if (path.startsWith("/api/wishlist/purchase/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/wishlist/purchase/", ""));
      const { data: item, error } = await sb.from("wishlist_items").select("*").eq("id", id).single();
      if (error) throw new Error(error.message);
      const txRes = await this.request("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          type: "expense",
          date: body.date,
          category: item.category || "Shopping",
          description: item.name,
          amount: Number(item.estimated_amount),
          account_id: "",
        }),
      });
      await sb
        .from("wishlist_items")
        .update({ purchased: true, purchased_at: body.date, expense_tx_id: txRes.transaction.id })
        .eq("id", id);
      return getWishlistSummary();
    }
    if (path.startsWith("/api/wishlist/") && method === "DELETE") {
      const id = decodeURIComponent(path.replace("/api/wishlist/", ""));
      const { error } = await sb.from("wishlist_items").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return getWishlistSummary();
    }

    // Joint Account (Single Shared Account with Monthly Rollover)
    if (path === "/api/joint" && method === "GET") {
      return getJointSummary(parsed.searchParams.get("month"));
    }
    if (path === "/api/joint" && method === "POST") {
      const membership = await getJointMembership();
      if (!membership) throw new Error("No joint account linked to this user.");
      const txType = String(body.type || "").toLowerCase();
      if (txType !== "income" && txType !== "expense") {
        throw new Error("Joint account entries must be 'income' or 'expense'.");
      }
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Amount must be greater than zero.");
      }
      const description = String(body.description || "").trim();
      if (!description) throw new Error("Description is required.");
      const addedBy = String(body.added_by_name || membership.display_name || "").trim();

      const { data: inserted, error } = await sb
        .from("joint_transactions")
        .insert({
          household_id: membership.household.id,
          user_id: membership.user_id,
          added_by_name: addedBy,
          date: body.date,
          type: txType,
          category: String(body.category || "Other").trim() || "Other",
          description,
          amount: sbRound(amount),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { transaction: inserted, ...(await getJointSummary(body.month || String(body.date || "").slice(0, 7))) };
    }
    if (path === "/api/joint/budget" && method === "POST") {
      const membership = await getJointMembership();
      if (!membership) throw new Error("No joint account linked to this user.");
      const updates = {};
      if (body.name !== undefined && String(body.name).trim()) {
        updates.name = String(body.name).trim();
      }
      if (body.monthly_budget !== undefined) {
        const b = Number(body.monthly_budget);
        if (!Number.isFinite(b) || b < 0) throw new Error("Invalid monthly budget.");
        updates.monthly_budget = sbRound(b);
      }
      const { error } = await sb
        .from("households")
        .update(updates)
        .eq("id", membership.household.id);
      if (error) throw new Error(error.message);
      return getJointSummary(body.month);
    }
    if (path === "/api/joint/undo" && method === "POST") {
      if (!lastDeletedJointTxId) throw new Error("No deleted joint entries to undo.");
      return this.request(`/api/joint/restore/${encodeURIComponent(lastDeletedJointTxId)}`, {
        method: "POST",
        body: JSON.stringify({ month: body.month }),
      });
    }
    if (path.startsWith("/api/joint/restore/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/joint/restore/", ""));
      const { data: tx, error } = await sb
        .from("joint_transactions")
        .update({ deleted_at: null })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      if (lastDeletedJointTxId === id) lastDeletedJointTxId = null;
      return { restored: tx, ...(await getJointSummary(body.month)) };
    }
    if (path === "/api/joint/deleted" && method === "DELETE") {
      const membership = await getJointMembership();
      if (!membership) throw new Error("No joint account linked to this user.");
      const { error } = await sb
        .from("joint_transactions")
        .delete()
        .eq("household_id", membership.household.id)
        .not("deleted_at", "is", null);
      if (error) throw new Error(error.message);
      return getJointSummary(parsed.searchParams.get("month"));
    }
    if (path.startsWith("/api/joint/") && method === "DELETE") {
      const id = decodeURIComponent(path.replace("/api/joint/", ""));
      const { data: tx, error } = await sb
        .from("joint_transactions")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      lastDeletedJointTxId = id;
      return { deleted_entry: tx, ...(await getJointSummary(parsed.searchParams.get("month"))) };
    }

    throw new Error(`Unsupported route: ${method} ${path}`);
  },
};

function exportJointCsv(transactions) {
  const headers = ["id", "date", "type", "category", "description", "amount", "added_by_name"];
  const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    headers.join(","),
    ...(transactions || []).map((t) => headers.map((h) => escapeCsv(t[h])).join(",")),
  ];
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `joint_account_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportTransactionsCsv(transactions) {
  const headers = ["id", "date", "type", "category", "description", "amount", "account_id"];
  const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    headers.join(","),
    ...(transactions || []).map((t) => headers.map((h) => escapeCsv(t[h])).join(",")),
  ];
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `transactions_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
