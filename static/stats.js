const TYPE_META = {
  income: { label: "Income", color: "#059669" },
  expense: { label: "Expense", color: "#dc2626" },
  withdrawal: { label: "Cash Withdrawal", color: "#d97706" },
};

const EXPENSE_PALETTE = [
  "#dc2626",
  "#ea580c",
  "#f59e0b",
  "#e11d48",
  "#8b5cf6",
  "#6366f1",
  "#0284c7",
  "#0d9488",
  "#64748b",
];

const INCOME_PALETTE = [
  "#059669",
  "#10b981",
  "#0d9488",
  "#0284c7",
  "#2563eb",
  "#6366f1",
  "#84cc16",
  "#14b8a6",
  "#64748b",
];

const state = {
  transactions: [],
  selectedYear: "",
  selectedMonth: "",
  metric: "amount",
  initializedPeriod: false,
};

const el = {
  toast: document.getElementById("toast"),
  prevMonthBtn: document.getElementById("prev-month-btn"),
  nextMonthBtn: document.getElementById("next-month-btn"),
  monthSelect: document.getElementById("month-select"),
  yearSelect: document.getElementById("year-select"),
  periodLabel: document.getElementById("period-label"),
  statIncome: document.getElementById("stat-income"),
  statExpenses: document.getElementById("stat-expenses"),
  statBalance: document.getElementById("stat-balance"),
  statWithdrawals: document.getElementById("stat-withdrawals"),
  statIncomeCount: document.getElementById("stat-income-count"),
  statExpenseCount: document.getElementById("stat-expense-count"),
  statBalanceMeta: document.getElementById("stat-balance-meta"),
  statWithdrawalCount: document.getElementById("stat-withdrawal-count"),
  typeChartContainer: document.getElementById("type-chart-container"),
  expenseCatChart: document.getElementById("expense-cat-chart"),
  incomeCatChart: document.getElementById("income-cat-chart"),
  tooltip: document.getElementById("chart-tooltip"),
};

function populatePeriodSelectors() {
  const monthKeys = [
    ...new Set(
      state.transactions
        .map((t) => getMonthKey(t.date))
        .filter((k) => /^\d{4}-\d{2}$/.test(k))
    ),
  ].sort();

  const yearSet = new Set(monthKeys.map((k) => k.slice(0, 4)));
  yearSet.add(String(new Date().getFullYear()));
  if (/^\d{4}$/.test(state.selectedYear)) {
    yearSet.add(state.selectedYear);
  }
  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  if (!state.initializedPeriod) {
    const now = new Date();
    const curYear = String(now.getFullYear());
    const curMonth = String(now.getMonth() + 1).padStart(2, "0");
    const curKey = `${curYear}-${curMonth}`;

    if (monthKeys.includes(curKey)) {
      state.selectedYear = curYear;
      state.selectedMonth = curMonth;
    } else if (monthKeys.length > 0) {
      const latest = monthKeys[monthKeys.length - 1];
      state.selectedYear = latest.slice(0, 4);
      state.selectedMonth = latest.slice(5, 7);
    } else {
      state.selectedYear = "all";
      state.selectedMonth = "all";
    }
    state.initializedPeriod = true;
  }

  el.yearSelect.innerHTML =
    `<option value="all">All Years</option>` +
    years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
  el.yearSelect.value =
    state.selectedYear === "all" || years.includes(state.selectedYear)
      ? state.selectedYear
      : "all";

  el.monthSelect.innerHTML =
    `<option value="all">All Months</option>` +
    MONTH_NAMES.map((name, idx) => {
      const val = String(idx + 1).padStart(2, "0");
      return `<option value="${val}">${name}</option>`;
    }).join("");
  el.monthSelect.value = state.selectedMonth;
}

function getFilteredTransactions() {
  return state.transactions.filter((t) => {
    const key = getMonthKey(t.date);
    if (!/^\d{4}-\d{2}$/.test(key)) {
      return state.selectedYear === "all" && state.selectedMonth === "all";
    }
    const [year, month] = key.split("-");
    if (state.selectedYear !== "all" && year !== state.selectedYear) return false;
    if (state.selectedMonth !== "all" && month !== state.selectedMonth) return false;
    return true;
  });
}

function getPeriodLabel() {
  if (state.selectedYear !== "all" && state.selectedMonth !== "all") {
    return formatMonthYearLabel(`${state.selectedYear}-${state.selectedMonth}`);
  }
  if (state.selectedYear !== "all") {
    return `All Months in ${state.selectedYear}`;
  }
  if (state.selectedMonth !== "all") {
    return `${MONTH_NAMES[Number(state.selectedMonth) - 1]} (All Years)`;
  }
  return "All Years & Months";
}

function updateSummaryCards(rows) {
  const incomeRows = rows.filter((r) => r.type === "income");
  const expenseRows = rows.filter((r) => r.type === "expense");
  const withdrawalRows = rows.filter((r) => r.type === "withdrawal");

  const income = roundMoney(incomeRows.reduce((s, r) => s + Number(r.amount), 0));
  const expenses = roundMoney(expenseRows.reduce((s, r) => s + Number(r.amount), 0));
  const withdrawals = roundMoney(withdrawalRows.reduce((s, r) => s + Number(r.amount), 0));
  const balance = roundMoney(income - expenses);

  el.periodLabel.textContent = getPeriodLabel();
  el.statIncome.textContent = formatCurrency(income);
  el.statExpenses.textContent = formatCurrency(expenses);
  el.statWithdrawals.textContent = formatCurrency(withdrawals);
  el.statBalance.textContent = formatCurrency(balance);
  el.statBalance.style.color = balance >= 0 ? "var(--income)" : "var(--expense)";

  el.statIncomeCount.textContent = `${incomeRows.length} ${incomeRows.length === 1 ? "entry" : "entries"}`;
  el.statExpenseCount.textContent = `${expenseRows.length} ${expenseRows.length === 1 ? "entry" : "entries"}`;
  el.statWithdrawalCount.textContent = `${withdrawalRows.length} ${withdrawalRows.length === 1 ? "note" : "notes"} · memo only`;
  el.statBalanceMeta.textContent = "Period income − expenses";

  const canStepMonth = state.selectedYear !== "all" && state.selectedMonth !== "all";
  el.prevMonthBtn.disabled = !canStepMonth;
  el.nextMonthBtn.disabled = !canStepMonth;
}

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlicePath(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return [
    `M ${cx} ${cy}`,
    `L ${start.x.toFixed(2)} ${start.y.toFixed(2)}`,
    `A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function renderPieChart(container, slices, options = {}) {
  const size = options.size || 260;
  const metric = options.metric || "amount";
  const emptyText = options.emptyText || "No transactions for this period.";
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);

  if (nonZero.length === 0 || total <= 0) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(emptyText)}</p>`;
    return;
  }

  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 12;

  let currentAngle = 0;
  const pathsHtml = nonZero
    .map((slice, idx) => {
      const share = slice.value / total;
      const pct = (share * 100).toFixed(1);
      const tooltipData = escapeHtml(
        JSON.stringify({
          label: slice.label,
          amount: slice.amount,
          count: slice.count,
          pct,
          color: slice.color,
        })
      );

      if (nonZero.length === 1 || share >= 0.9999) {
        return `<circle class="pie-slice" data-idx="${idx}" data-info="${tooltipData}" cx="${cx}" cy="${cy}" r="${r}" fill="${escapeHtml(slice.color)}" />`;
      }

      const sweep = share * 360;
      const endAngle = currentAngle + sweep;
      const d = describeSlicePath(cx, cy, r, currentAngle, endAngle);
      currentAngle = endAngle;
      return `<path class="pie-slice" data-idx="${idx}" data-info="${tooltipData}" d="${d}" fill="${escapeHtml(slice.color)}" />`;
    })
    .join("");

  const legendRows = nonZero
    .map((slice, idx) => {
      const pct = ((slice.value / total) * 100).toFixed(1);
      const primaryVal =
        metric === "count"
          ? `${slice.count} ${slice.count === 1 ? "entry" : "entries"}`
          : formatCurrency(slice.amount);
      const secondaryVal =
        metric === "count"
          ? formatCurrency(slice.amount)
          : `${slice.count} ${slice.count === 1 ? "entry" : "entries"}`;

      return `
        <tr class="legend-row" data-idx="${idx}">
          <td>
            <div class="legend-group">
              <span class="legend-swatch" style="background:${escapeHtml(slice.color)}"></span>
              <span class="legend-label">${escapeHtml(slice.label)}</span>
            </div>
          </td>
          <td class="num muted-cell">${escapeHtml(secondaryVal)}</td>
          <td class="num"><strong>${escapeHtml(primaryVal)}</strong></td>
          <td class="num pct-cell">${pct}%</td>
        </tr>
      `;
    })
    .join("");

  const totalText =
    metric === "count"
      ? `${total} ${total === 1 ? "entry" : "entries"}`
      : formatCurrency(roundMoney(total));

  container.innerHTML = `
    <div class="pie-wrap">
      <svg class="pie-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Pie chart">
        ${pathsHtml}
      </svg>
    </div>
    <div class="legend-wrap">
      <table class="legend-table">
        <thead>
          <tr>
            <th>Group</th>
            <th class="num muted-cell">${metric === "count" ? "Amount" : "Entries"}</th>
            <th class="num">${metric === "count" ? "Entries" : "Amount"}</th>
            <th class="num pct-cell">Share</th>
          </tr>
        </thead>
        <tbody>${legendRows}</tbody>
        <tfoot>
          <tr>
            <td><strong>Total</strong></td>
            <td class="muted-cell"></td>
            <td class="num"><strong>${escapeHtml(totalText)}</strong></td>
            <td class="num pct-cell"><strong>100.0%</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  bindChartHover(container);
}

function showTooltip(event, info) {
  el.tooltip.innerHTML = `
    <div class="tooltip-title">
      <span class="legend-swatch" style="background:${escapeHtml(info.color)}"></span>
      <strong>${escapeHtml(info.label)}</strong>
    </div>
    <div>Amount: <strong>${formatCurrency(info.amount)}</strong></div>
    <div>Entries: <strong>${info.count}</strong> · Share: <strong>${info.pct}%</strong></div>
  `;
  el.tooltip.hidden = false;

  const pad = 14;
  const rect = el.tooltip.getBoundingClientRect();
  let left = event.clientX + pad;
  let top = event.clientY + pad;
  if (left + rect.width > window.innerWidth - 8) {
    left = event.clientX - rect.width - pad;
  }
  if (top + rect.height > window.innerHeight - 8) {
    top = event.clientY - rect.height - pad;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - rect.width - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8));
  el.tooltip.style.left = `${left}px`;
  el.tooltip.style.top = `${top}px`;
}

function hideTooltip() {
  el.tooltip.hidden = true;
}

function bindChartHover(container) {
  const slices = container.querySelectorAll(".pie-slice");
  const rows = container.querySelectorAll(".legend-row");

  const highlight = (idx) => {
    slices.forEach((s) => {
      const match = s.dataset.idx === String(idx);
      s.classList.toggle("active", match);
      s.classList.toggle("dimmed", idx !== null && !match);
    });
    rows.forEach((r) => {
      r.classList.toggle("active", r.dataset.idx === String(idx));
    });
  };

  slices.forEach((slice) => {
    slice.addEventListener("mouseenter", (e) => {
      highlight(slice.dataset.idx);
      showTooltip(e, JSON.parse(slice.dataset.info));
    });
    slice.addEventListener("mousemove", (e) => {
      showTooltip(e, JSON.parse(slice.dataset.info));
    });
    slice.addEventListener("mouseleave", () => {
      if (slice.dataset.pinned !== "true") {
        highlight(null);
        hideTooltip();
      }
    });
    slice.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasPinned = slice.dataset.pinned === "true";
      document.querySelectorAll('.pie-slice[data-pinned="true"]').forEach((s) => {
        delete s.dataset.pinned;
      });
      if (wasPinned) {
        highlight(null);
        hideTooltip();
      } else {
        slice.dataset.pinned = "true";
        highlight(slice.dataset.idx);
        showTooltip(e, JSON.parse(slice.dataset.info));
      }
    });
  });

  rows.forEach((row) => {
    row.addEventListener("mouseenter", () => highlight(row.dataset.idx));
    row.addEventListener("mouseleave", () => {
      const pinned = container.querySelector('.pie-slice[data-pinned="true"]');
      highlight(pinned ? pinned.dataset.idx : null);
    });
  });
}

function buildTypeSlices(rows) {
  return ["income", "expense", "withdrawal"].map((type) => {
    const group = rows.filter((r) => r.type === type);
    const amount = roundMoney(group.reduce((sum, r) => sum + Number(r.amount), 0));
    const count = group.length;
    return {
      key: type,
      label: TYPE_META[type].label,
      color: TYPE_META[type].color,
      amount,
      count,
      value: state.metric === "count" ? count : amount,
    };
  });
}

function buildCategorySlices(rows, type, palette) {
  const map = new Map();
  for (const row of rows) {
    if (row.type !== type) continue;
    const cat = row.category || "Other";
    if (!map.has(cat)) map.set(cat, { amount: 0, count: 0 });
    const entry = map.get(cat);
    entry.amount = roundMoney(entry.amount + Number(row.amount));
    entry.count += 1;
  }

  return [...map.entries()]
    .map(([label, stats]) => ({
      label,
      amount: stats.amount,
      count: stats.count,
      value: state.metric === "count" ? stats.count : stats.amount,
    }))
    .sort((a, b) => b.value - a.value)
    .map((item, idx) => ({
      ...item,
      color: palette[idx % palette.length],
    }));
}

function renderAll() {
  populatePeriodSelectors();
  const rows = getFilteredTransactions();
  updateSummaryCards(rows);

  renderPieChart(el.typeChartContainer, buildTypeSlices(rows), {
    size: 270,
    metric: state.metric,
    emptyText: "No transactions recorded for this period.",
  });

  renderPieChart(
    el.expenseCatChart,
    buildCategorySlices(rows, "expense", EXPENSE_PALETTE),
    {
      size: 210,
      metric: state.metric,
      emptyText: "No expenses for this period.",
    }
  );

  renderPieChart(
    el.incomeCatChart,
    buildCategorySlices(rows, "income", INCOME_PALETTE),
    {
      size: 210,
      metric: state.metric,
      emptyText: "No income entries for this period.",
    }
  );
}

function stepSelectedMonth(delta) {
  if (state.selectedYear === "all" || state.selectedMonth === "all") return;
  const nextKey = getAdjacentMonthKey(`${state.selectedYear}-${state.selectedMonth}`, delta);
  const [y, m] = nextKey.split("-");
  state.selectedYear = y;
  state.selectedMonth = m;
  renderAll();
}

async function fetchTransactions() {
  try {
    const res = await fetch("/api/transactions");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load transactions.");
    state.transactions = data.transactions || [];
    renderAll();
  } catch (err) {
    showToast(err.message, true);
  }
}

function init() {
  el.monthSelect.addEventListener("change", (e) => {
    state.selectedMonth = e.target.value;
    renderAll();
  });

  el.yearSelect.addEventListener("change", (e) => {
    state.selectedYear = e.target.value;
    renderAll();
  });

  el.prevMonthBtn.addEventListener("click", () => stepSelectedMonth(-1));
  el.nextMonthBtn.addEventListener("click", () => stepSelectedMonth(1));

  document.querySelectorAll(".tab[data-metric]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab[data-metric]").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.metric = tab.dataset.metric;
      renderAll();
    });
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".pie-slice")) {
      hideTooltip();
      document.querySelectorAll(".pie-slice").forEach((s) => {
        delete s.dataset.pinned;
        s.classList.remove("active", "dimmed");
      });
      document.querySelectorAll(".legend-row").forEach((r) => {
        r.classList.remove("active");
      });
    }
  });

  fetchTransactions();
}

init();
