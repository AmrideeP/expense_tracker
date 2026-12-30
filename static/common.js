/* Shared utilities, state store, and UI helpers for Mobile Expense Tracker */

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const EXPENSE_CATEGORIES = [
  { name: "Food", emoji: "🍔", color: "#f97316", bg: "rgba(249, 115, 22, 0.14)" },
  { name: "Groceries", emoji: "🛒", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
  { name: "Transport", emoji: "🚕", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)" },
  { name: "Shopping", emoji: "🛍️", color: "#a855f7", bg: "rgba(168, 85, 247, 0.14)" },
  { name: "Bills", emoji: "⚡", color: "#eab308", bg: "rgba(234, 179, 8, 0.16)" },
  { name: "Entertainment", emoji: "🎬", color: "#ec4899", bg: "rgba(236, 72, 153, 0.14)" },
  { name: "Health", emoji: "💊", color: "#ef4444", bg: "rgba(239, 68, 68, 0.14)" },
  { name: "Home", emoji: "🏠", color: "#06b6d4", bg: "rgba(6, 182, 212, 0.14)" },
];

const INCOME_CATEGORIES = [
  { name: "Salary", emoji: "💼", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
  { name: "Freelance", emoji: "💻", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)" },
  { name: "Business", emoji: "📈", color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)" },
  { name: "Investment", emoji: "🪙", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" },
  { name: "Gift", emoji: "🎁", color: "#ec4899", bg: "rgba(236, 72, 153, 0.14)" },
  { name: "Refund", emoji: "↩️", color: "#06b6d4", bg: "rgba(6, 182, 212, 0.14)" },
  { name: "Other", emoji: "✨", color: "#64748b", bg: "rgba(100, 116, 139, 0.14)" },
];

const CHART_PALETTE = [
  "#4f46e5",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#3b82f6",
  "#8b5cf6",
  "#ef4444",
  "#06b6d4",
  "#84cc16",
  "#f97316",
];

function getCategoryMeta(category, type = "expense") {
  const lower = String(category || "Other").trim().toLowerCase();
  const all = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
  const exact = all.find((c) => c.name.toLowerCase() === lower);
  if (exact) return exact;

  if (lower.includes("food") || lower.includes("dining") || lower.includes("coffee") || lower.includes("restaurant")) {
    return EXPENSE_CATEGORIES[0];
  }
  if (lower.includes("grocer")) return EXPENSE_CATEGORIES[1];
  if (lower.includes("transport") || lower.includes("uber") || lower.includes("fuel") || lower.includes("travel")) {
    return EXPENSE_CATEGORIES[2];
  }
  if (lower.includes("shop") || lower.includes("cloth")) return EXPENSE_CATEGORIES[3];
  if (lower.includes("bill") || lower.includes("util") || lower.includes("electric") || lower.includes("internet") || lower.includes("phone") || lower.includes("recharge")) {
    return EXPENSE_CATEGORIES[4];
  }
  if (lower.includes("entertain") || lower.includes("movie") || lower.includes("music") || lower.includes("game")) {
    return EXPENSE_CATEGORIES[5];
  }
  if (lower.includes("health") || lower.includes("med") || lower.includes("doctor")) {
    return EXPENSE_CATEGORIES[6];
  }
  if (lower.includes("home") || lower.includes("rent") || lower.includes("maint")) {
    return EXPENSE_CATEGORIES[7];
  }
  if (lower.includes("loan") || lower.includes("emi") || lower.includes("debt")) {
    return { name: category, emoji: "💳", color: "#ef4444", bg: "rgba(239, 68, 68, 0.14)" };
  }
  if (type === "transfer") {
    return { name: category || "Transfer", emoji: "⇄", color: "#6366f1", bg: "rgba(99, 102, 241, 0.14)" };
  }
  if (type === "withdrawal" || lower.includes("cash")) {
    return { name: category || "Cash", emoji: "💵", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" };
  }
  if (type === "income") {
    return { name: category || "Income", emoji: "💰", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" };
  }
  return { name: category || "Other", emoji: "🧾", color: "#64748b", bg: "rgba(100, 116, 139, 0.14)" };
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getYesterdayIso() {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getCurrentMonthKey() {
  return getLocalTodayIso().slice(0, 7);
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function isValidMonthKey(value) {
  return MONTH_KEY_RE.test(String(value || "").trim());
}

function getTxCycleMonth(tx) {
  if (tx && isValidMonthKey(tx.cycle_month)) {
    return String(tx.cycle_month).trim();
  }
  return String((tx && tx.date) || "").slice(0, 7);
}

function normalizeCycleMonthOverride(dateIso, cycleMonth) {
  const cm = String(cycleMonth || "").trim();
  if (!isValidMonthKey(cm)) return null;
  const dateMonth = String(dateIso || "").slice(0, 7);
  return cm === dateMonth ? null : cm;
}

function defaultCycleMonthForDate(dateIso, activeCycleMonth) {
  const dateMonth = String(dateIso || "").slice(0, 7);
  if (!isValidMonthKey(activeCycleMonth) || !isValidMonthKey(dateMonth)) {
    return dateMonth;
  }
  const active = String(activeCycleMonth).trim();
  // Auto-assign dates from the immediately preceding month (e.g. Dec 30-31 -> Jan 2027)
  // without dragging older backfilled receipts into the active cycle.
  if (dateMonth === active || dateMonth === shiftMonthKey(active, -1)) {
    return active;
  }
  return dateMonth;
}

function isSalaryCategory(type, category) {
  return type === "income" && String(category || "").trim().toLowerCase() === "salary";
}

function sortBankAccounts(accounts) {
  const list = Array.isArray(accounts) ? accounts : [];
  return [...list].sort(
    (a, b) => Number(Boolean(b && b.is_default)) - Number(Boolean(a && a.is_default))
  );
}

function sortFixedExpenses(items) {
  const list = Array.isArray(items) ? items : [];
  return [...list].sort((a, b) => {
    const paidDiff = Number(Boolean(a && a.completed)) - Number(Boolean(b && b.completed));
    if (paidDiff !== 0) return paidDiff;
    const dueDiff = Number((a && a.due_day) || 0) - Number((b && b.due_day) || 0);
    if (dueDiff !== 0) return dueDiff;
    return String((a && a.name) || "").localeCompare(String((b && b.name) || ""));
  });
}

function getFabAction(activeSpace, route, walletTab) {
  if (activeSpace === "joint") {
    return { action: "joint-tx", label: "Add joint entry" };
  }
  if (route === "wallet") {
    if (walletTab === "assets") return { action: "asset", label: "Add asset" };
    if (walletTab === "debt") return { action: "debt", label: "Add loan" };
    if (walletTab === "fixed") return { action: "fixed", label: "Add recurring bill" };
    if (walletTab === "wishlist") return { action: "wishlist", label: "Add wishlist item" };
  }
  return { action: "transaction", label: "Add transaction" };
}

function computeMonthRolloverSummary(transactions, monthKey) {
  const allTx = Array.isArray(transactions) ? transactions : [];
  const isAll = !monthKey || monthKey === "all" || !isValidMonthKey(monthKey);

  let opening = 0;
  let income = 0;
  let expenses = 0;
  let budgetExpenses = 0;
  const periodTx = [];

  for (const tx of allTx) {
    if (!tx) continue;
    const amt = Number(tx.amount) || 0;
    const countsInBudget = tx.include_in_budget !== false;
    if (isAll) {
      periodTx.push(tx);
      if (tx.type === "income") income += amt;
      else if (tx.type === "expense") {
        expenses += amt;
        if (countsInBudget) budgetExpenses += amt;
      }
      continue;
    }

    const cm = getTxCycleMonth(tx);
    if (!isValidMonthKey(cm)) continue;

    if (cm < monthKey) {
      if (tx.type === "income") opening += amt;
      else if (tx.type === "expense") opening -= amt;
    } else if (cm === monthKey) {
      periodTx.push(tx);
      if (tx.type === "income") income += amt;
      else if (tx.type === "expense") {
        expenses += amt;
        if (countsInBudget) budgetExpenses += amt;
      }
    }
  }

  const opening_rollover = isAll ? 0 : roundMoney(opening);
  const monthIncome = roundMoney(income);
  const monthExpenses = roundMoney(expenses);
  const monthBudgetExpenses = roundMoney(budgetExpenses);
  const net = roundMoney(monthIncome - monthExpenses);
  const closing_balance = roundMoney(opening_rollover + monthIncome - monthExpenses);

  return {
    periodTx,
    opening_rollover,
    income: monthIncome,
    expenses: monthExpenses,
    budget_expenses: monthBudgetExpenses,
    net,
    closing_balance,
  };
}

function shiftMonthKey(monthKey, delta) {
  const [yStr, mStr] = String(monthKey || getCurrentMonthKey()).split("-");
  const date = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatMonthLabel(monthKey) {
  if (!monthKey || monthKey === "all") return "All Time";
  const [yStr, mStr] = monthKey.split("-");
  const mIdx = Number(mStr) - 1;
  return `${MONTH_NAMES[mIdx] || mStr} ${yStr}`;
}

function formatShortMonthLabel(monthKey) {
  if (!monthKey || monthKey === "all") return "All Time";
  const [yStr, mStr] = monthKey.split("-");
  const mIdx = Number(mStr) - 1;
  return `${SHORT_MONTH_NAMES[mIdx] || mStr} ${yStr}`;
}

function nextMonthStartIso(monthKey) {
  const [yStr, mStr] = String(monthKey || "").split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || m < 1 || m > 12) return "";
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

function defaultDateForFixedMonth(monthKey, dueDay) {
  const todayIso = getLocalTodayIso();
  if (monthKey === todayIso.slice(0, 7)) return todayIso;
  const [yStr, mStr] = String(monthKey || todayIso.slice(0, 7)).split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(y, m, 0).getDate();
  const clamped = Math.max(1, Math.min(lastDay, Number(dueDay) || 1));
  return `${y}-${String(m).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

function ordinalDay(day) {
  const n = Number(day);
  if (!Number.isFinite(n)) return String(day ?? "");
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function sanitizeCsvCell(value) {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function computeEmi(principal, annualRoi, months) {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return roundMoney(principal / months);
  const factor = Math.pow(1 + r, months);
  return roundMoney((principal * r * factor) / (factor - 1));
}

function computeMonthsLeft(principal, annualRoi, emi) {
  if (principal <= 0 || emi <= 0) return 0;
  const r = annualRoi / 12 / 100;
  if (r === 0) return Math.max(1, Math.ceil(principal / emi - 1e-9));
  if (emi <= principal * r) return 999;
  const months = -Math.log(1 - (principal * r) / emi) / Math.log(1 + r);
  return Math.max(1, Math.ceil(months - 1e-9));
}

function getDebtPaymentPreset(debt, mode) {
  const totalDue = roundMoney(Math.max(0, Number((debt && debt.total_due) || 0)));
  const emi = roundMoney(Math.max(0, Number((debt && debt.emi_amount) || 0)));
  const interest =
    debt && debt.monthly_interest !== undefined && debt.monthly_interest !== null
      ? roundMoney(Math.max(0, Number(debt.monthly_interest)))
      : roundMoney(Math.max(0, totalDue * (Number((debt && debt.roi) || 0) / 12 / 100)));

  if (mode === "emi") return emi > 0 ? emi : null;
  if (mode === "custom") return interest > 0 ? interest : null;
  if (mode === "full") return totalDue > 0 ? totalDue : null;
  return null;
}

function computeBudgetGaugeState(expenses, budget) {
  const b = Number(budget || 0);
  if (!Number.isFinite(b) || b <= 0) {
    return { hasBudget: false, remainingPct: 0, tone: "none" };
  }
  const spent = Math.max(0, Number(expenses || 0));
  const remaining = b - spent;
  const remainingPct = Math.max(0, Math.min(100, Math.round((remaining / b) * 100)));
  let tone = "healthy";
  if (remaining <= 0 || remainingPct === 0) tone = "empty";
  else if (remainingPct <= 20) tone = "low";
  else if (remainingPct <= 50) tone = "mid";
  return { hasBudget: true, remainingPct, tone };
}

function formatFriendlyDate(dateStr) {
  if (!dateStr) return "";
  const today = getLocalTodayIso();
  const yesterday = getYesterdayIso();
  if (dateStr === today) return "Today";
  if (dateStr === yesterday) return "Yesterday";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return `${SHORT_MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

const CURRENCY_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const INTEGER_FORMATTER = new Intl.NumberFormat("en-IN");

function formatCurrency(value) {
  return CURRENCY_FORMATTER.format(Number(value || 0));
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseIndianNumber(value) {
  const cleaned = String(value ?? "").replace(/[,₹\s]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "." || cleaned === "-.") {
    return NaN;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function formatIndianInput(rawValue) {
  const raw = String(rawValue ?? "");
  const isNegative = raw.trimStart().startsWith("-");
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return isNegative ? "-" : "";

  const dotIdx = cleaned.indexOf(".");
  let intPart = dotIdx >= 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const decPart =
    dotIdx >= 0 ? cleaned.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2) : null;

  intPart = intPart.replace(/^0+(?=\d)/, "");
  const formattedInt = intPart
    ? INTEGER_FORMATTER.format(BigInt(intPart))
    : dotIdx >= 0
    ? "0"
    : "";

  const body = decPart !== null ? `${formattedInt}.${decPart}` : formattedInt;
  return isNegative ? `-${body}` : body;
}

function attachIndianCommaFormatter(inputEl) {
  if (!inputEl) return;
  inputEl.addEventListener("input", () => {
    const original = inputEl.value;
    const caret = inputEl.selectionStart ?? original.length;
    const rawBeforeCaret = original.slice(0, caret).replace(/[^0-9.\-]/g, "").length;
    const formatted = formatIndianInput(original);
    if (formatted === original) return;

    inputEl.value = formatted;
    let nextCaret = 0;
    let seen = 0;
    while (nextCaret < formatted.length && seen < rawBeforeCaret) {
      if (/[0-9.\-]/.test(formatted[nextCaret])) {
        seen += 1;
      }
      nextCaret += 1;
    }
    inputEl.setSelectionRange(nextCaret, nextCaret);
  });
}

async function apiFetch(url, options = {}) {
  if (window.SupabaseApi) {
    return window.SupabaseApi.request(url, options);
  }
  const resp = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let data = null;
  const text = await resp.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!resp.ok) {
    throw new Error((data && data.error) || `Request failed (${resp.status})`);
  }
  return data;
}

/* Toast Notification */
let toastTimer = null;

function hideToast() {
  const toastEl = document.getElementById("toast");
  if (!toastEl) return;
  toastEl.hidden = true;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
}

function showToast(message, isError = false, action = null) {
  const toastEl = document.getElementById("toast");
  if (!toastEl) return;

  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  toastEl.className = `toast${isError ? " error" : ""}`;
  toastEl.innerHTML = "";

  const msgSpan = document.createElement("span");
  msgSpan.textContent = message;
  toastEl.appendChild(msgSpan);

  if (action && action.label && typeof action.onClick === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = action.label;
    btn.addEventListener("click", async () => {
      hideToast();
      await action.onClick();
    });
    toastEl.appendChild(btn);
  }

  toastEl.hidden = false;
  toastTimer = setTimeout(hideToast, action ? 6000 : 3200);
}

/* Bottom Sheet Controller */
let lastSheetTriggerEl = null;

function openSheet(title, renderFn) {
  hideToast();
  const backdrop = document.getElementById("sheet-backdrop");
  const titleEl = document.getElementById("sheet-title");
  const bodyEl = document.getElementById("sheet-body");
  if (!backdrop || !titleEl || !bodyEl) return;

  if (backdrop.hidden) {
    lastSheetTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  titleEl.textContent = title;
  bodyEl.innerHTML = "";
  backdrop.hidden = false;
  document.body.style.overflow = "hidden";

  if (typeof renderFn === "function") {
    renderFn(bodyEl);
  } else if (typeof renderFn === "string") {
    bodyEl.innerHTML = renderFn;
  }
}

function closeSheet() {
  const backdrop = document.getElementById("sheet-backdrop");
  const bodyEl = document.getElementById("sheet-body");
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  if (bodyEl) bodyEl.innerHTML = "";
  document.body.style.overflow = "";
  if (lastSheetTriggerEl && document.body.contains(lastSheetTriggerEl)) {
    lastSheetTriggerEl.focus();
  }
  lastSheetTriggerEl = null;
}

/* Central App Store */
const AppStore = {
  activeSpace: localStorage.getItem("active_space") === "joint" ? "joint" : "personal",
  route: "home",
  selectedMonth: getCurrentMonthKey(),
  walletTab: "assets",
  txData: null,
  jointData: null,
  assetsData: null,
  debtsData: null,
  fixedData: null,
  wishlistData: null,
  profile: { name: "", monthly_budget: 0, active_cycle_month: "", updated_at: "" },
  get activeCycleMonth() {
    const val = String((this.profile && this.profile.active_cycle_month) || "").trim();
    return isValidMonthKey(val) ? val : "";
  },
  get monthlyBudget() {
    return Number((this.profile && this.profile.monthly_budget) || 0);
  },
  set monthlyBudget(val) {
    if (!this.profile) this.profile = { name: "", monthly_budget: 0, active_cycle_month: "", updated_at: "" };
    this.profile.monthly_budget = Number(val || 0);
  },

  async loadProfile() {
    const profile = await apiFetch("/api/profile").catch(() => ({
      name: "",
      monthly_budget: 0,
      active_cycle_month: "",
    }));
    this.profile = profile || { name: "", monthly_budget: 0, active_cycle_month: "" };
    return this.profile;
  },

  async loadCore() {
    const [txData, profile] = await Promise.all([
      apiFetch("/api/transactions"),
      this.loadProfile(),
    ]);
    this.txData = txData;
    return txData;
  },

  async ensurePersonalLoaded() {
    if (this.txData) return this.txData;
    this.txData = await apiFetch("/api/transactions");
    return this.txData;
  },

  async loadJoint(monthKey = this.selectedMonth) {
    const mk = monthKey || getCurrentMonthKey();
    this.jointData = await apiFetch(`/api/joint?month=${encodeURIComponent(mk)}`);
    return this.jointData;
  },

  async refreshTransactions() {
    this.txData = await apiFetch("/api/transactions");
    return this.txData;
  },

  async loadAssets() {
    this.assetsData = await apiFetch("/api/assets");
    return this.assetsData;
  },

  async loadDebts() {
    this.debtsData = await apiFetch("/api/debts");
    return this.debtsData;
  },

  async loadFixed(monthKey = this.selectedMonth) {
    const mk = monthKey === "all" ? getCurrentMonthKey() : monthKey;
    this.fixedData = await apiFetch(`/api/fixed?month=${encodeURIComponent(mk)}`);
    return this.fixedData;
  },

  async loadWishlist() {
    this.wishlistData = await apiFetch("/api/wishlist");
    return this.wishlistData;
  },

  getAccountName(accountId) {
    if (!accountId) return "";
    if (accountId === "cash") return "Cash";
    const banks = (this.txData && this.txData.bank_accounts) || [];
    const found = banks.find((b) => String(b.id) === String(accountId));
    return found ? found.name : "Bank";
  },
};
window.AppStore = AppStore;
