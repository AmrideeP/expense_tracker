/* Shared utilities, state store, and UI helpers for Mobile Expense Tracker */
/* Verified with Vercel CI */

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

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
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
    ? new Intl.NumberFormat("en-IN").format(BigInt(intPart))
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
function openSheet(title, renderFn) {
  hideToast();
  const backdrop = document.getElementById("sheet-backdrop");
  const titleEl = document.getElementById("sheet-title");
  const bodyEl = document.getElementById("sheet-body");
  if (!backdrop || !titleEl || !bodyEl) return;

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
  if (!backdrop) return;
  backdrop.hidden = true;
  if (bodyEl) bodyEl.innerHTML = "";
  document.body.style.overflow = "";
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
  profile: { name: "", updated_at: "" },
  monthlyBudget: 0,

  async loadCore() {
    const [txData, profile] = await Promise.all([
      apiFetch("/api/transactions"),
      apiFetch("/api/profile").catch(() => ({ name: "", monthly_budget: 0 })),
    ]);
    this.txData = txData;
    this.profile = profile || { name: "", monthly_budget: 0 };
    return txData;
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
