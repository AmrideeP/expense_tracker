/* Shared utilities for Expense Tracker pages */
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

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

let sharedToastTimer = null;

function hideToast(toastEl) {
  if (!toastEl) return;
  if (typeof toastEl.hidePopover === "function" && toastEl.hasAttribute("popover")) {
    try {
      toastEl.hidePopover();
    } catch (_err) {
      // Ignore if not currently open as a popover.
    }
  }
  toastEl.hidden = true;
}

function showToast(message, isError = false, action = null) {
  const toastEl = document.getElementById("toast");
  if (!toastEl) return;

  if (!toastEl.hasAttribute("popover") && typeof toastEl.showPopover === "function") {
    toastEl.setAttribute("popover", "manual");
  }

  toastEl.innerHTML = "";
  const textSpan = document.createElement("span");
  textSpan.textContent = message;
  toastEl.appendChild(textSpan);

  if (action && action.label) {
    if (typeof action.onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-undo-btn";
      btn.textContent = action.label;
      btn.addEventListener("click", () => {
        hideToast(toastEl);
        action.onClick();
      });
      toastEl.appendChild(btn);
    } else if (action.href) {
      const link = document.createElement("a");
      link.href = action.href;
      link.className = "toast-undo-btn";
      link.style.textDecoration = "none";
      link.textContent = action.label;
      toastEl.appendChild(link);
    }
  }

  toastEl.classList.toggle("error", isError);
  toastEl.hidden = false;

  if (typeof toastEl.showPopover === "function" && toastEl.hasAttribute("popover")) {
    try {
      toastEl.hidePopover();
    } catch (_err) {
      // Not open yet.
    }
    try {
      toastEl.showPopover();
    } catch (_err) {
      // Fallback to fixed CSS positioning.
    }
  }

  clearTimeout(sharedToastTimer);
  sharedToastTimer = setTimeout(() => {
    hideToast(toastEl);
  }, action ? 6000 : 3500);
}

async function withBusy(control, fn) {
  if (control && control.disabled) return;
  if (control) control.disabled = true;
  try {
    return await fn();
  } finally {
    if (control) control.disabled = false;
  }
}

function getMonthKey(dateStr) {
  const match = /^(\d{4})-(\d{2})/.exec(String(dateStr || ""));
  return match ? `${match[1]}-${match[2]}` : "unknown";
}

function formatMonthYearLabel(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey === "unknown" ? "Invalid / Unknown Date" : monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_NAMES[monthIdx] || match[2]} ${year}`;
}

function getAdjacentMonthKey(monthKey, delta) {
  const [yearStr, monthStr] = monthKey.split("-");
  const date = new Date(Number(yearStr), Number(monthStr) - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
