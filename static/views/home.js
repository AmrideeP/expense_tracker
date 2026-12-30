/* Home Dashboard View */

function buildDonutSvg(items, total, size = 140, strokeWidth = 18) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const cx = size / 2;
  const cy = size / 2;

  if (!items.length || total <= 0) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--surface-2)" stroke-width="${strokeWidth}" />
      </svg>
    `;
  }

  let offset = 0;
  const segments = items
    .map((item, idx) => {
      const pct = item.value / total;
      const dash = pct * circumference;
      const color = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
      const seg = `<circle
        cx="${cx}" cy="${cy}" r="${radius}"
        fill="none"
        stroke="${color}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${dash} ${circumference - dash}"
        stroke-dashoffset="${-offset}"
        transform="rotate(-90 ${cx} ${cy})"
        stroke-linecap="butt"
      />`;
      offset += dash;
      return seg;
    })
    .join("");

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--surface-2)" stroke-width="${strokeWidth}" />
      ${segments}
    </svg>
  `;
}

function renderTransactionRow(tx, showActions = false) {
  const meta = getCategoryMeta(tx.category, tx.type);
  const sign = tx.type === "income" ? "+" : tx.type === "expense" ? "-" : "";
  const isTransfer = tx.type === "transfer";
  const acctName = isTransfer
    ? `${AppStore.getAccountName(tx.account_id)} → ${AppStore.getAccountName(tx.to_account_id)}`
    : AppStore.getAccountName(tx.account_id);
  const subParts = [escapeHtml(tx.category)];
  if (acctName) subParts.push(escapeHtml(acctName));
  subParts.push(escapeHtml(formatFriendlyDate(tx.date)));
  const dateMonth = String(tx.date || "").slice(0, 7);
  const cycleMonth = getTxCycleMonth(tx);
  const cycleBadge =
    !isTransfer && cycleMonth && cycleMonth !== dateMonth
      ? ` <span class="joint-author-badge">${escapeHtml(formatShortMonthLabel(cycleMonth))} cycle</span>`
      : "";

  return `
    <div class="tx-item" data-tx-id="${escapeHtml(tx.id)}">
      <div class="tx-item-icon" style="background:${meta.bg};color:${meta.color};">${meta.emoji}</div>
      <div class="tx-item-body">
        <div class="tx-item-title">${escapeHtml(tx.description)}</div>
        <div class="tx-item-sub">${subParts.join(" · ")}${cycleBadge}</div>
      </div>
      <div class="tx-item-right">
        <div class="tx-amount tabular ${escapeHtml(tx.type)}">${sign}${formatCurrency(tx.amount)}</div>
        ${
          showActions
            ? `<div class="tx-row-actions">
                <button type="button" class="tx-action-btn" data-edit-tx="${escapeHtml(tx.id)}" aria-label="Edit transaction" title="Edit">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
                  </svg>
                </button>
                <button type="button" class="tx-delete-btn" data-delete-tx="${escapeHtml(tx.id)}" aria-label="Delete transaction" title="Delete">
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

function renderHomeView(container) {
  const data = AppStore.txData || { transactions: [] };
  const monthKey = AppStore.selectedMonth;
  const allTx = data.transactions || [];
  const summary = computeMonthRolloverSummary(allTx, monthKey);
  const sorted = [...summary.periodTx].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const opening = summary.opening_rollover;
  const income = summary.income;
  const expenses = summary.expenses;
  const balance = summary.closing_balance;
  const prevMonthLabel =
    monthKey === "all" ? "" : formatShortMonthLabel(shiftMonthKey(monthKey, -1));

  // Category breakdown for expenses
  const catMap = new Map();
  for (const t of sorted) {
    if (t.type !== "expense") continue;
    const key = t.category || "Other";
    catMap.set(key, (catMap.get(key) || 0) + Number(t.amount));
  }
  const catItems = Array.from(catMap.entries())
    .map(([name, value], idx) => ({
      name,
      value: roundMoney(value),
      color: getCategoryMeta(name, "expense").color || CHART_PALETTE[idx % CHART_PALETTE.length],
    }))
    .sort((a, b) => b.value - a.value);

  const budget = AppStore.monthlyBudget;
  let budgetHtml = "";
  if (monthKey !== "all") {
    if (budget > 0) {
      const pct = Math.min(100, Math.round((expenses / budget) * 100));
      const remaining = roundMoney(budget - expenses);
      budgetHtml = `
        <div class="hero-budget-bar">
          <div class="hero-budget-meta">
            <span>Monthly Budget · ${pct}% used</span>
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
          <span style="font-size:0.78rem;opacity:0.88;">Want a monthly spending target?</span>
          <button type="button" id="home-set-budget-btn" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:999px;padding:4px 10px;font-size:0.75rem;font-weight:700;cursor:pointer;">Set Budget</button>
        </div>
      `;
    }
  }

  const recent = sorted.slice(0, 5);

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="home-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="home-month-label" title="Tap to jump to current month">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="home-next-month" aria-label="Next month">›</button>
    </div>

    <section class="hero-card">
      <div class="hero-label">${monthKey === "all" ? "Total Net Balance" : `${escapeHtml(formatMonthLabel(monthKey))} Balance`}</div>
      <div class="hero-balance tabular">${formatCurrency(balance)}</div>
      ${
        monthKey !== "all"
          ? `<div class="rollover-pill tabular">↩ Rolled over from ${escapeHtml(prevMonthLabel)}: ${opening >= 0 ? "" : "-"}${formatCurrency(Math.abs(opening))}</div>`
          : ""
      }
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

    <section class="quick-actions" aria-label="Quick actions">
      <button type="button" class="quick-action-btn" data-qa="expense">
        <span class="quick-action-icon" style="background:var(--expense-soft);color:var(--expense);">💸</span>
        <span>Expense</span>
      </button>
      <button type="button" class="quick-action-btn" data-qa="income">
        <span class="quick-action-icon" style="background:var(--income-soft);color:var(--income);">💰</span>
        <span>Income</span>
      </button>
      <button type="button" class="quick-action-btn" data-qa="fixed">
        <span class="quick-action-icon" style="background:var(--primary-soft);color:var(--primary);">📅</span>
        <span>Fixed Bills</span>
      </button>
      <button type="button" class="quick-action-btn" data-qa="wishlist">
        <span class="quick-action-icon" style="background:var(--warning-soft);color:var(--warning);">❤️</span>
        <span>Wishlist</span>
      </button>
    </section>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">Spending by Category</h2>
        <button type="button" class="link-btn" id="home-to-stats">Details ›</button>
      </div>
      ${
        catItems.length
          ? `
            <div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">
              <div class="donut-svg-box" style="width:148px;height:148px;flex-shrink:0;">
                ${buildDonutSvg(catItems, expenses, 148, 15)}
                <div class="donut-center">
                  <span class="donut-center-label">Spent</span>
                  <span class="donut-center-value tabular" style="font-size:0.86rem;">${formatCurrency(expenses)}</span>
                </div>
              </div>
              <div style="flex:1;min-width:160px;display:flex;flex-direction:column;gap:8px;">
                ${catItems
                  .slice(0, 4)
                  .map((c) => {
                    const pct = expenses > 0 ? Math.round((c.value / expenses) * 100) : 0;
                    return `
                      <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.84rem;gap:8px;">
                        <span style="display:flex;align-items:center;gap:7px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          <span class="dot" style="background:${c.color};"></span>
                          ${escapeHtml(c.name)}
                        </span>
                        <span class="tabular" style="font-weight:700;flex-shrink:0;">${formatCurrency(c.value)} <span style="color:var(--muted);font-weight:500;">(${pct}%)</span></span>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `
          : `<div class="empty-state" style="padding:18px 8px;"><p style="margin:0;">No expenses recorded for this period yet.</p></div>`
      }
    </section>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">Recent Transactions</h2>
        <button type="button" class="link-btn" id="home-see-all">See All ›</button>
      </div>
      ${
        recent.length
          ? `<div class="tx-list">${recent.map((t) => renderTransactionRow(t, false)).join("")}</div>`
          : `
            <div class="empty-state" style="padding:22px 8px;">
              <div class="empty-state-emoji">✨</div>
              <p>No transactions yet. Tap <strong>+</strong> to add your first one!</p>
            </div>
          `
      }
    </section>
  `;

  // Wire events
  container.querySelector("#home-prev-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, -1);
    renderCurrentRoute();
  });

  container.querySelector("#home-next-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, 1);
    renderCurrentRoute();
  });

  container.querySelector("#home-month-label")?.addEventListener("click", () => {
    AppStore.selectedMonth = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : "all";
    renderCurrentRoute();
  });

  container.querySelector("#home-set-budget-btn")?.addEventListener("click", () => {
    openProfileSheet();
  });

  container.querySelector("#home-to-stats")?.addEventListener("click", () => navigateTo("stats"));
  container.querySelector("#home-see-all")?.addEventListener("click", () => navigateTo("activity"));

  container.querySelectorAll(".tx-item[data-tx-id]").forEach((row) => {
    row.style.cursor = "pointer";
    row.addEventListener("click", () => {
      const id = row.getAttribute("data-tx-id");
      const tx = allTx.find((t) => String(t.id) === String(id));
      if (tx) openAddTransactionSheet(tx.type, tx);
    });
  });

  container.querySelectorAll("[data-qa]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qa = btn.getAttribute("data-qa");
      if (qa === "expense" || qa === "income") {
        openAddTransactionSheet(qa);
      } else if (qa === "fixed") {
        AppStore.walletTab = "fixed";
        navigateTo("wallet");
      } else if (qa === "wishlist") {
        AppStore.walletTab = "wishlist";
        navigateTo("wallet");
      }
    });
  });
}
