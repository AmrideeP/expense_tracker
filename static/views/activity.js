/* Activity / Transactions View */

const ActivityState = {
  search: "",
  typeFilter: "all", // all | expense | income | withdrawal | deleted
};

function renderActivityView(container) {
  const data = AppStore.txData || { transactions: [], deleted: [] };
  const monthKey = AppStore.selectedMonth;
  const deletedList = data.deleted || [];
  const isDeletedTab = ActivityState.typeFilter === "deleted";

  const allTx = data.transactions || [];
  const periodTx =
    monthKey === "all"
      ? allTx
      : allTx.filter((t) => String(t.date || "").startsWith(monthKey));

  const query = ActivityState.search.trim().toLowerCase();

  let listItems = isDeletedTab ? deletedList : periodTx;
  if (!isDeletedTab && ActivityState.typeFilter !== "all") {
    listItems = listItems.filter((t) => t.type === ActivityState.typeFilter);
  }
  if (query) {
    listItems = listItems.filter((t) => {
      const acct = AppStore.getAccountName(t.account_id).toLowerCase();
      return (
        String(t.description || "").toLowerCase().includes(query) ||
        String(t.category || "").toLowerCase().includes(query) ||
        acct.includes(query)
      );
    });
  }

  const sorted = [...listItems].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  // Group by date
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
    listHtml = Array.from(groups.entries())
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

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="act-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="act-month-label">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="act-next-month" aria-label="Next month">›</button>
    </div>

    <div class="search-box">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      </svg>
      <input
        type="search"
        class="search-input"
        id="act-search"
        placeholder="Search description, category, account…"
        value="${escapeHtml(ActivityState.search)}"
      />
    </div>

    <div class="chips-row" role="tablist" aria-label="Filter transactions">
      <button type="button" class="chip ${ActivityState.typeFilter === "all" ? "active" : ""}" data-filter="all">All</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "expense" ? "active" : ""}" data-filter="expense">Expenses</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "income" ? "active" : ""}" data-filter="income">Income</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "withdrawal" ? "active" : ""}" data-filter="withdrawal">Cash</button>
      <button type="button" class="chip ${ActivityState.typeFilter === "deleted" ? "active" : ""}" data-filter="deleted">Trash (${deletedList.length})</button>
    </div>

    ${listHtml}

    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px;">
      <button type="button" class="btn btn-secondary btn-sm" id="act-export-csv" style="flex:1;">⬇ Export CSV</button>
      ${
        monthKey !== "all" && periodTx.length > 0 && !isDeletedTab
          ? `<button type="button" class="btn btn-danger btn-sm" id="act-delete-month" style="flex:1;">Delete ${escapeHtml(formatMonthLabel(monthKey))}</button>`
          : ""
      }
    </div>
  `;

  // Wire events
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

  const searchInput = container.querySelector("#act-search");
  searchInput?.addEventListener("input", (e) => {
    ActivityState.search = e.target.value;
    const caret = e.target.selectionStart;
    renderActivityView(container);
    const nextInput = container.querySelector("#act-search");
    if (nextInput) {
      nextInput.focus();
      if (caret !== null) nextInput.setSelectionRange(caret, caret);
    }
  });

  container.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ActivityState.typeFilter = btn.getAttribute("data-filter");
      renderActivityView(container);
    });
  });

  container.querySelector("#act-add-btn")?.addEventListener("click", () => {
    openAddTransactionSheet("expense");
  });

  container.querySelectorAll("[data-delete-tx]").forEach((btn) => {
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

  container.querySelectorAll("[data-restore-tx]").forEach((btn) => {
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

  container.querySelector("#act-clear-deleted")?.addEventListener("click", async () => {
    if (!deletedList.length) return;
    openConfirmSheet(
      "Empty Trash?",
      `Permanently delete all ${deletedList.length} trashed entries? This cannot be undone.`,
      "Empty Trash",
      async () => {
        const res = await apiFetch("/api/deleted", { method: "DELETE" });
        AppStore.txData = res;
        renderActivityView(container);
        showToast("Trash emptied");
      }
    );
  });

  container.querySelector("#act-export-csv")?.addEventListener("click", () => {
    exportTransactionsCsv((AppStore.txData && AppStore.txData.transactions) || []);
    showToast("CSV exported");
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
