const FIXED_THEMES = [
  "theme-violet",
  "theme-indigo",
  "theme-teal",
  "theme-sky",
  "theme-amber",
  "theme-rose",
];

function getLocalCurrentMonth() {
  const now = new Date();
  return {
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1).padStart(2, "0"),
  };
}

const initialPeriod = getLocalCurrentMonth();

const state = {
  items: [],
  bankAccounts: [],
  defaultAccountId: "",
  selectedYear: initialPeriod.year,
  selectedMonth: initialPeriod.month,
  filter: "all",
};

const el = {
  toast: document.getElementById("toast"),
  totalMonthly: document.getElementById("fixed-total-monthly"),
  totalCount: document.getElementById("fixed-total-count"),
  completedTotal: document.getElementById("fixed-completed-total"),
  completedCount: document.getElementById("fixed-completed-count"),
  pendingTotal: document.getElementById("fixed-pending-total"),
  pendingCount: document.getElementById("fixed-pending-count"),
  progressPct: document.getElementById("fixed-progress-pct"),
  periodMeta: document.getElementById("fixed-period-meta"),
  prevMonthBtn: document.getElementById("prev-month-btn"),
  nextMonthBtn: document.getElementById("next-month-btn"),
  monthSelect: document.getElementById("month-select"),
  yearSelect: document.getElementById("year-select"),
  periodLabel: document.getElementById("period-label"),
  openAddBtn: document.getElementById("open-add-fixed-btn"),
  list: document.getElementById("fixed-list"),
  modal: document.getElementById("fixed-modal"),
  modalTitle: document.getElementById("fixed-modal-title"),
  closeModalBtn: document.getElementById("close-fixed-modal-btn"),
  cancelBtn: document.getElementById("cancel-fixed-btn"),
  form: document.getElementById("fixed-form"),
  nameInput: document.getElementById("fixed-name-input"),
  categoryInput: document.getElementById("fixed-category-input"),
  amountInput: document.getElementById("fixed-amount-input"),
  dueDayInput: document.getElementById("fixed-due-day-input"),
  accountInput: document.getElementById("fixed-account-input"),
  notesInput: document.getElementById("fixed-notes-input"),
  saveBtn: document.getElementById("save-fixed-btn"),
  confirmEditModal: document.getElementById("confirm-edit-fixed-modal"),
  closeConfirmEditBtn: document.getElementById("close-confirm-edit-fixed-btn"),
  cancelConfirmEditBtn: document.getElementById("cancel-confirm-edit-fixed-btn"),
  confirmSaveEditBtn: document.getElementById("confirm-save-edit-fixed-btn"),
  confirmEditMsg: document.getElementById("confirm-edit-fixed-message"),
  confirmEditChanges: document.getElementById("confirm-edit-fixed-changes"),
  deleteModal: document.getElementById("delete-fixed-modal"),
  closeDeleteModalBtn: document.getElementById("close-delete-fixed-modal-btn"),
  cancelDeleteBtn: document.getElementById("cancel-delete-fixed-btn"),
  confirmDeleteBtn: document.getElementById("confirm-delete-fixed-btn"),
  deleteModalMessage: document.getElementById("delete-fixed-modal-message"),
};

let editingItem = null;
let pendingEditPayload = null;
let pendingDeleteItem = null;
let fetchSeq = 0;

function formatOrdinalDay(day) {
  const d = Number(day || 1);
  const mod100 = d % 100;
  let suffix = "th";
  if (mod100 < 11 || mod100 > 13) {
    if (d % 10 === 1) suffix = "st";
    else if (d % 10 === 2) suffix = "nd";
    else if (d % 10 === 3) suffix = "rd";
  }
  return `Due ${d}${suffix}`;
}

function getSelectedMonthKey() {
  return `${state.selectedYear}-${state.selectedMonth}`;
}

function getSelectedMonthLabel() {
  const idx = Number(state.selectedMonth) - 1;
  return `${MONTH_NAMES[idx] || state.selectedMonth} ${state.selectedYear}`;
}

function getAccountLabel(accountId) {
  const id = String(accountId || "").trim();
  if (!id) {
    const def = state.bankAccounts.find((b) => b.id === state.defaultAccountId);
    return def ? `${def.name} (Default)` : "";
  }
  if (id.toLowerCase() === "cash") return "Cash";
  const bank = state.bankAccounts.find((b) => b.id === id);
  return bank ? bank.name : "Missing account";
}

function populatePeriodSelectors() {
  const curYear = Number(getLocalCurrentMonth().year);
  const selYear = Number(state.selectedYear);
  const minYear = Math.min(curYear - 2, selYear);
  const maxYear = Math.max(curYear + 2, selYear);
  const years = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    years.push(String(y));
  }

  el.yearSelect.innerHTML = years
    .map((y) => `<option value="${y}">${y}</option>`)
    .join("");
  el.yearSelect.value = state.selectedYear;

  el.monthSelect.innerHTML = MONTH_NAMES.map((name, idx) => {
    const val = String(idx + 1).padStart(2, "0");
    return `<option value="${val}">${name}</option>`;
  }).join("");
  el.monthSelect.value = state.selectedMonth;
}

function populateAccountSelect(selectedValue = "") {
  const defBank = state.bankAccounts.find((b) => b.id === state.defaultAccountId);
  const defaultLabel = defBank
    ? `Default (${defBank.name})`
    : "Use default bank account";
  const opts = [`<option value="">${escapeHtml(defaultLabel)}</option>`];
  for (const b of state.bankAccounts) {
    const inst = b.institution ? ` (${b.institution})` : "";
    const defTag = b.is_default ? " · Default" : "";
    opts.push(
      `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name + inst + defTag)}</option>`
    );
  }
  opts.push(`<option value="cash">Cash</option>`);
  el.accountInput.innerHTML = opts.join("");
  el.accountInput.value = selectedValue || "";
}

function renderList() {
  const rows = state.items.filter((item) => {
    if (state.filter === "pending") return !item.completed;
    if (state.filter === "completed") return item.completed;
    return true;
  });

  if (rows.length === 0) {
    const msg =
      state.filter === "completed"
        ? `No fixed expenses completed yet for ${getSelectedMonthLabel()}.`
        : state.filter === "pending"
        ? `All fixed expenses for ${getSelectedMonthLabel()} are completed!`
        : "No fixed expenses added yet. Click the + button to add Rent, Broadband, Phone Bill, etc.";
    el.list.innerHTML = `<p class="empty-state">${escapeHtml(msg)}</p>`;
    return;
  }

  el.list.innerHTML = rows
    .map((item, idx) => {
      const themeClass = item.completed
        ? "is-paid-off"
        : FIXED_THEMES[idx % FIXED_THEMES.length];
      const acctLabel = getAccountLabel(item.account_id);
      const isCash = String(item.account_id || "").toLowerCase() === "cash";
      const acctBadge = acctLabel
        ? `<span class="account-pill ${isCash ? "account-pill-cash" : ""}">${escapeHtml(acctLabel)}</span>`
        : "";
      const compDate =
        item.completed && item.completion ? item.completion.date : "";
      const displayAmount =
        item.completed && item.completion ? item.completion.amount : item.amount;

      const actionHtml = item.completed
        ? `
          <span class="badge badge-purchased">Completed</span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-uncomplete-fixed="${escapeHtml(item.id)}"
            title="Unmark completion and remove from Transactions"
          >
            Undo
          </button>
        `
        : `
          <button
            type="button"
            class="btn btn-purchase btn-sm"
            data-complete-fixed="${escapeHtml(item.id)}"
          >
            Mark Completed
          </button>
        `;

      const statusMeta = item.completed
        ? `Recorded in Transactions${compDate ? ` on ${compDate}` : ""}`
        : item.notes;

      return `
        <article class="fixed-card ${themeClass} ${item.completed ? "is-completed" : ""}" data-fixed-id="${escapeHtml(item.id)}">
          <div class="fixed-main">
            <div class="debt-title-row">
              <span class="loan-dot" aria-hidden="true"></span>
              <h3 class="debt-name">${escapeHtml(item.name)}</h3>
              <span class="badge loan-lender-badge">${escapeHtml(item.category)}</span>
              <span class="badge badge-category">${escapeHtml(formatOrdinalDay(item.due_day))}</span>
              ${acctBadge}
            </div>
            ${statusMeta ? `<div class="fixed-meta">${escapeHtml(statusMeta)}</div>` : ""}
          </div>

          <div class="fixed-right">
            <strong class="fixed-amount">${formatCurrency(displayAmount)}</strong>
            <div class="fixed-actions">
              ${actionHtml}
              <button
                type="button"
                class="icon-action-btn edit-loan-btn"
                data-edit-fixed="${escapeHtml(item.id)}"
                title="Edit fixed expense"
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
                data-delete-fixed="${escapeHtml(item.id)}"
                title="Delete fixed expense"
                aria-label="Delete ${escapeHtml(item.name)}"
              >
                &times;
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function applyFixedData(data) {
  state.items = data.items || [];
  state.bankAccounts = data.bank_accounts || [];
  state.defaultAccountId = data.default_account_id || "";

  const totalCount = Number(data.total_count || 0);
  const completedCount = Number(data.completed_count || 0);
  const pendingCount = Number(data.pending_count || 0);
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const label = getSelectedMonthLabel();

  el.periodLabel.textContent = label;
  el.periodMeta.textContent = label;
  el.totalMonthly.textContent = formatCurrency(data.total_monthly);
  el.totalCount.textContent = `${totalCount} ${totalCount === 1 ? "recurring item" : "recurring items"}`;
  el.completedTotal.textContent = formatCurrency(data.completed_total);
  el.completedCount.textContent = `${completedCount} of ${totalCount} paid`;
  el.pendingTotal.textContent = formatCurrency(data.pending_total);
  el.pendingCount.textContent = `${pendingCount} left to pay`;
  el.progressPct.textContent = `${pct}%`;

  renderList();
}

async function fetchFixed() {
  populatePeriodSelectors();
  const monthKey = getSelectedMonthKey();
  const seq = (fetchSeq += 1);
  try {
    const res = await fetch(`/api/fixed?month=${encodeURIComponent(monthKey)}`);
    const data = await res.json();
    if (seq !== fetchSeq) return;
    if (!res.ok) throw new Error(data.error || "Failed to load fixed expenses.");
    applyFixedData(data);
  } catch (err) {
    if (seq !== fetchSeq) return;
    showToast(err.message, true);
  }
}

function openModal(item = null) {
  editingItem = item;
  populateAccountSelect(item ? item.account_id || "" : "");

  if (item) {
    el.modalTitle.textContent = "Edit Fixed Expense";
    el.saveBtn.textContent = "Review Changes";
    el.nameInput.value = item.name || "";
    el.categoryInput.value = item.category || "Bills";
    el.amountInput.value = formatIndianInput(Number(item.amount || 0).toFixed(2));
    el.dueDayInput.value = String(item.due_day || 1);
    el.notesInput.value = item.notes || "";
  } else {
    el.modalTitle.textContent = "Add Fixed Expense";
    el.saveBtn.textContent = "Add Fixed Expense";
    el.form.reset();
    el.categoryInput.value = "Bills";
    el.dueDayInput.value = "1";
    populateAccountSelect("");
  }

  el.modal.showModal();
  el.nameInput.focus();
}

function closeModal() {
  if (el.modal.open) {
    el.modal.close();
  }
}

function buildEditDiff(oldItem, next) {
  const rows = [];
  if (oldItem.name !== next.name) {
    rows.push(["Name", oldItem.name, next.name]);
  }
  if (oldItem.category !== next.category) {
    rows.push(["Category", oldItem.category, next.category]);
  }
  if (Math.abs(Number(oldItem.amount) - Number(next.amount)) >= 0.005) {
    rows.push([
      "Amount",
      formatCurrency(oldItem.amount),
      formatCurrency(next.amount),
    ]);
  }
  if (Number(oldItem.due_day) !== Number(next.due_day)) {
    rows.push([
      "Due Day",
      formatOrdinalDay(oldItem.due_day),
      formatOrdinalDay(next.due_day),
    ]);
  }
  if ((oldItem.account_id || "") !== (next.account_id || "")) {
    rows.push([
      "Account",
      getAccountLabel(oldItem.account_id) || "Default",
      getAccountLabel(next.account_id) || "Default",
    ]);
  }
  if ((oldItem.notes || "") !== (next.notes || "")) {
    rows.push(["Notes", oldItem.notes || "—", next.notes || "—"]);
  }

  if (rows.length === 0) {
    return { count: 0, html: `<p class="helper-text">No fields changed.</p>` };
  }

  return {
    count: rows.length,
    html: rows
      .map(
        ([label, before, after]) => `
          <div class="edit-diff-row">
            <span class="edit-diff-label">${escapeHtml(label)}</span>
            <span class="edit-diff-val">
              <span class="edit-diff-old">${escapeHtml(before)}</span>
              &rarr;
              <strong class="edit-diff-new">${escapeHtml(after)}</strong>
            </span>
          </div>
        `
      )
      .join(""),
  };
}

function closeConfirmEditModal(reopenEdit = false) {
  const shouldReopen = reopenEdit && Boolean(editingItem);
  pendingEditPayload = null;
  if (el.confirmEditModal.open) {
    el.confirmEditModal.close();
  }
  if (shouldReopen && !el.modal.open) {
    el.modal.showModal();
  }
}

async function handleFormSubmit(event) {
  event.preventDefault();
  const amountNum = parseIndianNumber(el.amountInput.value);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    showToast("Please enter a valid amount greater than zero.", true);
    el.amountInput.focus();
    return;
  }

  const payload = {
    name: el.nameInput.value.trim(),
    category: el.categoryInput.value.trim() || "Bills",
    amount: String(amountNum),
    due_day: el.dueDayInput.value || "1",
    account_id: el.accountInput.value,
    notes: el.notesInput.value.trim(),
    month: getSelectedMonthKey(),
  };

  if (editingItem) {
    // Open explicit Edit Confirmation modal before saving
    const diff = buildEditDiff(editingItem, {
      ...payload,
      amount: amountNum,
      due_day: Number(payload.due_day),
    });
    pendingEditPayload = { id: editingItem.id, payload };
    el.confirmEditMsg.textContent = `Save changes to "${editingItem.name}"?`;
    el.confirmEditChanges.innerHTML = diff.html;
    el.confirmSaveEditBtn.disabled = diff.count === 0;
    closeModal();
    el.confirmEditModal.showModal();
    return;
  }

  await withBusy(el.saveBtn, async () => {
    try {
      const res = await fetch("/api/fixed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add fixed expense.");
      closeModal();
      applyFixedData(data);
      showToast(`Added "${payload.name}" (${formatCurrency(amountNum)} / month).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function confirmSaveEdit() {
  if (!pendingEditPayload) return;
  const { id, payload } = pendingEditPayload;
  await withBusy(el.confirmSaveEditBtn, async () => {
    closeConfirmEditModal(false);
    try {
      const res = await fetch(`/api/fixed/update/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update fixed expense.");
      editingItem = null;
      applyFixedData(data);
      showToast(`Updated "${payload.name}" (${formatCurrency(payload.amount)}).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handleComplete(id, btnEl) {
  await withBusy(btnEl, async () => {
    try {
      const res = await fetch(`/api/fixed/complete/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: getSelectedMonthKey() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not mark as completed.");
      }
      applyFixedData(data);
      const tx = data.transaction;
      showToast(
        `Marked "${tx ? tx.description : "expense"}" completed for ${getSelectedMonthLabel()} — added to Transactions.`,
        false,
        { href: "/", label: "View Transactions" }
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handleUncomplete(id, btnEl) {
  await withBusy(btnEl, async () => {
    try {
      const res = await fetch(`/api/fixed/uncomplete/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: getSelectedMonthKey() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not undo completion.");
      }
      applyFixedData(data);
      showToast(`Unmarked for ${getSelectedMonthLabel()} and removed from Transactions.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openDeleteModal(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  pendingDeleteItem = item;
  el.deleteModalMessage.textContent = `Delete "${item.name}" (${formatCurrency(item.amount)} / month)?`;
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
      const res = await fetch(
        `/api/fixed/${encodeURIComponent(id)}?month=${encodeURIComponent(getSelectedMonthKey())}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete fixed expense.");
      applyFixedData(data);
      showToast(`Deleted "${name}".`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function handleListClick(event) {
  const completeBtn = event.target.closest("[data-complete-fixed]");
  if (completeBtn) {
    handleComplete(completeBtn.dataset.completeFixed, completeBtn);
    return;
  }
  const uncompleteBtn = event.target.closest("[data-uncomplete-fixed]");
  if (uncompleteBtn) {
    handleUncomplete(uncompleteBtn.dataset.uncompleteFixed, uncompleteBtn);
    return;
  }
  const editBtn = event.target.closest("[data-edit-fixed]");
  if (editBtn) {
    const item = state.items.find((i) => i.id === editBtn.dataset.editFixed);
    if (item) openModal(item);
    return;
  }
  const deleteBtn = event.target.closest("[data-delete-fixed]");
  if (deleteBtn) {
    openDeleteModal(deleteBtn.dataset.deleteFixed);
  }
}

function stepMonth(delta) {
  const d = new Date(Number(state.selectedYear), Number(state.selectedMonth) - 1 + delta, 1);
  state.selectedYear = String(d.getFullYear());
  state.selectedMonth = String(d.getMonth() + 1).padStart(2, "0");
  fetchFixed();
}

function init() {
  attachIndianCommaFormatter(el.amountInput);

  el.prevMonthBtn.addEventListener("click", () => stepMonth(-1));
  el.nextMonthBtn.addEventListener("click", () => stepMonth(1));
  el.monthSelect.addEventListener("change", (e) => {
    state.selectedMonth = e.target.value;
    fetchFixed();
  });
  el.yearSelect.addEventListener("change", (e) => {
    state.selectedYear = e.target.value;
    fetchFixed();
  });

  el.openAddBtn.addEventListener("click", () => openModal(null));
  el.closeModalBtn.addEventListener("click", closeModal);
  el.cancelBtn.addEventListener("click", closeModal);
  el.form.addEventListener("submit", handleFormSubmit);

  el.closeConfirmEditBtn.addEventListener("click", () => closeConfirmEditModal(true));
  el.cancelConfirmEditBtn.addEventListener("click", () => closeConfirmEditModal(true));
  el.confirmEditModal.addEventListener("close", () => {
    pendingEditPayload = null;
  });
  el.confirmSaveEditBtn.addEventListener("click", confirmSaveEdit);

  el.closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
  el.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  el.deleteModal.addEventListener("close", () => {
    pendingDeleteItem = null;
  });
  el.confirmDeleteBtn.addEventListener("click", confirmDelete);

  el.list.addEventListener("click", handleListClick);

  document.querySelectorAll(".tab[data-fixed-filter]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab[data-fixed-filter]").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.filter = tab.dataset.fixedFilter;
      renderList();
    });
  });

  fetchFixed();
}

init();
