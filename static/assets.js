const BANK_CATEGORIES = [
  "Savings",
  "Salary",
  "Current",
  "NRE / NRO",
  "Cash / Wallet",
  "Other",
];

const ASSET_CATEGORIES = [
  "Fixed Deposit",
  "Gold",
  "Mutual Fund",
  "Stocks",
  "PPF / EPF",
  "NPS",
  "Bonds",
  "Real Estate",
  "Crypto",
  "Other",
];

const BANK_THEMES = [
  "theme-sky",
  "theme-teal",
  "theme-indigo",
  "theme-violet",
];

const ASSET_CATEGORY_THEME = {
  "fixed deposit": "theme-teal",
  gold: "theme-amber",
  "mutual fund": "theme-indigo",
  stocks: "theme-violet",
  "ppf / epf": "theme-emerald",
  nps: "theme-sky",
  bonds: "theme-sky",
  "real estate": "theme-rose",
  crypto: "theme-amber",
};

const FALLBACK_ASSET_THEMES = [
  "theme-indigo",
  "theme-teal",
  "theme-amber",
  "theme-violet",
  "theme-sky",
  "theme-rose",
];

const state = {
  bankAccounts: [],
  investments: [],
  investmentsTotal: 0,
  assetFilter: "all",
};

const el = {
  toast: document.getElementById("toast"),
  grandTotal: document.getElementById("assets-grand-total"),
  totalCount: document.getElementById("assets-total-count"),
  bankTotal: document.getElementById("assets-bank-total"),
  bankCount: document.getElementById("assets-bank-count"),
  investTotal: document.getElementById("assets-invest-total"),
  investCount: document.getElementById("assets-invest-count"),
  netWorth: document.getElementById("assets-net-worth"),
  debtMeta: document.getElementById("assets-debt-meta"),
  bankList: document.getElementById("bank-list"),
  assetList: document.getElementById("asset-list"),
  assetCategoryTabs: document.getElementById("asset-category-tabs"),
  openAddBankBtn: document.getElementById("open-add-bank-btn"),
  openAddAssetBtn: document.getElementById("open-add-asset-btn"),
  modal: document.getElementById("asset-modal"),
  modalTitle: document.getElementById("asset-modal-title"),
  closeModalBtn: document.getElementById("close-asset-modal-btn"),
  cancelBtn: document.getElementById("cancel-asset-btn"),
  form: document.getElementById("asset-form"),
  nameLabel: document.getElementById("asset-name-label"),
  nameInput: document.getElementById("asset-name-input"),
  categoryLabel: document.getElementById("asset-category-label"),
  categoryInput: document.getElementById("asset-category-input"),
  categorySuggestions: document.getElementById("asset-category-suggestions"),
  institutionLabel: document.getElementById("asset-institution-label"),
  institutionInput: document.getElementById("asset-institution-input"),
  amountLabel: document.getElementById("asset-amount-label"),
  amountInput: document.getElementById("asset-amount-input"),
  notesInput: document.getElementById("asset-notes-input"),
  defaultRow: document.getElementById("asset-default-row"),
  defaultInput: document.getElementById("asset-default-input"),
  saveBtn: document.getElementById("save-asset-btn"),
  deleteModal: document.getElementById("delete-asset-modal"),
  deleteModalTitle: document.getElementById("delete-asset-modal-title"),
  deleteModalMessage: document.getElementById("delete-asset-modal-message"),
  closeDeleteModalBtn: document.getElementById("close-delete-asset-modal-btn"),
  cancelDeleteBtn: document.getElementById("cancel-delete-asset-btn"),
  confirmDeleteBtn: document.getElementById("confirm-delete-asset-btn"),
};

let modalSection = "bank";
let editingAssetId = null;
let pendingDeleteItem = null;

function getAssetTheme(item, idx) {
  if (item.section === "bank") {
    return BANK_THEMES[idx % BANK_THEMES.length];
  }
  const key = String(item.category || "").trim().toLowerCase();
  return ASSET_CATEGORY_THEME[key] || FALLBACK_ASSET_THEMES[idx % FALLBACK_ASSET_THEMES.length];
}

function buildAssetCardHtml(item, idx, totalForShare) {
  const themeClass = getAssetTheme(item, idx);
  const amount = Number(item.amount || 0);
  const shareText =
    totalForShare > 0 ? `${((amount / totalForShare) * 100).toFixed(1)}% of section` : "";
  const valueLabel = item.section === "bank" ? "Balance" : "Current Value";

  return `
    <article class="asset-card ${themeClass}" data-asset-id="${escapeHtml(item.id)}">
      <div class="asset-card-header">
        <div class="debt-heading">
          <div class="debt-title-row">
            <span class="loan-dot" aria-hidden="true"></span>
            <h3 class="debt-name">${escapeHtml(item.name)}</h3>
          </div>
          <div class="asset-badges">
            <span class="badge loan-lender-badge">${escapeHtml(item.category)}</span>
            ${item.institution ? `<span class="badge badge-category">${escapeHtml(item.institution)}</span>` : ""}
            ${item.section === "bank" && item.is_default ? `<span class="badge badge-default-bank">Default</span>` : ""}
          </div>
        </div>
        <div class="debt-header-actions">
          <button
            type="button"
            class="icon-action-btn edit-loan-btn"
            data-edit-asset="${escapeHtml(item.id)}"
            title="Edit entry"
            aria-label="Edit ${escapeHtml(item.name)}"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
          <button
            type="button"
            class="delete-btn"
            data-delete-asset="${escapeHtml(item.id)}"
            title="Delete entry"
            aria-label="Delete ${escapeHtml(item.name)}"
          >
            &times;
          </button>
        </div>
      </div>

      <div class="asset-value-row">
        <span class="metric-label">${valueLabel}</span>
        <strong class="asset-amount ${amount < 0 ? "expense-text" : ""}">${formatCurrency(amount)}</strong>
      </div>
      <div class="asset-card-footer">
        <span class="asset-notes">${escapeHtml(item.notes || "")}</span>
        ${shareText ? `<span class="asset-share">${shareText}</span>` : ""}
      </div>
    </article>
  `;
}

function renderCategoryTabs() {
  const categories = [
    ...new Set(state.investments.map((i) => i.category).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  if (categories.length <= 1) {
    state.assetFilter = "all";
    el.assetCategoryTabs.hidden = true;
    el.assetCategoryTabs.innerHTML = "";
    return;
  }

  if (state.assetFilter !== "all" && !categories.includes(state.assetFilter)) {
    state.assetFilter = "all";
  }

  el.assetCategoryTabs.hidden = false;
  const tabs = ["all", ...categories];
  el.assetCategoryTabs.innerHTML = tabs
    .map((cat) => {
      const label = cat === "all" ? "All" : cat;
      const active = state.assetFilter === cat;
      return `<button type="button" class="tab ${active ? "active" : ""}" data-asset-filter="${escapeHtml(cat)}" role="tab" aria-selected="${active}">${escapeHtml(label)}</button>`;
    })
    .join("");
}

function renderAll() {
  const bankTotal = state.bankAccounts.reduce((s, i) => s + Number(i.amount || 0), 0);
  if (state.bankAccounts.length === 0) {
    el.bankList.innerHTML = `<p class="empty-state">No bank accounts added yet. Click the + button to add one.</p>`;
  } else {
    el.bankList.innerHTML = state.bankAccounts
      .map((item, idx) => buildAssetCardHtml(item, idx, bankTotal))
      .join("");
  }

  renderCategoryTabs();
  const visibleAssets =
    state.assetFilter === "all"
      ? state.investments
      : state.investments.filter((i) => i.category === state.assetFilter);

  if (visibleAssets.length === 0) {
    el.assetList.innerHTML = `<p class="empty-state">No assets recorded yet. Click the + button to add a Fixed Deposit, Gold, Mutual Fund, Stock, or other asset.</p>`;
  } else {
    el.assetList.innerHTML = visibleAssets
      .map((item, idx) => buildAssetCardHtml(item, idx, state.investmentsTotal))
      .join("");
  }
}

function applyAssetsData(data) {
  state.bankAccounts = data.bank_accounts || [];
  state.investments = data.investments || [];
  state.investmentsTotal = Number(data.investments_total || 0);

  const bankCount = Number(data.bank_count || 0);
  const investCount = Number(data.investment_count || 0);
  const totalCount = bankCount + investCount;
  const netWorth = Number(data.net_worth || 0);

  el.grandTotal.textContent = formatCurrency(data.total_assets);
  el.totalCount.textContent = `${totalCount} ${totalCount === 1 ? "entry" : "entries"}`;
  el.bankTotal.textContent = formatCurrency(data.bank_total);
  el.bankCount.textContent = `${bankCount} ${bankCount === 1 ? "account" : "accounts"}`;
  el.investTotal.textContent = formatCurrency(data.investments_total);
  el.investCount.textContent = `${investCount} ${investCount === 1 ? "holding" : "holdings"}`;
  el.netWorth.textContent = formatCurrency(netWorth);
  el.netWorth.style.color = netWorth >= 0 ? "var(--income)" : "var(--expense)";
  el.netWorth.classList.toggle("is-negative", netWorth < 0);
  el.debtMeta.textContent = `Assets − ${formatCurrency(data.total_debt)} debt`;

  renderAll();
}

function configureModal(section, existingItem = null) {
  modalSection = section;
  editingAssetId = existingItem ? existingItem.id : null;
  const isBank = section === "bank";

  el.modalTitle.textContent = existingItem
    ? isBank
      ? "Edit Bank Account"
      : "Edit Asset"
    : isBank
    ? "Add Bank Account"
    : "Add Asset";

  el.nameLabel.textContent = isBank ? "Account Name" : "Asset Name";
  el.nameInput.placeholder = isBank
    ? "e.g. Primary Savings Account"
    : "e.g. Nifty 50 Index Fund";

  el.categoryLabel.textContent = isBank ? "Account Type" : "Asset Category";
  el.categoryInput.placeholder = isBank ? "e.g. Savings" : "e.g. Fixed Deposit";
  const suggestions = isBank ? BANK_CATEGORIES : ASSET_CATEGORIES;
  el.categorySuggestions.innerHTML = suggestions
    .map((c) => `<option value="${escapeHtml(c)}"></option>`)
    .join("");

  el.institutionLabel.textContent = isBank
    ? "Bank Name (optional)"
    : "Platform / Bank / Broker (optional)";
  el.institutionInput.placeholder = isBank
    ? "e.g. HDFC Bank, SBI"
    : "e.g. Zerodha, Groww, SBI";

  el.amountLabel.textContent = isBank ? "Current Balance (₹)" : "Current Value (₹)";
  el.amountInput.placeholder = isBank ? "e.g. 2,50,000" : "e.g. 5,00,000";
  el.notesInput.placeholder = isBank
    ? "Last 4 digits, branch, or purpose…"
    : "Maturity date, units, folio, or ROI note…";
  el.saveBtn.textContent = existingItem
    ? "Save Changes"
    : isBank
    ? "Add Account"
    : "Add Asset";

  el.defaultRow.hidden = !isBank;
  if (existingItem) {
    el.nameInput.value = existingItem.name || "";
    el.categoryInput.value = existingItem.category || "";
    el.institutionInput.value = existingItem.institution || "";
    el.amountInput.value = formatIndianInput(Number(existingItem.amount || 0).toFixed(2));
    el.notesInput.value = existingItem.notes || "";
    el.defaultInput.checked = isBank && Boolean(existingItem.is_default);
  } else {
    el.form.reset();
    el.categoryInput.value = isBank ? "Savings" : "Fixed Deposit";
    el.defaultInput.checked = isBank && state.bankAccounts.length === 0;
  }

  el.modal.showModal();
  el.nameInput.focus();
}

function closeModal() {
  editingAssetId = null;
  if (el.modal.open) {
    el.modal.close();
  }
}

function findItemById(id) {
  return (
    state.bankAccounts.find((i) => i.id === id) ||
    state.investments.find((i) => i.id === id) ||
    null
  );
}

async function handleSave(event) {
  event.preventDefault();
  const amountNum = parseIndianNumber(el.amountInput.value);
  if (!Number.isFinite(amountNum) || (modalSection === "asset" && amountNum < 0)) {
    showToast(
      modalSection === "bank"
        ? "Please enter a valid balance."
        : "Please enter a valid amount (0 or greater).",
      true
    );
    el.amountInput.focus();
    return;
  }

  const payload = {
    section: modalSection,
    name: el.nameInput.value.trim(),
    category: el.categoryInput.value.trim() || (modalSection === "bank" ? "Savings" : "Other"),
    institution: el.institutionInput.value.trim(),
    amount: String(amountNum),
    notes: el.notesInput.value.trim(),
    is_default: modalSection === "bank" ? el.defaultInput.checked : false,
  };

  const url = editingAssetId
    ? `/api/assets/update/${encodeURIComponent(editingAssetId)}`
    : "/api/assets";

  await withBusy(el.saveBtn, async () => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save entry.");
      const actionLabel = editingAssetId ? "Updated" : "Added";
      closeModal();
      applyAssetsData(data);
      showToast(`${actionLabel} "${payload.name}" (${formatCurrency(amountNum)}).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openDeleteModal(id) {
  const item = findItemById(id);
  if (!item) return;
  pendingDeleteItem = item;
  el.deleteModalTitle.textContent =
    item.section === "bank" ? "Delete Bank Account" : "Delete Asset";
  el.deleteModalMessage.textContent = `Delete "${item.name}" (${formatCurrency(item.amount)})?`;
  el.deleteModal.showModal();
}

function closeDeleteModal() {
  pendingDeleteItem = null;
  if (el.deleteModal.open) {
    el.deleteModal.close();
  }
}

async function confirmDelete() {
  if (!pendingDeleteItem) return;
  const { id, name } = pendingDeleteItem;
  await withBusy(el.confirmDeleteBtn, async () => {
    closeDeleteModal();
    try {
      const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete entry.");
      applyAssetsData(data);
      const fixedNote =
        data.cleared_fixed_count > 0
          ? ` (${data.cleared_fixed_count} fixed ${data.cleared_fixed_count === 1 ? "expense" : "expenses"} switched to default account)`
          : "";
      showToast(`Deleted "${name}"${fixedNote}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function handleListClick(event) {
  const editBtn = event.target.closest("[data-edit-asset]");
  if (editBtn) {
    const item = findItemById(editBtn.dataset.editAsset);
    if (item) configureModal(item.section, item);
    return;
  }
  const deleteBtn = event.target.closest("[data-delete-asset]");
  if (deleteBtn) {
    openDeleteModal(deleteBtn.dataset.deleteAsset);
  }
}

async function fetchAssets() {
  try {
    const res = await fetch("/api/assets");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load assets.");
    applyAssetsData(data);
  } catch (err) {
    showToast(err.message, true);
  }
}

function init() {
  attachIndianCommaFormatter(el.amountInput);

  el.openAddBankBtn.addEventListener("click", () => configureModal("bank"));
  el.openAddAssetBtn.addEventListener("click", () => configureModal("asset"));
  el.closeModalBtn.addEventListener("click", closeModal);
  el.cancelBtn.addEventListener("click", closeModal);
  el.modal.addEventListener("close", () => {
    editingAssetId = null;
  });
  el.form.addEventListener("submit", handleSave);

  el.bankList.addEventListener("click", handleListClick);
  el.assetList.addEventListener("click", handleListClick);
  el.assetCategoryTabs.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-asset-filter]");
    if (!tab) return;
    state.assetFilter = tab.dataset.assetFilter;
    renderAll();
  });

  el.closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
  el.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  el.deleteModal.addEventListener("close", () => {
    pendingDeleteItem = null;
  });
  el.confirmDeleteBtn.addEventListener("click", confirmDelete);

  fetchAssets();
}

init();
