/* Supabase Client & Data Layer (replaces local CSV backend for Vercel + Supabase) */

const SUPABASE_URL = "https://xywjrdiojxbngswphimi.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh5d2pyZGlvanhibmdzd3BoaW1pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NDE0MjksImV4cCI6MjExNDExNzQyOX0.Bt7jFRKfsD3ridh8FYqhtQYCAWagzX4k7KFPIFThGdY";

const sb =
  window.supabase && typeof window.supabase.createClient === "function"
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;
window.supabaseClient = sb;
window.SupabaseBootError = sb
  ? ""
  : "Unable to load the database client library. Check your internet connection and try again.";

let lastDeletedTxId = null;
let lastDeletedJointTxId = null;
let trashPurgeAttempted = false;
let cachedSessionUser = null;
let cachedJointMembership = null;

const TRASH_PURGE_STORAGE_KEY = "last_trash_purge_at";
const TRASH_PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

function clearAuthCache() {
  cachedSessionUser = null;
  cachedJointMembership = null;
  trashPurgeAttempted = false;
}

window.SupabaseAuthCache = {
  setUser(user) {
    const nextId = user && user.id ? user.id : null;
    const prevId = cachedSessionUser && cachedSessionUser.id ? cachedSessionUser.id : null;
    if (prevId && nextId !== prevId) {
      cachedJointMembership = null;
      trashPurgeAttempted = false;
    }
    cachedSessionUser = user || null;
  },
  getUser() {
    return cachedSessionUser;
  },
  getUserId() {
    return cachedSessionUser && cachedSessionUser.id ? cachedSessionUser.id : null;
  },
  clear: clearAuthCache,
};

function sbRound(v) {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

function sbLocalTodayIso() {
  if (typeof getLocalTodayIso === "function") return getLocalTodayIso();
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function sbLocalMonthKey() {
  return sbLocalTodayIso().slice(0, 7);
}

function sbNextMonthStartIso(monthKey) {
  if (typeof nextMonthStartIso === "function") return nextMonthStartIso(monthKey);
  const [y, m] = String(monthKey || "").split("-").map(Number);
  if (!y || m < 1 || m > 12) throw new Error("Month must be in YYYY-MM format.");
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

function sbComputeEmi(principal, annualRoi, months) {
  if (typeof computeEmi === "function") return computeEmi(principal, annualRoi, months);
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return sbRound(principal / months);
  const factor = Math.pow(1 + r, months);
  return sbRound((principal * r * factor) / (factor - 1));
}

function sbComputeMonthsLeft(principal, annualRoi, emi) {
  if (typeof computeMonthsLeft === "function") return computeMonthsLeft(principal, annualRoi, emi);
  if (principal <= 0 || emi <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return Math.max(1, Math.ceil(principal / emi - 1e-9));
  if (emi <= principal * r) return 999;
  const months = -Math.log(1 - (principal * r) / emi) / Math.log(1 + r);
  return Math.max(1, Math.ceil(months - 1e-9));
}

function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return code === "PGRST202" || code === "42883" || msg.includes("could not find the function");
}

async function callRpcOrFallback(rpcName, params, fallbackFn) {
  const { data, error } = await sb.rpc(rpcName, params);
  if (!error) return data;
  if (isMissingRpcError(error)) {
    return fallbackFn();
  }
  throw new Error(error.message || `RPC ${rpcName} failed`);
}

function maybePurgeExpiredTrash() {
  if (trashPurgeAttempted || !sb) return;
  trashPurgeAttempted = true;
  try {
    const lastRun = Number(localStorage.getItem(TRASH_PURGE_STORAGE_KEY) || 0);
    if (lastRun && Date.now() - lastRun < TRASH_PURGE_INTERVAL_MS) return;
    localStorage.setItem(TRASH_PURGE_STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignore storage access errors (private browsing, etc.)
  }
  // Fire-and-forget so startup rendering is never blocked by trash cleanup
  Promise.resolve(sb.rpc("purge_expired_trash", { p_days: 90 }))
    .then(({ error }) => {
      if (error && !isMissingRpcError(error)) {
        console.warn("Trash purge skipped:", error.message);
      }
    })
    .catch((err) => {
      console.warn("Trash purge skipped:", err && err.message ? err.message : err);
    });
}

async function getCurrentUserId() {
  if (cachedSessionUser && cachedSessionUser.id) {
    return cachedSessionUser.id;
  }
  // Prefer local session read (no network round-trip) before falling back to /auth/v1/user
  const { data: sessionData } = await sb.auth.getSession();
  const sessionUser = sessionData && sessionData.session ? sessionData.session.user : null;
  if (sessionUser && sessionUser.id) {
    cachedSessionUser = sessionUser;
    return sessionUser.id;
  }
  const { data, error } = await sb.auth.getUser();
  if (error || !data?.user) throw new Error("Please sign in to continue.");
  cachedSessionUser = data.user;
  return data.user.id;
}

async function adjustBankBalance(accountId, txType, amount, multiplier) {
  if (!accountId || accountId === "cash") return;
  const delta =
    txType === "income"
      ? Number(amount) * multiplier
      : txType === "expense" || txType === "withdrawal"
      ? -Number(amount) * multiplier
      : 0;
  if (!delta) return;

  const { data: acct, error: fetchErr } = await sb
    .from("assets")
    .select("id, amount")
    .eq("id", accountId)
    .eq("section", "bank")
    .maybeSingle();
  if (fetchErr) throw new Error(fetchErr.message);

  if (acct) {
    const { error: updErr } = await sb
      .from("assets")
      .update({ amount: sbRound(Number(acct.amount) + delta) })
      .eq("id", acct.id);
    if (updErr) throw new Error(updErr.message);
  }
}

async function assertTxNotLinked(txId) {
  const [{ data: dp, error: dpErr }, { data: fc, error: fcErr }] = await Promise.all([
    sb.from("debt_payments").select("id").eq("expense_tx_id", txId).limit(1).maybeSingle(),
    sb.from("fixed_completions").select("id").eq("expense_tx_id", txId).limit(1).maybeSingle(),
  ]);
  if (dpErr) throw new Error(dpErr.message);
  if (fcErr) throw new Error(fcErr.message);
  if (dp) {
    throw new Error("This expense is linked to a loan payment. Manage it in Wallet → Debt so loan principal stays in sync.");
  }
  if (fc) {
    throw new Error("This expense is linked to a fixed bill. Unmark it in Wallet → Fixed so records stay in sync.");
  }
}

async function applyTxBankBalance(txType, accountId, toAccountId, amount, multiplier) {
  if (txType === "transfer") {
    const amt = Number(amount) * multiplier;
    if (!amt || !accountId || !toAccountId || accountId === "cash" || toAccountId === "cash" || accountId === toAccountId) {
      return;
    }
    await adjustBankBalance(accountId, "expense", amount, multiplier);
    await adjustBankBalance(toAccountId, "income", amount, multiplier);
    return;
  }
  await adjustBankBalance(accountId, txType, amount, multiplier);
}

async function resolveAccountId(txType, rawAccountId) {
  const trimmed = String(rawAccountId || "").trim();
  if (trimmed) return trimmed;
  const { data: def, error } = await sb
    .from("assets")
    .select("id")
    .eq("section", "bank")
    .eq("is_default", true)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return def ? def.id : txType === "withdrawal" ? "" : "cash";
}

async function getTransactionsSummary() {
  maybePurgeExpiredTrash();
  const [{ data: allTx, error: txErr }, { data: banks, error: bankErr }] = await Promise.all([
    sb.from("transactions").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }),
    sb
      .from("assets")
      .select("*")
      .eq("section", "bank")
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  if (txErr) throw new Error(txErr.message);
  if (bankErr) throw new Error(bankErr.message);

  const active = (allTx || []).filter((t) => !t.deleted_at);
  const deleted = (allTx || [])
    .filter((t) => Boolean(t.deleted_at))
    .sort((a, b) => String(b.deleted_at || "").localeCompare(String(a.deleted_at || "")));
  const bankAccounts =
    typeof sortBankAccounts === "function"
      ? sortBankAccounts(banks)
      : [...(banks || [])].sort((a, b) => Number(Boolean(b && b.is_default)) - Number(Boolean(a && a.is_default)));
  const defaultAcct = bankAccounts.find((b) => b.is_default);

  const total_income = sbRound(active.filter((t) => t.type === "income").reduce((s, t) => s + Number(t.amount), 0));
  const total_expenses = sbRound(active.filter((t) => t.type === "expense").reduce((s, t) => s + Number(t.amount), 0));
  const total_withdrawals = sbRound(active.filter((t) => t.type === "withdrawal").reduce((s, t) => s + Number(t.amount), 0));
  const total_transfers = sbRound(active.filter((t) => t.type === "transfer").reduce((s, t) => s + Number(t.amount), 0));

  return {
    transactions: active,
    deleted,
    deleted_retention_days: 90,
    bank_accounts: bankAccounts,
    default_account_id: defaultAcct ? defaultAcct.id : "",
    total_income,
    total_expenses,
    total_withdrawals,
    total_transfers,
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
  const rawBanks = list.filter((i) => i.section === "bank");
  const bank_accounts =
    typeof sortBankAccounts === "function"
      ? sortBankAccounts(rawBanks)
      : [...rawBanks].sort((a, b) => Number(Boolean(b && b.is_default)) - Number(Boolean(a && a.is_default)));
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
  const [{ data: debts, error }, { data: payments, error: pErr }] = await Promise.all([
    sb.from("debts").select("*").order("created_at", { ascending: false }),
    sb.from("debt_payments").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }),
  ]);
  if (error) throw new Error(error.message);
  if (pErr) throw new Error(pErr.message);

  const paymentsByDebt = new Map();
  for (const p of payments || []) {
    const arr = paymentsByDebt.get(p.debt_id) || [];
    arr.push(p);
    paymentsByDebt.set(p.debt_id, arr);
  }

  const list = (debts || []).map((d) => {
    const due = Number(d.total_due);
    const roi = Number(d.roi);
    const monthly_interest = sbRound(due * (roi / 12 / 100));
    const emi_amount = Number(d.emi_amount);
    return {
      ...d,
      monthly_interest,
      emi_warning: due > 0 && emi_amount > 0 && emi_amount <= monthly_interest,
      payments: paymentsByDebt.get(d.id) || [],
    };
  });

  return {
    debts: list,
    total_due: sbRound(list.reduce((s, d) => s + Number(d.total_due), 0)),
    total_emi: sbRound(list.reduce((s, d) => s + Number(d.emi_amount), 0)),
  };
}

async function getFixedSummary(monthKey) {
  const mk = monthKey || sbLocalMonthKey();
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
  const sorted =
    typeof sortFixedExpenses === "function"
      ? sortFixedExpenses(enriched)
      : [...enriched].sort(
          (a, b) =>
            Number(Boolean(a.completed)) - Number(Boolean(b.completed)) ||
            Number(a.due_day || 0) - Number(b.due_day || 0) ||
            String(a.name || "").localeCompare(String(b.name || ""))
        );

  return {
    month: mk,
    items: sorted,
    total_monthly: sbRound(sorted.reduce((s, i) => s + Number(i.amount), 0)),
    completed_total: sbRound(sorted.filter((i) => i.completed).reduce((s, i) => s + Number(i.amount), 0)),
  };
}

async function getWishlistSummary() {
  const { data: items, error } = await sb.from("wishlist_items").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return { items: items || [] };
}

async function getJointMembership(forceRefresh = false) {
  const uid = await getCurrentUserId();
  if (!forceRefresh && cachedJointMembership && cachedJointMembership.user_id === uid) {
    return cachedJointMembership;
  }
  const { data: member, error: mErr } = await sb
    .from("household_members")
    .select("household_id, display_name")
    .eq("user_id", uid)
    .limit(1)
    .maybeSingle();
  if (mErr) throw new Error(mErr.message);
  if (!member) {
    cachedJointMembership = null;
    return null;
  }

  const [{ data: household, error: hErr }, { data: members, error: memsErr }] = await Promise.all([
    sb.from("households").select("*").eq("id", member.household_id).maybeSingle(),
    sb.from("household_members").select("user_id, display_name").eq("household_id", member.household_id),
  ]);
  if (hErr) throw new Error(hErr.message);
  if (!household) {
    cachedJointMembership = null;
    return null;
  }

  cachedJointMembership = {
    household,
    display_name: member.display_name || "",
    user_id: uid,
    members: memsErr ? [{ user_id: uid, display_name: member.display_name || "" }] : members || [],
  };
  return cachedJointMembership;
}

function recomputeJointSummary(baseData, monthKey) {
  if (!baseData || !baseData.linked) return baseData;
  const mk = monthKey || sbLocalMonthKey();
  const active = baseData.all_transactions || [];
  const deleted = baseData.deleted || [];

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
    ...baseData,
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
window.recomputeJointSummary = recomputeJointSummary;

async function getJointSummary(monthKey) {
  const mk = monthKey || sbLocalMonthKey();
  const uid = await getCurrentUserId();

  // Fast path: membership already cached for this user (1 round-trip)
  let membership =
    cachedJointMembership && cachedJointMembership.user_id === uid
      ? cachedJointMembership
      : null;

  let rows = null;
  if (membership) {
    const [{ data: freshHousehold, error: fhErr }, { data, error }] = await Promise.all([
      sb.from("households").select("*").eq("id", membership.household.id).maybeSingle(),
      sb
        .from("joint_transactions")
        .select("*")
        .eq("household_id", membership.household.id)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);
    if (error) throw new Error(error.message);
    if (!fhErr && freshHousehold) {
      membership = { ...membership, household: freshHousehold };
      cachedJointMembership = membership;
    }
    rows = data || [];
  } else {
    // Cold path: fetch own membership row first, then household, members, and transactions in parallel (2 hops total)
    const { data: member, error: mErr } = await sb
      .from("household_members")
      .select("household_id, display_name")
      .eq("user_id", uid)
      .limit(1)
      .maybeSingle();
    if (mErr) throw new Error(mErr.message);
    if (!member) {
      cachedJointMembership = null;
      return {
        linked: false,
        household: null,
        display_name: "",
        members: [],
        month: mk,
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

    const [
      { data: household, error: hErr },
      { data: members, error: memsErr },
      { data: txRows, error: txErr },
    ] = await Promise.all([
      sb.from("households").select("*").eq("id", member.household_id).maybeSingle(),
      sb.from("household_members").select("user_id, display_name").eq("household_id", member.household_id),
      sb
        .from("joint_transactions")
        .select("*")
        .eq("household_id", member.household_id)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);
    if (hErr) throw new Error(hErr.message);
    if (txErr) throw new Error(txErr.message);
    if (!household) {
      cachedJointMembership = null;
      return {
        linked: false,
        household: null,
        display_name: "",
        members: [],
        month: mk,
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

    membership = {
      household,
      display_name: member.display_name || "",
      user_id: uid,
      members: memsErr ? [{ user_id: uid, display_name: member.display_name || "" }] : members || [],
    };
    cachedJointMembership = membership;
    rows = txRows || [];
  }

  const all = rows || [];
  const active = all.filter((r) => !r.deleted_at);
  const deleted = all
    .filter((r) => Boolean(r.deleted_at))
    .sort((a, b) => String(b.deleted_at || "").localeCompare(String(a.deleted_at || "")));

  return recomputeJointSummary(
    {
      linked: true,
      current_user_id: membership.user_id,
      household: membership.household,
      display_name: membership.display_name,
      members: membership.members,
      all_transactions: active,
      deleted,
    },
    mk
  );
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
      return data || { name: "", monthly_budget: 0, active_cycle_month: "", updated_at: "" };
    }
    if (path === "/api/profile" && method === "POST") {
      const uid = await getCurrentUserId();
      const payload = {
        id: uid,
        updated_at: new Date().toISOString(),
      };
      if (body.name !== undefined) payload.name = String(body.name || "").trim();
      if (body.monthly_budget !== undefined) payload.monthly_budget = Math.max(0, Number(body.monthly_budget || 0));
      if (body.active_cycle_month !== undefined) {
        const cm = String(body.active_cycle_month || "").trim();
        payload.active_cycle_month = /^\d{4}-(0[1-9]|1[0-2])$/.test(cm) ? cm : null;
      }
      const { data, error } = await sb.from("profiles").upsert(payload).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    // Transactions
    if (path === "/api/transactions" && method === "GET") {
      return getTransactionsSummary();
    }
    if (path === "/api/transactions" && method === "POST") {
      const txType = String(body.type || "").toLowerCase();
      const isTransfer = txType === "transfer";
      const dateMonth = String(body.date || "").slice(0, 7);
      const rawCycle = String(body.cycle_month || "").trim();
      const cycleMonth =
        !isTransfer && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawCycle) && rawCycle !== dateMonth ? rawCycle : null;
      const fromAccountId = String(body.account_id || "");
      const toAccountId = isTransfer ? String(body.to_account_id || "") : "";
      const includeInBudget = txType === "expense" ? body.include_in_budget !== false : true;
      const category = isTransfer ? "Transfer" : body.category || "Other";
      const description = isTransfer
        ? String(body.description || "").trim() || "Fund Transfer"
        : body.description;
      if (isTransfer) {
        if (!fromAccountId || !toAccountId || fromAccountId === "cash" || toAccountId === "cash") {
          throw new Error("Select both source and destination bank accounts.");
        }
        if (fromAccountId === toAccountId) {
          throw new Error("Source and destination bank accounts must be different.");
        }
      }
      const inserted = await callRpcOrFallback(
        "create_transaction",
        {
          p_date: body.date,
          p_type: txType,
          p_category: category,
          p_description: description,
          p_amount: Number(body.amount),
          p_account_id: fromAccountId,
          p_cycle_month: cycleMonth,
          p_to_account_id: toAccountId,
          p_include_in_budget: includeInBudget,
        },
        async () => {
          const uid = await getCurrentUserId();
          const accountId = isTransfer ? fromAccountId : await resolveAccountId(txType, body.account_id);
          const { data, error } = await sb
            .from("transactions")
            .insert({
              user_id: uid,
              date: body.date,
              type: txType,
              category,
              description,
              amount: sbRound(body.amount),
              account_id: accountId,
              to_account_id: toAccountId,
              cycle_month: cycleMonth,
              include_in_budget: includeInBudget,
            })
            .select()
            .single();
          if (error) throw new Error(error.message);
          await applyTxBankBalance(txType, accountId, toAccountId, body.amount, 1);
          return data;
        }
      );
      return { transaction: inserted, ...(await getTransactionsSummary()) };
    }
    if (path.startsWith("/api/transactions/update/") && method === "POST") {
      const txId = decodeURIComponent(path.replace("/api/transactions/update/", ""));
      const txType = String(body.type || "").toLowerCase();
      const isTransfer = txType === "transfer";
      const dateMonth = String(body.date || "").slice(0, 7);
      const rawCycle = String(body.cycle_month || "").trim();
      const cycleMonth =
        !isTransfer && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawCycle) && rawCycle !== dateMonth ? rawCycle : null;
      const fromAccountId = String(body.account_id || "");
      const toAccountId = isTransfer ? String(body.to_account_id || "") : "";
      const includeInBudget = txType === "expense" ? body.include_in_budget !== false : true;
      const category = isTransfer ? "Transfer" : body.category || "Other";
      const description = isTransfer
        ? String(body.description || "").trim() || "Fund Transfer"
        : body.description;
      if (isTransfer) {
        if (!fromAccountId || !toAccountId || fromAccountId === "cash" || toAccountId === "cash") {
          throw new Error("Select both source and destination bank accounts.");
        }
        if (fromAccountId === toAccountId) {
          throw new Error("Source and destination bank accounts must be different.");
        }
      }
      const updated = await callRpcOrFallback(
        "update_transaction",
        {
          p_id: txId,
          p_date: body.date,
          p_type: txType,
          p_category: category,
          p_description: description,
          p_amount: Number(body.amount),
          p_account_id: fromAccountId,
          p_cycle_month: cycleMonth,
          p_to_account_id: toAccountId,
          p_include_in_budget: includeInBudget,
        },
        async () => {
          await assertTxNotLinked(txId);
          const { data: oldTx, error: oldErr } = await sb
            .from("transactions")
            .select("*")
            .eq("id", txId)
            .is("deleted_at", null)
            .single();
          if (oldErr) throw new Error(oldErr.message);
          const accountId = isTransfer ? fromAccountId : await resolveAccountId(txType, body.account_id);
          await applyTxBankBalance(oldTx.type, oldTx.account_id, oldTx.to_account_id, oldTx.amount, -1);
          const { data: nextTx, error: updErr } = await sb
            .from("transactions")
            .update({
              date: body.date,
              type: txType,
              category,
              description,
              amount: sbRound(body.amount),
              account_id: accountId,
              to_account_id: toAccountId,
              cycle_month: cycleMonth,
              include_in_budget: includeInBudget,
            })
            .eq("id", txId)
            .select()
            .single();
          if (updErr) {
            await applyTxBankBalance(oldTx.type, oldTx.account_id, oldTx.to_account_id, oldTx.amount, 1);
            throw new Error(updErr.message);
          }
          await applyTxBankBalance(txType, accountId, toAccountId, body.amount, 1);
          return nextTx;
        }
      );
      return { transaction: updated, ...(await getTransactionsSummary()) };
    }
    if (path === "/api/transactions/undo" && method === "POST") {
      let targetId = lastDeletedTxId;
      if (!targetId) {
        const { data: latest, error } = await sb
          .from("transactions")
          .select("id")
          .not("deleted_at", "is", null)
          .order("deleted_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(error.message);
        targetId = latest ? latest.id : null;
      }
      if (!targetId) throw new Error("No deleted entries to undo.");
      return this.request(`/api/transactions/restore/${encodeURIComponent(targetId)}`, { method: "POST" });
    }
    if (path.startsWith("/api/transactions/restore/") && method === "POST") {
      const txId = decodeURIComponent(path.replace("/api/transactions/restore/", ""));
      const tx = await callRpcOrFallback(
        "restore_transaction",
        { p_id: txId },
        async () => {
          const { data, error } = await sb
            .from("transactions")
            .update({ deleted_at: null })
            .eq("id", txId)
            .not("deleted_at", "is", null)
            .select()
            .single();
          if (error) throw new Error(error.message);
          await applyTxBankBalance(data.type, data.account_id, data.to_account_id, data.amount, 1);
          return data;
        }
      );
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
      const deletedCount = await callRpcOrFallback(
        "delete_month_transactions",
        { p_month: mk },
        async () => {
          const [{ data: candidates, error: cErr }, { data: dpRows, error: dpErr }, { data: fcRows, error: fcErr }] =
            await Promise.all([
              sb.from("transactions").select("*").is("deleted_at", null),
              sb.from("debt_payments").select("expense_tx_id").not("expense_tx_id", "is", null),
              sb.from("fixed_completions").select("expense_tx_id").not("expense_tx_id", "is", null),
            ]);
          if (cErr) throw new Error(cErr.message);
          if (dpErr) throw new Error(dpErr.message);
          if (fcErr) throw new Error(fcErr.message);

          const protectedIds = new Set([
            ...(dpRows || []).map((r) => r.expense_tx_id),
            ...(fcRows || []).map((r) => r.expense_tx_id),
          ]);
          const deletable = (candidates || []).filter((r) => {
            if (protectedIds.has(r.id)) return false;
            const effectiveMonth =
              r.cycle_month && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(r.cycle_month))
                ? String(r.cycle_month)
                : String(r.date || "").slice(0, 7);
            return effectiveMonth === mk;
          });
          if (!deletable.length) return 0;

          const { data: rows, error } = await sb
            .from("transactions")
            .update({ deleted_at: new Date().toISOString() })
            .in("id", deletable.map((r) => r.id))
            .is("deleted_at", null)
            .select();
          if (error) throw new Error(error.message);
          for (const r of rows || []) {
            await applyTxBankBalance(r.type, r.account_id, r.to_account_id, r.amount, -1);
          }
          return (rows || []).length;
        }
      );
      return { deleted_count: Number(deletedCount || 0), ...(await getTransactionsSummary()) };
    }
    if (path.startsWith("/api/transactions/") && method === "DELETE") {
      const txId = decodeURIComponent(path.replace("/api/transactions/", ""));
      const tx = await callRpcOrFallback(
        "soft_delete_transaction",
        { p_id: txId },
        async () => {
          await assertTxNotLinked(txId);
          const { data, error } = await sb
            .from("transactions")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", txId)
            .is("deleted_at", null)
            .select()
            .single();
          if (error) throw new Error(error.message);
          await applyTxBankBalance(data.type, data.account_id, data.to_account_id, data.amount, -1);
          return data;
        }
      );
      lastDeletedTxId = txId;
      return { deleted_entry: tx, ...(await getTransactionsSummary()) };
    }

    // Assets
    if (path === "/api/assets" && method === "GET") return getAssetsSummary();
    if (path === "/api/assets" && method === "POST") {
      const uid = await getCurrentUserId();
      const makeDefault = Boolean(body.section === "bank" && body.is_default);
      if (makeDefault) {
        const { error: clearErr } = await sb.from("assets").update({ is_default: false }).eq("section", "bank").eq("is_default", true);
        if (clearErr) throw new Error(clearErr.message);
      }
      const { data: asset, error } = await sb
        .from("assets")
        .insert({
          user_id: uid,
          section: body.section,
          category: body.category || "Savings",
          name: body.name,
          institution: body.institution || "",
          amount: sbRound(body.amount),
          notes: body.notes || "",
          is_default: makeDefault,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { asset, ...(await getAssetsSummary()) };
    }
    if (path.startsWith("/api/assets/update/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/assets/update/", ""));
      const makeDefault = Boolean(body.section === "bank" && body.is_default);
      const { data: asset, error } = await sb
        .from("assets")
        .update({
          section: body.section,
          category: body.category,
          name: body.name,
          institution: body.institution || "",
          amount: sbRound(body.amount),
          notes: body.notes || "",
          is_default: false,
        })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      if (makeDefault) {
        await callRpcOrFallback(
          "set_default_bank",
          { p_asset_id: id },
          async () => {
            const { error: clearErr } = await sb.from("assets").update({ is_default: false }).eq("section", "bank").neq("id", id);
            if (clearErr) throw new Error(clearErr.message);
            const { error: setErr } = await sb.from("assets").update({ is_default: true }).eq("id", id);
            if (setErr) throw new Error(setErr.message);
          }
        );
      }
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
      const total_due = sbRound(body.total_due);
      const roi = sbRound(body.roi);
      const hasMonths = body.remaining_months !== "" && body.remaining_months !== null && body.remaining_months !== undefined;
      const hasEmi = body.emi_amount !== "" && body.emi_amount !== null && body.emi_amount !== undefined && Number(body.emi_amount) > 0;
      let months = hasMonths ? Number(body.remaining_months) : 60;
      let emi = hasEmi ? sbRound(body.emi_amount) : sbComputeEmi(total_due, roi, months);
      if (!hasMonths && hasEmi) {
        months = sbComputeMonthsLeft(total_due, roi, emi);
      }
      if (total_due <= 0) {
        months = 0;
        emi = 0;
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
      const total_due = sbRound(body.total_due);
      const roi = sbRound(body.roi);
      const hasMonths = body.remaining_months !== "" && body.remaining_months !== null && body.remaining_months !== undefined;
      const hasEmi = body.emi_amount !== "" && body.emi_amount !== null && body.emi_amount !== undefined && Number(body.emi_amount) > 0;
      let months = hasMonths ? Number(body.remaining_months) : 60;
      let emi = hasEmi ? sbRound(body.emi_amount) : sbComputeEmi(total_due, roi, months);
      if (!hasMonths && hasEmi) {
        months = sbComputeMonthsLeft(total_due, roi, emi);
      }
      if (total_due <= 0) {
        months = 0;
        emi = 0;
      }
      const { data: debt, error } = await sb
        .from("debts")
        .update({
          name: body.name,
          lender: body.lender || "",
          total_due,
          roi,
          remaining_months: months,
          emi_amount: emi,
          notes: body.notes !== undefined ? String(body.notes || "") : "",
        })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { debt, ...(await getDebtsSummary()) };
    }
    if (path.startsWith("/api/debts/payments/") && method === "DELETE") {
      const paymentId = decodeURIComponent(path.replace("/api/debts/payments/", ""));
      await callRpcOrFallback(
        "delete_debt_payment",
        { p_payment_id: paymentId },
        async () => {
          const { data: pay, error: pErr } = await sb.from("debt_payments").select("*").eq("id", paymentId).single();
          if (pErr) throw new Error(pErr.message);
          const { data: debt, error: dErr } = await sb.from("debts").select("*").eq("id", pay.debt_id).maybeSingle();
          if (dErr) throw new Error(dErr.message);
          if (debt) {
            const restoredDue = sbRound(Number(debt.total_due) + Number(pay.amount));
            const nextMonths = Number(debt.remaining_months) === 0 ? 60 : Number(debt.remaining_months);
            const nextEmi = Number(debt.emi_amount) === 0 ? sbComputeEmi(restoredDue, Number(debt.roi), nextMonths) : Number(debt.emi_amount);
            const { error: uErr } = await sb
              .from("debts")
              .update({ total_due: restoredDue, remaining_months: nextMonths, emi_amount: nextEmi })
              .eq("id", debt.id);
            if (uErr) throw new Error(uErr.message);
          }
          const { error: delPayErr } = await sb.from("debt_payments").delete().eq("id", paymentId);
          if (delPayErr) throw new Error(delPayErr.message);
          if (pay.expense_tx_id) {
            const { data: tx } = await sb.from("transactions").select("*").eq("id", pay.expense_tx_id).maybeSingle();
            if (tx) {
              if (!tx.deleted_at) await adjustBankBalance(tx.account_id, tx.type, tx.amount, -1);
              const { error: delTxErr } = await sb.from("transactions").delete().eq("id", tx.id);
              if (delTxErr) throw new Error(delTxErr.message);
            }
          }
        }
      );
      return getDebtsSummary();
    }
    if (path.startsWith("/api/debts/payments/") && method === "POST") {
      const debtId = decodeURIComponent(path.replace("/api/debts/payments/", ""));
      const amount = sbRound(body.amount);
      const accountId = String(body.account_id || "").trim();
      const includeInBudget = body.include_in_budget !== false;
      await callRpcOrFallback(
        "record_debt_payment",
        {
          p_debt_id: debtId,
          p_amount: amount,
          p_date: body.date,
          p_account_id: accountId,
          p_include_in_budget: includeInBudget,
        },
        async () => {
          const uid = await getCurrentUserId();
          const { data: debt, error: dErr } = await sb.from("debts").select("*").eq("id", debtId).single();
          if (dErr) throw new Error(dErr.message);
          const currentDue = Number(debt.total_due);
          if (currentDue <= 0) throw new Error("This loan is already paid off.");
          if (amount > currentDue) {
            throw new Error(`Payment cannot exceed remaining principal due (${formatCurrency(currentDue)}).`);
          }
          const txRes = await this.request("/api/transactions", {
            method: "POST",
            body: JSON.stringify({
              type: "expense",
              date: body.date,
              category: "Loan Payment",
              description: `${debt.name} Payment`,
              amount,
              account_id: accountId,
              include_in_budget: includeInBudget,
            }),
          });
          const { error: pErr } = await sb.from("debt_payments").insert({
            user_id: uid,
            debt_id: debtId,
            amount,
            date: body.date,
            expense_tx_id: txRes.transaction.id,
          });
          if (pErr) throw new Error(pErr.message);
          const nextDue = Math.max(0, sbRound(currentDue - amount));
          const { error: updErr } = await sb
            .from("debts")
            .update({
              total_due: nextDue,
              emi_amount: nextDue === 0 ? 0 : debt.emi_amount,
              remaining_months: nextDue === 0 ? 0 : debt.remaining_months,
            })
            .eq("id", debtId);
          if (updErr) throw new Error(updErr.message);
        }
      );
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
        amount: sbRound(body.amount),
        due_day: Math.max(1, Math.min(31, Number(body.due_day || 1))),
        account_id: body.account_id || "",
        notes: body.notes || "",
        include_in_budget: body.include_in_budget !== false,
      });
      if (error) throw new Error(error.message);
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/update/") && method === "POST") {
      const fixedId = decodeURIComponent(path.replace("/api/fixed/update/", ""));
      const { error } = await sb
        .from("fixed_expenses")
        .update({
          name: body.name,
          category: body.category || "Bills",
          amount: sbRound(body.amount),
          due_day: Math.max(1, Math.min(31, Number(body.due_day || 1))),
          account_id: body.account_id || "",
          notes: body.notes || "",
          include_in_budget: body.include_in_budget !== false,
        })
        .eq("id", fixedId);
      if (error) throw new Error(error.message);
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/complete/") && method === "POST") {
      const fixedId = decodeURIComponent(path.replace("/api/fixed/complete/", ""));
      await callRpcOrFallback(
        "complete_fixed_expense",
        { p_fixed_id: fixedId, p_month: body.month, p_date: body.date },
        async () => {
          const uid = await getCurrentUserId();
          const { data: item, error: fErr } = await sb.from("fixed_expenses").select("*").eq("id", fixedId).single();
          if (fErr) throw new Error(fErr.message);

          // Insert completion first so duplicate clicks fail fast on unique constraint
          const { data: comp, error: cErr } = await sb
            .from("fixed_completions")
            .insert({ user_id: uid, fixed_id: fixedId, month: body.month })
            .select()
            .single();
          if (cErr) throw new Error(cErr.message);

          try {
            const txRes = await this.request("/api/transactions", {
              method: "POST",
              body: JSON.stringify({
                type: "expense",
                date: body.date,
                category: item.category || "Bills",
                description: item.name,
                amount: Number(item.amount),
                account_id: item.account_id || "",
                include_in_budget: item.include_in_budget !== false,
              }),
            });
            const { error: linkErr } = await sb
              .from("fixed_completions")
              .update({ expense_tx_id: txRes.transaction.id })
              .eq("id", comp.id);
            if (linkErr) throw new Error(linkErr.message);
          } catch (err) {
            await sb.from("fixed_completions").delete().eq("id", comp.id);
            throw err;
          }
        }
      );
      return getFixedSummary(body.month);
    }
    if (path.startsWith("/api/fixed/uncomplete/") && method === "POST") {
      const fixedId = decodeURIComponent(path.replace("/api/fixed/uncomplete/", ""));
      await callRpcOrFallback(
        "uncomplete_fixed_expense",
        { p_fixed_id: fixedId, p_month: body.month },
        async () => {
          const { data: comp, error: fErr } = await sb
            .from("fixed_completions")
            .select("*")
            .eq("fixed_id", fixedId)
            .eq("month", body.month)
            .maybeSingle();
          if (fErr) throw new Error(fErr.message);
          if (comp) {
            const { error: delCompErr } = await sb.from("fixed_completions").delete().eq("id", comp.id);
            if (delCompErr) throw new Error(delCompErr.message);
            if (comp.expense_tx_id) {
              const { data: tx } = await sb.from("transactions").select("*").eq("id", comp.expense_tx_id).maybeSingle();
              if (tx) {
                if (!tx.deleted_at) await adjustBankBalance(tx.account_id, tx.type, tx.amount, -1);
                const { error: delTxErr } = await sb.from("transactions").delete().eq("id", tx.id);
                if (delTxErr) throw new Error(delTxErr.message);
              }
            }
          }
        }
      );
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
        estimated_amount: sbRound(body.estimated_amount),
        notes: body.notes || "",
        include_in_budget: body.include_in_budget !== false,
      });
      if (error) throw new Error(error.message);
      return getWishlistSummary();
    }
    if (path.startsWith("/api/wishlist/purchase/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/wishlist/purchase/", ""));
      await callRpcOrFallback(
        "purchase_wishlist_item",
        { p_item_id: id, p_date: body.date },
        async () => {
          const { data: item, error } = await sb.from("wishlist_items").select("*").eq("id", id).single();
          if (error) throw new Error(error.message);
          if (item.purchased) throw new Error("This item is already marked as purchased.");
          const txRes = await this.request("/api/transactions", {
            method: "POST",
            body: JSON.stringify({
              type: "expense",
              date: body.date,
              category: item.category || "Shopping",
              description: item.name,
              amount: Number(item.estimated_amount),
              account_id: "",
              include_in_budget: item.include_in_budget !== false,
            }),
          });
          const { error: uErr } = await sb
            .from("wishlist_items")
            .update({ purchased: true, purchased_at: body.date, expense_tx_id: txRes.transaction.id })
            .eq("id", id);
          if (uErr) throw new Error(uErr.message);
        }
      );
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

      const inserted = await callRpcOrFallback(
        "create_joint_transaction",
        {
          p_household_id: membership.household.id,
          p_date: body.date,
          p_type: txType,
          p_category: String(body.category || "Other").trim() || "Other",
          p_description: description,
          p_amount: sbRound(amount),
          p_added_by_name: addedBy,
          p_account_id: String(body.account_id || "").trim(),
        },
        async () => {
          const { data, error } = await sb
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
          return data;
        }
      );
      return { transaction: inserted, ...(await getJointSummary(body.month || String(body.date || "").slice(0, 7))) };
    }
    if (path.startsWith("/api/joint/update/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/joint/update/", ""));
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

      const updated = await callRpcOrFallback(
        "update_joint_transaction",
        {
          p_id: id,
          p_date: body.date,
          p_type: txType,
          p_category: String(body.category || "Other").trim() || "Other",
          p_description: description,
          p_amount: sbRound(amount),
          p_account_id: body.account_id !== undefined ? String(body.account_id || "").trim() : null,
        },
        async () => {
          const { data, error } = await sb
            .from("joint_transactions")
            .update({
              date: body.date,
              type: txType,
              category: String(body.category || "Other").trim() || "Other",
              description,
              amount: sbRound(amount),
            })
            .eq("id", id)
            .is("deleted_at", null)
            .select()
            .single();
          if (error) throw new Error(error.message);
          return data;
        }
      );
      return { transaction: updated, ...(await getJointSummary(body.month || String(body.date || "").slice(0, 7))) };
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
      if (Object.keys(updates).length) {
        const { error } = await sb
          .from("households")
          .update(updates)
          .eq("id", membership.household.id);
        if (error) throw new Error(error.message);
        if (cachedJointMembership && cachedJointMembership.household.id === membership.household.id) {
          cachedJointMembership = {
            ...cachedJointMembership,
            household: { ...cachedJointMembership.household, ...updates },
          };
        }
      }
      if (body.linked_account_id !== undefined && body.linked_account_id !== "__keep__") {
        const { data: updatedHh, error: linkErr } = await sb.rpc("set_joint_linked_account", {
          p_household_id: membership.household.id,
          p_account_id: String(body.linked_account_id || "").trim(),
        });
        if (linkErr) throw new Error(linkErr.message);
        if (updatedHh && cachedJointMembership && cachedJointMembership.household.id === membership.household.id) {
          cachedJointMembership = {
            ...cachedJointMembership,
            household: updatedHh,
          };
        }
      }
      if (body.display_name !== undefined) {
        const nextName = String(body.display_name || "").trim();
        const { error: mErr } = await sb
          .from("household_members")
          .update({ display_name: nextName })
          .eq("household_id", membership.household.id)
          .eq("user_id", membership.user_id);
        if (mErr) throw new Error(mErr.message);
        if (cachedJointMembership && cachedJointMembership.user_id === membership.user_id) {
          cachedJointMembership = {
            ...cachedJointMembership,
            display_name: nextName,
            members: (cachedJointMembership.members || []).map((m) =>
              m.user_id === membership.user_id ? { ...m, display_name: nextName } : m
            ),
          };
        }
      }
      return getJointSummary(body.month);
    }
    if (path === "/api/joint/undo" && method === "POST") {
      let targetId = lastDeletedJointTxId;
      if (!targetId) {
        const membership = await getJointMembership();
        if (membership) {
          const { data: latest, error } = await sb
            .from("joint_transactions")
            .select("id")
            .eq("household_id", membership.household.id)
            .not("deleted_at", "is", null)
            .order("deleted_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (error) throw new Error(error.message);
          targetId = latest ? latest.id : null;
        }
      }
      if (!targetId) throw new Error("No deleted joint entries to undo.");
      return this.request(`/api/joint/restore/${encodeURIComponent(targetId)}`, {
        method: "POST",
        body: JSON.stringify({ month: body.month }),
      });
    }
    if (path.startsWith("/api/joint/restore/") && method === "POST") {
      const id = decodeURIComponent(path.replace("/api/joint/restore/", ""));
      const tx = await callRpcOrFallback(
        "restore_joint_transaction",
        { p_id: id },
        async () => {
          const { data, error } = await sb
            .from("joint_transactions")
            .update({ deleted_at: null })
            .eq("id", id)
            .select()
            .single();
          if (error) throw new Error(error.message);
          return data;
        }
      );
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
      const tx = await callRpcOrFallback(
        "soft_delete_joint_transaction",
        { p_id: id },
        async () => {
          const { data, error } = await sb
            .from("joint_transactions")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", id)
            .select()
            .single();
          if (error) throw new Error(error.message);
          return data;
        }
      );
      lastDeletedJointTxId = id;
      return { deleted_entry: tx, ...(await getJointSummary(parsed.searchParams.get("month"))) };
    }

    throw new Error(`Unsupported route: ${method} ${path}`);
  },
};

function sbEscapeCsv(v) {
  if (typeof sanitizeCsvCell === "function") return sanitizeCsvCell(v);
  let str = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

function triggerCsvDownload(csvContent, filename) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJointCsv(transactions) {
  const list = transactions || [];
  if (!list.length) {
    if (typeof showToast === "function") showToast("No joint entries to export", true);
    return false;
  }
  const headers = ["id", "date", "type", "category", "description", "amount", "added_by_name"];
  const rows = [
    headers.join(","),
    ...list.map((t) => headers.map((h) => sbEscapeCsv(t[h])).join(",")),
  ];
  triggerCsvDownload(rows.join("\n"), `joint_account_${sbLocalTodayIso()}.csv`);
  return true;
}

function exportTransactionsCsv(transactions, bankAccounts = null) {
  const list = transactions || [];
  if (!list.length) {
    if (typeof showToast === "function") showToast("No transactions to export", true);
    return false;
  }
  const acctMap = new Map(
    (bankAccounts || (window.AppStore && window.AppStore.txData && window.AppStore.txData.bank_accounts) || []).map(
      (b) => [String(b.id), b.name]
    )
  );
  const headers = ["id", "date", "cycle_month", "type", "category", "description", "amount", "account"];
  const rows = [
    headers.join(","),
    ...list.map((t) => {
      const acctName =
        t.type === "transfer"
          ? `${acctMap.get(String(t.account_id)) || t.account_id} → ${acctMap.get(String(t.to_account_id)) || t.to_account_id}`
          : !t.account_id
          ? ""
          : t.account_id === "cash"
          ? "Cash"
          : acctMap.get(String(t.account_id)) || t.account_id;
      const values = [
        t.id,
        t.date,
        t.cycle_month || String(t.date || "").slice(0, 7),
        t.type,
        t.category,
        t.description,
        t.amount,
        acctName,
      ];
      return values.map(sbEscapeCsv).join(",");
    }),
  ];
  triggerCsvDownload(rows.join("\n"), `transactions_${sbLocalTodayIso()}.csv`);
  return true;
}
