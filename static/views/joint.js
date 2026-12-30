/* Joint Account View: Single Shared Savings Account with Automatic Monthly Rollover */

const JointUiState = {
  search: "",
  typeFilter: "all", // all | expense | income | deleted
  statsMode: "expense", // expense | income
};

function syncPersonalCachesAfterJointMutation() {
  AppStore.assetsData = null;
  if (AppStore.txData) {
    AppStore.refreshTransactions().catch(() => {});
  }
}

function shortAuthorName(fullName) {
  const s = String(fullName || "").trim();
  if (!s) return "";
  return s.split(/\s+/)[0];
}

function computeJointMemberBreakdown(transactions) {
  const map = new Map();
  for (const tx of transactions || []) {
    const key = shortAuthorName(tx.added_by_name) || "Unknown";
    const entry = map.get(key) || { name: key, income: 0, expense: 0, count: 0 };
    if (tx.type === "income") entry.income += Number(tx.amount);
    else if (tx.type === "expense") entry.expense += Number(tx.amount);
    entry.count += 1;
    map.set(key, entry);
  }
  return Array.from(map.values())
    .map((m) => ({
      ...m,
      income: roundMoney(m.income),
      expense: roundMoney(m.expense),
      net: roundMoney(m.income - m.expense),
    }))
    .sort((a, b) => b.income + b.expense - (a.income + a.expense));
}

function getJointTxAccountLabel(tx) {
  const acctId = String((tx && tx.account_id) || "").trim();
  if (!acctId) return "";
  if (acctId.toLowerCase() === "cash") return "Cash";
  const banks = (AppStore.txData && AppStore.txData.bank_accounts) || [];
  const own = banks.find((b) => String(b.id) === acctId);
  if (own) return own.name;
  const hh = AppStore.jointData && AppStore.jointData.household;
  if (hh && String(hh.linked_account_id || "").trim() === acctId && hh.linked_account_name) {
    return hh.linked_account_name;
  }
  return "";
}

function renderJointTransactionRow(tx, showActions = true) {
  const meta = getCategoryMeta(tx.category, tx.type);
  const sign = tx.type === "income" ? "+" : "-";
  const author = shortAuthorName(tx.added_by_name);
  const acctLabel = getJointTxAccountLabel(tx);

  return `
    <div class="tx-item" data-joint-tx-id="${escapeHtml(tx.id)}">
      <div class="tx-item-icon" style="background:${meta.bg};color:${meta.color};">${meta.emoji}</div>
      <div class="tx-item-body">
        <div class="tx-item-title">${escapeHtml(tx.description)}</div>
        <div class="tx-item-sub">
          <span>${escapeHtml(tx.category)}</span>
          ${acctLabel ? `<span>· ${escapeHtml(acctLabel)}</span>` : ""}
          ${author ? `<span class="joint-author-badge">by ${escapeHtml(author)}</span>` : ""}
        </div>
      </div>
      <div class="tx-item-right">
        <div class="tx-amount tabular ${escapeHtml(tx.type)}">${sign}${formatCurrency(tx.amount)}</div>
        ${
          showActions
            ? `<div class="tx-row-actions">
                <button type="button" class="tx-action-btn" data-edit-joint-tx="${escapeHtml(tx.id)}" aria-label="Edit joint entry" title="Edit">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
                  </svg>
                </button>
                <button type="button" class="tx-delete-btn" data-delete-joint-tx="${escapeHtml(tx.id)}" aria-label="Delete joint entry" title="Delete">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                  </svg>
                </button>
              </div>`
            : ""
        }
      </div>
    </div>
  `;
}

function renderJointListOnly(container, data) {
  const listSlot = container.querySelector("#joint-list-slot");
  if (!listSlot) return;

  const isDeletedTab = JointUiState.typeFilter === "deleted";
  const deletedList = data.deleted || [];
  let listItems = isDeletedTab ? deletedList : data.transactions || [];
  if (!isDeletedTab && JointUiState.typeFilter !== "all") {
    listItems = listItems.filter((t) => t.type === JointUiState.typeFilter);
  }
  const q = JointUiState.search.trim().toLowerCase();
  if (q) {
    listItems = listItems.filter(
      (t) =>
        String(t.description || "").toLowerCase().includes(q) ||
        String(t.category || "").toLowerCase().includes(q) ||
        String(t.added_by_name || "").toLowerCase().includes(q)
    );
  }
  const sorted = [...listItems].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  let listHtml = "";
  if (!sorted.length) {
    listHtml = `
      <div class="card empty-state">
        <div class="empty-state-emoji">${isDeletedTab ? "🗑️" : "🏠"}</div>
        <p>${isDeletedTab ? "No deleted joint entries." : "No entries for this period yet."}</p>
        ${
          !isDeletedTab
            ? `<button type="button" class="btn btn-primary btn-sm" id="joint-empty-add">+ Add Joint Entry</button>`
            : ""
        }
      </div>
    `;
  } else if (isDeletedTab) {
    listHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:0.8rem;color:var(--muted);">Deleted joint entries (auto-purged after 90 days)</span>
        <button type="button" class="btn btn-danger btn-sm" id="joint-clear-deleted">Empty Trash</button>
      </div>
      <div class="tx-list">
        ${sorted
          .map((tx) => {
            const meta = getCategoryMeta(tx.category, tx.type);
            const sign = tx.type === "income" ? "+" : "-";
            return `
              <div class="tx-item">
                <div class="tx-item-icon" style="background:${meta.bg};color:${meta.color};">${meta.emoji}</div>
                <div class="tx-item-body">
                  <div class="tx-item-title">${escapeHtml(tx.description)}</div>
                  <div class="tx-item-sub">${escapeHtml(tx.category)} · ${escapeHtml(formatFriendlyDate(tx.date))}</div>
                </div>
                <div class="tx-item-right">
                  <div class="tx-amount tabular ${escapeHtml(tx.type)}">${sign}${formatCurrency(tx.amount)}</div>
                  <button type="button" class="btn btn-secondary btn-sm" data-restore-joint="${escapeHtml(tx.id)}">Restore</button>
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
            ${items.map((t) => renderJointTransactionRow(t, true)).join("")}
          </div>
        </div>
      `
      )
      .join("");
  }

  listSlot.innerHTML = listHtml;

  listSlot.querySelector("#joint-empty-add")?.addEventListener("click", () => openAddJointTransactionSheet("expense"));

  listSlot.querySelectorAll("[data-edit-joint-tx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-edit-joint-tx");
      const all = (data.all_transactions || data.transactions || []);
      const tx = all.find((t) => String(t.id) === String(id));
      if (tx) openAddJointTransactionSheet(tx.type, tx);
    });
  });

  listSlot.querySelectorAll("[data-delete-joint-tx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-delete-joint-tx");
      try {
        const res = await apiFetch(
          `/api/joint/${encodeURIComponent(id)}?month=${encodeURIComponent(AppStore.selectedMonth)}`,
          { method: "DELETE" }
        );
        AppStore.jointData = res;
        syncPersonalCachesAfterJointMutation();
        renderJointHomeView(container);
        showToast("Joint entry moved to Trash", false, {
          label: "Undo",
          onClick: async () => {
            try {
              const undoRes = await apiFetch("/api/joint/undo", {
                method: "POST",
                body: JSON.stringify({ month: AppStore.selectedMonth }),
              });
              AppStore.jointData = undoRes;
              syncPersonalCachesAfterJointMutation();
              renderCurrentRoute();
              showToast("Joint entry restored");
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

  listSlot.querySelectorAll("[data-restore-joint]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-restore-joint");
      try {
        const res = await apiFetch(`/api/joint/restore/${encodeURIComponent(id)}`, {
          method: "POST",
          body: JSON.stringify({ month: AppStore.selectedMonth }),
        });
        AppStore.jointData = res;
        syncPersonalCachesAfterJointMutation();
        renderJointHomeView(container);
        showToast("Joint entry restored");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  listSlot.querySelector("#joint-clear-deleted")?.addEventListener("click", () => {
    if (!deletedList.length) return;
    openConfirmSheet(
      "Empty Joint Trash?",
      `Permanently delete all ${deletedList.length} trashed joint entries? This cannot be undone.`,
      "Empty Trash",
      async () => {
        const res = await apiFetch(
          `/api/joint/deleted?month=${encodeURIComponent(AppStore.selectedMonth)}`,
          { method: "DELETE" }
        );
        AppStore.jointData = res;
        renderJointHomeView(container);
        showToast("Joint trash emptied");
      }
    );
  });
}

function getOrRecomputeJointData(monthKey) {
  if (!AppStore.jointData || !AppStore.jointData.linked) return null;
  if (AppStore.jointData.month === monthKey) return AppStore.jointData;
  if (typeof window.recomputeJointSummary === "function") {
    AppStore.jointData = window.recomputeJointSummary(AppStore.jointData, monthKey);
    return AppStore.jointData;
  }
  return null;
}

async function renderJointHomeView(container) {
  const monthKey = AppStore.selectedMonth;
  let data = getOrRecomputeJointData(monthKey);
  if (!data) {
    container.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading Joint Account…</p></div>`;
    try {
      data = await AppStore.loadJoint(monthKey);
    } catch (err) {
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-emoji">⚠️</div>
          <p style="margin:0 0 12px;">Failed to load Joint Account: ${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary btn-sm" id="joint-retry-btn">Try Again</button>
        </div>
      `;
      container.querySelector("#joint-retry-btn")?.addEventListener("click", () => renderJointHomeView(container));
      return;
    }
  }

  if (!data.linked) {
    container.innerHTML = `
      <div class="card empty-state">
        <div class="empty-state-emoji">🏠</div>
        <h3 style="margin:0 0 8px;">No Joint Account Linked</h3>
        <p>Ask your household admin to add your account to <code>household_members</code> in Supabase.</p>
      </div>
    `;
    return;
  }

  const prevMonthLabel =
    monthKey === "all" ? "" : formatShortMonthLabel(shiftMonthKey(monthKey, -1));
  const opening = Number(data.opening_rollover || 0);
  const income = Number(data.month_income || 0);
  const expenses = Number(data.month_expenses || 0);
  const balance = Number(data.closing_balance || 0);
  const budget = Number((data.household && data.household.monthly_budget) || 0);
  const deletedList = data.deleted || [];

  let budgetHtml = "";
  if (monthKey !== "all") {
    if (budget > 0) {
      const pct = Math.min(100, Math.round((expenses / budget) * 100));
      const remaining = roundMoney(budget - expenses);
      budgetHtml = `
        <div class="hero-budget-bar">
          <div class="hero-budget-meta">
            <span>Joint Budget · ${pct}% used</span>
            <span class="tabular">${remaining >= 0 ? `${formatCurrency(remaining)} left` : `${formatCurrency(Math.abs(remaining))} over`}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;${remaining < 0 ? "background:#fca5a5;" : ""}"></div>
          </div>
        </div>
      `;
    } else {
      budgetHtml = `
        <div class="hero-budget-bar" style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:0.78rem;opacity:0.88;">Track a monthly limit for this joint account?</span>
          <button type="button" id="joint-budget-btn" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:999px;padding:4px 10px;font-size:0.75rem;font-weight:700;cursor:pointer;">Set Limit</button>
        </div>
      `;
    }
  }

  const memberSplits = computeJointMemberBreakdown(data.transactions || []);
  const splitHtml =
    memberSplits.length > 1
      ? `
        <section class="card" style="padding:14px 16px;">
          <div class="section-header" style="margin-bottom:8px;">
            <h2 class="section-title" style="font-size:0.92rem;">Member Contributions</h2>
          </div>
          <div class="member-split-list">
            ${memberSplits
              .map(
                (m) => `
              <div class="member-split-row">
                <span style="font-weight:700;">${escapeHtml(m.name)}</span>
                <span class="tabular" style="font-size:0.8rem;color:var(--muted);">
                  <span style="color:var(--income);">+${formatCurrency(m.income)}</span> ·
                  <span style="color:var(--expense);">-${formatCurrency(m.expense)}</span>
                </span>
              </div>
            `
              )
              .join("")}
          </div>
        </section>
      `
      : "";

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="joint-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="joint-month-label" title="Tap to toggle All Time">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="joint-next-month" aria-label="Next month">›</button>
    </div>

    <section class="hero-card joint-hero">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <span class="hero-label">${escapeHtml((data.household && data.household.name) || "Joint Account")} Balance</span>
        <button type="button" id="joint-edit-settings" style="background:rgba(255,255,255,0.16);border:none;color:#fff;border-radius:999px;padding:3px 10px;font-size:0.72rem;font-weight:700;cursor:pointer;">Edit</button>
      </div>
      <div class="hero-balance tabular">${formatCurrency(balance)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:${monthKey !== "all" || (data.household && data.household.linked_account_name) ? "12px" : "0"};">
        ${
          monthKey !== "all"
            ? `<div class="rollover-pill tabular" style="margin-bottom:0;">↩ Rolled over from ${escapeHtml(prevMonthLabel)}: ${opening >= 0 ? "" : "-"}${formatCurrency(Math.abs(opening))}</div>`
            : ""
        }
        ${
          data.household && data.household.linked_account_name
            ? `<div class="rollover-pill" style="margin-bottom:0;">🏦 ${escapeHtml(data.household.linked_account_name)}</div>`
            : ""
        }
      </div>
      <div class="hero-stats">
        <div class="hero-stat-pill">
          <div class="hero-stat-label">↓ Income</div>
          <div class="hero-stat-value tabular">+${formatCurrency(income)}</div>
        </div>
        <div class="hero-stat-pill">
          <div class="hero-stat-label">↑ Expenses</div>
          <div class="hero-stat-value tabular">-${formatCurrency(expenses)}</div>
        </div>
      </div>
      ${budgetHtml}
    </section>

    ${splitHtml}

    <div class="search-box">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      </svg>
      <input
        type="search"
        class="search-input"
        id="joint-search"
        placeholder="Search description, category, or person…"
        aria-label="Search joint entries"
        value="${escapeHtml(JointUiState.search)}"
      />
    </div>

    <div class="chips-row" role="tablist" aria-label="Filter joint entries">
      <button type="button" class="chip ${JointUiState.typeFilter === "all" ? "active" : ""}" role="tab" aria-selected="${JointUiState.typeFilter === "all"}" data-jfilter="all">All</button>
      <button type="button" class="chip ${JointUiState.typeFilter === "expense" ? "active" : ""}" role="tab" aria-selected="${JointUiState.typeFilter === "expense"}" data-jfilter="expense">Expenses</button>
      <button type="button" class="chip ${JointUiState.typeFilter === "income" ? "active" : ""}" role="tab" aria-selected="${JointUiState.typeFilter === "income"}" data-jfilter="income">Income</button>
      <button type="button" class="chip ${JointUiState.typeFilter === "deleted" ? "active" : ""}" role="tab" aria-selected="${JointUiState.typeFilter === "deleted"}" data-jfilter="deleted">Trash (${deletedList.length})</button>
    </div>

    <div id="joint-list-slot" class="form-stack" style="gap:10px;"></div>

    <div style="display:flex;gap:10px;margin-top:4px;">
      <button type="button" class="btn btn-secondary btn-sm" id="joint-export-csv" style="flex:1;">⬇ Export All Joint CSV</button>
    </div>
  `;

  renderJointListOnly(container, data);

  // Events
  container.querySelector("#joint-prev-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, -1);
    renderJointHomeView(container);
  });

  container.querySelector("#joint-next-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, 1);
    renderJointHomeView(container);
  });

  container.querySelector("#joint-month-label")?.addEventListener("click", () => {
    AppStore.selectedMonth = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : "all";
    renderJointHomeView(container);
  });

  container.querySelector("#joint-budget-btn")?.addEventListener("click", () => openJointBudgetSheet(data));
  container.querySelector("#joint-edit-settings")?.addEventListener("click", () => openJointBudgetSheet(data));

  let searchTimer = null;
  container.querySelector("#joint-search")?.addEventListener("input", (e) => {
    JointUiState.search = e.target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderJointListOnly(container, AppStore.jointData || data), 80);
  });

  container.querySelectorAll("[data-jfilter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      JointUiState.typeFilter = btn.getAttribute("data-jfilter");
      renderJointHomeView(container);
    });
  });

  container.querySelector("#joint-export-csv")?.addEventListener("click", () => {
    if (exportJointCsv(data.all_transactions || [])) {
      showToast("Joint CSV exported");
    }
  });
}

async function renderJointStatsView(container) {
  const monthKey = AppStore.selectedMonth;
  let data = getOrRecomputeJointData(monthKey);
  if (!data) {
    container.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
    try {
      data = await AppStore.loadJoint(monthKey);
    } catch (err) {
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-emoji">⚠️</div>
          <p style="margin:0 0 12px;">Failed to load Joint Statistics: ${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary btn-sm" id="jstats-retry-btn">Try Again</button>
        </div>
      `;
      container.querySelector("#jstats-retry-btn")?.addEventListener("click", () => renderJointStatsView(container));
      return;
    }
  }

  const periodTx = data.transactions || [];
  const mode = JointUiState.statsMode;
  const map = new Map();
  for (const t of periodTx) {
    if (t.type !== mode) continue;
    const cat = t.category || "Other";
    map.set(cat, (map.get(cat) || 0) + Number(t.amount));
  }
  const items = Array.from(map.entries())
    .map(([name, value], idx) => {
      const meta = getCategoryMeta(name, mode);
      return {
        name,
        emoji: meta.emoji,
        color: meta.color || CHART_PALETTE[idx % CHART_PALETTE.length],
        value: roundMoney(value),
      };
    })
    .sort((a, b) => b.value - a.value);

  const total = roundMoney(items.reduce((s, i) => s + i.value, 0));
  const memberSplits = computeJointMemberBreakdown(periodTx);

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="jstats-prev" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="jstats-label">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="jstats-next" aria-label="Next month">›</button>
    </div>

    <div class="segmented" role="tablist" aria-label="Joint stats breakdown type">
      <button type="button" class="segmented-btn ${mode === "expense" ? "active" : ""}" role="tab" aria-selected="${mode === "expense"}" data-jstats-mode="expense">Expenses</button>
      <button type="button" class="segmented-btn ${mode === "income" ? "active" : ""}" role="tab" aria-selected="${mode === "income"}" data-jstats-mode="income">Income</button>
    </div>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">Joint ${mode === "income" ? "Income" : "Spending"} by Category</h2>
      </div>
      ${
        items.length
          ? `
            <div class="donut-wrap">
              <div class="donut-svg-box">
                ${buildDonutSvg(items, total, 200, 24)}
                <div class="donut-center">
                  <span class="donut-center-label">Total</span>
                  <span class="donut-center-value tabular">${formatCurrency(total)}</span>
                </div>
              </div>
              <div class="breakdown-list">
                ${items
                  .map((item) => {
                    const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
                    return `
                      <div class="breakdown-row">
                        <div class="breakdown-top">
                          <span class="breakdown-name">
                            <span>${item.emoji}</span>
                            <span>${escapeHtml(item.name)}</span>
                          </span>
                          <span class="tabular" style="font-weight:700;">
                            ${formatCurrency(item.value)}
                            <span style="color:var(--muted);font-weight:500;"> (${pct}%)</span>
                          </span>
                        </div>
                        <div class="progress-track-surface">
                          <div class="progress-fill-primary" style="width:${pct}%;background:${item.color};"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `
          : `<div class="empty-state"><div class="empty-state-emoji">📊</div><p>No joint ${mode} entries for this period.</p></div>`
      }
    </section>

    ${
      memberSplits.length
        ? `
          <section class="card">
            <div class="section-header">
              <h2 class="section-title">By Member</h2>
            </div>
            <div class="member-split-list">
              ${memberSplits
                .map(
                  (m) => `
                <div class="member-split-row">
                  <span style="font-weight:700;">${escapeHtml(m.name)} <span style="font-weight:500;color:var(--muted);font-size:0.78rem;">(${m.count})</span></span>
                  <span class="tabular" style="font-size:0.84rem;">
                    <span style="color:var(--income);">+${formatCurrency(m.income)}</span> ·
                    <span style="color:var(--expense);">-${formatCurrency(m.expense)}</span>
                  </span>
                </div>
              `
                )
                .join("")}
            </div>
          </section>
        `
        : ""
    }

    <section class="card" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      <div>
        <div class="field-label" style="margin-bottom:2px;">Opening Rollover</div>
        <div class="tabular" style="font-size:1.15rem;font-weight:800;">${formatCurrency(data.opening_rollover || 0)}</div>
      </div>
      <div>
        <div class="field-label" style="margin-bottom:2px;">Closing Balance</div>
        <div class="tabular" style="font-size:1.15rem;font-weight:800;color:var(--income);">${formatCurrency(data.closing_balance || 0)}</div>
      </div>
    </section>
  `;

  container.querySelector("#jstats-prev")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, -1);
    renderJointStatsView(container);
  });
  container.querySelector("#jstats-next")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, 1);
    renderJointStatsView(container);
  });
  container.querySelector("#jstats-label")?.addEventListener("click", () => {
    AppStore.selectedMonth = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : "all";
    renderJointStatsView(container);
  });
  container.querySelectorAll("[data-jstats-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      JointUiState.statsMode = btn.getAttribute("data-jstats-mode");
      renderJointStatsView(container);
    });
  });
}

async function openJointBudgetSheet(jointData) {
  const household = (jointData && jointData.household) || jointData || {};
  const currentName = household.name || "Joint Account";
  const currentBudget = Number(household.monthly_budget) || 0;
  const currentDisplayName = (jointData && jointData.display_name) || (AppStore.profile && AppStore.profile.name) || "";
  const members = (jointData && Array.isArray(jointData.members) && jointData.members) || [];
  const currentUserId = (jointData && jointData.current_user_id) || "";
  const linkedId = String(household.linked_account_id || "").trim();
  const linkedOwnerId = String(household.linked_account_owner_id || "").trim();
  const linkedName = String(household.linked_account_name || "").trim();

  await AppStore.ensurePersonalLoaded().catch(() => null);
  const banks = sortBankAccounts(AppStore.txData && AppStore.txData.bank_accounts);
  const defaultBank = banks.find((b) => b.is_default) || null;
  const linkedByOtherMember = Boolean(
    linkedId && linkedOwnerId && currentUserId && linkedOwnerId !== currentUserId
  );
  const ownerMember = linkedByOtherMember
    ? members.find((m) => String(m.user_id) === linkedOwnerId)
    : null;
  const ownerLabel = shortAuthorName(ownerMember && ownerMember.display_name) || "member";
  const ownLinkedFound = !linkedByOtherMember && linkedId && banks.some((b) => String(b.id) === linkedId);
  const initialAcctValue = linkedByOtherMember
    ? "__keep__"
    : ownLinkedFound
    ? linkedId
    : !linkedId && defaultBank
    ? String(defaultBank.id)
    : "none";

  openSheet("Joint Account Settings", (body) => {
    body.innerHTML = `
      <form id="joint-settings-form" class="form-stack">
        <div>
          <label class="field-label" for="js-name">Account Name</label>
          <input class="input" id="js-name" required maxlength="60" value="${escapeHtml(currentName)}" />
        </div>
        <div>
          <label class="field-label" for="js-display-name">Your Display Name in Joint Account</label>
          <input class="input" id="js-display-name" maxlength="60" value="${escapeHtml(currentDisplayName)}" placeholder="e.g. Amrideep" />
        </div>
        <div>
          <label class="field-label" for="js-budget">Monthly Spending Limit (₹, optional)</label>
          <input class="input tabular" id="js-budget" inputmode="decimal" value="${currentBudget ? formatIndianInput(String(currentBudget)) : ""}" placeholder="e.g. 15,000" />
        </div>
        <div>
          <label class="field-label" for="js-linked-acct">Linked Personal Bank Account</label>
          <select class="select" id="js-linked-acct">
            ${
              linkedByOtherMember
                ? `<option value="__keep__" selected>${escapeHtml(linkedName || "Linked Bank")} (linked by ${escapeHtml(ownerLabel)})</option>`
                : ""
            }
            ${banks
              .map(
                (b) =>
                  `<option value="${escapeHtml(b.id)}" ${initialAcctValue === String(b.id) ? "selected" : ""}>${escapeHtml(b.name)}${b.is_default ? " (Default)" : ""} — ${escapeHtml(formatCurrency(b.amount))}</option>`
              )
              .join("")}
            <option value="none" ${initialAcctValue === "none" ? "selected" : ""}>None (Don't adjust any bank account)</option>
          </select>
          <p style="margin:6px 0 0;font-size:0.76rem;color:var(--muted);">
            New, edited, and deleted joint entries adjust this bank balance automatically — without adding entries to Personal. Past entries stay untouched.
          </p>
        </div>
        ${
          members.length
            ? `
              <div>
                <span class="field-label">Household Members (${members.length})</span>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${members
                    .map(
                      (m) => `<span class="badge">${escapeHtml(m.display_name || "Member")}</span>`
                    )
                    .join("")}
                </div>
              </div>
            `
            : ""
        }
        <button type="submit" class="btn btn-primary btn-block">Save Joint Settings</button>
      </form>
    `;
    const budgetEl = body.querySelector("#js-budget");
    const acctEl = body.querySelector("#js-linked-acct");
    attachIndianCommaFormatter(budgetEl);

    body.querySelector("#joint-settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawBudget = budgetEl.value.trim();
      const budgetNum = rawBudget ? parseIndianNumber(rawBudget) : 0;
      if (rawBudget && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
        showToast("Enter a valid monthly limit", true);
        return;
      }
      const chosenAcct = acctEl ? String(acctEl.value || "").trim() : "__keep__";
      const payload = {
        name: body.querySelector("#js-name").value.trim(),
        display_name: body.querySelector("#js-display-name").value.trim(),
        monthly_budget: budgetNum > 0 ? roundMoney(budgetNum) : 0,
        month: AppStore.selectedMonth,
      };
      if (chosenAcct !== "__keep__") {
        payload.linked_account_id = chosenAcct;
      }
      try {
        const res = await apiFetch("/api/joint/budget", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        AppStore.jointData = res;
        closeSheet();
        renderCurrentRoute();
        showToast("Joint account settings saved");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

async function openAddJointTransactionSheet(initialType = "expense", existing = null) {
  const isEdit = Boolean(existing);
  const jointData = AppStore.jointData || {};
  const household = jointData.household || {};
  const linkedId = String(household.linked_account_id || "").trim();
  const linkedName = String(household.linked_account_name || "").trim();

  await AppStore.ensurePersonalLoaded().catch(() => null);
  const banks = sortBankAccounts(AppStore.txData && AppStore.txData.bank_accounts);
  const defaultBank = banks.find((b) => b.is_default) || banks[0] || null;
  const householdInOwnBanks = linkedId && banks.some((b) => String(b.id) === linkedId);
  const showSharedBankChip = Boolean(linkedId && !householdInOwnBanks);

  const accountChoices = [
    ...(showSharedBankChip
      ? [{ id: linkedId, label: linkedName || "Linked Bank", icon: "🏦" }]
      : []),
    ...banks.map((b) => ({ id: String(b.id), label: b.name, icon: "🏦" })),
    { id: "cash", label: "Cash", icon: "💵" },
  ];

  let txType = isEdit ? (existing.type === "income" ? "income" : "expense") : initialType === "income" ? "income" : "expense";
  let selectedCategory = isEdit ? existing.category || "Other" : txType === "income" ? "Contribution" : "Groceries";
  let selectedDate = isEdit ? existing.date || getLocalTodayIso() : getLocalTodayIso();
  let selectedAccount = isEdit
    ? String(existing.account_id || "").trim() || "__keep__"
    : linkedId || (defaultBank ? String(defaultBank.id) : "cash");
  let descriptionDraft = isEdit ? existing.description || "" : "";
  let amountDraft = isEdit ? formatIndianInput(String(existing.amount || "")) : "";

  openSheet(isEdit ? "Edit Joint Entry" : "Add Joint Entry", (body) => {
    function renderContent() {
      const cats =
        txType === "income"
          ? [
              { name: "Contribution", emoji: "🤝", color: "#0d9488", bg: "rgba(13, 148, 136, 0.14)" },
              { name: "Opening Balance", emoji: "↩️", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)" },
              { name: "Interest", emoji: "🪙", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" },
              { name: "Refund", emoji: "✨", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
            ]
          : EXPENSE_CATEGORIES;

      const todayIso = getLocalTodayIso();
      const yestIso = getYesterdayIso();

      body.innerHTML = `
        <form id="add-joint-form" class="form-stack">
          <div class="segmented" role="tablist">
            <button type="button" class="segmented-btn ${txType === "expense" ? "active" : ""}" role="tab" aria-selected="${txType === "expense"}" data-jtxtype="expense">Expense</button>
            <button type="button" class="segmented-btn ${txType === "income" ? "active" : ""}" role="tab" aria-selected="${txType === "income"}" data-jtxtype="income">Income</button>
          </div>

          <div class="amount-hero-wrap">
            <div class="amount-hero-row">
              <span class="amount-currency">₹</span>
              <input type="text" inputmode="decimal" id="jtx-amount" class="amount-hero-input" value="${escapeHtml(amountDraft)}" placeholder="0.00" required autocomplete="off" />
            </div>
            <div class="preset-row">
              <button type="button" class="preset-chip" data-jadd-amt="100">+₹100</button>
              <button type="button" class="preset-chip" data-jadd-amt="500">+₹500</button>
              <button type="button" class="preset-chip" data-jadd-amt="1000">+₹1,000</button>
            </div>
          </div>

          <div>
            <span class="field-label">Category</span>
            <div class="cat-grid">
              ${cats
                .map(
                  (c) => `
                <button type="button" class="cat-tile ${selectedCategory === c.name ? "active" : ""}" data-jcat-pick="${escapeHtml(c.name)}">
                  <span class="cat-tile-emoji" style="background:${c.bg};">${c.emoji}</span>
                  <span>${escapeHtml(c.name)}</span>
                </button>
              `
                )
                .join("")}
            </div>
            <input type="text" class="input" id="jtx-cat-custom" value="${escapeHtml(selectedCategory)}" placeholder="Or type custom category" style="margin-top:8px;" required />
          </div>

          <div>
            <label class="field-label" for="jtx-desc">Description</label>
            <input type="text" class="input" id="jtx-desc" value="${escapeHtml(descriptionDraft)}" placeholder="${txType === "income" ? "e.g. Monthly transfer" : "e.g. Vegetables & milk"}" required />
          </div>

          <div>
            <span class="field-label">${txType === "income" ? "Received In" : "Paid From"}</span>
            <div class="chips-row">
              ${
                isEdit && selectedAccount === "__keep__"
                  ? `<button type="button" class="chip active" data-jacct-pick="__keep__">Unlinked</button>`
                  : ""
              }
              ${accountChoices
                .map(
                  (c) => `
                <button type="button" class="chip ${selectedAccount === c.id ? "active" : ""}" data-jacct-pick="${escapeHtml(c.id)}">
                  ${c.icon} ${escapeHtml(c.label)}
                </button>
              `
                )
                .join("")}
            </div>
          </div>

          <div>
            <span class="field-label">Date</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="chip ${selectedDate === todayIso ? "active" : ""}" data-jdate-pick="${todayIso}">Today</button>
              <button type="button" class="chip ${selectedDate === yestIso ? "active" : ""}" data-jdate-pick="${yestIso}">Yesterday</button>
              <input type="date" class="input" id="jtx-date" value="${escapeHtml(selectedDate)}" style="flex:1;min-height:38px;padding:6px 10px;" required />
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-block" id="jtx-submit-btn">
            ${isEdit ? "Save Changes" : `Add Joint ${txType === "income" ? "Income" : "Expense"}`}
          </button>
        </form>
      `;

      const amtEl = body.querySelector("#jtx-amount");
      const descEl = body.querySelector("#jtx-desc");
      attachIndianCommaFormatter(amtEl);
      amtEl?.addEventListener("input", (e) => {
        amountDraft = e.target.value;
      });
      descEl?.addEventListener("input", (e) => {
        descriptionDraft = e.target.value;
      });
      if (!isEdit) setTimeout(() => amtEl?.focus(), 60);

      body.querySelectorAll("[data-jtxtype]").forEach((btn) => {
        btn.addEventListener("click", () => {
          txType = btn.getAttribute("data-jtxtype");
          selectedCategory = txType === "income" ? "Contribution" : "Groceries";
          renderContent();
        });
      });

      body.querySelectorAll("[data-jadd-amt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const delta = Number(btn.getAttribute("data-jadd-amt"));
          const current = parseIndianNumber(amtEl.value) || 0;
          amountDraft = formatIndianInput(String(roundMoney(current + delta)));
          amtEl.value = amountDraft;
        });
      });

      body.querySelectorAll("[data-jcat-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedCategory = btn.getAttribute("data-jcat-pick");
          body.querySelector("#jtx-cat-custom").value = selectedCategory;
          body.querySelectorAll("[data-jcat-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-jcat-pick") === selectedCategory)
          );
        });
      });

      body.querySelector("#jtx-cat-custom")?.addEventListener("input", (e) => {
        selectedCategory = e.target.value;
      });

      body.querySelectorAll("[data-jacct-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedAccount = btn.getAttribute("data-jacct-pick");
          body.querySelectorAll("[data-jacct-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-jacct-pick") === selectedAccount)
          );
        });
      });

      const dateEl = body.querySelector("#jtx-date");
      body.querySelectorAll("[data-jdate-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedDate = btn.getAttribute("data-jdate-pick");
          dateEl.value = selectedDate;
          body.querySelectorAll("[data-jdate-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-jdate-pick") === selectedDate)
          );
        });
      });
      dateEl?.addEventListener("change", (e) => {
        selectedDate = e.target.value;
      });

      body.querySelector("#add-joint-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const amount = parseIndianNumber(amtEl.value);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast("Enter an amount greater than 0", true);
          amtEl.focus();
          return;
        }
        const category = body.querySelector("#jtx-cat-custom").value.trim() || "Other";
        const description = descEl.value.trim();
        if (!description) {
          showToast("Description is required", true);
          return;
        }

        const submitBtn = body.querySelector("#jtx-submit-btn");
        submitBtn.disabled = true;
        try {
          const entryDate = dateEl.value || getLocalTodayIso();
          const url = isEdit
            ? `/api/joint/update/${encodeURIComponent(existing.id)}`
            : "/api/joint";
          const res = await apiFetch(url, {
            method: "POST",
            body: JSON.stringify({
              type: txType,
              amount,
              category,
              description,
              date: entryDate,
              account_id: selectedAccount,
              month: AppStore.selectedMonth,
              added_by_name:
                (AppStore.jointData && AppStore.jointData.display_name) ||
                (AppStore.profile && AppStore.profile.name) ||
                "",
            }),
          });
          AppStore.jointData = res;
          syncPersonalCachesAfterJointMutation();
          closeSheet();
          renderCurrentRoute();
          const entryMonth = entryDate.slice(0, 7);
          if (AppStore.selectedMonth !== "all" && entryMonth && entryMonth !== AppStore.selectedMonth) {
            showToast(
              isEdit ? `Saved in ${formatMonthLabel(entryMonth)}` : `Added to ${formatMonthLabel(entryMonth)}`,
              false,
              {
                label: "View",
                onClick: () => {
                  AppStore.selectedMonth = entryMonth;
                  renderCurrentRoute();
                },
              }
            );
          } else {
            showToast(isEdit ? "Joint entry updated!" : "Joint entry added!");
          }
        } catch (err) {
          showToast(err.message, true);
          submitBtn.disabled = false;
        }
      });
    }

    renderContent();
  });
}
