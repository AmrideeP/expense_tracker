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
  const offBudgetBadge =
    tx.type === "expense" && tx.include_in_budget === false
      ? ` <span class="joint-author-badge">Off budget</span>`
      : "";

  return `
    <div class="tx-item" data-tx-id="${escapeHtml(tx.id)}">
      <div class="tx-item-icon" style="background:${meta.bg};color:${meta.color};">${meta.emoji}</div>
      <div class="tx-item-body">
        <div class="tx-item-title">${escapeHtml(tx.description)}</div>
        <div class="tx-item-sub">${subParts.join(" · ")}${cycleBadge}${offBudgetBadge}</div>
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
  const budgetExpenses = Number(summary.budget_expenses ?? expenses);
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
      const pct = Math.min(100, Math.round((budgetExpenses / budget) * 100));
      const remaining = roundMoney(budget - budgetExpenses);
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

  function computeAssetsCardValues(assetsData) {
    if (!assetsData) return null;
    const banks = Array.isArray(assetsData.bank_accounts) ? assetsData.bank_accounts : [];
    const investments = Array.isArray(assetsData.investments) ? assetsData.investments : [];
    const bankTotal = Number(
      assetsData.bank_total ?? roundMoney(banks.reduce((s, b) => s + Number(b.amount || 0), 0))
    );
    const investmentsTotal = Number(
      assetsData.investments_total ?? roundMoney(investments.reduce((s, a) => s + Number(a.amount || 0), 0))
    );
    const totalAssets = Number(assetsData.total_assets ?? roundMoney(bankTotal + investmentsTotal));
    return {
      totalAssets,
      bankTotal,
      investmentsTotal,
      bankCount: banks.length,
      investmentCount: investments.length,
    };
  }

  function computeDebtCardValues(debtsData) {
    if (!debtsData) return null;
    const debts = Array.isArray(debtsData.debts) ? debtsData.debts : [];
    const totalDue = Number(
      debtsData.total_due ?? roundMoney(debts.reduce((s, d) => s + Number(d.total_due || 0), 0))
    );
    const totalInterest = roundMoney(
      debts.reduce((s, d) => {
        if (d.monthly_interest !== undefined && d.monthly_interest !== null) {
          return s + Math.max(0, Number(d.monthly_interest || 0));
        }
        return s + Math.max(0, Number(d.total_due || 0) * (Number(d.roi || 0) / 12 / 100));
      }, 0)
    );
    const largestLoan = debts.reduce((max, d) => Math.max(max, Number(d.total_due || 0)), 0);
    return {
      totalDue,
      totalInterest,
      largestLoan: roundMoney(largestLoan),
      loanCount: debts.length,
    };
  }

  const assetsSnap = computeAssetsCardValues(AppStore.assetsData);
  const debtSnap = computeDebtCardValues(AppStore.debtsData);
  const fmtOrDash = (val) => (val === null ? "—" : formatCurrency(val));
  const initialBanks = sortBankAccounts(
    (AppStore.assetsData && AppStore.assetsData.bank_accounts) || data.bank_accounts || []
  );
  const defaultBank = initialBanks.find((b) => b.is_default) || initialBanks[0] || null;
  const gauge =
    monthKey === "all"
      ? { hasBudget: false, remainingPct: 0, tone: "none" }
      : computeBudgetGaugeState(budgetExpenses, budget);
  const waterWidthPct = !gauge.hasBudget
    ? 0
    : gauge.remainingPct <= 0
      ? 0
      : gauge.remainingPct >= 99
        ? 100
        : Math.max(0, gauge.remainingPct - 3);
  const showWaves = gauge.hasBudget && gauge.remainingPct > 0 && gauge.remainingPct < 99;
  const ambientBubblesHtml = gauge.hasBudget && gauge.remainingPct > 0
    ? [
        [6, 7, 3.4, 0],
        [14, 4, 2.9, 1.1],
        [23, 8, 4.1, 0.4],
        [34, 5, 3.2, 1.8],
        [45, 6, 3.8, 0.9],
        [56, 9, 4.5, 0.2],
        [65, 5, 3.0, 2.1],
        [74, 7, 3.7, 0.7],
        [83, 4, 2.8, 1.5],
        [90, 6, 3.5, 2.4],
        [95, 5, 3.1, 0.6],
        [29, 6, 3.9, 2.6],
      ]
        .map(
          ([left, size, dur, delay]) =>
            `<span class="tank-bubble" style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;"></span>`
        )
        .join("")
    : "";

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="home-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="home-month-label" title="Tap to jump to current month">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="home-next-month" aria-label="Next month">›</button>
    </div>

    <div class="hero-carousel-wrap">
      <div class="hero-carousel" id="home-hero-carousel" role="region" aria-label="Summary cards">
        <section class="hero-card hero-carousel-slide" data-slide-index="0">
          <div>
            ${
              defaultBank
                ? `<button type="button" class="bank-tank tone-${gauge.tone}" id="hc-default-bank-pill" aria-label="${escapeHtml(defaultBank.name)} Balance — tap to splash waves" title="${gauge.hasBudget ? `${gauge.remainingPct}% budget left · Tap to splash` : "Tap to view"}">
                    ${
                      gauge.hasBudget
                        ? `<svg class="sand-grains-svg" id="hc-sand-grains" viewBox="0 0 500 96" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg>
                          <span class="bank-tank-water" id="hc-water-level" style="width:${waterWidthPct}%;">
                            <span class="bank-tank-fill" id="hc-water-fill">${ambientBubblesHtml}</span>
                            <span class="bank-tank-waves-wrap${showWaves ? "" : " is-hidden"}" id="hc-waves-wrap">
                              <svg class="bank-tank-waves-svg" viewBox="0 24 150 28" preserveAspectRatio="none" shape-rendering="auto" aria-hidden="true">
                                <defs>
                                  <path id="hc-gentle-wave" d="M-160 44c30 0 58-18 88-18s 58 18 88 18 58-18 88-18 58 18 88 18 v44h-352z" />
                                </defs>
                                <g class="bank-tank-parallax">
                                  <use href="#hc-gentle-wave" x="48" y="0" />
                                  <use href="#hc-gentle-wave" x="48" y="3" />
                                  <use href="#hc-gentle-wave" x="48" y="5" />
                                  <use href="#hc-gentle-wave" x="48" y="7" />
                                </g>
                              </svg>
                            </span>
                          </span>
                          <span class="bank-tank-splash-layer" id="hc-splash-layer" aria-hidden="true"></span>`
                        : ""
                    }
                    <span class="bank-tank-content">
                      <span class="bank-tank-head">
                        <span class="bank-tank-label" id="hc-default-bank-name">🏦 ${escapeHtml(defaultBank.name)} Balance</span>
                        ${
                          gauge.hasBudget
                            ? `<span class="bank-tank-badge tabular">${gauge.remainingPct <= 0 ? "Budget empty" : `${gauge.remainingPct}% left`}</span>`
                            : ""
                        }
                      </span>
                      <span class="bank-tank-balance tabular" id="hc-default-bank-amount">${escapeHtml(formatCurrency(defaultBank.amount))}</span>
                    </span>
                  </button>
                  <div class="hero-pills-row">
                    ${
                      monthKey !== "all"
                        ? `<div class="rollover-pill tabular">↩ Rolled over from ${escapeHtml(prevMonthLabel)}: ${opening >= 0 ? "" : "-"}${formatCurrency(Math.abs(opening))}</div>`
                        : ""
                    }
                    <div class="ledger-fixed-pill tabular">📒 ${monthKey === "all" ? "Total Net" : "Ledger"}: ${balance >= 0 ? "" : "-"}${formatCurrency(Math.abs(balance))}</div>
                  </div>`
                : `<div class="hero-slide-head">
                    <div class="hero-label">${monthKey === "all" ? "Total Net Balance" : `${escapeHtml(formatMonthLabel(monthKey))} Balance`}</div>
                  </div>
                  <div class="hero-balance tabular">${formatCurrency(balance)}</div>
                  <div class="hero-pills-row">
                    ${
                      monthKey !== "all"
                        ? `<div class="rollover-pill tabular">↩ Rolled over from ${escapeHtml(prevMonthLabel)}: ${opening >= 0 ? "" : "-"}${formatCurrency(Math.abs(opening))}</div>`
                        : ""
                    }
                  </div>`
            }
          </div>
          <div>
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
          </div>
        </section>

        <section class="hero-card assets-hero hero-carousel-slide" data-slide-index="1">
          <div>
            <div class="hero-slide-head">
              <div class="hero-label">Total Assets</div>
              <button type="button" class="hero-slide-link" id="home-to-assets">View →</button>
            </div>
            <div class="hero-balance tabular" id="hc-assets-total">${fmtOrDash(assetsSnap ? assetsSnap.totalAssets : null)}</div>
            <div class="rollover-pill" id="hc-assets-meta">
              ${
                assetsSnap
                  ? `🏦 ${assetsSnap.bankCount} bank ${assetsSnap.bankCount === 1 ? "account" : "accounts"} · ${assetsSnap.investmentCount} ${assetsSnap.investmentCount === 1 ? "investment" : "investments"}`
                  : "🏦 Loading assets…"
              }
            </div>
          </div>
          <div class="hero-stats">
            <div class="hero-stat-pill">
              <div class="hero-stat-label">Savings Accounts</div>
              <div class="hero-stat-value tabular" id="hc-assets-banks">${fmtOrDash(assetsSnap ? assetsSnap.bankTotal : null)}</div>
            </div>
            <div class="hero-stat-pill">
              <div class="hero-stat-label">Investments</div>
              <div class="hero-stat-value tabular" id="hc-assets-inv">${fmtOrDash(assetsSnap ? assetsSnap.investmentsTotal : null)}</div>
            </div>
          </div>
        </section>

        <section class="hero-card debt-hero hero-carousel-slide" data-slide-index="2">
          <div>
            <div class="hero-slide-head">
              <div class="hero-label">Total Debt Due</div>
              <button type="button" class="hero-slide-link" id="home-to-debt">View →</button>
            </div>
            <div class="hero-balance tabular" id="hc-debt-total">${fmtOrDash(debtSnap ? debtSnap.totalDue : null)}</div>
            <div class="rollover-pill" id="hc-debt-meta">
              ${
                debtSnap
                  ? `💳 ${debtSnap.loanCount} active ${debtSnap.loanCount === 1 ? "loan" : "loans"} tracked`
                  : "💳 Loading loans…"
              }
            </div>
          </div>
          <div class="hero-stats">
            <div class="hero-stat-pill">
              <div class="hero-stat-label">Interest / mo</div>
              <div class="hero-stat-value tabular" id="hc-debt-interest">${fmtOrDash(debtSnap ? debtSnap.totalInterest : null)}</div>
            </div>
            <div class="hero-stat-pill">
              <div class="hero-stat-label">Largest Loan</div>
              <div class="hero-stat-value tabular" id="hc-debt-largest">${fmtOrDash(debtSnap ? debtSnap.largestLoan : null)}</div>
            </div>
          </div>
        </section>
      </div>

      <div class="hero-pager-row">
        <button type="button" class="hero-pager-arrow" id="hc-prev" aria-label="Previous card">‹</button>
        <div class="hero-pager-pill" role="tablist" aria-label="Switch summary card">
          <button type="button" class="hero-pager-dot active" data-hc-go="0" data-tone="balance" role="tab" aria-selected="true" aria-label="Current Balance"></button>
          <button type="button" class="hero-pager-dot" data-hc-go="1" data-tone="assets" role="tab" aria-selected="false" aria-label="Assets"></button>
          <button type="button" class="hero-pager-dot" data-hc-go="2" data-tone="debt" role="tab" aria-selected="false" aria-label="Debt"></button>
        </div>
        <button type="button" class="hero-pager-arrow" id="hc-next" aria-label="Next card">›</button>
      </div>
    </div>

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

  container.querySelector("#home-to-assets")?.addEventListener("click", () => {
    AppStore.walletTab = "assets";
    navigateTo("wallet");
  });

  const bankTankEl = container.querySelector("#hc-default-bank-pill");
  if (bankTankEl) {
    // Deterministic pseudo-random organic sand grains (non-repeating, no flicker)
    const sandSvg = bankTankEl.querySelector("#hc-sand-grains");
    if (sandSvg) {
      let seed = 42197;
      const rand = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const ns = "http://www.w3.org/2000/svg";
      const frag = document.createDocumentFragment();
      for (let i = 0; i < 220; i++) {
        const c = document.createElementNS(ns, "circle");
        const isPebble = rand() < 0.08;
        const r = isPebble ? 1.5 + rand() * 1.4 : 0.45 + rand() * 0.95;
        const dark = rand() < 0.58;
        c.setAttribute("cx", (rand() * 500).toFixed(1));
        c.setAttribute("cy", (rand() * 96).toFixed(1));
        c.setAttribute("r", r.toFixed(2));
        c.setAttribute(
          "fill",
          dark
            ? `rgba(62, 38, 14, ${(0.1 + rand() * 0.24).toFixed(2)})`
            : `rgba(255, 246, 224, ${(0.14 + rand() * 0.34).toFixed(2)})`
        );
        frag.appendChild(c);
      }
      sandSvg.appendChild(frag);
    }

    let splashTimer = null;
    bankTankEl.addEventListener("click", (e) => {
      const wavesWrap = bankTankEl.querySelector("#hc-waves-wrap");
      const waterLevel = bankTankEl.querySelector("#hc-water-level");
      const waterFill = bankTankEl.querySelector("#hc-water-fill");
      const splashLayer = bankTankEl.querySelector("#hc-splash-layer");
      if (!waterLevel || !waterFill || !splashLayer) return;

      const waterWidthPx = waterLevel.getBoundingClientRect().width;
      if (waterWidthPx < 4) return;

      if (wavesWrap) {
        wavesWrap.classList.remove("is-splashing");
        void wavesWrap.offsetWidth;
        wavesWrap.classList.add("is-splashing");
      }
      bankTankEl.classList.remove("is-splashing");
      void bankTankEl.offsetWidth;
      bankTankEl.classList.add("is-splashing");
      clearTimeout(splashTimer);
      splashTimer = setTimeout(() => {
        wavesWrap?.classList.remove("is-splashing");
        bankTankEl.classList.remove("is-splashing");
      }, 760);

      const tankRect = bankTankEl.getBoundingClientRect();
      const clickX = e.clientX ? e.clientX - tankRect.left : waterWidthPx * 0.5;
      const clickY = e.clientY ? e.clientY - tankRect.top : tankRect.height * 0.55;

      // Spawn 36 glossy bubbles spread throughout the water body
      for (let i = 0; i < 36; i++) {
        const b = document.createElement("span");
        b.className = "tank-burst-bubble";
        const size = 3 + Math.random() * 8.5;
        const nearClick = i < 10;
        const bx = nearClick
          ? Math.max(4, Math.min(waterWidthPx - 6, clickX + (Math.random() - 0.5) * 80))
          : 4 + Math.random() * Math.max(8, waterWidthPx - 10);
        const by = 18 + Math.random() * Math.max(20, tankRect.height - 20);
        const delayMs = Math.random() * 280;
        const dur = 0.85 + Math.random() * 1.1;
        b.style.width = `${size}px`;
        b.style.height = `${size}px`;
        b.style.left = `${bx}px`;
        b.style.top = `${by}px`;
        b.style.animationDelay = `${delayMs}ms`;
        b.style.setProperty("--dx", `${(Math.random() - 0.5) * 32}px`);
        b.style.setProperty("--dy", `${-(48 + Math.random() * 58)}px`);
        b.style.setProperty("--dur", `${dur}s`);
        waterFill.appendChild(b);
        setTimeout(() => b.remove(), Math.ceil(delayMs + dur * 1000) + 120);
      }

      // Spawn 10 splash droplets arcing off the shoreline
      const edgeX = waterWidthPx + 6;
      for (let i = 0; i < 10; i++) {
        const d = document.createElement("span");
        d.className = "tank-splash-drop";
        const size = 3 + Math.random() * 4.5;
        d.style.width = `${size}px`;
        d.style.height = `${size}px`;
        d.style.left = `${edgeX}px`;
        d.style.top = `${12 + Math.random() * Math.max(12, tankRect.height - 24)}px`;
        d.style.setProperty("--dx", `${14 + Math.random() * 38}px`);
        d.style.setProperty("--dy", `${(Math.random() - 0.5) * 44}px`);
        d.style.setProperty("--dur", `${0.45 + Math.random() * 0.35}s`);
        splashLayer.appendChild(d);
        setTimeout(() => d.remove(), 900);
      }
    });
  }

  container.querySelector("#home-to-debt")?.addEventListener("click", () => {
    AppStore.walletTab = "debt";
    navigateTo("wallet");
  });

  // Hero carousel controls (swipe, drag, dots, arrows)
  const carousel = container.querySelector("#home-hero-carousel");
  if (carousel) {
    const slides = Array.from(carousel.querySelectorAll(".hero-carousel-slide"));
    const dots = Array.from(container.querySelectorAll("[data-hc-go]"));
    const prevBtn = container.querySelector("#hc-prev");
    const nextBtn = container.querySelector("#hc-next");
    let activeSlide = 0;

    const updatePager = (idx) => {
      activeSlide = Math.max(0, Math.min(slides.length - 1, idx));
      dots.forEach((dot, i) => {
        const isActive = i === activeSlide;
        dot.classList.toggle("active", isActive);
        dot.setAttribute("aria-selected", String(isActive));
      });
      if (prevBtn) prevBtn.disabled = activeSlide === 0;
      if (nextBtn) nextBtn.disabled = activeSlide === slides.length - 1;
    };

    const goToSlide = (idx) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, idx));
      const target = slides[clamped];
      if (!target) return;
      carousel.scrollTo({ left: target.offsetLeft - carousel.offsetLeft, behavior: "smooth" });
      updatePager(clamped);
    };

    dots.forEach((dot) => {
      dot.addEventListener("click", () => goToSlide(Number(dot.getAttribute("data-hc-go"))));
    });
    prevBtn?.addEventListener("click", () => goToSlide(activeSlide - 1));
    nextBtn?.addEventListener("click", () => goToSlide(activeSlide + 1));

    let scrollTimer = null;
    carousel.addEventListener(
      "scroll",
      () => {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          const anchor = carousel.scrollLeft + carousel.clientWidth * 0.4;
          let closest = 0;
          let minDist = Infinity;
          slides.forEach((s, i) => {
            const left = s.offsetLeft - carousel.offsetLeft;
            const d = Math.abs(left + s.offsetWidth * 0.4 - anchor);
            if (d < minDist) {
              minDist = d;
              closest = i;
            }
          });
          updatePager(closest);
        }, 60);
      },
      { passive: true }
    );

    // Desktop mouse drag support
    let isDragging = false;
    let startX = 0;
    let startScroll = 0;
    carousel.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.target.closest("button, a")) return;
      isDragging = true;
      startX = e.pageX;
      startScroll = carousel.scrollLeft;
      carousel.classList.add("dragging");
      carousel.setPointerCapture(e.pointerId);
    });
    carousel.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      carousel.scrollLeft = startScroll - (e.pageX - startX);
    });
    const endDrag = () => {
      if (!isDragging) return;
      isDragging = false;
      carousel.classList.remove("dragging");
      const delta = carousel.scrollLeft - startScroll;
      if (delta > 50) goToSlide(activeSlide + 1);
      else if (delta < -50) goToSlide(activeSlide - 1);
      else goToSlide(activeSlide);
    };
    carousel.addEventListener("pointerup", endDrag);
    carousel.addEventListener("pointercancel", endDrag);

    updatePager(0);

    // Refresh Assets & Debt slides in background without disturbing scroll position
    Promise.all([
      AppStore.loadAssets().catch(() => null),
      AppStore.loadDebts().catch(() => null),
    ]).then(([freshAssets, freshDebts]) => {
      if (container.querySelector("#home-hero-carousel") !== carousel) return;
      const a = computeAssetsCardValues(freshAssets);
      if (a) {
        const elTotal = container.querySelector("#hc-assets-total");
        const elMeta = container.querySelector("#hc-assets-meta");
        const elBanks = container.querySelector("#hc-assets-banks");
        const elInv = container.querySelector("#hc-assets-inv");
        if (elTotal) elTotal.textContent = formatCurrency(a.totalAssets);
        if (elMeta) {
          elMeta.textContent = `🏦 ${a.bankCount} bank ${a.bankCount === 1 ? "account" : "accounts"} · ${a.investmentCount} ${a.investmentCount === 1 ? "investment" : "investments"}`;
        }
        if (elBanks) elBanks.textContent = formatCurrency(a.bankTotal);
        if (elInv) elInv.textContent = formatCurrency(a.investmentsTotal);
        const freshBanks = sortBankAccounts(freshAssets.bank_accounts || []);
        const freshDef = freshBanks.find((b) => b.is_default) || freshBanks[0] || null;
        const elDefName = container.querySelector("#hc-default-bank-name");
        const elDefAmount = container.querySelector("#hc-default-bank-amount");
        if (freshDef && elDefName) {
          elDefName.textContent = `🏦 ${freshDef.name} Balance`;
        }
        if (freshDef && elDefAmount) {
          elDefAmount.textContent = formatCurrency(freshDef.amount);
        }
      }
      const d = computeDebtCardValues(freshDebts);
      if (d) {
        const elTotal = container.querySelector("#hc-debt-total");
        const elMeta = container.querySelector("#hc-debt-meta");
        const elInt = container.querySelector("#hc-debt-interest");
        const elLargest = container.querySelector("#hc-debt-largest");
        if (elTotal) elTotal.textContent = formatCurrency(d.totalDue);
        if (elMeta) {
          elMeta.textContent = `💳 ${d.loanCount} active ${d.loanCount === 1 ? "loan" : "loans"} tracked`;
        }
        if (elInt) elInt.textContent = formatCurrency(d.totalInterest);
        if (elLargest) elLargest.textContent = formatCurrency(d.largestLoan);
      }
    });
  }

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
