/* Statistics & Analytics View */

const StatsState = {
  mode: "expense", // expense | income | types
  metric: "amount", // amount | count
};

function renderStatsView(container) {
  const data = AppStore.txData || { transactions: [] };
  const monthKey = AppStore.selectedMonth;
  const allTx = data.transactions || [];
  const summary = computeMonthRolloverSummary(allTx, monthKey);
  const periodTx = summary.periodTx;

  const totalIncome = summary.income;
  const totalExpenses = summary.expenses;

  // Build breakdown items
  let items = [];
  if (StatsState.mode === "types") {
    const typeDefs = [
      { key: "expense", name: "Expenses", color: "#ef4444", emoji: "💸" },
      { key: "income", name: "Income", color: "#10b981", emoji: "💰" },
      { key: "withdrawal", name: "Cash Withdrawals", color: "#f59e0b", emoji: "💵" },
      { key: "transfer", name: "Bank Transfers", color: "#6366f1", emoji: "⇄" },
    ];
    items = typeDefs
      .map((td) => {
        const subset = periodTx.filter((t) => t.type === td.key);
        const value =
          StatsState.metric === "amount"
            ? roundMoney(subset.reduce((s, t) => s + Number(t.amount), 0))
            : subset.length;
        return { ...td, value, count: subset.length };
      })
      .filter((x) => x.value > 0);
  } else {
    const map = new Map();
    for (const t of periodTx) {
      if (t.type !== StatsState.mode) continue;
      const cat = t.category || "Other";
      const prev = map.get(cat) || { amount: 0, count: 0 };
      prev.amount += Number(t.amount);
      prev.count += 1;
      map.set(cat, prev);
    }
    items = Array.from(map.entries())
      .map(([name, stats], idx) => {
        const meta = getCategoryMeta(name, StatsState.mode);
        return {
          name,
          emoji: meta.emoji,
          color: meta.color || CHART_PALETTE[idx % CHART_PALETTE.length],
          value: StatsState.metric === "amount" ? roundMoney(stats.amount) : stats.count,
          count: stats.count,
        };
      })
      .sort((a, b) => b.value - a.value);
  }

  const totalMetric = roundMoney(items.reduce((s, i) => s + i.value, 0));

  // Smart insight
  let insightText = "Add some transactions to unlock spending insights.";
  if (periodTx.length > 0) {
    if (StatsState.mode === "expense" && items.length > 0) {
      const top = items[0];
      const pct = totalMetric > 0 ? Math.round((top.value / totalMetric) * 100) : 0;
      const savingsNote =
        totalIncome > 0
          ? ` You've spent ${Math.round((totalExpenses / totalIncome) * 100)}% of your income.`
          : "";
      insightText = `Your top spending category is ${top.name} (${pct}% of expenses).${savingsNote}`;
    } else if (StatsState.mode === "income" && items.length > 0) {
      insightText = `Your primary income source is ${items[0].name} (${formatCurrency(items[0].value)}).`;
    } else {
      insightText = `${periodTx.length} total entries recorded in ${formatMonthLabel(monthKey)}.`;
    }
  }

  // 6-Month Income vs Expense Trend (ending at selected month or current month)
  const trendEndMonth = monthKey === "all" ? getCurrentMonthKey() : monthKey;
  const trendMonths = [];
  for (let i = 5; i >= 0; i--) {
    const mk = shiftMonthKey(trendEndMonth, -i);
    const inc = roundMoney(
      allTx.filter((t) => t.type === "income" && getTxCycleMonth(t) === mk).reduce((s, t) => s + Number(t.amount), 0)
    );
    const exp = roundMoney(
      allTx.filter((t) => t.type === "expense" && getTxCycleMonth(t) === mk).reduce((s, t) => s + Number(t.amount), 0)
    );
    trendMonths.push({
      mk,
      label: SHORT_MONTH_NAMES[Number(mk.split("-")[1]) - 1] || mk,
      income: inc,
      expense: exp,
      isSelected: mk === trendEndMonth,
    });
  }
  const maxTrend = Math.max(...trendMonths.flatMap((m) => [m.income, m.expense]), 1);
  const savingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : null;

  // Daily spending bar chart (rolling last 7 days)
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dailyBars = [];
  const baseDate = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const amt = roundMoney(
      allTx
        .filter((t) => t.type === "expense" && t.date === iso)
        .reduce((s, t) => s + Number(t.amount), 0)
    );
    dailyBars.push({ label: dayNames[d.getDay()], value: amt, isToday: i === 0 });
  }
  const maxBar = Math.max(...dailyBars.map((b) => b.value), 1);

  container.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="stats-prev-month" aria-label="Previous month">‹</button>
      <button type="button" class="month-label-btn" id="stats-month-label">${escapeHtml(formatMonthLabel(monthKey))}</button>
      <button type="button" class="month-arrow" id="stats-next-month" aria-label="Next month">›</button>
    </div>

    <div class="segmented" role="tablist">
      <button type="button" class="segmented-btn ${StatsState.mode === "expense" ? "active" : ""}" data-stats-mode="expense">Expenses</button>
      <button type="button" class="segmented-btn ${StatsState.mode === "income" ? "active" : ""}" data-stats-mode="income">Income</button>
      <button type="button" class="segmented-btn ${StatsState.mode === "types" ? "active" : ""}" data-stats-mode="types">All Types</button>
    </div>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">${StatsState.mode === "income" ? "Income Breakdown" : StatsState.mode === "types" ? "Transactions by Type" : "Spending by Category"}</h2>
        <div class="chips-row" style="padding:0;">
          <button type="button" class="chip ${StatsState.metric === "amount" ? "active" : ""}" data-stats-metric="amount" style="padding:5px 10px;font-size:0.75rem;">₹ Amount</button>
          <button type="button" class="chip ${StatsState.metric === "count" ? "active" : ""}" data-stats-metric="count" style="padding:5px 10px;font-size:0.75rem;"># Count</button>
        </div>
      </div>

      ${
        items.length
          ? `
            <div class="donut-wrap">
              <div class="donut-svg-box">
                ${buildDonutSvg(items, totalMetric, 200, 24)}
                <div class="donut-center">
                  <span class="donut-center-label">${StatsState.metric === "amount" ? "Total" : "Entries"}</span>
                  <span class="donut-center-value tabular">${StatsState.metric === "amount" ? formatCurrency(totalMetric) : totalMetric}</span>
                </div>
              </div>

              <div class="breakdown-list">
                ${items
                  .map((item) => {
                    const pct = totalMetric > 0 ? Math.round((item.value / totalMetric) * 100) : 0;
                    const displayVal =
                      StatsState.metric === "amount"
                        ? formatCurrency(item.value)
                        : `${item.value} ${item.value === 1 ? "entry" : "entries"}`;
                    return `
                      <div class="breakdown-row">
                        <div class="breakdown-top">
                          <span class="breakdown-name">
                            <span>${item.emoji}</span>
                            <span>${escapeHtml(item.name)}</span>
                          </span>
                          <span class="tabular" style="font-weight:700;">
                            ${displayVal}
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
          : `<div class="empty-state"><div class="empty-state-emoji">📊</div><p>No data for this period.</p></div>`
      }
    </section>

    <div class="insight-banner">
      <span style="font-size:1.15rem;">💡</span>
      <span>${escapeHtml(insightText)}</span>
    </div>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">6-Month Trend</h2>
        ${
          savingsRate !== null
            ? `<span class="badge ${savingsRate >= 0 ? "badge-income" : "badge-expense"}">Savings: ${savingsRate}%</span>`
            : `<span class="badge">Income vs Expense</span>`
        }
      </div>
      <div class="trend-chart">
        ${trendMonths
          .map((m) => {
            const incPct = m.income > 0 ? Math.max(4, Math.round((m.income / maxTrend) * 100)) : 2;
            const expPct = m.expense > 0 ? Math.max(4, Math.round((m.expense / maxTrend) * 100)) : 2;
            return `
              <div class="trend-col" title="${formatShortMonthLabel(m.mk)}: +${formatCurrency(m.income)} / -${formatCurrency(m.expense)}">
                <div class="trend-pair">
                  <div class="trend-bar income" style="height:${incPct}%;${m.income === 0 ? "opacity:0.2;" : ""}"></div>
                  <div class="trend-bar expense" style="height:${expPct}%;${m.expense === 0 ? "opacity:0.2;" : ""}"></div>
                </div>
                <span class="bar-label" style="${m.isSelected ? "color:var(--text);font-weight:700;" : ""}">${m.label}</span>
              </div>
            `;
          })
          .join("")}
      </div>
      <div style="display:flex;justify-content:center;gap:14px;margin-top:8px;font-size:0.74rem;color:var(--muted);">
        <span><span class="dot" style="display:inline-block;background:var(--income);margin-right:5px;"></span>Income</span>
        <span><span class="dot" style="display:inline-block;background:var(--expense);margin-right:5px;"></span>Expenses</span>
      </div>
    </section>

    <section class="card">
      <div class="section-header">
        <h2 class="section-title">Last 7 Days (Rolling)</h2>
        <span class="badge">${formatCurrency(dailyBars.reduce((s, b) => s + b.value, 0))}</span>
      </div>
      <div class="bar-chart">
        ${dailyBars
          .map((b) => {
            const hPct = Math.max(4, Math.round((b.value / maxBar) * 100));
            return `
              <div class="bar-col" title="${b.label}: ${formatCurrency(b.value)}">
                <div class="bar-fill" style="height:${b.value > 0 ? hPct : 4}%;${b.isToday ? "background:var(--income);" : b.value === 0 ? "opacity:0.22;" : ""}"></div>
                <span class="bar-label">${b.label}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    </section>

    ${
      monthKey !== "all"
        ? `
          <section class="card" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <div class="field-label" style="margin-bottom:2px;">Opening Rollover</div>
              <div class="tabular" style="font-size:1.15rem;font-weight:800;">${summary.opening_rollover >= 0 ? "" : "-"}${formatCurrency(Math.abs(summary.opening_rollover))}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:2px;">Closing Balance</div>
              <div class="tabular" style="font-size:1.15rem;font-weight:800;color:${summary.closing_balance >= 0 ? "var(--income)" : "var(--expense)"};">${formatCurrency(summary.closing_balance)}</div>
            </div>
          </section>
        `
        : ""
    }
  `;

  container.querySelector("#stats-prev-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, -1);
    renderStatsView(container);
  });

  container.querySelector("#stats-next-month")?.addEventListener("click", () => {
    AppStore.selectedMonth =
      AppStore.selectedMonth === "all" ? getCurrentMonthKey() : shiftMonthKey(AppStore.selectedMonth, 1);
    renderStatsView(container);
  });

  container.querySelector("#stats-month-label")?.addEventListener("click", () => {
    AppStore.selectedMonth = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : "all";
    renderStatsView(container);
  });

  container.querySelectorAll("[data-stats-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      StatsState.mode = btn.getAttribute("data-stats-mode");
      renderStatsView(container);
    });
  });

  container.querySelectorAll("[data-stats-metric]").forEach((btn) => {
    btn.addEventListener("click", () => {
      StatsState.metric = btn.getAttribute("data-stats-metric");
      renderStatsView(container);
    });
  });
}
