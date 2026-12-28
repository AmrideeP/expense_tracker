const CATEGORY_SUGGESTIONS = {
  income: ["Salary", "Freelance", "Bonus", "Refund", "Investment", "Gift", "Other"],
  expense: [
    "Housing",
    "Groceries",
    "Dining",
    "Utilities",
    "Transport",
    "Subscriptions",
    "Healthcare",
    "Shopping",
    "Other",
  ],
  withdrawal: ["Cash Withdrawal", "ATM", "Bank Branch", "Other"],
};

const state = {
  transactions: [],
  deleted: [],
  bankAccounts: [],
  defaultAccountId: "",
  deletedRetentionDays: 90,
  csvPath: "",
  selectedYear: "",
  selectedMonth: "",
  filterType: "all",
  filterCategory: "all",
  search: "",
  splitView: false,
  initializedPeriod: false,
};

const el = {
  toast: document.getElementById("toast"),
  prevMonthBtn: document.getElementById("prev-month-btn"),
  nextMonthBtn: document.getElementById("next-month-btn"),
  monthSelect: document.getElementById("month-select"),
  yearSelect: document.getElementById("year-select"),
  undoDeleteBtn: document.getElementById("undo-delete-btn"),
  deleteMonthBtn: document.getElementById("delete-month-btn"),
  deletedTabBtn: document.getElementById("deleted-tab-btn"),
  periodLabel: document.getElementById("period-label"),
  totalIncome: document.getElementById("total-income"),
  totalExpenses: document.getElementById("total-expenses"),
  netBalance: document.getElementById("net-balance"),
  totalWithdrawals: document.getElementById("total-withdrawals"),
  incomeCount: document.getElementById("income-count"),
  expenseCount: document.getElementById("expense-count"),
  totalCount: document.getElementById("total-count"),
  withdrawalCount: document.getElementById("withdrawal-count"),
  txForm: document.getElementById("tx-form"),
  txType: document.getElementById("tx-type"),
  txDate: document.getElementById("tx-date"),
  txAccount: document.getElementById("tx-account"),
  txCategory: document.getElementById("tx-category"),
  txDescription: document.getElementById("tx-description"),
  txAmount: document.getElementById("tx-amount"),
  categorySuggestions: document.getElementById("category-suggestions"),
  searchInput: document.getElementById("search-input"),
  categoryFilter: document.getElementById("category-filter"),
  viewToggleBtn: document.getElementById("view-toggle-btn"),
  unifiedView: document.getElementById("unified-view"),
  splitView: document.getElementById("split-view"),
  deletedView: document.getElementById("deleted-view"),
  deleteMonthModal: document.getElementById("delete-month-modal"),
  closeDeleteMonthModalBtn: document.getElementById("close-delete-month-modal-btn"),
  cancelDeleteMonthBtn: document.getElementById("cancel-delete-month-btn"),
  confirmDeleteMonthBtn: document.getElementById("confirm-delete-month-btn"),
  deleteMonthModalMessage: document.getElementById("delete-month-modal-message"),
  deleteMonthRetentionDays: document.getElementById("delete-month-retention-days"),
  clearDeletedModal: document.getElementById("clear-deleted-modal"),
  closeClearDeletedModalBtn: document.getElementById("close-clear-deleted-modal-btn"),
  cancelClearDeletedBtn: document.getElementById("cancel-clear-deleted-btn"),
  confirmClearDeletedBtn: document.getElementById("confirm-clear-deleted-btn"),
  clearDeletedModalMessage: document.getElementById("clear-deleted-modal-message"),
};

function updateCategorySuggestions() {
  const list = CATEGORY_SUGGESTIONS[el.txType.value] || CATEGORY_SUGGESTIONS.expense;
  el.categorySuggestions.innerHTML = list
    .map((cat) => `<option value="${escapeHtml(cat)}"></option>`)
    .join("");
  if (el.txType.value === "withdrawal") {
    el.txCategory.placeholder = "e.g. Cash Withdrawal";
    el.txDescription.placeholder = "Location or note (not counted in balance)";
    el.txAccount.disabled = true;
    el.txAccount.title = "Cash withdrawals are memo-only and do not change bank balances.";
    if (!el.txCategory.value.trim()) {
      el.txCategory.value = "Cash Withdrawal";
    }
  } else {
    el.txCategory.placeholder = "e.g. Groceries";
    el.txDescription.placeholder = "What was this for?";
    el.txAccount.disabled = false;
    el.txAccount.title = "";
    if (el.txCategory.value.trim() === "Cash Withdrawal") {
      el.txCategory.value = "";
    }
  }
}

function computeMonthlyLedger(transactions) {
  const buckets = new Map();
  for (const tx of transactions) {
    const key = getMonthKey(tx.date);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(tx);
  }

  const keysAsc = [...buckets.keys()].sort((a, b) => {
    if (a === "unknown" && b !== "unknown") return -1;
    if (b === "unknown" && a !== "unknown") return 1;
    return a.localeCompare(b);
  });
  const ledger = [];
  let runningBalance = 0;

  for (const key of keysAsc) {
    const rows = buckets.get(key).slice().sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return String(b.id).localeCompare(String(a.id));
    });

    const newIncome = roundMoney(
      rows.filter((r) => r.type === "income").reduce((sum, r) => sum + Number(r.amount), 0)
    );
    const expenses = roundMoney(
      rows.filter((r) => r.type === "expense").reduce((sum, r) => sum + Number(r.amount), 0)
    );
    const withdrawals = roundMoney(
      rows.filter((r) => r.type === "withdrawal").reduce((sum, r) => sum + Number(r.amount), 0)
    );
    const openingBalance = roundMoney(runningBalance);
    const totalIncome = roundMoney(openingBalance + newIncome);
    const closingBalance = roundMoney(totalIncome - expenses);
    const [year, month] = key.split("-");

    ledger.push({
      key,
      year,
      month,
      label: formatMonthYearLabel(key),
      openingBalance,
      newIncome,
      totalIncome,
      expenses,
      withdrawals,
      closingBalance,
      transactions: rows,
    });

    runningBalance = closingBalance;
  }

  return ledger;
}

function getAvailableYears(ledger) {
  const yearSet = new Set(ledger.map((m) => m.year).filter((y) => /^\d{4}$/.test(y)));
  yearSet.add(String(new Date().getFullYear()));
  if (/^\d{4}$/.test(state.selectedYear)) {
    yearSet.add(state.selectedYear);
  }
  return [...yearSet].sort((a, b) => b.localeCompare(a));
}

function populatePeriodSelectors(ledger) {
  const years = getAvailableYears(ledger);
  if (!state.initializedPeriod) {
    const now = new Date();
    const currentYear = String(now.getFullYear());
    const currentMonth = String(now.getMonth() + 1).padStart(2, "0");
    const currentKey = `${currentYear}-${currentMonth}`;

    if (ledger.some((m) => m.key === currentKey)) {
      state.selectedYear = currentYear;
      state.selectedMonth = currentMonth;
    } else if (ledger.some((m) => /^\d{4}-\d{2}$/.test(m.key))) {
      const validMonths = ledger.filter((m) => /^\d{4}-\d{2}$/.test(m.key));
      const latest = validMonths[validMonths.length - 1];
      state.selectedYear = latest.year;
      state.selectedMonth = latest.month;
    } else {
      state.selectedYear = currentYear;
      state.selectedMonth = currentMonth;
    }
    state.initializedPeriod = true;
  }

  el.yearSelect.innerHTML =
    `<option value="all">All Years</option>` +
    years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");

  if (state.selectedYear !== "all" && !years.includes(state.selectedYear)) {
    state.selectedYear = years[0] || "all";
  }
  el.yearSelect.value = state.selectedYear;

  el.monthSelect.innerHTML =
    `<option value="all">All Months</option>` +
    MONTH_NAMES.map((name, idx) => {
      const val = String(idx + 1).padStart(2, "0");
      return `<option value="${val}">${name}</option>`;
    }).join("");
  el.monthSelect.value = state.selectedMonth;
}

function getPeriodData(ledger) {
  const { selectedYear, selectedMonth } = state;

  if (selectedYear !== "all" && selectedMonth !== "all") {
    const targetKey = `${selectedYear}-${selectedMonth}`;
    const existing = ledger.find((m) => m.key === targetKey);
    const openingBalance = existing
      ? existing.openingBalance
      : roundMoney(
          ledger
            .filter((m) => m.key < targetKey)
            .reduce((sum, m) => sum + (m.newIncome - m.expenses), 0)
        );
    const entry = existing || {
      key: targetKey,
      year: selectedYear,
      month: selectedMonth,
      label: formatMonthYearLabel(targetKey),
      openingBalance,
      newIncome: 0,
      totalIncome: openingBalance,
      expenses: 0,
      withdrawals: 0,
      closingBalance: openingBalance,
      transactions: [],
    };
    return {
      mode: "month",
      label: entry.label,
      openingBalance: entry.openingBalance,
      newIncome: entry.newIncome,
      totalIncome: entry.totalIncome,
      expenses: entry.expenses,
      withdrawals: entry.withdrawals,
      closingBalance: entry.closingBalance,
      groups: [entry],
      nextLabel: formatMonthYearLabel(getAdjacentMonthKey(targetKey, 1)),
    };
  }

  if (selectedYear !== "all" && selectedMonth === "all") {
    const yearMonths = ledger.filter((m) => m.year === selectedYear);
    const yearStartKey = `${selectedYear}-01`;
    const openingBalance = roundMoney(
      ledger
        .filter((m) => m.key < yearStartKey)
        .reduce((sum, m) => sum + (m.newIncome - m.expenses), 0)
    );
    const newIncome = roundMoney(yearMonths.reduce((sum, m) => sum + m.newIncome, 0));
    const totalIncome = roundMoney(openingBalance + newIncome);
    const expenses = roundMoney(yearMonths.reduce((sum, m) => sum + m.expenses, 0));
    const withdrawals = roundMoney(yearMonths.reduce((sum, m) => sum + m.withdrawals, 0));
    const closingBalance = roundMoney(totalIncome - expenses);
    return {
      mode: "year",
      label: `All Months in ${selectedYear}`,
      openingBalance,
      newIncome,
      totalIncome,
      expenses,
      withdrawals,
      closingBalance,
      groups: yearMonths.slice().reverse(),
      nextLabel: String(Number(selectedYear) + 1),
    };
  }

  const filteredGroups =
    selectedMonth === "all"
      ? ledger
      : ledger.filter((m) => m.month === selectedMonth);
  const totalNewIncome = roundMoney(filteredGroups.reduce((sum, m) => sum + m.newIncome, 0));
  const totalExpenses = roundMoney(filteredGroups.reduce((sum, m) => sum + m.expenses, 0));
  const totalWithdrawals = roundMoney(filteredGroups.reduce((sum, m) => sum + m.withdrawals, 0));

  return {
    mode: "all",
    label:
      selectedMonth === "all"
        ? "All Years & Months"
        : `${MONTH_NAMES[Number(selectedMonth) - 1]} (All Years)`,
    openingBalance: 0,
    newIncome: totalNewIncome,
    totalIncome: totalNewIncome,
    expenses: totalExpenses,
    withdrawals: totalWithdrawals,
    closingBalance: roundMoney(totalNewIncome - totalExpenses),
    groups: filteredGroups.slice().reverse(),
    nextLabel: null,
  };
}

function updateSummaryCards(period) {
  const allTx = period.groups.flatMap((g) => g.transactions);
  const incomeCount = allTx.filter((t) => t.type === "income").length;
  const expenseCount = allTx.filter((t) => t.type === "expense").length;
  const withdrawalCount = allTx.filter((t) => t.type === "withdrawal").length;

  el.periodLabel.textContent = period.label;
  el.totalIncome.textContent = formatCurrency(period.totalIncome);
  el.totalExpenses.textContent = formatCurrency(period.expenses);
  el.netBalance.textContent = formatCurrency(period.closingBalance);
  el.netBalance.style.color =
    period.closingBalance >= 0 ? "var(--income)" : "var(--expense)";
  el.totalWithdrawals.textContent = formatCurrency(period.withdrawals);

  const incomeEntryText = `${incomeCount} ${incomeCount === 1 ? "entry" : "entries"}`;
  if (period.openingBalance > 0) {
    el.incomeCount.textContent = `${incomeEntryText} · ${formatCurrency(period.newIncome)} new + ${formatCurrency(period.openingBalance)} rollover`;
  } else if (period.openingBalance < 0) {
    el.incomeCount.textContent = `${incomeEntryText} · ${formatCurrency(period.newIncome)} new − ${formatCurrency(Math.abs(period.openingBalance))} prev deficit`;
  } else {
    el.incomeCount.textContent = incomeEntryText;
  }

  el.expenseCount.textContent = `${expenseCount} ${expenseCount === 1 ? "entry" : "entries"}`;
  el.withdrawalCount.textContent = `${withdrawalCount} ${withdrawalCount === 1 ? "note" : "notes"} · not in balance`;

  if (period.mode === "month" && period.nextLabel) {
    el.totalCount.textContent = `Rolls over to ${period.nextLabel}`;
  } else if (period.mode === "year") {
    el.totalCount.textContent = `${allTx.length} total entries in ${state.selectedYear}`;
  } else {
    el.totalCount.textContent = `${allTx.length} total ${allTx.length === 1 ? "entry" : "entries"}`;
  }

  const canStepMonth = state.selectedYear !== "all" && state.selectedMonth !== "all";
  el.prevMonthBtn.disabled = !canStepMonth;
  el.nextMonthBtn.disabled = !canStepMonth;

  const canDeleteMonth =
    canStepMonth && allTx.length > 0 && state.filterType !== "deleted";
  el.deleteMonthBtn.disabled = !canDeleteMonth;
  el.deleteMonthBtn.textContent = canStepMonth
    ? `Delete All (${allTx.length})`
    : "Delete All";
  el.deleteMonthBtn.title = canStepMonth
    ? `Move all ${allTx.length} entries in ${period.label} to Deleted`
    : "Select a specific month and year to delete its entries";
}

function populateCategoryFilter() {
  const categories = [...new Set(state.transactions.map((t) => t.category))].sort((a, b) =>
    a.localeCompare(b)
  );
  const current = state.filterCategory;
  el.categoryFilter.innerHTML =
    `<option value="all">All categories</option>` +
    categories
      .map((cat) => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`)
      .join("");
  if (categories.includes(current)) {
    el.categoryFilter.value = current;
  } else {
    state.filterCategory = "all";
    el.categoryFilter.value = "all";
  }
}

function matchesFilters(tx, ignoreTypeFilter = false) {
  if (!ignoreTypeFilter && state.filterType !== "all" && tx.type !== state.filterType) {
    return false;
  }
  if (state.filterCategory !== "all" && tx.category !== state.filterCategory) {
    return false;
  }
  const query = state.search.trim().toLowerCase();
  if (query) {
    const hay = `${tx.description} ${tx.category} ${tx.date}`.toLowerCase();
    if (!hay.includes(query)) return false;
  }
  return true;
}

function getAccountLabel(accountId) {
  const id = String(accountId || "").trim();
  if (!id) return "";
  if (id.toLowerCase() === "cash") return "Cash";
  const bank = state.bankAccounts.find((b) => b.id === id);
  return bank ? bank.name : "";
}

function buildAccountPillHtml(accountId) {
  const label = getAccountLabel(accountId);
  if (!label) return "";
  const isCash = String(accountId || "").trim().toLowerCase() === "cash";
  return `<span class="account-pill ${isCash ? "account-pill-cash" : ""}">${escapeHtml(label)}</span>`;
}

function populateAccountSelect(preserveSelection = true) {
  const prevValue = preserveSelection ? el.txAccount.value : "";
  const options = state.bankAccounts.map((b) => {
    const inst = b.institution ? ` (${b.institution})` : "";
    const def = b.is_default ? " · Default" : "";
    return `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name + inst + def)}</option>`;
  });
  options.push(`<option value="cash">Cash</option>`);
  el.txAccount.innerHTML = options.join("");

  const validValues = new Set([...state.bankAccounts.map((b) => b.id), "cash"]);
  if (preserveSelection && validValues.has(prevValue)) {
    el.txAccount.value = prevValue;
  } else if (state.defaultAccountId && validValues.has(state.defaultAccountId)) {
    el.txAccount.value = state.defaultAccountId;
  } else {
    el.txAccount.value = "cash";
  }
}

function buildRowHtml(tx, includeTypeBadge) {
  let sign = "";
  let amountClass = "amount-withdrawal";
  let badgeLabel = tx.type;
  if (tx.type === "income") {
    sign = "+";
    amountClass = "amount-income";
  } else if (tx.type === "expense") {
    sign = "−";
    amountClass = "amount-expense";
  } else if (tx.type === "withdrawal") {
    badgeLabel = "Cash Withdrawal";
  }

  const typeCell = includeTypeBadge
    ? `<td><span class="badge badge-${escapeHtml(tx.type)}">${escapeHtml(badgeLabel)}</span></td>`
    : "";
  const accountPill = buildAccountPillHtml(tx.account_id);

  return `
    <tr>
      <td>${escapeHtml(tx.date)}</td>
      ${typeCell}
      <td>${escapeHtml(tx.category)}</td>
      <td>${escapeHtml(tx.description)}${accountPill}</td>
      <td class="num ${amountClass}">${sign}${formatCurrency(tx.amount)}</td>
      <td class="actions-col">
        <button type="button" class="delete-btn" data-id="${escapeHtml(tx.id)}" title="Delete entry" aria-label="Delete ${escapeHtml(tx.description)}">&times;</button>
      </td>
    </tr>
  `;
}

function buildRolloverRowHtml(group, includeTypeBadge) {
  if (!group.openingBalance) return "";
  if (state.filterCategory !== "all" || state.search.trim() !== "") return "";

  const isDeficit = group.openingBalance < 0;
  const sign = isDeficit ? "−" : "+";
  const amountClass = isDeficit ? "amount-expense" : "amount-income";
  const rowClass = isDeficit ? "rollover-row deficit" : "rollover-row";
  const prevLabel = /^\d{4}-\d{2}$/.test(group.key)
    ? formatMonthYearLabel(getAdjacentMonthKey(group.key, -1))
    : "Previous period";
  const typeCell = includeTypeBadge
    ? `<td><span class="badge badge-rollover">Rollover</span></td>`
    : "";
  const description = isDeficit
    ? `Previous deficit carried from ${prevLabel}`
    : `Balance carried over from ${prevLabel}`;

  return `
    <tr class="${rowClass}">
      <td>${escapeHtml(group.key)}-01</td>
      ${typeCell}
      <td>Carryover</td>
      <td>${escapeHtml(description)}</td>
      <td class="num ${amountClass}">${sign}${formatCurrency(Math.abs(group.openingBalance))}</td>
      <td class="actions-col"></td>
    </tr>
  `;
}

function buildSortedBodyHtml(rows, group, includeTypeBadge, showRollover) {
  const entries = rows.map((tx) => ({
    date: String(tx.date || ""),
    isRollover: false,
    id: String(tx.id || ""),
    html: buildRowHtml(tx, includeTypeBadge),
  }));

  if (showRollover) {
    const rolloverHtml = buildRolloverRowHtml(group, includeTypeBadge);
    if (rolloverHtml) {
      entries.push({
        date: `${group.key}-01`,
        isRollover: true,
        id: "",
        html: rolloverHtml,
      });
    }
  }

  entries.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (a.isRollover !== b.isRollover) return a.isRollover ? 1 : -1;
    return b.id.localeCompare(a.id);
  });

  return entries.map((e) => e.html).join("");
}

function buildGroupHeaderHtml(group) {
  const rolloverPart =
    group.openingBalance !== 0
      ? `<span>Rollover: <strong class="${group.openingBalance >= 0 ? "income-text" : "expense-text"}">${formatCurrency(group.openingBalance)}</strong></span>`
      : "";
  const withdrawalPart =
    group.withdrawals > 0
      ? `<span>Cash Withdrawn: <strong class="withdrawal-text">${formatCurrency(group.withdrawals)}</strong></span>`
      : "";

  return `
    <div class="month-group-header">
      <h3 class="month-group-title">${escapeHtml(group.label)}</h3>
      <div class="month-group-stats">
        ${rolloverPart}
        <span>Income: <strong class="income-text">${formatCurrency(group.totalIncome)}</strong></span>
        <span>Expenses: <strong class="expense-text">${formatCurrency(group.expenses)}</strong></span>
        ${withdrawalPart}
        <span>Balance: <strong class="${group.closingBalance >= 0 ? "income-text" : "expense-text"}">${formatCurrency(group.closingBalance)}</strong></span>
      </div>
    </div>
  `;
}

function updateDeletedControls() {
  const count = state.deleted.length;
  el.deletedTabBtn.textContent = count > 0 ? `Deleted (${count})` : "Deleted";
  el.undoDeleteBtn.disabled = count === 0;
  el.undoDeleteBtn.textContent = count > 0 ? `Undo Delete (${count})` : "Undo Delete";
}

function formatDeletedMeta(deletedAtIso) {
  if (!deletedAtIso) return "";
  const deletedDate = new Date(deletedAtIso);
  if (Number.isNaN(deletedDate.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(deletedDate);
  const msPerDay = 1000 * 60 * 60 * 24;
  const expiresAt = deletedDate.getTime() + state.deletedRetentionDays * msPerDay;
  const daysLeft = Math.max(0, Math.ceil((expiresAt - Date.now()) / msPerDay));
  const daysLabel = daysLeft === 1 ? "1 day left" : `${daysLeft} days left`;
  return `Deleted ${formatted} · ${daysLabel}`;
}

function renderDeletedView() {
  const query = state.search.trim().toLowerCase();
  const filteredDeleted = state.deleted.filter((t) => {
    if (state.filterCategory !== "all" && t.category !== state.filterCategory) return false;
    if (query) {
      const hay = `${t.description} ${t.category} ${t.date}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (state.deleted.length === 0) {
    el.deletedView.innerHTML = `<p class="empty-state">No deleted entries. Deleted items stay here for ${state.deletedRetentionDays} days before being permanently removed.</p>`;
    return;
  }

  const rowsHtml = filteredDeleted
    .map((tx, idx) => {
      let sign = "";
      let amountClass = "amount-withdrawal";
      let badgeLabel = tx.type;
      if (tx.type === "income") {
        sign = "+";
        amountClass = "amount-income";
      } else if (tx.type === "expense") {
        sign = "−";
        amountClass = "amount-expense";
      } else if (tx.type === "withdrawal") {
        badgeLabel = "Cash Withdrawal";
      }

      const isTopOfStack = state.deleted[0] && state.deleted[0].id === tx.id && idx === 0;
      const topBadge = isTopOfStack ? `<span class="stack-badge">Next undo</span>` : "";
      const deletedMeta = formatDeletedMeta(tx.deleted_at);
      const deletedMetaHtml = deletedMeta
        ? `<div class="deleted-meta">${escapeHtml(deletedMeta)}</div>`
        : "";

      return `
        <tr class="deleted-row">
          <td>${escapeHtml(tx.date)}</td>
          <td><span class="badge badge-${escapeHtml(tx.type)}">${escapeHtml(badgeLabel)}</span></td>
          <td>${escapeHtml(tx.category)}</td>
          <td>
            <div>${escapeHtml(tx.description)}${buildAccountPillHtml(tx.account_id)}${topBadge}</div>
            ${deletedMetaHtml}
          </td>
          <td class="num ${amountClass}">${sign}${formatCurrency(tx.amount)}</td>
          <td class="actions-col">
            <button type="button" class="restore-btn" data-restore-id="${escapeHtml(tx.id)}" title="Restore entry">Restore</button>
          </td>
        </tr>
      `;
    })
    .join("");

  el.deletedView.innerHTML = `
    <div class="month-group">
      <div class="month-group-header">
        <div>
          <h3 class="month-group-title">Deleted Entries (${state.deleted.length})</h3>
          <div class="deleted-retention-note">Auto-deleted permanently after ${state.deletedRetentionDays} days</div>
        </div>
        <div class="deleted-header-actions">
          <button type="button" class="btn btn-undo btn-sm" id="panel-undo-btn">
            Undo Last Delete
          </button>
          <button type="button" class="btn btn-danger-outline btn-sm" id="clear-deleted-btn">
            Clear Deleted
          </button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="tx-table tx-table-deleted">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Category</th>
              <th>Description</th>
              <th class="num">Amount</th>
              <th class="actions-col"></th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${rowsHtml ? "" : `<p class="empty-state">No deleted entries match your filter.</p>`}
      </div>
    </div>
  `;
}

function renderAll() {
  const ledger = computeMonthlyLedger(state.transactions);
  populatePeriodSelectors(ledger);
  const period = getPeriodData(ledger);
  updateSummaryCards(period);
  updateDeletedControls();

  const isDeletedTab = state.filterType === "deleted";
  el.unifiedView.hidden = isDeletedTab || state.splitView;
  el.splitView.hidden = isDeletedTab || !state.splitView;
  el.deletedView.hidden = !isDeletedTab;
  el.viewToggleBtn.disabled = isDeletedTab;
  el.viewToggleBtn.textContent = state.splitView ? "Unified View" : "Split View";

  if (isDeletedTab) {
    renderDeletedView();
    return;
  }

  if (period.groups.length === 0) {
    const emptyHtml = `<p class="empty-state">No transactions recorded for this period.</p>`;
    el.unifiedView.innerHTML = emptyHtml;
    el.splitView.innerHTML = emptyHtml;
    return;
  }

  if (!state.splitView) {
    el.unifiedView.innerHTML = period.groups
      .map((group) => {
        const rows = group.transactions.filter((t) => matchesFilters(t, false));
        const showRollover =
          group.openingBalance !== 0 &&
          (state.filterType === "all" || state.filterType === "income");
        const bodyHtml = buildSortedBodyHtml(rows, group, true, showRollover);

        return `
          <div class="month-group">
            ${buildGroupHeaderHtml(group)}
            <div class="table-wrap">
              <table class="tx-table tx-table-unified">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th class="num">Amount</th>
                    <th class="actions-col"></th>
                  </tr>
                </thead>
                <tbody>${bodyHtml}</tbody>
              </table>
              ${bodyHtml ? "" : `<p class="empty-state">No matching transactions for ${escapeHtml(group.label)}.</p>`}
            </div>
          </div>
        `;
      })
      .join("");
  } else {
    el.splitView.innerHTML = period.groups
      .map((group) => {
        const baseRows = group.transactions.filter((t) => matchesFilters(t, true));
        const incomes = baseRows.filter((t) => t.type === "income");
        const expenses = baseRows.filter((t) => t.type === "expense");
        const withdrawals = baseRows.filter((t) => t.type === "withdrawal");
        const incomeBody = buildSortedBodyHtml(incomes, group, false, group.openingBalance !== 0);
        const expenseBody = expenses.map((tx) => buildRowHtml(tx, false)).join("");
        const withdrawalBody = withdrawals.map((tx) => buildRowHtml(tx, false)).join("");
        const withdrawalPane =
          withdrawals.length > 0
            ? `
              <div class="split-pane withdrawal-pane">
                <h4 class="pane-title withdrawal-text">Cash Withdrawals (Not counted in balance)</h4>
                <table class="tx-table tx-table-split">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th class="num">Amount</th>
                      <th class="actions-col"></th>
                    </tr>
                  </thead>
                  <tbody>${withdrawalBody}</tbody>
                </table>
              </div>
            `
            : "";

        return `
          <div class="month-group">
            ${buildGroupHeaderHtml(group)}
            <div class="split-grid">
              <div class="split-pane">
                <h4 class="pane-title income-text">Incomes</h4>
                <table class="tx-table tx-table-split">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th class="num">Amount</th>
                      <th class="actions-col"></th>
                    </tr>
                  </thead>
                  <tbody>${incomeBody}</tbody>
                </table>
                ${incomeBody ? "" : `<p class="empty-state">No income entries.</p>`}
              </div>

              <div class="split-pane">
                <h4 class="pane-title expense-text">Expenses</h4>
                <table class="tx-table tx-table-split">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th class="num">Amount</th>
                      <th class="actions-col"></th>
                    </tr>
                  </thead>
                  <tbody>${expenseBody}</tbody>
                </table>
                ${expenseBody ? "" : `<p class="empty-state">No expense entries.</p>`}
              </div>
            </div>
            ${withdrawalPane}
          </div>
        `;
      })
      .join("");
  }
}

let initializedAccount = false;

function applyServerData(data) {
  state.transactions = data.transactions || [];
  state.deleted = data.deleted || [];
  state.bankAccounts = data.bank_accounts || [];
  state.defaultAccountId = data.default_account_id || "";
  if (typeof data.deleted_retention_days === "number") {
    state.deletedRetentionDays = data.deleted_retention_days;
  }
  state.csvPath = data.csv_path || "";
  populateAccountSelect(initializedAccount);
  initializedAccount = true;
  populateCategoryFilter();
  renderAll();
}

async function fetchTransactions() {
  try {
    const res = await fetch("/api/transactions");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load CSV data.");
    applyServerData(data);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAddTransaction(event) {
  event.preventDefault();
  const submitBtn = document.getElementById("submit-btn");
  const payload = {
    type: el.txType.value,
    date: el.txDate.value,
    account_id: el.txType.value === "withdrawal" ? "" : el.txAccount.value,
    category: el.txCategory.value.trim(),
    description: el.txDescription.value.trim(),
    amount: el.txAmount.value,
  };

  await withBusy(submitBtn, async () => {
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add transaction.");

      const addedKey = getMonthKey(payload.date);
      if (/^\d{4}-\d{2}$/.test(addedKey)) {
        const [y, m] = addedKey.split("-");
        if (
          (state.selectedYear !== "all" && state.selectedYear !== y) ||
          (state.selectedMonth !== "all" && state.selectedMonth !== m)
        ) {
          state.selectedYear = y;
          state.selectedMonth = m;
        }
      }

      applyServerData(data);
      el.txDescription.value = "";
      el.txAmount.value = "";
      el.txCategory.focus();
      const acctId = data.transaction ? data.transaction.account_id : payload.account_id;
      let acctNote = "";
      if (payload.type === "withdrawal") {
        acctNote = " · Memo only";
      } else if (acctId === "cash") {
        acctNote = " · Cash";
      } else if (acctId) {
        const bank = state.bankAccounts.find((b) => b.id === acctId);
        if (bank) {
          acctNote = ` · ${bank.name}: ${formatCurrency(bank.amount)}`;
        }
      }
      showToast(`Saved to CSV (${formatMonthYearLabel(addedKey)})${acctNote}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handleUndoDelete() {
  if (state.deleted.length === 0) return;
  await withBusy(el.undoDeleteBtn, async () => {
    try {
      const res = await fetch("/api/transactions/undo", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Nothing to undo.");
      applyServerData(data);
      const remaining = state.deleted.length;
      const desc = data.restored ? `"${data.restored.description}"` : "entry";
      const suffix = remaining > 0 ? ` (${remaining} left to undo)` : " (all undone)";
      showToast(`Restored ${desc}${suffix}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handleRestoreSpecific(txId, btnEl) {
  await withBusy(btnEl, async () => {
    try {
      const res = await fetch(`/api/transactions/restore/${encodeURIComponent(txId)}`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not restore entry.");
      applyServerData(data);
      const desc = data.restored ? `"${data.restored.description}"` : "entry";
      showToast(`Restored ${desc}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

let pendingDeleteMonth = null;

function handleDeleteMonth() {
  if (state.selectedYear === "all" || state.selectedMonth === "all") return;
  const monthKey = `${state.selectedYear}-${state.selectedMonth}`;
  const label = formatMonthYearLabel(monthKey);
  const monthEntries = state.transactions.filter(
    (t) => getMonthKey(t.date) === monthKey
  );
  if (monthEntries.length === 0) return;

  const linkedLoanCount = monthEntries.filter((t) => String(t.id).startsWith("loanpay_")).length;
  const deletableCount = monthEntries.length - linkedLoanCount;
  pendingDeleteMonth = { monthKey, label, count: monthEntries.length };
  el.deleteMonthModalMessage.textContent =
    linkedLoanCount > 0
      ? `Delete entries in ${label}? (${deletableCount} regular or orphaned entries; ${linkedLoanCount} linked loan ${linkedLoanCount === 1 ? "payment" : "payments"} and any active fixed expenses will be kept in sync.)`
      : `Delete all ${monthEntries.length} ${monthEntries.length === 1 ? "entry" : "entries"} in ${label}?`;
  el.deleteMonthRetentionDays.textContent = String(state.deletedRetentionDays);
  el.confirmDeleteMonthBtn.textContent = `Confirm Delete`;
  el.deleteMonthModal.showModal();
}

function closeDeleteMonthModal() {
  pendingDeleteMonth = null;
  if (el.deleteMonthModal.open) {
    el.deleteMonthModal.close();
  }
}

async function confirmDeleteMonth() {
  if (!pendingDeleteMonth) return;
  const { monthKey, label } = pendingDeleteMonth;
  await withBusy(el.confirmDeleteMonthBtn, async () => {
    closeDeleteMonthModal();
    try {
      const res = await fetch(`/api/transactions/month/${encodeURIComponent(monthKey)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete month entries.");
      applyServerData(data);
      const keptParts = [];
      if (data.skipped_loan_payments > 0) {
        keptParts.push(`${data.skipped_loan_payments} linked loan`);
      }
      if (data.skipped_fixed_expenses > 0) {
        keptParts.push(`${data.skipped_fixed_expenses} linked fixed`);
      }
      const skippedNote =
        keptParts.length > 0
          ? ` (kept ${keptParts.join(" & ")} entries — manage on Debt / Fixed Expenses)`
          : "";
      showToast(
        `Deleted ${data.deleted_count} entries from ${label}${skippedNote}.`,
        false,
        { label: "Undo", onClick: handleUndoDelete }
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openClearDeletedModal() {
  const count = state.deleted.length;
  if (count === 0) return;
  el.clearDeletedModalMessage.textContent = `Permanently delete all ${count} ${count === 1 ? "entry" : "entries"} from the Deleted tab?`;
  el.confirmClearDeletedBtn.textContent = `Confirm Delete (${count})`;
  el.clearDeletedModal.showModal();
}

function closeClearDeletedModal() {
  if (el.clearDeletedModal.open) {
    el.clearDeletedModal.close();
  }
}

async function confirmClearDeleted() {
  await withBusy(el.confirmClearDeletedBtn, async () => {
    closeClearDeletedModal();
    try {
      const res = await fetch("/api/deleted", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not clear deleted entries.");
      applyServerData(data);
      showToast(`Permanently cleared ${data.cleared || 0} deleted entries.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handleDelete(event) {
  const btn = event.target.closest(".delete-btn");
  if (!btn) return;
  const id = btn.dataset.id;
  if (!id) return;

  await withBusy(btn, async () => {
    try {
      const res = await fetch(`/api/transactions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete entry.");
      applyServerData(data);
      const desc = data.deleted_entry ? `"${data.deleted_entry.description}"` : "entry";
      showToast(`Deleted ${desc}.`, false, {
        label: "Undo",
        onClick: handleUndoDelete,
      });
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function handleDeletedViewClick(event) {
  if (event.target.closest("#panel-undo-btn")) {
    handleUndoDelete();
    return;
  }
  if (event.target.closest("#clear-deleted-btn")) {
    openClearDeletedModal();
    return;
  }
  const restoreBtn = event.target.closest("[data-restore-id]");
  if (restoreBtn) {
    handleRestoreSpecific(restoreBtn.dataset.restoreId, restoreBtn);
  }
}

function stepSelectedMonth(delta) {
  if (state.selectedYear === "all" || state.selectedMonth === "all") return;
  const nextKey = getAdjacentMonthKey(`${state.selectedYear}-${state.selectedMonth}`, delta);
  const [y, m] = nextKey.split("-");
  state.selectedYear = y;
  state.selectedMonth = m;
  renderAll();
}

function init() {
  el.txDate.value = getLocalTodayIso();
  updateCategorySuggestions();

  el.txType.addEventListener("change", updateCategorySuggestions);
  el.txForm.addEventListener("submit", handleAddTransaction);
  el.unifiedView.addEventListener("click", handleDelete);
  el.splitView.addEventListener("click", handleDelete);
  el.deletedView.addEventListener("click", handleDeletedViewClick);
  el.undoDeleteBtn.addEventListener("click", handleUndoDelete);
  el.deleteMonthBtn.addEventListener("click", handleDeleteMonth);
  el.closeDeleteMonthModalBtn.addEventListener("click", closeDeleteMonthModal);
  el.cancelDeleteMonthBtn.addEventListener("click", closeDeleteMonthModal);
  el.deleteMonthModal.addEventListener("close", () => {
    pendingDeleteMonth = null;
  });
  el.confirmDeleteMonthBtn.addEventListener("click", confirmDeleteMonth);
  el.closeClearDeletedModalBtn.addEventListener("click", closeClearDeletedModal);
  el.cancelClearDeletedBtn.addEventListener("click", closeClearDeletedModal);
  el.confirmClearDeletedBtn.addEventListener("click", confirmClearDeleted);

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

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.filterType = tab.dataset.filter;
      renderAll();
    });
  });

  el.searchInput.addEventListener("input", (e) => {
    state.search = e.target.value;
    renderAll();
  });

  el.categoryFilter.addEventListener("change", (e) => {
    state.filterCategory = e.target.value;
    renderAll();
  });

  el.viewToggleBtn.addEventListener("click", () => {
    state.splitView = !state.splitView;
    renderAll();
  });

  fetchTransactions();
}

init();
