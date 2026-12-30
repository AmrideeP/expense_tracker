/* Main Mobile App Shell, Router, Add Transaction Sheet & Profile */

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("app_theme", next);
  const meta = document.getElementById("meta-theme-color");
  if (meta) {
    meta.setAttribute("content", next === "dark" ? "#0b0f19" : "#f5f6fa");
  }
}

function initTheme() {
  const saved = localStorage.getItem("app_theme");
  if (saved === "dark" || saved === "light") {
    applyTheme(saved);
  } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    applyTheme("dark");
  } else {
    applyTheme("light");
  }
}

function updateFabButton() {
  const fab = document.getElementById("fab-add-btn");
  if (!fab) return;
  const { label } = getFabAction(AppStore.activeSpace, AppStore.route, AppStore.walletTab);
  fab.setAttribute("aria-label", label);
  fab.setAttribute("title", label);
}

function syncSpaceUi() {
  const isJoint = AppStore.activeSpace === "joint";
  document.body.classList.toggle("space-joint", isJoint);
  document.querySelectorAll("[data-space]").forEach((btn) => {
    const active = btn.getAttribute("data-space") === AppStore.activeSpace;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  updateFabButton();
}

function setSpace(space) {
  const next = space === "joint" ? "joint" : "personal";
  AppStore.activeSpace = next;
  localStorage.setItem("active_space", next);
  syncSpaceUi();
  const nextRoute =
    next === "joint" && (AppStore.route === "activity" || AppStore.route === "wallet")
      ? "home"
      : AppStore.route;
  navigateTo(nextRoute, true);
}

function updateHeader() {
  const titleEl = document.getElementById("header-title");
  const subEl = document.getElementById("header-subtitle");
  const avatarEl = document.getElementById("header-avatar-text");
  const name = (AppStore.profile && AppStore.profile.name) || "";

  if (avatarEl) {
    avatarEl.textContent = name ? name.charAt(0).toUpperCase() : "U";
  }

  if (AppStore.activeSpace === "joint") {
    const jName =
      (AppStore.jointData && AppStore.jointData.household && AppStore.jointData.household.name) ||
      "Joint Account";
    subEl.textContent = AppStore.route === "stats" ? "Shared Insights" : "Shared Household Savings";
    titleEl.textContent = AppStore.route === "stats" ? "Joint Statistics" : jName;
    return;
  }

  const route = AppStore.route;
  if (route === "home") {
    const hour = new Date().getHours();
    const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    subEl.textContent = new Date().toLocaleDateString("en-IN", {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    titleEl.textContent = name ? `${greet}, ${name}` : "Welcome back";
  } else if (route === "activity") {
    subEl.textContent = "Ledger & History";
    titleEl.textContent = "Activity";
  } else if (route === "stats") {
    subEl.textContent = "Insights & Breakdown";
    titleEl.textContent = "Statistics";
  } else if (route === "wallet") {
    subEl.textContent = "Accounts, Loans & Plans";
    titleEl.textContent = "Wallet";
  }
}

function navigateTo(route, updateHash = true) {
  let target = route || "home";
  if (target === "joint-stats") {
    AppStore.activeSpace = "joint";
    localStorage.setItem("active_space", "joint");
    syncSpaceUi();
    target = "stats";
  } else if (target === "joint") {
    AppStore.activeSpace = "joint";
    localStorage.setItem("active_space", "joint");
    syncSpaceUi();
    target = "home";
  } else if (["assets", "debt", "fixed", "wishlist"].includes(target)) {
    AppStore.activeSpace = "personal";
    localStorage.setItem("active_space", "personal");
    syncSpaceUi();
    AppStore.walletTab = target;
    target = "wallet";
  }
  if (!["home", "activity", "stats", "wallet"].includes(target)) {
    target = "home";
  }
  if (AppStore.activeSpace === "joint" && (target === "activity" || target === "wallet")) {
    target = "home";
  }
  AppStore.route = target;

  if (updateHash) {
    const desiredHash =
      AppStore.activeSpace === "joint"
        ? target === "stats"
          ? "#joint-stats"
          : "#joint"
        : target === "wallet"
        ? `#${AppStore.walletTab}`
        : `#${target}`;
    if (window.location.hash !== desiredHash) {
      history.replaceState(null, "", desiredHash);
    }
  }

  document.querySelectorAll(".nav-item[data-route]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-route") === target);
  });

  renderCurrentRoute();
}

function renderCurrentRoute() {
  syncSpaceUi();
  updateHeader();
  const container = document.getElementById("app-view");
  if (!container) return;

  if (AppStore.activeSpace === "joint") {
    if (AppStore.route === "stats") renderJointStatsView(container);
    else renderJointHomeView(container);
    return;
  }

  if (AppStore.route === "home") {
    if (!AppStore.txData) {
      loadPersonalAndRender(container);
      return;
    }
    renderHomeView(container);
  } else if (AppStore.route === "activity") {
    if (!AppStore.txData) {
      loadPersonalAndRender(container);
      return;
    }
    renderActivityView(container);
  } else if (AppStore.route === "stats") {
    if (!AppStore.txData) {
      loadPersonalAndRender(container);
      return;
    }
    renderStatsView(container);
  } else if (AppStore.route === "wallet") {
    renderWalletView(container);
  }
}

let personalLoadPromise = null;
async function loadPersonalAndRender(container) {
  container.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading your finances…</p></div>`;
  try {
    if (!personalLoadPromise) {
      personalLoadPromise = AppStore.ensurePersonalLoaded().finally(() => {
        personalLoadPromise = null;
      });
    }
    await personalLoadPromise;
    if (AppStore.activeSpace === "personal") {
      renderCurrentRoute();
    }
  } catch (err) {
    container.innerHTML = `
      <div class="card empty-state">
        <p style="margin-bottom:12px;">Failed to load data: ${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-primary btn-sm" id="personal-retry-btn">Try Again</button>
      </div>
    `;
    container.querySelector("#personal-retry-btn")?.addEventListener("click", () => {
      loadPersonalAndRender(container);
    });
  }
}

/* ==================== CONFIRMATION SHEET ==================== */
function openConfirmSheet(title, message, confirmLabel, onConfirm) {
  openSheet(title, (body) => {
    body.innerHTML = `
      <div class="form-stack">
        <p style="margin:0;color:var(--text-secondary);font-size:0.95rem;">${escapeHtml(message)}</p>
        <div style="display:flex;gap:10px;margin-top:6px;">
          <button type="button" class="btn btn-secondary" id="confirm-cancel" style="flex:1;">Cancel</button>
          <button type="button" class="btn btn-danger" id="confirm-ok" style="flex:1;">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
    body.querySelector("#confirm-cancel").addEventListener("click", closeSheet);
    body.querySelector("#confirm-ok").addEventListener("click", async () => {
      const btn = body.querySelector("#confirm-ok");
      btn.disabled = true;
      try {
        await onConfirm();
        closeSheet();
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
      }
    });
  });
}

/* ==================== PROFILE & BUDGET SHEET ==================== */
function openProfileSheet() {
  const currentName = (AppStore.profile && AppStore.profile.name) || "";
  const currentBudget = AppStore.monthlyBudget || "";
  const currentCycle = AppStore.activeCycleMonth || "";
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";

  openSheet("Profile & Settings", (body) => {
    body.innerHTML = `
      <form id="profile-form" class="form-stack">
        <div>
          <label class="field-label" for="prof-name">Your Name</label>
          <input class="input" id="prof-name" required maxlength="80" value="${escapeHtml(currentName)}" placeholder="Enter your name" />
        </div>
        <div>
          <label class="field-label" for="prof-budget">Monthly Spending Budget (₹, optional)</label>
          <input class="input tabular" id="prof-budget" inputmode="decimal" value="${currentBudget ? formatIndianInput(String(currentBudget)) : ""}" placeholder="e.g. 25,000" />
        </div>
        <div>
          <label class="field-label" for="prof-cycle">Active Budget Cycle (optional)</label>
          <div style="display:flex;gap:8px;align-items:center;">
            <input class="input" type="month" id="prof-cycle" value="${escapeHtml(currentCycle)}" style="flex:1;" />
            <button type="button" class="btn btn-secondary btn-sm" id="prof-cycle-clear">Calendar</button>
          </div>
          <p style="margin:6px 0 0;font-size:0.76rem;color:var(--muted);">
            New entries from the previous month default here (e.g. Dec 30 salary → Jan 2027). Past months never shift.
          </p>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:var(--surface-2);border-radius:var(--radius-sm);">
          <span style="font-size:0.92rem;font-weight:600;">Dark Mode</span>
          <button type="button" class="btn btn-secondary btn-sm" id="prof-theme-btn">${isDark ? "On 🌙" : "Off ☀️"}</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Save Settings</button>
        <button type="button" class="btn btn-secondary btn-block" id="prof-export-btn">⬇ Export Transactions CSV</button>
        <button type="button" class="btn btn-danger btn-block" id="prof-signout-btn">Sign Out</button>
      </form>
    `;

    const budgetEl = body.querySelector("#prof-budget");
    const cycleEl = body.querySelector("#prof-cycle");
    attachIndianCommaFormatter(budgetEl);

    body.querySelector("#prof-cycle-clear")?.addEventListener("click", () => {
      cycleEl.value = "";
    });

    body.querySelector("#prof-theme-btn").addEventListener("click", (e) => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      e.target.textContent = next === "dark" ? "On 🌙" : "Off ☀️";
    });

    body.querySelector("#prof-export-btn").addEventListener("click", () => {
      if (
        exportTransactionsCsv(
          (AppStore.txData && AppStore.txData.transactions) || [],
          (AppStore.txData && AppStore.txData.bank_accounts) || []
        )
      ) {
        showToast("CSV exported");
      }
    });

    body.querySelector("#prof-signout-btn").addEventListener("click", async () => {
      await window.supabaseClient.auth.signOut().catch(() => {});
      window.SupabaseAuthCache?.clear();
      AppStore.txData = null;
      AppStore.jointData = null;
      AppStore.assetsData = null;
      AppStore.debtsData = null;
      AppStore.fixedData = null;
      AppStore.wishlistData = null;
      AppStore.profile = { name: "", monthly_budget: 0, active_cycle_month: "", updated_at: "" };
      closeSheet();
      showAuthScreen();
    });

    body.querySelector("#profile-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = body.querySelector("#prof-name").value.trim();
      const rawBudget = budgetEl.value.trim();
      const budgetNum = rawBudget ? parseIndianNumber(rawBudget) : 0;
      const activeCycle = cycleEl.value.trim();
      if (rawBudget && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
        showToast("Enter a valid monthly budget", true);
        return;
      }

      try {
        const res = await apiFetch("/api/profile", {
          method: "POST",
          body: JSON.stringify({
            name,
            monthly_budget: budgetNum > 0 ? roundMoney(budgetNum) : 0,
            active_cycle_month: activeCycle || null,
          }),
        });
        AppStore.profile = res;
        if (activeCycle && isValidMonthKey(activeCycle)) {
          AppStore.selectedMonth = activeCycle;
        }
        closeSheet();
        renderCurrentRoute();
        showToast("Settings saved");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

/* ==================== ADD / EDIT TRANSACTION BOTTOM SHEET ==================== */
function openAddTransactionSheet(initialType = "expense", existing = null) {
  const isEdit = Boolean(existing);
  const data = AppStore.txData || {};
  const banks = sortBankAccounts(data.bank_accounts);
  const canTransfer = banks.length >= 2;
  const defaultBankId =
    (banks.find((b) => String(b.id) === String(data.default_account_id)) || banks[0] || {}).id || "";
  const defaultAccountId = defaultBankId ? String(defaultBankId) : "cash";

  let txType = isEdit
    ? existing.type
    : initialType === "transfer" && !canTransfer
    ? "expense"
    : initialType;
  let selectedCategory = isEdit
    ? existing.category || "Other"
    : txType === "income"
    ? "Salary"
    : txType === "withdrawal"
    ? "Cash"
    : txType === "transfer"
    ? "Transfer"
    : "Food";
  let selectedAccount = isEdit
    ? existing.account_id || (existing.type === "withdrawal" ? String(defaultBankId || "") : defaultAccountId || "cash")
    : txType === "withdrawal"
    ? String(defaultBankId || "")
    : txType === "transfer"
    ? String(defaultBankId || "")
    : defaultAccountId || "cash";
  let selectedToAccount = isEdit && existing.type === "transfer"
    ? String(existing.to_account_id || "")
    : "";
  if (!selectedToAccount && canTransfer) {
    const other = banks.find((b) => String(b.id) !== String(selectedAccount));
    selectedToAccount = other ? String(other.id) : "";
  }
  let selectedDate = isEdit ? existing.date || getLocalTodayIso() : getLocalTodayIso();
  let selectedCycleMonth = isEdit
    ? getTxCycleMonth(existing)
    : defaultCycleMonthForDate(selectedDate, AppStore.activeCycleMonth);
  let cycleManuallyPicked = isEdit && Boolean(existing.cycle_month);
  let includeInBudget = isEdit ? existing.include_in_budget !== false : true;
  let descriptionDraft = isEdit ? existing.description || "" : "";
  let amountDraft = isEdit ? formatIndianInput(String(existing.amount || "")) : "";

  function ensureTransferBanks() {
    if (!banks.length) {
      selectedAccount = "";
      selectedToAccount = "";
      return;
    }
    if (!banks.some((b) => String(b.id) === String(selectedAccount))) {
      selectedAccount = String(defaultBankId || banks[0].id);
    }
    if (
      !banks.some((b) => String(b.id) === String(selectedToAccount)) ||
      String(selectedToAccount) === String(selectedAccount)
    ) {
      const other = banks.find((b) => String(b.id) !== String(selectedAccount));
      selectedToAccount = other ? String(other.id) : "";
    }
  }

  openSheet(
    isEdit
      ? existing.type === "transfer"
        ? "Edit Transfer"
        : "Edit Transaction"
      : initialType === "transfer" && canTransfer
      ? "Fund Transfer"
      : "Add Transaction",
    (body) => {
    function renderSheetContent() {
      const isTransfer = txType === "transfer";
      if (isTransfer) ensureTransferBanks();
      const showTransferTab = canTransfer || (isEdit && existing.type === "transfer");
      const cats =
        txType === "income"
          ? INCOME_CATEGORIES
          : txType === "withdrawal"
          ? [{ name: "Cash", emoji: "💵", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" }]
          : EXPENSE_CATEGORIES;

      const todayIso = getLocalTodayIso();
      const yestIso = getYesterdayIso();
      const dateMonth = String(selectedDate || todayIso).slice(0, 7);
      const nextMonth = isValidMonthKey(dateMonth) ? shiftMonthKey(dateMonth, 1) : "";
      const showSalaryPrompt =
        !isEdit &&
        !isTransfer &&
        isSalaryCategory(txType, selectedCategory) &&
        nextMonth &&
        selectedCycleMonth !== nextMonth;

      body.innerHTML = `
        <form id="add-tx-form" class="form-stack">
          <div class="segmented" role="tablist">
            <button type="button" class="segmented-btn ${txType === "expense" ? "active" : ""}" role="tab" aria-selected="${txType === "expense"}" data-txtype="expense">Expense</button>
            <button type="button" class="segmented-btn ${txType === "income" ? "active" : ""}" role="tab" aria-selected="${txType === "income"}" data-txtype="income">Income</button>
            <button type="button" class="segmented-btn ${txType === "withdrawal" ? "active" : ""}" role="tab" aria-selected="${txType === "withdrawal"}" data-txtype="withdrawal">Cash</button>
            ${
              showTransferTab
                ? `<button type="button" class="segmented-btn ${txType === "transfer" ? "active" : ""}" role="tab" aria-selected="${txType === "transfer"}" data-txtype="transfer">Transfer</button>`
                : ""
            }
          </div>

          <div class="amount-hero-wrap">
            <div class="amount-hero-row">
              <span class="amount-currency">₹</span>
              <input
                type="text"
                inputmode="decimal"
                id="tx-amount-input"
                class="amount-hero-input"
                value="${escapeHtml(amountDraft)}"
                placeholder="0.00"
                required
                autocomplete="off"
              />
            </div>
            <div class="preset-row">
              <button type="button" class="preset-chip" data-add-amt="100">+₹100</button>
              <button type="button" class="preset-chip" data-add-amt="500">+₹500</button>
              <button type="button" class="preset-chip" data-add-amt="1000">+₹1,000</button>
            </div>
          </div>

          ${
            isTransfer
              ? `
                <div class="insight-banner" style="padding:10px 12px;font-size:0.8rem;">
                  <span>⇄</span>
                  <span>Moves balance between banks only — does not count as income or expense.</span>
                </div>
                <div>
                  <span class="field-label">From Bank Account (Deduct)</span>
                  <div class="chips-row">
                    ${banks
                      .map(
                        (b) => `
                      <button type="button" class="chip ${String(selectedAccount) === String(b.id) ? "active" : ""}" data-from-acct-pick="${escapeHtml(b.id)}">
                        🏦 ${escapeHtml(b.name)}
                      </button>
                    `
                      )
                      .join("")}
                  </div>
                </div>
                <div>
                  <span class="field-label">To Bank Account (Add)</span>
                  <div class="chips-row">
                    ${banks
                      .map(
                        (b) => `
                      <button type="button" class="chip ${String(selectedToAccount) === String(b.id) ? "active" : ""}" data-to-acct-pick="${escapeHtml(b.id)}">
                        🏦 ${escapeHtml(b.name)}
                      </button>
                    `
                      )
                      .join("")}
                  </div>
                </div>
              `
              : `
                <div>
                  <span class="field-label">Category</span>
                  <div class="cat-grid">
                    ${cats
                      .map(
                        (c) => `
                      <button type="button" class="cat-tile ${selectedCategory === c.name ? "active" : ""}" data-cat-pick="${escapeHtml(c.name)}">
                        <span class="cat-tile-emoji" style="background:${c.bg};">${c.emoji}</span>
                        <span>${escapeHtml(c.name)}</span>
                      </button>
                    `
                      )
                      .join("")}
                  </div>
                  <input
                    type="text"
                    class="input"
                    id="tx-cat-custom"
                    value="${escapeHtml(selectedCategory)}"
                    placeholder="Or type custom category"
                    style="margin-top:8px;"
                    required
                  />
                </div>
              `
          }

          <div>
            <label class="field-label" for="tx-desc-input">${isTransfer ? "Note (optional)" : "Description"}</label>
            <input
              type="text"
              class="input"
              id="tx-desc-input"
              value="${escapeHtml(descriptionDraft)}"
              placeholder="${
                txType === "withdrawal"
                  ? "e.g. ATM Withdrawal"
                  : isTransfer
                  ? "e.g. Preload Home Loan account"
                  : "What was this for?"
              }"
              ${isTransfer ? "" : "required"}
            />
          </div>

          ${
            !isTransfer
              ? `
                <div>
                  <span class="field-label">${txType === "withdrawal" ? "Withdraw From Bank Account" : "Payment Account"}</span>
                  <div class="chips-row">
                    ${banks
                      .map(
                        (b) => `
                      <button type="button" class="chip ${selectedAccount === String(b.id) ? "active" : ""}" data-acct-pick="${escapeHtml(b.id)}">
                        🏦 ${escapeHtml(b.name)}
                      </button>
                    `
                      )
                      .join("")}
                    ${
                      txType !== "withdrawal"
                        ? `<button type="button" class="chip ${selectedAccount === "cash" ? "active" : ""}" data-acct-pick="cash">
                            💵 Cash
                          </button>`
                        : ""
                    }
                    ${
                      txType === "withdrawal" && !banks.length
                        ? `<span style="font-size:0.8rem;color:var(--muted);">No bank account added yet in Wallet → Assets.</span>`
                        : ""
                    }
                  </div>
                </div>
              `
              : ""
          }

          <div>
            <span class="field-label">Date</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="chip ${selectedDate === todayIso ? "active" : ""}" data-date-pick="${todayIso}">Today</button>
              <button type="button" class="chip ${selectedDate === yestIso ? "active" : ""}" data-date-pick="${yestIso}">Yesterday</button>
              <input type="date" class="input" id="tx-date-input" value="${escapeHtml(selectedDate)}" style="flex:1;min-height:38px;padding:6px 10px;" required />
            </div>
          </div>

          ${
            !isTransfer
              ? `
                <div>
                  <span class="field-label">Counts Toward Month</span>
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    ${
                      isValidMonthKey(dateMonth)
                        ? `<button type="button" class="chip ${selectedCycleMonth === dateMonth ? "active" : ""}" data-cycle-pick="${dateMonth}">${escapeHtml(formatShortMonthLabel(dateMonth))}</button>`
                        : ""
                    }
                    ${
                      nextMonth
                        ? `<button type="button" class="chip ${selectedCycleMonth === nextMonth ? "active" : ""}" data-cycle-pick="${nextMonth}">${escapeHtml(formatShortMonthLabel(nextMonth))}</button>`
                        : ""
                    }
                    <input type="month" class="input" id="tx-cycle-input" value="${escapeHtml(selectedCycleMonth)}" style="flex:1;min-width:130px;min-height:38px;padding:6px 10px;" />
                  </div>
                  ${
                    showSalaryPrompt
                      ? `<button type="button" id="salary-next-cycle-btn" class="insight-banner" style="width:100%;margin-top:8px;border:1px solid var(--border);cursor:pointer;text-align:left;">
                          <span>💰</span>
                          <span>New paycheck? Tap to start <strong>${escapeHtml(formatMonthLabel(nextMonth))}</strong> cycle</span>
                        </button>`
                      : ""
                  }
                </div>
              `
              : ""
          }

          ${
            txType === "expense"
              ? `<label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:600;cursor:pointer;">
                  <input type="checkbox" id="tx-include-budget" ${includeInBudget ? "checked" : ""} style="width:16px;height:16px;accent-color:var(--primary);" />
                  Include in monthly budget
                </label>`
              : ""
          }

          <button type="submit" class="btn btn-primary btn-block" id="tx-submit-btn">
            ${
              isEdit
                ? "Save Changes"
                : isTransfer
                ? "Transfer Funds"
                : `Add ${txType === "income" ? "Income" : txType === "withdrawal" ? "Cash Withdrawal" : "Expense"}`
            }
          </button>
        </form>
      `;

      const amtInput = body.querySelector("#tx-amount-input");
      const descInput = body.querySelector("#tx-desc-input");
      attachIndianCommaFormatter(amtInput);
      amtInput?.addEventListener("input", (e) => {
        amountDraft = e.target.value;
      });
      descInput?.addEventListener("input", (e) => {
        descriptionDraft = e.target.value;
      });
      body.querySelector("#tx-include-budget")?.addEventListener("change", (e) => {
        includeInBudget = Boolean(e.target.checked);
      });
      if (!isEdit) setTimeout(() => amtInput?.focus(), 60);

      body.querySelectorAll("[data-txtype]").forEach((btn) => {
        btn.addEventListener("click", () => {
          txType = btn.getAttribute("data-txtype");
          selectedCategory =
            txType === "income"
              ? "Salary"
              : txType === "withdrawal"
              ? "Cash"
              : txType === "transfer"
              ? "Transfer"
              : "Food";
          if (txType === "withdrawal") {
            if (!selectedAccount || selectedAccount === "cash") selectedAccount = String(defaultBankId || "");
          } else if (txType === "transfer") {
            ensureTransferBanks();
          } else if (!selectedAccount) {
            selectedAccount = defaultAccountId || "cash";
          }
          renderSheetContent();
        });
      });

      body.querySelectorAll("[data-add-amt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const delta = Number(btn.getAttribute("data-add-amt"));
          const current = parseIndianNumber(amtInput.value) || 0;
          amountDraft = formatIndianInput(String(roundMoney(current + delta)));
          amtInput.value = amountDraft;
        });
      });

      body.querySelectorAll("[data-cat-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedCategory = btn.getAttribute("data-cat-pick");
          body.querySelector("#tx-cat-custom").value = selectedCategory;
          if (!isEdit && isSalaryCategory(txType, selectedCategory)) {
            renderSheetContent();
            return;
          }
          body.querySelectorAll("[data-cat-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-cat-pick") === selectedCategory)
          );
        });
      });

      body.querySelector("#tx-cat-custom")?.addEventListener("input", (e) => {
        selectedCategory = e.target.value;
      });

      body.querySelectorAll("[data-acct-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedAccount = btn.getAttribute("data-acct-pick");
          body.querySelectorAll("[data-acct-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-acct-pick") === selectedAccount)
          );
        });
      });

      body.querySelectorAll("[data-from-acct-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = btn.getAttribute("data-from-acct-pick");
          if (picked === String(selectedToAccount)) {
            selectedToAccount = selectedAccount;
          }
          selectedAccount = picked;
          renderSheetContent();
        });
      });

      body.querySelectorAll("[data-to-acct-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = btn.getAttribute("data-to-acct-pick");
          if (picked === String(selectedAccount)) {
            selectedAccount = selectedToAccount;
          }
          selectedToAccount = picked;
          renderSheetContent();
        });
      });

      const dateInput = body.querySelector("#tx-date-input");
      const cycleInput = body.querySelector("#tx-cycle-input");
      body.querySelectorAll("[data-date-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedDate = btn.getAttribute("data-date-pick");
          if (!cycleManuallyPicked) {
            selectedCycleMonth = defaultCycleMonthForDate(selectedDate, AppStore.activeCycleMonth);
          }
          renderSheetContent();
        });
      });
      dateInput?.addEventListener("change", (e) => {
        selectedDate = e.target.value;
        if (!cycleManuallyPicked) {
          selectedCycleMonth = defaultCycleMonthForDate(selectedDate, AppStore.activeCycleMonth);
        }
        renderSheetContent();
      });

      body.querySelectorAll("[data-cycle-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedCycleMonth = btn.getAttribute("data-cycle-pick");
          cycleManuallyPicked = true;
          renderSheetContent();
        });
      });
      cycleInput?.addEventListener("change", (e) => {
        if (isValidMonthKey(e.target.value)) {
          selectedCycleMonth = e.target.value;
          cycleManuallyPicked = true;
          renderSheetContent();
        }
      });
      body.querySelector("#salary-next-cycle-btn")?.addEventListener("click", () => {
        selectedCycleMonth = nextMonth;
        cycleManuallyPicked = true;
        renderSheetContent();
      });

      body.querySelector("#add-tx-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const amount = parseIndianNumber(amtInput.value);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast("Enter an amount greater than 0", true);
          amtInput.focus();
          return;
        }
        const isTransfer = txType === "transfer";
        const category = isTransfer
          ? "Transfer"
          : (body.querySelector("#tx-cat-custom")?.value.trim() || "Other");
        const description = isTransfer
          ? descInput.value.trim() || "Fund Transfer"
          : descInput.value.trim();
        if (!description) {
          showToast("Description is required", true);
          return;
        }
        if (isTransfer) {
          if (!selectedAccount || !selectedToAccount || String(selectedAccount) === String(selectedToAccount)) {
            showToast("Choose two different bank accounts", true);
            return;
          }
        }
        const entryDate = dateInput.value || getLocalTodayIso();
        const cycleOverride = isTransfer ? null : normalizeCycleMonthOverride(entryDate, selectedCycleMonth);
        const effectiveMonth = cycleOverride || entryDate.slice(0, 7);
        const shouldAdvanceCycle =
          !isEdit &&
          !isTransfer &&
          isSalaryCategory(txType, category) &&
          isValidMonthKey(effectiveMonth) &&
          (!AppStore.activeCycleMonth || effectiveMonth > AppStore.activeCycleMonth) &&
          effectiveMonth > entryDate.slice(0, 7);

        const submitBtn = body.querySelector("#tx-submit-btn");
        submitBtn.disabled = true;
        try {
          const url = isEdit
            ? `/api/transactions/update/${encodeURIComponent(existing.id)}`
            : "/api/transactions";
          const res = await apiFetch(url, {
            method: "POST",
            body: JSON.stringify({
              type: txType,
              amount,
              category,
              description,
              date: entryDate,
              account_id: selectedAccount,
              to_account_id: isTransfer ? selectedToAccount : "",
              cycle_month: cycleOverride,
              include_in_budget: txType === "expense" ? includeInBudget : true,
            }),
          });
          AppStore.txData = res;
          if (shouldAdvanceCycle) {
            try {
              AppStore.profile = await apiFetch("/api/profile", {
                method: "POST",
                body: JSON.stringify({ active_cycle_month: effectiveMonth }),
              });
              AppStore.selectedMonth = effectiveMonth;
            } catch {
              // Keep transaction save successful even if cycle default update fails
            }
          }
          closeSheet();
          renderCurrentRoute();
          if (shouldAdvanceCycle) {
            showToast(`Salary added · Started ${formatMonthLabel(effectiveMonth)} cycle`);
          } else if (isTransfer) {
            showToast(isEdit ? "Transfer updated!" : "Funds transferred!");
          } else if (AppStore.selectedMonth !== "all" && effectiveMonth && effectiveMonth !== AppStore.selectedMonth) {
            showToast(
              isEdit ? `Saved in ${formatMonthLabel(effectiveMonth)}` : `Added to ${formatMonthLabel(effectiveMonth)}`,
              false,
              {
                label: "View",
                onClick: () => {
                  AppStore.selectedMonth = effectiveMonth;
                  renderCurrentRoute();
                },
              }
            );
          } else {
            showToast(isEdit ? "Transaction updated!" : "Transaction added!");
          }
        } catch (err) {
          showToast(err.message, true);
          submitBtn.disabled = false;
        }
      });
    }

    renderSheetContent();
  });
}

/* ==================== AUTH & BOOTSTRAP ==================== */
const BOOT_TIMEOUT_MS = 12000;

function withTimeout(promise, ms, label = "Request") {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out. Please check your connection and try again.`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function showBootScreen(message = "Loading your finances…") {
  const boot = document.getElementById("boot-screen");
  const spinner = document.getElementById("boot-spinner");
  const msg = document.getElementById("boot-message");
  const actions = document.getElementById("boot-actions");
  if (boot) boot.hidden = false;
  if (spinner) spinner.style.display = "";
  if (msg) msg.textContent = message;
  if (actions) actions.style.display = "none";
  document.getElementById("app-shell").hidden = true;
  document.getElementById("auth-screen").hidden = true;
}

function showBootError(message, showSignOut = false) {
  const boot = document.getElementById("boot-screen");
  const spinner = document.getElementById("boot-spinner");
  const msg = document.getElementById("boot-message");
  const actions = document.getElementById("boot-actions");
  const signOutBtn = document.getElementById("boot-signout-btn");
  if (boot) boot.hidden = false;
  if (spinner) spinner.style.display = "none";
  if (msg) msg.textContent = message || "Something went wrong while loading the app.";
  if (actions) actions.style.display = "flex";
  if (signOutBtn) signOutBtn.hidden = !showSignOut;
  document.getElementById("app-shell").hidden = true;
  document.getElementById("auth-screen").hidden = true;
}

function showAuthScreen() {
  const boot = document.getElementById("boot-screen");
  if (boot) boot.hidden = true;
  document.getElementById("app-shell").hidden = true;
  document.getElementById("auth-screen").hidden = false;
}

function resolveInitialSpace(initialHash) {
  if (initialHash === "joint" || initialHash === "joint-stats") return "joint";
  if (["home", "activity", "stats", "wallet", "assets", "debt", "fixed", "wishlist"].includes(initialHash)) {
    return "personal";
  }
  return AppStore.activeSpace;
}

async function showAppShell(sessionUser = null) {
  const boot = document.getElementById("boot-screen");
  if (boot) boot.hidden = true;
  document.getElementById("auth-screen").hidden = true;
  document.getElementById("app-shell").hidden = false;

  const view = document.getElementById("app-view");
  if (view) {
    view.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading your finances…</p></div>`;
  }

  try {
    if (sessionUser) {
      window.SupabaseAuthCache?.setUser(sessionUser);
    }

    const initialHash = window.location.hash.replace(/^#/, "") || "";
    const initialSpace = resolveInitialSpace(initialHash);
    AppStore.activeSpace = initialSpace;
    syncSpaceUi();

    // Load only profile + active space in parallel (no redundant /auth/v1/user or unused personal fetch)
    if (initialSpace === "joint") {
      await withTimeout(
        Promise.all([AppStore.loadJoint(AppStore.selectedMonth), AppStore.loadProfile()]),
        BOOT_TIMEOUT_MS,
        "Loading Joint Account"
      );
    } else {
      await withTimeout(AppStore.loadCore(), BOOT_TIMEOUT_MS, "Loading data");
    }

    const userMeta = (sessionUser && sessionUser.user_metadata) || {};
    const googleName = String(userMeta.full_name || userMeta.name || "").trim();
    if ((!AppStore.profile || !AppStore.profile.name) && googleName) {
      AppStore.profile = {
        ...AppStore.profile,
        name: googleName,
      };
    }

    // Start on active paycheck cycle if it's ahead of the calendar month (e.g. Dec 30 -> Jan 2027)
    if (
      AppStore.activeCycleMonth &&
      AppStore.selectedMonth === getCurrentMonthKey() &&
      AppStore.activeCycleMonth > AppStore.selectedMonth
    ) {
      AppStore.selectedMonth = AppStore.activeCycleMonth;
    }

    const startRoute = initialHash || (initialSpace === "joint" ? "joint" : "home");
    navigateTo(startRoute, false);
  } catch (err) {
    if (view) {
      view.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-emoji">⚠️</div>
          <p style="margin:0 0 14px;">Failed to load data: ${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary btn-sm" id="shell-retry-btn">Try Again</button>
        </div>
      `;
      view.querySelector("#shell-retry-btn")?.addEventListener("click", () => {
        showAppShell(sessionUser || window.SupabaseAuthCache?.getUser() || null);
      });
    }
  }
}

async function bootstrapApp() {
  initTheme();

  document.getElementById("boot-retry-btn")?.addEventListener("click", () => {
    window.location.reload();
  });
  document.getElementById("boot-signout-btn")?.addEventListener("click", async () => {
    if (window.supabaseClient) {
      await window.supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
    }
    window.SupabaseAuthCache?.clear();
    showAuthScreen();
  });

  if (!window.supabaseClient) {
    showBootError(
      window.SupabaseBootError ||
        "Unable to connect to the database client. Please check your internet connection and try again."
    );
    return;
  }

  document.getElementById("theme-toggle-btn")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  document.getElementById("profile-btn")?.addEventListener("click", openProfileSheet);
  document.getElementById("fab-add-btn")?.addEventListener("click", () => {
    const { action } = getFabAction(AppStore.activeSpace, AppStore.route, AppStore.walletTab);
    if (action === "joint-tx") {
      openAddJointTransactionSheet("expense");
    } else if (action === "asset") {
      openAssetSheet("asset");
    } else if (action === "debt") {
      openDebtSheet();
    } else if (action === "fixed") {
      const mk = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : AppStore.selectedMonth;
      openFixedSheet(mk);
    } else if (action === "wishlist") {
      openWishlistSheet();
    } else {
      openAddTransactionSheet("expense");
    }
  });

  document.querySelectorAll("[data-space]").forEach((btn) => {
    btn.addEventListener("click", () => setSpace(btn.getAttribute("data-space")));
  });

  document.getElementById("sheet-close-btn")?.addEventListener("click", closeSheet);
  document.getElementById("sheet-backdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "sheet-backdrop") closeSheet();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const backdrop = document.getElementById("sheet-backdrop");
      if (backdrop && !backdrop.hidden) closeSheet();
    }
  });

  document.querySelectorAll(".nav-item[data-route]").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.getAttribute("data-route")));
  });

  window.addEventListener("hashchange", () => {
    const h = window.location.hash.replace(/^#/, "");
    if (!h || ["access_token", "error"].some((k) => h.startsWith(k))) return;
    if (h === "joint-stats") {
      AppStore.activeSpace = "joint";
      navigateTo("stats", false);
    } else {
      navigateTo(h, false);
    }
  });

  // Google Sign-In wiring
  const googleBtn = document.getElementById("google-signin-btn");
  googleBtn?.addEventListener("click", async () => {
    googleBtn.disabled = true;
    const labelSpan = googleBtn.querySelector("span");
    if (labelSpan) labelSpan.textContent = "Redirecting to Google…";
    try {
      const { error } = await window.supabaseClient.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      showToast(err.message, true);
      googleBtn.disabled = false;
      if (labelSpan) labelSpan.textContent = "Continue with Google";
    }
  });

  // Surface any OAuth error returned in query/hash params
  const qs = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const oauthErr =
    qs.get("error_description") ||
    hashParams.get("error_description") ||
    qs.get("error") ||
    hashParams.get("error");
  if (oauthErr) {
    showToast(oauthErr.replace(/\+/g, " "), true);
    history.replaceState(null, "", window.location.pathname);
  }

  let appShown = false;
  // IMPORTANT: Keep onAuthStateChange synchronous — awaiting Supabase calls inside this
  // callback can deadlock GoTrue's internal session lock (navigator.locks) on mobile Safari/Chrome.
  window.supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      appShown = false;
      window.SupabaseAuthCache?.clear();
      AppStore.txData = null;
      AppStore.jointData = null;
      AppStore.assetsData = null;
      AppStore.debtsData = null;
      AppStore.fixedData = null;
      AppStore.wishlistData = null;
      showAuthScreen();
      return;
    }

    if (session?.user) {
      window.SupabaseAuthCache?.setUser(session.user);
    }

    if (event === "SIGNED_IN" && session && !appShown) {
      appShown = true;
      const user = session.user;
      setTimeout(() => {
        showAppShell(user);
      }, 0);
    }
  });

  try {
    const { data, error } = await withTimeout(
      window.supabaseClient.auth.getSession(),
      BOOT_TIMEOUT_MS,
      "Session check"
    );
    if (error) {
      // Stale/invalid refresh token: clear local state and let the user sign in again cleanly
      await window.supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
      window.SupabaseAuthCache?.clear();
      showAuthScreen();
      showToast("Your session expired. Please sign in again.", true);
      return;
    }
    if (data?.session) {
      window.SupabaseAuthCache?.setUser(data.session.user);
      if (!appShown) {
        appShown = true;
        await showAppShell(data.session.user);
      }
    } else {
      showAuthScreen();
    }
  } catch (err) {
    showBootError(
      err && err.message ? err.message : "Could not connect to Expense Tracker.",
      true
    );
  }
}

document.addEventListener("DOMContentLoaded", bootstrapApp);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Ignore SW registration failures (e.g. restricted browsing modes)
    });
  });
}
