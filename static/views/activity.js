/* Activity / Transactions View */

const ActivityState = {
  search: "",
  typeFilter: "all", // all | expense | in_budget | income | withdrawal | transfer | deleted
};

function getActivityFilteredList() {
  const data = AppStore.txData || { transactions: [], deleted: [] };
  const monthKey = AppStore.selectedMonth;
  const deletedList = data.deleted || [];
  const isDeletedTab = ActivityState.typeFilter === "deleted";

  const allTx = data.transactions || [];
  const periodTx =
    monthKey === "all"
      ? allTx
      : allTx.filter((t) => getTxCycleMonth(t) === monthKey);

  const query = ActivityState.search.trim().toLowerCase();

  let listItems = isDeletedTab ? deletedList : periodTx;
  if (!isDeletedTab && ActivityState.typeFilter !== "all") {
    if (ActivityState.typeFilter === "in_budget") {
      listItems = listItems.filter((t) => t.type === "expense" && t.include_in_budget !== false);
    } else {
      listItems = listItems.filter((t) => t.type === ActivityState.typeFilter);
    }
  }
  if (query) {
    listItems = listItems.filter((t) => {
      const acct = AppStore.getAccountName(t.account_id).toLowerCase();
      const toAcct = t.to_account_id ? AppStore.getAccountName(t.to_account_id).toLowerCase() : "";
      return (
        String(t.description || "").toLowerCase().includes(query) ||
        String(t.category || "").toLowerCase().includes(query) ||
        acct.includes(query) ||
        toAcct.includes(query)
      );
    });
  }

  return {
    data,
    monthKey,
    deletedList,
    periodTx,
    isDeletedTab,
    sorted: [...listItems].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))),
  };
}

function renderActivityListOnly(container) {
  const listSlot = container.querySelector("#act-list-slot");
  if (!listSlot) return;

  const { data, isDeletedTab, sorted } = getActivityFilteredList();

  let listHtml = "";
  if (!sorted.length) {
    listHtml = `
      <div class="card empty-state">
        <div class="empty-state-emoji">${isDeletedTab ? "🗑️" : "🔍"}</div>
        <p>${isDeletedTab ? "No deleted transactions." : "No matching transactions found."}</p>
        ${
          !isDeletedTab
            ? `<button type="button" class="btn btn-primary btn-sm" id="act-add-btn">+ Add Transaction</button>`
            : ""
        }
      </div>
    `;
  } else if (isDeletedTab) {
    listHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <span style="font-size:0.8rem;color:var(--muted);">Auto-purged after ${data.deleted_retention_days || 90} days</span>
        <button type="button" class="btn btn-danger btn-sm" id="act-clear-deleted">Empty Trash</button>
      </div>
      <div class="tx-list">
        ${sorted
          .map((tx) => {
            const meta = getCategoryMeta(tx.category, tx.type);
            const sign = tx.type === "income" ? "+" : tx.type === "expense" ? "-" : "";
            return `
              <div class="tx-item">
                <div class="tx-item-icon" style="background:${meta.bg};color:${meta.color};">${meta.emoji}</div>
                <div class="tx-item-body">
                  <div class="tx-item-title">${escapeHtml(tx.description)}</div>
                  <div class="tx-item-sub">${escapeHtml(tx.category)} · ${escapeHtml(formatFriendlyDate(tx.date))}</div>
                </div>
                <div class="tx-item-right">
                  <div class="tx-amount tabular ${escapeHtml(tx.type)}">${sign}${formatCurrency(tx.amount)}</div>
                  <button type="button" class="btn btn-secondary btn-sm" data-restore-tx="${escapeHtml(tx.id)}">Restore</button>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  } else {
    const groups = new Map();
    for (const tx of sorted) {
      const d = tx.date || "Unknown";
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(tx);
    }
    const isInBudgetTab = ActivityState.typeFilter === "in_budget";
    const inBudgetTotal = isInBudgetTab
      ? roundMoney(sorted.reduce((s, t) => s + Number(t.amount || 0), 0))
      : 0;
    const summaryBanner = isInBudgetTab
      ? `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-radius:var(--radius-sm);background:var(--surface-2);font-size:0.82rem;">
          <span style="color:var(--muted);font-weight:600;">In-budget total (${sorted.length})</span>
          <span class="tabular" style="font-weight:800;color:var(--expense);">-${formatCurrency(inBudgetTotal)}</span>
        </div>`
      : "";
    listHtml =
      summaryBanner +
      Array.from(groups.entries())
        .map(
          ([dateStr, items]) => `
        <div>
          <div class="tx-group-header">${escapeHtml(formatFriendlyDate(dateStr))}</div>
          <div class="tx-list">
            ${items.map((t) => renderTransactionRow(t, true)).join("")}
          </div>
        </div>
      `
        )
        .join("");
  }

  listSlot.innerHTML = listHtml;

  listSlot.querySelector("#act-add-btn")?.addEventListener("click", () => {
    openAddTransactionSheet("expense");
  });

  listSlot.querySelectorAll("[data-edit-tx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const txId = btn.getAttribute("data-edit-tx");
      const allTx = (AppStore.txData && AppStore.txData.transactions) || [];
      const tx = allTx.find((t) => String(t.id) === String(txId));
      if (tx) openAddTransactionSheet(tx.type, tx);
    });
  });

  listSlot.querySelectorAll("[data-delete-tx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const txId = btn.getAttribute("data-delete-tx");
      try {
        const res = await apiFetch(`/api/transactions/${encodeURIComponent(txId)}`, { method: "DELETE" });
        AppStore.txData = res;
        renderActivityView(container);
        showToast("Transaction moved to Trash", false, {
          label: "Undo",
          onClick: async () => {
            try {
              const undoRes = await apiFetch("/api/transactions/undo", { method: "POST" });
              AppStore.txData = undoRes;
              renderCurrentRoute();
              showToast("Transaction restored");
            } catch (err) {
              showToast(err.message, true);
            }
          },
        });
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  listSlot.querySelectorAll("[data-restore-tx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const txId = btn.getAttribute("data-restore-tx");
      try {
        const res = await apiFetch(`/api/transactions/restore/${encodeURIComponent(txId)}`, { method: "POST" });
        AppStore.txData = res;
        renderActivityView(container);
        showToast("Transaction restored");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  listSlot.querySelector("#act-clear-deleted")?.addEventListener("click", async () => {
    const deletedCount = ((AppStore.txData && AppStore.txData.deleted) || []).length;
    if (!deletedCount) return;
    openConfirmSheet(
      "Empty Trash?",
      `Permanently delete all ${deletedCount} trashed entries? This cannot be undone.`,
      "Empty Trash",
      async () => {
        const res = await apiFetch("/api/deleted", { method: "DELETE" });
        AppStore.txData = res;
        renderActivityView(container);
        showToast("Trash emptied");
      }
    );
  });
}

function renderActivityView(container) {
  const { monthKey, deletedList, periodTx, isDeletedTab } = getActivityFilteredList();

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="act-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="act-month-label">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="act-next-month" aria-label="Next month">›</button>
    </div>

    <div class="search-box">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      </svg>
      <input
        type="search"
        class="search-input"
        id="act-search"
        placeholder="Search description, category, account…"
        aria-label="Search transactions"
        value="${escapeHtml(ActivityState.search)}"
      />
    </div>

    <div class="chips-row" role="tablist" aria-label="Filter transactions">
      <button type="button" class="chip ${ActivityState.typeFilter === "all" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "all"}" data-filter="all">All</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "expense" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "expense"}" data-filter="expense">Expenses</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "in_budget" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "in_budget"}" data-filter="in_budget">In Budget</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "income" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "income"}" data-filter="income">Income</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "withdrawal" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "withdrawal"}" data-filter="withdrawal">Cash</button>
      ${
        (((AppStore.txData && AppStore.txData.bank_accounts) || []).length >= 2 ||
          ((AppStore.txData && AppStore.txData.transactions) || []).some((t) => t.type === "transfer"))
          ? `<button type="button" class="chip ${ActivityState.typeFilter === "transfer" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "transfer"}" data-filter="transfer">Transfers</button>`
          : ""
      }
      <button type="button" class="chip ${ActivityState.typeFilter === "deleted" ? "active" : ""}" role="tab" aria-selected="${ActivityState.typeFilter === "deleted"}" data-filter="deleted">Trash (${deletedList.length})</button>
    </div>

    <div id="act-list-slot" class="form-stack" style="gap:10px;"></div>

    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px;">
      <button type="button" class="btn btn-secondary btn-sm" id="act-export-csv" style="flex:1;">⬇ Export All CSV</button>
      ${
        monthKey !== "all" && periodTx.length > 0 && !isDeletedTab
          ? `<button type="button" class="btn btn-danger btn-sm" id="act-delete-month" style="flex:1;">Delete ${escapeHtml(formatMonthLabel(monthKey))}</button>`
          : ""
      }
    </div>
  `;

  renderActivityListOnly(container);

  // Wire shell events (kept stable across search typing)
  container.querySelector("#act-prev-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, -1);
    renderCurrentRoute();
  });

  container.querySelector("#act-next-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, 1);
    renderCurrentRoute();
  });

  container.querySelector("#act-month-label")?.addEventListener("click", () => {
    AppStore.selectedMonth = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : "all";
    renderCurrentRoute();
  });

  let searchTimer = null;
  container.querySelector("#act-search")?.addEventListener("input", (e) => {
    ActivityState.search = e.target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderActivityListOnly(container), 80);
  });

  container.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ActivityState.typeFilter = btn.getAttribute("data-filter");
      renderActivityView(container);
    });
  });

  container.querySelector("#act-export-csv")?.addEventListener("click", () => {
    if (
      exportTransactionsCsv(
        (AppStore.txData && AppStore.txData.transactions) || [],
        (AppStore.txData && AppStore.txData.bank_accounts) || []
      )
    ) {
      showToast("All transactions exported to CSV");
    }
  });

  container.querySelector("#act-delete-month")?.addEventListener("click", () => {
    openConfirmSheet(
      `Delete ${formatMonthLabel(monthKey)}?`,
      "All regular entries for this month will be moved to Trash (linked loan/fixed entries stay protected).",
      "Delete Month",
      async () => {
        const res = await apiFetch(`/api/transactions/month/${encodeURIComponent(monthKey)}`, {
          method: "DELETE",
        });
        AppStore.txData = res;
        renderActivityView(container);
        showToast(`Deleted ${res.deleted_count} entries`);
      }
    );
  });
}
