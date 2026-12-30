/* Wallet Hub View: Assets, Debt, Fixed Bills, Wishlist */

async function renderWalletView(container) {
  const tab = AppStore.walletTab || "assets";

  container.innerHTML = `
    <div class="segmented" role="tablist" aria-label="Wallet sections">
      <button type="button" class="segmented-btn ${tab === "assets" ? "active" : ""}" data-wtab="assets">Assets</button>
      <button type="button" class="segmented-btn ${tab === "debt" ? "active" : ""}" data-wtab="debt">Debt</button>
      <button type="button" class="segmented-btn ${tab === "fixed" ? "active" : ""}" data-wtab="fixed">Fixed</button>
      <button type="button" class="segmented-btn ${tab === "wishlist" ? "active" : ""}" data-wtab="wishlist">Wishlist</button>
    </div>
    <div id="wallet-subview" class="form-stack" style="gap:14px;">
      <div class="loading-state" style="padding:36px 0;"><div class="spinner"></div></div>
    </div>
  `;

  container.querySelectorAll("[data-wtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      AppStore.walletTab = btn.getAttribute("data-wtab");
      const desiredHash = `#${AppStore.walletTab}`;
      if (window.location.hash !== desiredHash) {
        history.replaceState(null, "", desiredHash);
      }
      if (typeof updateFabButton === "function") updateFabButton();
      renderWalletView(container);
    });
  });

  const subview = container.querySelector("#wallet-subview");
  try {
    if (tab === "assets") await renderAssetsTab(subview);
    else if (tab === "debt") await renderDebtTab(subview);
    else if (tab === "fixed") await renderFixedTab(subview);
    else if (tab === "wishlist") await renderWishlistTab(subview);
  } catch (err) {
    subview.innerHTML = `<div class="card empty-state"><p>${escapeHtml(err.message)}</p></div>`;
  }
}

/* ==================== ASSETS TAB ==================== */
async function renderAssetsTab(subview) {
  const data = await AppStore.loadAssets();

  const banks = sortBankAccounts(data.bank_accounts);
  const investments = data.investments || [];
  const items = [...banks, ...investments];
  const bankTotal = Number(data.bank_total ?? roundMoney(banks.reduce((s, b) => s + Number(b.amount || 0), 0)));
  const investmentsTotal = Number(
    data.investments_total ?? roundMoney(investments.reduce((s, a) => s + Number(a.amount || 0), 0))
  );
  const totalAssets = Number(data.total_assets ?? roundMoney(bankTotal + investmentsTotal));

  subview.innerHTML = `
    <section class="hero-card assets-hero">
      <div class="hero-label">Total Assets</div>
      <div class="hero-balance tabular">${formatCurrency(totalAssets)}</div>
      <div class="hero-stats">
        <div class="hero-stat-pill">
          <div class="hero-stat-label">Savings Accounts</div>
          <div class="hero-stat-value tabular">${formatCurrency(bankTotal)}</div>
        </div>
        <div class="hero-stat-pill">
          <div class="hero-stat-label">Investments</div>
          <div class="hero-stat-value tabular">${formatCurrency(investmentsTotal)}</div>
        </div>
      </div>
    </section>

    <div class="section-header" style="margin-bottom:0;gap:8px;flex-wrap:wrap;">
      <h2 class="section-title">Bank Accounts</h2>
      <div style="display:flex;gap:8px;align-items:center;">
        ${
          banks.length >= 2
            ? `<button type="button" class="btn btn-secondary btn-sm" id="transfer-bank-btn">⇄ Transfer</button>`
            : ""
        }
        <button type="button" class="btn btn-primary btn-sm" id="add-bank-btn">+ Add Bank</button>
      </div>
    </div>
    ${
      banks.length
        ? banks.map((b) => renderAssetCard(b)).join("")
        : `<div class="card empty-state" style="padding:20px;"><p style="margin:0;">No bank accounts added yet.</p></div>`
    }

    <div class="section-header" style="margin-bottom:0;margin-top:6px;">
      <h2 class="section-title">Investments & Other Assets</h2>
      <button type="button" class="btn btn-secondary btn-sm" id="add-inv-btn">+ Add Asset</button>
    </div>
    ${
      investments.length
        ? investments.map((a) => renderAssetCard(a)).join("")
        : `<div class="card empty-state" style="padding:20px;"><p style="margin:0;">No investments or assets added yet.</p></div>`
    }
  `;

  subview.querySelector("#add-bank-btn")?.addEventListener("click", () => openAssetSheet("bank"));
  subview.querySelector("#transfer-bank-btn")?.addEventListener("click", async () => {
    try {
      await AppStore.ensurePersonalLoaded();
      openAddTransactionSheet("transfer");
    } catch (err) {
      showToast(err.message, true);
    }
  });
  subview.querySelector("#add-inv-btn")?.addEventListener("click", () => openAssetSheet("asset"));

  subview.querySelectorAll("[data-edit-asset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-edit-asset");
      const item = items.find((x) => String(x.id) === String(id));
      if (item) openAssetSheet(item.section, item);
    });
  });

  subview.querySelectorAll("[data-del-asset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-asset");
      const item = items.find((x) => String(x.id) === String(id));
      openConfirmSheet("Delete Asset?", `Remove "${item?.name || "this item"}"?`, "Delete", async () => {
        await apiFetch(`/api/assets/${encodeURIComponent(id)}`, { method: "DELETE" });
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast("Asset deleted");
      });
    });
  });
}

function renderAssetCard(item) {
  const isBank = item.section === "bank";
  return `
    <div class="entity-card">
      <div class="entity-top">
        <div>
          <div class="entity-title">
            ${escapeHtml(item.name)}
            ${item.is_default ? `<span class="badge badge-primary" style="margin-left:6px;">Default</span>` : ""}
          </div>
          <div class="entity-sub">
            ${escapeHtml(item.category)}${item.institution ? ` · ${escapeHtml(item.institution)}` : ""}
          </div>
        </div>
        <div class="entity-amount tabular">${formatCurrency(item.amount)}</div>
      </div>
      ${item.notes ? `<div class="entity-sub">${escapeHtml(item.notes)}</div>` : ""}
      <div class="entity-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-edit-asset="${escapeHtml(item.id)}">Edit</button>
        <button type="button" class="btn btn-danger btn-sm" data-del-asset="${escapeHtml(item.id)}">Delete</button>
      </div>
    </div>
  `;
}

function openAssetSheet(section, existing = null) {
  const isEdit = Boolean(existing);
  let activeSection = section === "bank" ? "bank" : "asset";

  function renderAssetForm(body) {
    const isBank = activeSection === "bank";
    const cats = isBank
      ? ["Savings", "Salary", "Current", "Credit Card", "Wallet"]
      : ["Fixed Deposit", "Mutual Funds", "Stocks", "Gold", "PPF/EPF", "Real Estate", "Crypto", "Other"];

    const titleEl = document.getElementById("sheet-title");
    if (titleEl) {
      titleEl.textContent = `${isEdit ? "Edit" : "Add"} ${isBank ? "Bank Account" : "Asset"}`;
    }

    body.innerHTML = `
      <form id="asset-form" class="form-stack">
        ${
          !isEdit
            ? `
              <div class="segmented" role="tablist" aria-label="Asset type">
                <button type="button" class="segmented-btn ${!isBank ? "active" : ""}" role="tab" aria-selected="${!isBank}" data-asset-section="asset">Asset</button>
                <button type="button" class="segmented-btn ${isBank ? "active" : ""}" role="tab" aria-selected="${isBank}" data-asset-section="bank">Bank Account</button>
              </div>
            `
            : ""
        }
        <div>
          <label class="field-label" for="af-name">${isBank ? "Account Name" : "Asset Name"}</label>
          <input class="input" id="af-name" required value="${escapeHtml(existing?.name || "")}" placeholder="${isBank ? "e.g. HDFC Savings" : "e.g. Nifty 50 Index"}" />
        </div>
        <div>
          <label class="field-label" for="af-cat">Category</label>
          <select class="select" id="af-cat">
            ${cats.map((c) => `<option value="${c}" ${existing?.category === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="field-label" for="af-amount">${isBank ? "Current Balance (₹)" : "Current Value (₹)"}</label>
          <input class="input tabular" id="af-amount" required inputmode="decimal" value="${existing ? formatIndianInput(String(existing.amount)) : ""}" placeholder="0.00" />
        </div>
        <div>
          <label class="field-label" for="af-inst">${isBank ? "Bank / Institution" : "Platform / Custodian"}</label>
          <input class="input" id="af-inst" value="${escapeHtml(existing?.institution || "")}" placeholder="Optional" />
        </div>
        ${
          isBank
            ? `<label style="display:flex;align-items:center;gap:10px;font-size:0.9rem;font-weight:600;cursor:pointer;">
                <input type="checkbox" id="af-default" ${existing?.is_default ? "checked" : ""} style="width:18px;height:18px;" />
                Set as default bank for transactions
              </label>`
            : ""
        }
        <div>
          <label class="field-label" for="af-notes">Notes</label>
          <input class="input" id="af-notes" value="${escapeHtml(existing?.notes || "")}" placeholder="Optional" />
        </div>
        <button type="submit" class="btn btn-primary btn-block">${isEdit ? "Save Changes" : "Save"}</button>
      </form>
    `;

    body.querySelectorAll("[data-asset-section]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSection = btn.getAttribute("data-asset-section");
        renderAssetForm(body);
      });
    });

    const amtEl = body.querySelector("#af-amount");
    attachIndianCommaFormatter(amtEl);

    body.querySelector("#asset-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = parseIndianNumber(amtEl.value);
      if (!Number.isFinite(amount)) {
        showToast("Please enter a valid amount", true);
        return;
      }
      const payload = {
        section: activeSection,
        name: body.querySelector("#af-name").value.trim(),
        category: body.querySelector("#af-cat").value,
        amount,
        institution: body.querySelector("#af-inst").value.trim(),
        notes: body.querySelector("#af-notes").value.trim(),
        is_default: isBank ? Boolean(body.querySelector("#af-default")?.checked) : false,
      };
      try {
        const url = isEdit ? `/api/assets/update/${encodeURIComponent(existing.id)}` : "/api/assets";
        await apiFetch(url, { method: "POST", body: JSON.stringify(payload) });
        closeSheet();
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast(isEdit ? "Asset updated" : isBank ? "Bank account added" : "Asset added");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  openSheet(`${isEdit ? "Edit" : "Add"} ${activeSection === "bank" ? "Bank Account" : "Asset"}`, renderAssetForm);
}

/* ==================== DEBT TAB ==================== */
async function renderDebtTab(subview) {
  const [data] = await Promise.all([
    AppStore.loadDebts(),
    AppStore.ensurePersonalLoaded(),
  ]);
  const debts = data.debts || [];
  const totalDue = Number(data.total_due || 0);
  const txList = (AppStore.txData && AppStore.txData.transactions) || [];
  const txById = new Map(txList.map((t) => [String(t.id), t]));

  subview.innerHTML = `
    <section class="card">
      <div class="field-label" style="margin-bottom:2px;">Total Debt Due</div>
      <div class="tabular" style="font-size:1.3rem;font-weight:800;color:var(--expense);">${formatCurrency(totalDue)}</div>
    </section>

    <div class="section-header" style="margin-bottom:0;">
      <h2 class="section-title">Loans (${debts.length})</h2>
      <button type="button" class="btn btn-primary btn-sm" id="add-debt-btn">+ Add Loan</button>
    </div>

    ${
      debts.length
        ? debts
            .map(
              (d) => `
          <div class="entity-card">
            <div class="entity-top">
              <div>
                <div class="entity-title">${escapeHtml(d.name)}</div>
                <div class="entity-sub">${escapeHtml(d.lender || "Loan")} · ${d.roi}% ROI · ${d.remaining_months} mos left</div>
              </div>
              <div class="entity-amount tabular" style="color:var(--expense);">${formatCurrency(d.total_due)}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <span class="badge">EMI: ${formatCurrency(d.emi_amount)}</span>
              <span class="badge">Interest/mo: ${formatCurrency(d.monthly_interest)}</span>
              ${d.emi_warning ? `<span class="badge badge-warning">EMI ≤ Interest</span>` : ""}
            </div>
            ${d.notes ? `<div class="entity-sub">${escapeHtml(d.notes)}</div>` : ""}
            <div class="entity-actions">
              <button type="button" class="btn btn-primary btn-sm" data-pay-debt="${escapeHtml(d.id)}">+ Record Payment</button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-debt="${escapeHtml(d.id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-debt="${escapeHtml(d.id)}">Delete</button>
            </div>
            ${
              Array.isArray(d.payments) && d.payments.length
                ? `
                  <details class="debt-history">
                    <summary>Payment history (${d.payments.length})</summary>
                    <div class="debt-history-list">
                      ${d.payments
                        .map((p) => {
                          const linkedTx = p.expense_tx_id ? txById.get(String(p.expense_tx_id)) : null;
                          const acctLabel = linkedTx ? AppStore.getAccountName(linkedTx.account_id) : "";
                          return `
                        <div class="debt-history-row">
                          <span>${escapeHtml(formatFriendlyDate(p.date))}${acctLabel ? ` · ${escapeHtml(acctLabel)}` : ""}</span>
                          <span class="tabular" style="font-weight:700;">${formatCurrency(p.amount)}</span>
                          <button type="button" class="link-btn" style="color:var(--expense);font-size:0.76rem;padding:2px 4px;" data-del-debt-pay="${escapeHtml(p.id)}">Undo</button>
                        </div>
                      `;
                        })
                        .join("")}
                    </div>
                  </details>
                `
                : ""
            }
          </div>
        `
            )
            .join("")
        : `<div class="card empty-state"><div class="empty-state-emoji">🎉</div><p>No active loans tracked.</p></div>`
    }
  `;

  subview.querySelector("#add-debt-btn")?.addEventListener("click", () => openDebtSheet());
  subview.querySelectorAll("[data-edit-debt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const d = debts.find((x) => String(x.id) === btn.getAttribute("data-edit-debt"));
      if (d) openDebtSheet(d);
    });
  });
  subview.querySelectorAll("[data-pay-debt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const d = debts.find((x) => String(x.id) === btn.getAttribute("data-pay-debt"));
      if (d) openDebtPaymentSheet(d);
    });
  });
  subview.querySelectorAll("[data-del-debt-pay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const payId = btn.getAttribute("data-del-debt-pay");
      openConfirmSheet(
        "Reverse Loan Payment?",
        "This restores the loan principal and removes the linked expense transaction.",
        "Reverse Payment",
        async () => {
          await apiFetch(`/api/debts/payments/${encodeURIComponent(payId)}`, { method: "DELETE" });
          await AppStore.refreshTransactions();
          renderWalletView(document.getElementById("app-view"));
          showToast("Loan payment reversed");
        }
      );
    });
  });
  subview.querySelectorAll("[data-del-debt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-debt");
      const d = debts.find((x) => String(x.id) === id);
      openConfirmSheet("Delete Loan?", `Remove "${d?.name || "loan"}"?`, "Delete", async () => {
        await apiFetch(`/api/debts/${encodeURIComponent(id)}`, { method: "DELETE" });
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast("Loan deleted");
      });
    });
  });
}

function openDebtSheet(existing = null) {
  const isEdit = Boolean(existing);
  openSheet(isEdit ? "Edit Loan" : "Add Loan", (body) => {
    body.innerHTML = `
      <form id="debt-form" class="form-stack">
        <div>
          <label class="field-label" for="df-name">Loan Name</label>
          <input class="input" id="df-name" required value="${escapeHtml(existing?.name || "")}" placeholder="e.g. Home Loan" />
        </div>
        <div>
          <label class="field-label" for="df-lender">Lender</label>
          <input class="input" id="df-lender" value="${escapeHtml(existing?.lender || "")}" placeholder="e.g. SBI" />
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label" for="df-due">Amount Due (₹)</label>
            <input class="input tabular" id="df-due" required inputmode="decimal" value="${existing ? formatIndianInput(String(existing.total_due)) : ""}" />
          </div>
          <div>
            <label class="field-label" for="df-roi">ROI (% p.a.)</label>
            <input class="input tabular" id="df-roi" type="number" step="0.01" min="0" max="100" required value="${existing ? existing.roi : "8.5"}" />
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label" for="df-months">Months Left</label>
            <input class="input tabular" id="df-months" type="number" min="0" value="${existing ? existing.remaining_months : "60"}" />
          </div>
          <div>
            <label class="field-label" for="df-emi">EMI (₹, optional)</label>
            <input class="input tabular" id="df-emi" inputmode="decimal" value="${existing ? formatIndianInput(String(existing.emi_amount)) : ""}" placeholder="Auto" />
          </div>
        </div>
        <div>
          <label class="field-label" for="df-notes">Notes</label>
          <input class="input" id="df-notes" value="${escapeHtml(existing?.notes || "")}" placeholder="Optional" />
        </div>
        <button type="submit" class="btn btn-primary btn-block">${isEdit ? "Save Loan" : "Add Loan"}</button>
      </form>
    `;
    const dueEl = body.querySelector("#df-due");
    const roiEl = body.querySelector("#df-roi");
    const monthsEl = body.querySelector("#df-months");
    const emiEl = body.querySelector("#df-emi");
    attachIndianCommaFormatter(dueEl);
    attachIndianCommaFormatter(emiEl);

    let emiManuallyEdited = false;
    emiEl.addEventListener("input", () => {
      emiManuallyEdited = emiEl.value.trim().length > 0;
    });
    const clearStaleEmi = () => {
      if (isEdit && !emiManuallyEdited && emiEl.value.trim()) {
        emiEl.value = "";
        emiEl.placeholder = "Auto (recalculated)";
      }
    };
    dueEl.addEventListener("input", clearStaleEmi);
    roiEl.addEventListener("input", clearStaleEmi);
    monthsEl.addEventListener("input", clearStaleEmi);

    body.querySelector("#debt-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const total_due = parseIndianNumber(dueEl.value);
      const emiVal = emiEl.value.trim() ? parseIndianNumber(emiEl.value) : "";
      if (!Number.isFinite(total_due) || (isEdit ? total_due < 0 : total_due <= 0)) {
        showToast("Enter a valid amount due", true);
        return;
      }
      const payload = {
        name: body.querySelector("#df-name").value.trim(),
        lender: body.querySelector("#df-lender").value.trim(),
        total_due,
        roi: Number(body.querySelector("#df-roi").value),
        remaining_months: body.querySelector("#df-months").value.trim(),
        emi_amount: emiVal,
        notes: body.querySelector("#df-notes").value.trim(),
      };
      try {
        const url = isEdit ? `/api/debts/update/${encodeURIComponent(existing.id)}` : "/api/debts";
        await apiFetch(url, { method: "POST", body: JSON.stringify(payload) });
        closeSheet();
        renderWalletView(document.getElementById("app-view"));
        showToast(isEdit ? "Loan updated" : "Loan added");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

function openDebtPaymentSheet(debt) {
  const banks = sortBankAccounts(AppStore.txData && AppStore.txData.bank_accounts);
  const hasMultipleBanks = banks.length > 1;
  const totalDue = roundMoney(Math.max(0, Number(debt.total_due || 0)));
  const emiAmount = roundMoney(Math.max(0, Number(debt.emi_amount || 0)));
  const monthlyInterest =
    debt.monthly_interest !== undefined && debt.monthly_interest !== null
      ? roundMoney(Math.max(0, Number(debt.monthly_interest)))
      : roundMoney(Math.max(0, totalDue * (Number(debt.roi || 0) / 12 / 100)));
  let selectedMode = emiAmount > 0 ? "emi" : "custom";

  openSheet(`Pay ${debt.name}`, (body) => {
    const initialVal = getDebtPaymentPreset(debt, selectedMode);
    body.innerHTML = `
      <form id="debt-pay-form" class="form-stack">
        <div class="entity-sub">Remaining balance: <strong class="tabular">${formatCurrency(totalDue)}</strong></div>
        <div class="segmented" role="tablist" aria-label="Payment type">
          <button type="button" class="segmented-btn ${selectedMode === "emi" ? "active" : ""}" role="tab" aria-selected="${selectedMode === "emi"}" data-pay-mode="emi">Pay EMI</button>
          <button type="button" class="segmented-btn ${selectedMode === "custom" ? "active" : ""}" role="tab" aria-selected="${selectedMode === "custom"}" data-pay-mode="custom">Pay Custom</button>
          <button type="button" class="segmented-btn ${selectedMode === "full" ? "active" : ""}" role="tab" aria-selected="${selectedMode === "full"}" data-pay-mode="full">Pay Full</button>
        </div>
        <div>
          <label class="field-label" for="dp-amount">Payment Amount (₹)</label>
          <input class="input tabular" id="dp-amount" required inputmode="decimal" value="${initialVal !== null ? formatIndianInput(String(initialVal)) : ""}" placeholder="0.00" />
          <div id="dp-mode-hint" class="entity-sub" style="margin-top:6px;"></div>
        </div>
        <div>
          <label class="field-label" for="dp-acct">Deduct From Account</label>
          <select class="select" id="dp-acct" required>
            ${
              hasMultipleBanks
                ? `<option value="" disabled selected>Select bank account…</option>`
                : ""
            }
            ${banks
              .map(
                (b, idx) =>
                  `<option value="${escapeHtml(b.id)}" ${!hasMultipleBanks && idx === 0 ? "selected" : ""}>${escapeHtml(b.name)} (${escapeHtml(formatCurrency(b.amount))})</option>`
              )
              .join("")}
            <option value="cash" ${banks.length === 0 ? "selected" : ""}>Cash</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="dp-date">Date</label>
          <input class="input" id="dp-date" type="date" required value="${getLocalTodayIso()}" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="dp-include-budget" checked style="width:16px;height:16px;accent-color:var(--primary);" />
          Include in monthly budget
        </label>
        <button type="submit" class="btn btn-primary btn-block" id="dp-submit-btn">Record Payment & Log Expense</button>
      </form>
    `;
    const amtEl = body.querySelector("#dp-amount");
    const acctEl = body.querySelector("#dp-acct");
    const hintEl = body.querySelector("#dp-mode-hint");
    const modeBtns = body.querySelectorAll("[data-pay-mode]");
    attachIndianCommaFormatter(amtEl);

    function syncModeUi(mode) {
      selectedMode = mode;
      modeBtns.forEach((btn) => {
        const isActive = btn.getAttribute("data-pay-mode") === mode;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
      });
      if (mode === "emi") {
        if (emiAmount <= 0) {
          hintEl.style.color = "";
          hintEl.textContent = "No EMI set for this loan — enter an amount or choose Pay Custom / Pay Full.";
        } else if (emiAmount > totalDue) {
          hintEl.style.color = "var(--expense)";
          hintEl.textContent = `Described EMI (${formatCurrency(emiAmount)}) exceeds remaining principal (${formatCurrency(totalDue)}). Use Pay Full or lower the amount.`;
        } else {
          hintEl.style.color = "";
          hintEl.textContent = `Described EMI: ${formatCurrency(emiAmount)}`;
        }
      } else if (mode === "custom") {
        hintEl.style.color = "";
        hintEl.textContent =
          monthlyInterest > 0
            ? `Est. monthly interest: ${formatCurrency(monthlyInterest)} — edit as needed`
            : `No monthly interest (${debt.roi || 0}% ROI) — enter a custom amount`;
      } else {
        hintEl.style.color = "";
        hintEl.textContent = `Pays off full remaining principal: ${formatCurrency(totalDue)}`;
      }
    }

    syncModeUi(selectedMode);

    modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-pay-mode");
        const preset = getDebtPaymentPreset(debt, mode);
        amtEl.value = preset !== null ? formatIndianInput(String(preset)) : "";
        syncModeUi(mode);
        if (mode === "custom") {
          amtEl.focus();
          amtEl.select();
        }
      });
    });

    amtEl.addEventListener("input", () => {
      if (selectedMode !== "custom") {
        const typed = parseIndianNumber(amtEl.value);
        const preset = getDebtPaymentPreset(debt, selectedMode);
        if (preset === null || !Number.isFinite(typed) || roundMoney(typed) !== preset) {
          syncModeUi("custom");
        }
      }
    });

    body.querySelector("#debt-pay-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = parseIndianNumber(amtEl.value);
      const account_id = String(acctEl.value || "").trim();
      if (!Number.isFinite(amount) || amount <= 0) {
        showToast("Enter a valid payment amount", true);
        return;
      }
      if (amount > totalDue) {
        showToast(`Payment cannot exceed remaining principal (${formatCurrency(totalDue)})`, true);
        return;
      }
      if (!account_id) {
        showToast("Select the account to deduct from", true);
        return;
      }
      try {
        await apiFetch(`/api/debts/payments/${encodeURIComponent(debt.id)}`, {
          method: "POST",
          body: JSON.stringify({
            amount,
            date: body.querySelector("#dp-date").value,
            account_id,
            include_in_budget: Boolean(body.querySelector("#dp-include-budget")?.checked),
          }),
        });
        closeSheet();
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast("Loan payment recorded");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

/* ==================== FIXED EXPENSES TAB ==================== */
async function renderFixedTab(subview) {
  const mk = AppStore.selectedMonth === "all" ? getCurrentMonthKey() : AppStore.selectedMonth;
  const data = await AppStore.loadFixed(mk);
  const items = sortFixedExpenses(data.items || []);
  const totalFixed = Number(data.total_monthly || 0);
  const paidTotal = Number(data.completed_total || 0);

  subview.innerHTML = `
    <div class="month-switcher">
      <button type="button" class="month-arrow" id="fix-prev-month" aria-label="Previous month">‹</button>
      <span class="month-label-btn">${escapeHtml(formatMonthLabel(mk))}</span>
      <button type="button" class="month-arrow" id="fix-next-month" aria-label="Next month">›</button>
    </div>

    <section class="card" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      <div>
        <div class="field-label" style="margin-bottom:2px;">Monthly Bills</div>
        <div class="tabular" style="font-size:1.25rem;font-weight:800;">${formatCurrency(totalFixed)}</div>
      </div>
      <div>
        <div class="field-label" style="margin-bottom:2px;">Paid This Month</div>
        <div class="tabular" style="font-size:1.25rem;font-weight:800;color:var(--income);">${formatCurrency(paidTotal)}</div>
      </div>
    </section>

    <div class="section-header" style="margin-bottom:0;">
      <h2 class="section-title">Recurring Bills (${items.length})</h2>
      <button type="button" class="btn btn-primary btn-sm" id="add-fixed-btn">+ Add Bill</button>
    </div>

    ${
      items.length
        ? items
            .map((item) => {
              const isDone = Boolean(item.completed);
              return `
                <div class="entity-card">
                  <div class="entity-top">
                    <div>
                      <div class="entity-title">
                        ${escapeHtml(item.name)}
                        ${isDone ? `<span class="badge badge-income" style="margin-left:6px;">Paid</span>` : `<span class="badge badge-warning" style="margin-left:6px;">Due ${ordinalDay(item.due_day)}</span>`}
                      </div>
                      <div class="entity-sub">${escapeHtml(item.category)}${item.account_id ? ` · ${escapeHtml(AppStore.getAccountName(item.account_id))}` : ""}${item.include_in_budget === false ? ` · Off budget` : ""}</div>
                    </div>
                    <div class="entity-amount tabular">${formatCurrency(item.amount)}</div>
                  </div>
                  ${item.notes ? `<div class="entity-sub">${escapeHtml(item.notes)}</div>` : ""}
                  <div class="entity-actions">
                    <button type="button" class="btn ${isDone ? "btn-secondary" : "btn-primary"} btn-sm" data-toggle-fixed="${escapeHtml(item.id)}" data-done="${isDone ? "1" : "0"}">
                      ${isDone ? "Undo Paid" : "✓ Mark Paid"}
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-fixed="${escapeHtml(item.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-fixed="${escapeHtml(item.id)}">Delete</button>
                  </div>
                </div>
              `;
            })
            .join("")
        : `<div class="card empty-state"><div class="empty-state-emoji">📅</div><p>No recurring bills added yet.</p></div>`
    }
  `;

  subview.querySelector("#fix-prev-month")?.addEventListener("click", () => {
    AppStore.selectedMonth = shiftMonthKey(mk, -1);
    renderWalletView(document.getElementById("app-view"));
  });
  subview.querySelector("#fix-next-month")?.addEventListener("click", () => {
    AppStore.selectedMonth = shiftMonthKey(mk, 1);
    renderWalletView(document.getElementById("app-view"));
  });
  subview.querySelector("#add-fixed-btn")?.addEventListener("click", () => openFixedSheet(mk));

  subview.querySelectorAll("[data-edit-fixed]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-edit-fixed");
      const item = items.find((x) => String(x.id) === String(id));
      if (item) openFixedSheet(mk, item);
    });
  });

  subview.querySelectorAll("[data-toggle-fixed]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-toggle-fixed");
      const isDone = btn.getAttribute("data-done") === "1";
      const item = items.find((x) => String(x.id) === String(id));
      const txDate = defaultDateForFixedMonth(mk, item ? item.due_day : 1);
      try {
        const endpoint = isDone
          ? `/api/fixed/uncomplete/${encodeURIComponent(id)}`
          : `/api/fixed/complete/${encodeURIComponent(id)}`;
        await apiFetch(endpoint, {
          method: "POST",
          body: JSON.stringify({ month: mk, date: txDate }),
        });
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast(isDone ? "Bill marked unpaid" : "Bill marked paid & logged");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  subview.querySelectorAll("[data-del-fixed]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-fixed");
      openConfirmSheet("Delete Fixed Bill?", "Remove this recurring bill template?", "Delete", async () => {
        await apiFetch(`/api/fixed/${encodeURIComponent(id)}?month=${encodeURIComponent(mk)}`, {
          method: "DELETE",
        });
        renderWalletView(document.getElementById("app-view"));
        showToast("Fixed bill deleted");
      });
    });
  });
}

function openFixedSheet(monthKey, existing = null) {
  const isEdit = Boolean(existing);
  const banks = sortBankAccounts(AppStore.txData && AppStore.txData.bank_accounts);
  openSheet(isEdit ? "Edit Recurring Bill" : "Add Recurring Bill", (body) => {
    body.innerHTML = `
      <form id="fixed-form" class="form-stack">
        <div>
          <label class="field-label" for="ff-name">Bill Name</label>
          <input class="input" id="ff-name" required value="${escapeHtml(existing?.name || "")}" placeholder="e.g. House Rent, Broadband" />
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label" for="ff-amount">Amount (₹)</label>
            <input class="input tabular" id="ff-amount" required inputmode="decimal" value="${existing ? formatIndianInput(String(existing.amount)) : ""}" placeholder="0.00" />
          </div>
          <div>
            <label class="field-label" for="ff-due">Due Day (1-31)</label>
            <input class="input tabular" id="ff-due" type="number" min="1" max="31" value="${existing ? existing.due_day : "5"}" />
          </div>
        </div>
        <div>
          <label class="field-label" for="ff-cat">Category</label>
          <input class="input" id="ff-cat" value="${escapeHtml(existing?.category || "Bills")}" />
        </div>
        <div>
          <label class="field-label" for="ff-acct">Account</label>
          <select class="select" id="ff-acct">
            <option value="" ${!existing?.account_id ? "selected" : ""}>Default Account</option>
            <option value="cash" ${existing?.account_id === "cash" ? "selected" : ""}>Cash</option>
            ${banks.map((b) => `<option value="${escapeHtml(b.id)}" ${String(existing?.account_id) === String(b.id) ? "selected" : ""}>${escapeHtml(b.name)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="field-label" for="ff-notes">Notes</label>
          <input class="input" id="ff-notes" value="${escapeHtml(existing?.notes || "")}" placeholder="Optional" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="ff-include-budget" ${existing && existing.include_in_budget === false ? "" : "checked"} style="width:16px;height:16px;accent-color:var(--primary);" />
          Include in monthly budget
        </label>
        <button type="submit" class="btn btn-primary btn-block">${isEdit ? "Save Changes" : "Save Bill"}</button>
      </form>
    `;
    const amtEl = body.querySelector("#ff-amount");
    attachIndianCommaFormatter(amtEl);

    body.querySelector("#fixed-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = parseIndianNumber(amtEl.value);
      if (!Number.isFinite(amount) || amount <= 0) {
        showToast("Enter a valid amount", true);
        return;
      }
      try {
        const url = isEdit ? `/api/fixed/update/${encodeURIComponent(existing.id)}` : "/api/fixed";
        await apiFetch(url, {
          method: "POST",
          body: JSON.stringify({
            name: body.querySelector("#ff-name").value.trim(),
            amount,
            due_day: body.querySelector("#ff-due").value,
            category: body.querySelector("#ff-cat").value.trim() || "Bills",
            account_id: body.querySelector("#ff-acct").value,
            notes: body.querySelector("#ff-notes").value.trim(),
            include_in_budget: Boolean(body.querySelector("#ff-include-budget")?.checked),
            month: monthKey,
          }),
        });
        closeSheet();
        renderWalletView(document.getElementById("app-view"));
        showToast(isEdit ? "Fixed bill updated" : "Fixed bill added");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

/* ==================== WISHLIST TAB ==================== */
async function renderWishlistTab(subview) {
  const data = await AppStore.loadWishlist();
  const items = data.items || [];
  const pending = items.filter((i) => !i.purchased);
  const purchased = items.filter((i) => i.purchased);
  const totalPending = roundMoney(pending.reduce((s, i) => s + Number(i.estimated_amount), 0));

  subview.innerHTML = `
    <section class="card" style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div class="field-label" style="margin-bottom:2px;">Planned Wishlist</div>
        <div class="tabular" style="font-size:1.3rem;font-weight:800;">${formatCurrency(totalPending)}</div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="add-wish-btn">+ Add Item</button>
    </section>

    ${
      pending.length
        ? pending
            .map(
              (item) => `
          <div class="entity-card">
            <div class="entity-top">
              <div>
                <div class="entity-title">${escapeHtml(item.name)}</div>
                <div class="entity-sub">${escapeHtml(item.category)}${item.notes ? ` · ${escapeHtml(item.notes)}` : ""}${item.include_in_budget === false ? ` · Off budget` : ""}</div>
              </div>
              <div class="entity-amount tabular">${formatCurrency(item.estimated_amount)}</div>
            </div>
            <div class="entity-actions">
              <button type="button" class="btn btn-primary btn-sm" data-buy-wish="${escapeHtml(item.id)}">✓ Buy & Log Expense</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-wish="${escapeHtml(item.id)}">Delete</button>
            </div>
          </div>
        `
            )
            .join("")
        : `<div class="card empty-state"><div class="empty-state-emoji">❤️</div><p>Your wishlist is empty.</p></div>`
    }

    ${
      purchased.length
        ? `
          <div class="tx-group-header">Purchased (${purchased.length})</div>
          ${purchased
            .map(
              (item) => `
            <div class="entity-card" style="opacity:0.85;">
              <div class="entity-top">
                <div>
                  <div class="entity-title">${escapeHtml(item.name)} <span class="badge badge-income">Bought</span></div>
                  <div class="entity-sub">${escapeHtml(item.purchased_at || "")}</div>
                </div>
                <div class="entity-amount tabular">${formatCurrency(item.estimated_amount)}</div>
              </div>
              <div class="entity-actions">
                <button type="button" class="btn btn-danger btn-sm" data-del-wish="${escapeHtml(item.id)}">Delete</button>
              </div>
            </div>
          `
            )
            .join("")}
        `
        : ""
    }
  `;

  subview.querySelector("#add-wish-btn")?.addEventListener("click", openWishlistSheet);

  subview.querySelectorAll("[data-buy-wish]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-buy-wish");
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Logging…";
      try {
        await apiFetch(`/api/wishlist/purchase/${encodeURIComponent(id)}`, {
          method: "POST",
          body: JSON.stringify({ date: getLocalTodayIso() }),
        });
        await AppStore.refreshTransactions();
        renderWalletView(document.getElementById("app-view"));
        showToast("Purchased & logged as expense!");
      } catch (err) {
        btn.disabled = false;
        btn.textContent = origText;
        showToast(err.message, true);
      }
    });
  });

  subview.querySelectorAll("[data-del-wish]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-wish");
      const item = items.find((x) => String(x.id) === String(id));
      openConfirmSheet(
        "Delete Wishlist Item?",
        `Remove "${item?.name || "this item"}" from your wishlist?`,
        "Delete",
        async () => {
          await apiFetch(`/api/wishlist/${encodeURIComponent(id)}`, { method: "DELETE" });
          renderWalletView(document.getElementById("app-view"));
          showToast("Wishlist item removed");
        }
      );
    });
  });
}

function openWishlistSheet() {
  openSheet("Add Wishlist Item", (body) => {
    body.innerHTML = `
      <form id="wish-form" class="form-stack">
        <div>
          <label class="field-label" for="wf-name">Item Name</label>
          <input class="input" id="wf-name" required placeholder="e.g. Noise Cancelling Headphones" />
        </div>
        <div>
          <label class="field-label" for="wf-amount">Estimated Price (₹)</label>
          <input class="input tabular" id="wf-amount" required inputmode="decimal" placeholder="0.00" />
        </div>
        <div>
          <label class="field-label" for="wf-cat">Category</label>
          <input class="input" id="wf-cat" value="Shopping" />
        </div>
        <div>
          <label class="field-label" for="wf-notes">Notes</label>
          <input class="input" id="wf-notes" placeholder="Optional" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="wf-include-budget" checked style="width:16px;height:16px;accent-color:var(--primary);" />
          Include in monthly budget
        </label>
        <button type="submit" class="btn btn-primary btn-block">Add to Wishlist</button>
      </form>
    `;
    const amtEl = body.querySelector("#wf-amount");
    attachIndianCommaFormatter(amtEl);

    body.querySelector("#wish-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const estimated_amount = parseIndianNumber(amtEl.value);
      if (!Number.isFinite(estimated_amount) || estimated_amount <= 0) {
        showToast("Enter a valid price", true);
        return;
      }
      try {
        await apiFetch("/api/wishlist", {
          method: "POST",
          body: JSON.stringify({
            name: body.querySelector("#wf-name").value.trim(),
            estimated_amount,
            category: body.querySelector("#wf-cat").value.trim() || "Shopping",
            notes: body.querySelector("#wf-notes").value.trim(),
            include_in_budget: Boolean(body.querySelector("#wf-include-budget")?.checked),
          }),
        });
        closeSheet();
        renderWalletView(document.getElementById("app-view"));
        showToast("Added to wishlist");
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}
