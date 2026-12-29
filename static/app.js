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

function syncSpaceUi() {
  const isJoint = AppStore.activeSpace === "joint";
  document.body.classList.toggle("space-joint", isJoint);
  document.querySelectorAll("[data-space]").forEach((btn) => {
    const active = btn.getAttribute("data-space") === AppStore.activeSpace;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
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

  if (AppStore.route === "home") renderHomeView(container);
  else if (AppStore.route === "activity") renderActivityView(container);
  else if (AppStore.route === "stats") renderStatsView(container);
  else if (AppStore.route === "wallet") renderWalletView(container);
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
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:var(--surface-2);border-radius:var(--radius-sm);">
          <span style="font-size:0.92rem;font-weight:600;">Dark Mode</span>
          <button type="button" class="btn btn-secondary btn-sm" id="prof-theme-btn">${isDark ? "On 🌙" : "Off ☀️"}</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Save Settings</button>
        <button type="button" class="btn btn-secondary btn-block" id="prof-export-btn">⬇ Export Transactions CSV</button>
        <button type="button" class="btn btn-secondary btn-block" id="prof-sample-btn">✨ Load Sample Data</button>
        <button type="button" class="btn btn-danger btn-block" id="prof-signout-btn">Sign Out</button>
      </form>
    `;

    const budgetEl = body.querySelector("#prof-budget");
    attachIndianCommaFormatter(budgetEl);

    body.querySelector("#prof-theme-btn").addEventListener("click", (e) => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      e.target.textContent = next === "dark" ? "On 🌙" : "Off ☀️";
    });

    body.querySelector("#prof-export-btn").addEventListener("click", () => {
      exportTransactionsCsv(
        (AppStore.txData && AppStore.txData.transactions) || [],
        (AppStore.txData && AppStore.txData.bank_accounts) || []
      );
      showToast("CSV exported");
    });

    body.querySelector("#prof-sample-btn").addEventListener("click", async () => {
      const btn = body.querySelector("#prof-sample-btn");
      btn.disabled = true;
      btn.textContent = "Loading sample data…";
      try {
        await loadSampleDataIntoSupabase();
        closeSheet();
        await AppStore.loadCore();
        renderCurrentRoute();
        showToast("Sample data loaded!");
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
        btn.textContent = "✨ Load Sample Data";
      }
    });

    body.querySelector("#prof-signout-btn").addEventListener("click", async () => {
      await window.supabaseClient.auth.signOut();
      AppStore.jointData = null;
      AppStore.profile = { name: "", monthly_budget: 0, updated_at: "" };
      closeSheet();
      showAuthScreen();
    });

    body.querySelector("#profile-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = body.querySelector("#prof-name").value.trim();
      const rawBudget = budgetEl.value.trim();
      const budgetNum = rawBudget ? parseIndianNumber(rawBudget) : 0;
      if (rawBudget && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
        showToast("Enter a valid monthly budget", true);
        return;
      }

      try {
        const res = await apiFetch("/api/profile", {
          method: "POST",
          body: JSON.stringify({ name, monthly_budget: budgetNum > 0 ? roundMoney(budgetNum) : 0 }),
        });
        AppStore.profile = res;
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
  const banks = data.bank_accounts || [];
  const defaultAccountId = data.default_account_id || (banks[0] ? String(banks[0].id) : "cash");

  let txType = isEdit ? existing.type : initialType;
  let selectedCategory = isEdit
    ? existing.category || "Other"
    : txType === "income"
    ? "Salary"
    : txType === "withdrawal"
    ? "Cash"
    : "Food";
  let selectedAccount = isEdit
    ? existing.type === "withdrawal"
      ? ""
      : existing.account_id || defaultAccountId || "cash"
    : txType === "withdrawal"
    ? ""
    : defaultAccountId || "cash";
  let selectedDate = isEdit ? existing.date || getLocalTodayIso() : getLocalTodayIso();
  let descriptionDraft = isEdit ? existing.description || "" : "";
  let amountDraft = isEdit ? formatIndianInput(String(existing.amount || "")) : "";

  openSheet(isEdit ? "Edit Transaction" : "Add Transaction", (body) => {
    function renderSheetContent() {
      const cats =
        txType === "income"
          ? INCOME_CATEGORIES
          : txType === "withdrawal"
          ? [{ name: "Cash", emoji: "💵", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" }]
          : EXPENSE_CATEGORIES;

      const todayIso = getLocalTodayIso();
      const yestIso = getYesterdayIso();

      body.innerHTML = `
        <form id="add-tx-form" class="form-stack">
          <div class="segmented" role="tablist">
            <button type="button" class="segmented-btn ${txType === "expense" ? "active" : ""}" role="tab" aria-selected="${txType === "expense"}" data-txtype="expense">Expense</button>
            <button type="button" class="segmented-btn ${txType === "income" ? "active" : ""}" role="tab" aria-selected="${txType === "income"}" data-txtype="income">Income</button>
            <button type="button" class="segmented-btn ${txType === "withdrawal" ? "active" : ""}" role="tab" aria-selected="${txType === "withdrawal"}" data-txtype="withdrawal">Cash</button>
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

          <div>
            <label class="field-label" for="tx-desc-input">Description</label>
            <input
              type="text"
              class="input"
              id="tx-desc-input"
              value="${escapeHtml(descriptionDraft)}"
              placeholder="${txType === "withdrawal" ? "e.g. ATM Withdrawal" : "What was this for?"}"
              required
            />
          </div>

          ${
            txType !== "withdrawal"
              ? `
                <div>
                  <span class="field-label">Payment Account</span>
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
                    <button type="button" class="chip ${selectedAccount === "cash" ? "active" : ""}" data-acct-pick="cash">
                      💵 Cash
                    </button>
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

          <button type="submit" class="btn btn-primary btn-block" id="tx-submit-btn">
            ${isEdit ? "Save Changes" : `Add ${txType === "income" ? "Income" : txType === "withdrawal" ? "Cash Withdrawal" : "Expense"}`}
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
      if (!isEdit) setTimeout(() => amtInput?.focus(), 60);

      body.querySelectorAll("[data-txtype]").forEach((btn) => {
        btn.addEventListener("click", () => {
          txType = btn.getAttribute("data-txtype");
          selectedCategory = txType === "income" ? "Salary" : txType === "withdrawal" ? "Cash" : "Food";
          if (txType === "withdrawal") selectedAccount = "";
          else if (!selectedAccount) selectedAccount = defaultAccountId || "cash";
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

      const dateInput = body.querySelector("#tx-date-input");
      body.querySelectorAll("[data-date-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedDate = btn.getAttribute("data-date-pick");
          dateInput.value = selectedDate;
          body.querySelectorAll("[data-date-pick]").forEach((b) =>
            b.classList.toggle("active", b.getAttribute("data-date-pick") === selectedDate)
          );
        });
      });
      dateInput?.addEventListener("change", (e) => {
        selectedDate = e.target.value;
      });

      body.querySelector("#add-tx-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const amount = parseIndianNumber(amtInput.value);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast("Enter an amount greater than 0", true);
          amtInput.focus();
          return;
        }
        const category = body.querySelector("#tx-cat-custom").value.trim() || "Other";
        const description = descInput.value.trim();
        if (!description) {
          showToast("Description is required", true);
          return;
        }
        const entryDate = dateInput.value || getLocalTodayIso();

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
              account_id: txType === "withdrawal" ? "" : selectedAccount,
            }),
          });
          AppStore.txData = res;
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

/* ==================== SAMPLE DATA LOADER ==================== */
async function loadSampleDataIntoSupabase() {
  const assetsRes = await apiFetch("/api/assets");
  let hdfcId = "cash";
  let iciciId = "cash";
  if (!assetsRes.bank_accounts.length) {
    const hdfc = await apiFetch("/api/assets", {
      method: "POST",
      body: JSON.stringify({
        section: "bank",
        name: "HDFC Savings",
        category: "Savings",
        institution: "HDFC Bank",
        amount: 85000,
        is_default: true,
        notes: "Primary daily account",
      }),
    });
    const icici = await apiFetch("/api/assets", {
      method: "POST",
      body: JSON.stringify({
        section: "bank",
        name: "ICICI Salary",
        category: "Salary",
        institution: "ICICI Bank",
        amount: 42500,
        is_default: false,
        notes: "Salary & shopping",
      }),
    });
    await apiFetch("/api/assets", {
      method: "POST",
      body: JSON.stringify({
        section: "asset",
        name: "Nifty 50 Index Fund",
        category: "Mutual Funds",
        institution: "Zerodha Coin",
        amount: 145000,
      }),
    });
    hdfcId = hdfc.asset.id;
    iciciId = icici.asset.id;
  } else {
    hdfcId = assetsRes.bank_accounts[0].id;
    iciciId = (assetsRes.bank_accounts[1] || assetsRes.bank_accounts[0]).id;
  }

  const mk = getCurrentMonthKey();
  const today = getLocalTodayIso();
  const yest = getYesterdayIso();
  const samples = [
    { type: "income", date: `${mk}-01`, category: "Salary", description: "Monthly Salary", amount: 85000, account_id: hdfcId },
    { type: "expense", date: `${mk}-03`, category: "Home", description: "Apartment Rent", amount: 22000, account_id: hdfcId },
    { type: "expense", date: `${mk}-06`, category: "Bills", description: "Electricity Bill", amount: 1850, account_id: hdfcId },
    { type: "expense", date: `${mk}-10`, category: "Groceries", description: "BigBasket Groceries", amount: 3420, account_id: hdfcId },
    { type: "withdrawal", date: `${mk}-12`, category: "Cash", description: "ATM Cash Withdrawal", amount: 5000, account_id: "" },
    { type: "expense", date: `${mk}-14`, category: "Shopping", description: "Winter Jacket", amount: 4899, account_id: iciciId },
    { type: "income", date: `${mk}-15`, category: "Freelance", description: "Design Consultation", amount: 18500, account_id: iciciId },
    { type: "expense", date: yest, category: "Transport", description: "Metro Card Recharge", amount: 500, account_id: hdfcId },
    { type: "expense", date: today, category: "Food", description: "Third Wave Coffee", amount: 340, account_id: "cash" },
  ];
  for (const s of samples) {
    await apiFetch("/api/transactions", { method: "POST", body: JSON.stringify(s) });
  }
}

/* ==================== AUTH & BOOTSTRAP ==================== */
function showAuthScreen() {
  document.getElementById("app-shell").hidden = true;
  document.getElementById("auth-screen").hidden = false;
}

async function showAppShell() {
  document.getElementById("auth-screen").hidden = true;
  document.getElementById("app-shell").hidden = false;
  try {
    await AppStore.loadCore();
    const { data: userData } = await window.supabaseClient.auth.getUser();
    const userMeta = (userData && userData.user && userData.user.user_metadata) || {};
    const googleName = String(userMeta.full_name || userMeta.name || "").trim();
    if ((!AppStore.profile || !AppStore.profile.name) && googleName) {
      AppStore.profile = {
        ...AppStore.profile,
        name: googleName,
      };
    }
    const initialHash = window.location.hash.replace(/^#/, "") || "home";
    navigateTo(initialHash, false);
  } catch (err) {
    const view = document.getElementById("app-view");
    if (view) {
      view.innerHTML = `<div class="card empty-state"><p>Failed to load data: ${escapeHtml(err.message)}</p></div>`;
    }
  }
}

async function bootstrapApp() {
  initTheme();

  document.getElementById("theme-toggle-btn")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  document.getElementById("profile-btn")?.addEventListener("click", openProfileSheet);
  document.getElementById("fab-add-btn")?.addEventListener("click", () => {
    if (AppStore.activeSpace === "joint") openAddJointTransactionSheet("expense");
    else openAddTransactionSheet("expense");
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
  window.supabaseClient.auth.onAuthStateChange(async (event, session) => {
    if (event === "SIGNED_IN" && session && !appShown) {
      appShown = true;
      await showAppShell();
    } else if (event === "SIGNED_OUT") {
      appShown = false;
      showAuthScreen();
    }
  });

  const { data } = await window.supabaseClient.auth.getSession();
  if (data?.session) {
    appShown = true;
    await showAppShell();
  } else {
    showAuthScreen();
  }
}

document.addEventListener("DOMContentLoaded", bootstrapApp);
