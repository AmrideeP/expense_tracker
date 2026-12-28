const DEFAULT_REMAINING_MONTHS = 60;

const LOAN_THEMES = [
  "theme-indigo",
  "theme-teal",
  "theme-amber",
  "theme-rose",
  "theme-sky",
  "theme-violet",
];

const state = {
  debts: [],
};

const el = {
  toast: document.getElementById("toast"),
  totalDue: document.getElementById("debt-total-due"),
  loanCount: document.getElementById("debt-loan-count"),
  totalEmi: document.getElementById("debt-total-emi"),
  totalInterest: document.getElementById("debt-total-interest"),
  weightedRoi: document.getElementById("debt-weighted-roi"),
  form: document.getElementById("debt-form"),
  addModal: document.getElementById("add-debt-modal"),
  openAddModalBtn: document.getElementById("open-add-debt-modal-btn"),
  closeAddModalBtn: document.getElementById("close-add-debt-modal-btn"),
  cancelAddBtn: document.getElementById("cancel-add-debt-btn"),
  nameInput: document.getElementById("debt-name"),
  lenderInput: document.getElementById("debt-lender"),
  totalInput: document.getElementById("debt-total-input"),
  roiInput: document.getElementById("debt-roi-input"),
  monthsInput: document.getElementById("debt-months-input"),
  emiInput: document.getElementById("debt-emi-input"),
  notesInput: document.getElementById("debt-notes"),
  addPreview: document.getElementById("add-debt-preview"),
  addPreviewEmi: document.getElementById("add-preview-emi"),
  addPreviewMonths: document.getElementById("add-preview-months"),
  addPreviewInterest: document.getElementById("add-preview-interest"),
  addPreviewNote: document.getElementById("add-preview-note"),
  list: document.getElementById("debt-list"),
  editModal: document.getElementById("edit-debt-modal"),
  editForm: document.getElementById("edit-debt-form"),
  closeEditModalBtn: document.getElementById("close-edit-debt-modal-btn"),
  cancelEditBtn: document.getElementById("cancel-edit-debt-btn"),
  editName: document.getElementById("edit-debt-name"),
  editLender: document.getElementById("edit-debt-lender"),
  editTotal: document.getElementById("edit-debt-total"),
  editRoi: document.getElementById("edit-debt-roi"),
  editMonths: document.getElementById("edit-debt-months"),
  editEmi: document.getElementById("edit-debt-emi"),
  editNotes: document.getElementById("edit-debt-notes"),
  editPreviewEmi: document.getElementById("edit-preview-emi"),
  editPreviewMonths: document.getElementById("edit-preview-months"),
  editPreviewInterest: document.getElementById("edit-preview-interest"),
  editPreviewNote: document.getElementById("edit-preview-note"),
  paymentModal: document.getElementById("payment-debt-modal"),
  paymentForm: document.getElementById("payment-debt-form"),
  closePaymentModalBtn: document.getElementById("close-payment-modal-btn"),
  cancelPaymentBtn: document.getElementById("cancel-payment-btn"),
  paymentSubtitle: document.getElementById("payment-debt-subtitle"),
  paymentDate: document.getElementById("payment-date-input"),
  paymentAmount: document.getElementById("payment-amount-input"),
  paymentNotes: document.getElementById("payment-notes-input"),
  quickFillEmiBtn: document.getElementById("quick-fill-emi-btn"),
  quickFillFullBtn: document.getElementById("quick-fill-full-btn"),
  paymentPreview: document.getElementById("payment-preview"),
  paymentPreviewDue: document.getElementById("payment-preview-due"),
  paymentPreviewInterest: document.getElementById("payment-preview-interest"),
  paymentPreviewNote: document.getElementById("payment-preview-note"),
  deletePaymentModal: document.getElementById("delete-payment-modal"),
  closeDeletePaymentModalBtn: document.getElementById("close-delete-payment-modal-btn"),
  cancelDeletePaymentBtn: document.getElementById("cancel-delete-payment-btn"),
  confirmDeletePaymentBtn: document.getElementById("confirm-delete-payment-btn"),
  deletePaymentModalMessage: document.getElementById("delete-payment-modal-message"),
  deleteModal: document.getElementById("delete-debt-modal"),
  closeDeleteModalBtn: document.getElementById("close-delete-debt-modal-btn"),
  cancelDeleteBtn: document.getElementById("cancel-delete-debt-btn"),
  confirmDeleteBtn: document.getElementById("confirm-delete-debt-btn"),
  deleteModalMessage: document.getElementById("delete-debt-modal-message"),
};

let editingDebtId = null;
let payingLoan = null;
let pendingDeletePayment = null;
let pendingDeleteLoan = null;

function computeEmi(principal, annualRoi, months) {
  const p = Number(principal || 0);
  const n = Math.max(1, Number(months || 1));
  const r = Number(annualRoi || 0) / 12 / 100;
  if (r <= 0) return roundMoney(p / n);
  const factor = Math.pow(1 + r, n);
  return roundMoney((p * r * factor) / (factor - 1));
}

function computeMonthlyInterest(principal, annualRoi) {
  return roundMoney(Number(principal || 0) * (Number(annualRoi || 0) / 12 / 100));
}

function computeMonthsLeft(principal, annualRoi, emi) {
  const p = Number(principal || 0);
  const e = Number(emi || 0);
  const r = Number(annualRoi || 0) / 12 / 100;
  if (p <= 0 || e <= 0) return { error: "Amount due and EMI must be greater than zero." };
  if (r <= 0) return { months: Math.max(1, Math.ceil(p / e - 1e-9)) };
  const minInterest = p * r;
  if (e <= minInterest) {
    return {
      error: `EMI must exceed monthly interest (${formatCurrency(minInterest)}) to calculate Months Left.`,
    };
  }
  const n = -Math.log(1 - (p * r) / e) / Math.log(1 + r);
  return { months: Math.max(1, Math.ceil(n - 1e-9)) };
}

function resolvePreviewTerms(totalDue, roi, monthsRaw, emiRaw) {
  const hasMonths = monthsRaw.trim() !== "";
  const parsedMonths = hasMonths ? parseInt(monthsRaw, 10) : NaN;
  const hasEmi = emiRaw.trim() !== "";
  const parsedEmi = hasEmi ? parseIndianNumber(emiRaw) : NaN;

  if (!Number.isFinite(totalDue) || totalDue <= 0 || !Number.isFinite(roi) || roi < 0) {
    return null;
  }

  if (hasMonths && (!Number.isFinite(parsedMonths) || parsedMonths <= 0)) {
    return { error: "Months Left must be at least 1." };
  }
  if (hasEmi && (!Number.isFinite(parsedEmi) || parsedEmi <= 0)) {
    return { error: "EMI must be greater than zero." };
  }

  const interest = computeMonthlyInterest(totalDue, roi);
  let months = DEFAULT_REMAINING_MONTHS;
  let emi = 0;
  let note = "";

  if (hasMonths && hasEmi) {
    months = parsedMonths;
    emi = parsedEmi;
    if (emi <= interest && totalDue > 0) {
      note = `Warning: EMI does not exceed monthly interest (${formatCurrency(interest)}); balance won't decrease.`;
    } else {
      note = "Using manual EMI and manual Months Left.";
    }
  } else if (!hasMonths && hasEmi) {
    const res = computeMonthsLeft(totalDue, roi, parsedEmi);
    if (res.error) return { error: res.error, interest };
    months = res.months;
    emi = parsedEmi;
    note = `Auto-calculated Months Left from your manual EMI (${formatTenure(months)}).`;
  } else if (hasMonths && !hasEmi) {
    months = parsedMonths;
    emi = computeEmi(totalDue, roi, months);
    note = "Blank EMI will auto-calculate at this ROI.";
  } else {
    months = DEFAULT_REMAINING_MONTHS;
    emi = computeEmi(totalDue, roi, months);
    note = `Both blank: using default ${DEFAULT_REMAINING_MONTHS} months and auto-calculated EMI.`;
  }

  return { months, emi, interest, note, emiWarning: totalDue > 0 && emi > 0 && emi <= interest };
}

function formatTenure(months) {
  const m = Math.max(0, Math.round(Number(months || 0)));
  const yrs = Math.floor(m / 12);
  const rem = m % 12;
  if (yrs > 0 && rem > 0) return `${m} mo (${yrs}y ${rem}m)`;
  if (yrs > 0) return `${m} mo (${yrs}y)`;
  return `${m} mo`;
}

function applyDebtData(data) {
  state.debts = data.debts || [];
  el.totalDue.textContent = formatCurrency(data.total_due);
  el.totalEmi.textContent = formatCurrency(data.total_emi);
  el.totalInterest.textContent = formatCurrency(data.total_monthly_interest);
  el.weightedRoi.textContent = `${Number(data.weighted_roi || 0).toFixed(2)}%`;
  el.loanCount.textContent = `${data.loan_count || 0} ${(data.loan_count || 0) === 1 ? "active loan" : "active loans"}`;
  renderLoans();
}

function renderLoans() {
  if (state.debts.length === 0) {
    el.list.innerHTML = `<p class="empty-state">No loans recorded yet. Add a loan above to track your debt details and EMIs.</p>`;
    return;
  }

  el.list.innerHTML = state.debts
    .map((loan, idx) => {
      const themeClass = LOAN_THEMES[idx % LOAN_THEMES.length];
      const currentInterest = computeMonthlyInterest(loan.total_due, loan.roi);
      const currentPrincipal = Math.max(0, roundMoney(Number(loan.emi_amount) - currentInterest));

      const isPaidOff = Number(loan.total_due) <= 0;
      const payments = Array.isArray(loan.payments) ? loan.payments : [];
      const paidTotal = roundMoney(payments.reduce((sum, p) => sum + Number(p.amount), 0));
      const paymentsListHtml =
        payments.length > 0
          ? payments
              .map(
                (p) => `
                  <div class="debt-payment-row">
                    <div class="debt-payment-left">
                      <span class="debt-payment-date">${escapeHtml(p.date)}</span>
                      <span class="debt-payment-note">${escapeHtml(p.notes || "Principal payment")}</span>
                    </div>
                    <div class="debt-payment-right">
                      <strong class="amount-income">−${formatCurrency(p.amount)}</strong>
                      <button
                        type="button"
                        class="delete-btn"
                        data-delete-payment="${escapeHtml(p.id)}"
                        title="Permanently delete payment & restore principal"
                        aria-label="Remove payment of ${formatCurrency(p.amount)} on ${escapeHtml(p.date)}"
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                `
              )
              .join("")
          : `<p class="debt-payments-empty">No principal payments recorded yet.</p>`;

      return `
        <article class="debt-card ${themeClass} ${isPaidOff ? "is-paid-off" : ""}" data-debt-id="${escapeHtml(loan.id)}">
          <div class="debt-card-header">
            <div class="debt-heading">
              <div class="debt-title-row">
                <span class="loan-dot" aria-hidden="true"></span>
                <h3 class="debt-name">${escapeHtml(loan.name)}</h3>
                ${loan.lender ? `<span class="badge loan-lender-badge">${escapeHtml(loan.lender)}</span>` : ""}
                ${isPaidOff ? `<span class="badge badge-purchased">Paid Off!</span>` : ""}
              </div>
              ${loan.notes ? `<div class="debt-notes">${escapeHtml(loan.notes)}</div>` : ""}
            </div>
            <div class="debt-header-actions">
              <button
                type="button"
                class="icon-action-btn pay-loan-btn"
                data-pay-debt="${escapeHtml(loan.id)}"
                title="Add payment deducted from principal"
                aria-label="Add payment for ${escapeHtml(loan.name)}"
                ${isPaidOff ? "disabled" : ""}
              >
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </button>
              <button
                type="button"
                class="icon-action-btn edit-loan-btn"
                data-edit-debt="${escapeHtml(loan.id)}"
                title="Edit loan"
                aria-label="Edit ${escapeHtml(loan.name)}"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
              <button
                type="button"
                class="delete-btn"
                data-delete-debt="${escapeHtml(loan.id)}"
                title="Delete loan"
                aria-label="Delete ${escapeHtml(loan.name)}"
              >
                &times;
              </button>
            </div>
          </div>

          <div class="debt-metrics">
            <div class="debt-metric metric-due">
              <span class="metric-label">Total Amount Due</span>
              <strong class="metric-value">${formatCurrency(loan.total_due)}</strong>
            </div>
            <div class="debt-metric metric-roi">
              <span class="metric-label">ROI</span>
              <strong class="metric-value">${Number(loan.roi).toFixed(2)}% <span class="metric-sub">/ yr</span></strong>
            </div>
            <div class="debt-metric metric-emi">
              <span class="metric-label">EMI Amount</span>
              <strong class="metric-value">${formatCurrency(loan.emi_amount)}</strong>
              <span class="metric-sub">${formatTenure(loan.remaining_months)} left</span>
            </div>
            <div class="debt-metric metric-interest">
              <span class="metric-label">Interest / Mo</span>
              <strong class="metric-value">${formatCurrency(currentInterest)}</strong>
              <span class="metric-sub">${loan.emi_warning ? "EMI ≤ monthly interest" : `Principal: ${formatCurrency(currentPrincipal)}`}</span>
            </div>
          </div>

          <div class="debt-payments-section">
            <div class="debt-payments-header">
              <span>Payment Transactions (${payments.length})</span>
              ${payments.length > 0 ? `<span class="debt-paid-total">Total Paid: ${formatCurrency(paidTotal)}</span>` : ""}
            </div>
            <div class="debt-payments-list">
              ${paymentsListHtml}
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function updateAddPreview() {
  const totalDue = parseIndianNumber(el.totalInput.value);
  const roi = parseFloat(el.roiInput.value);
  const res = resolvePreviewTerms(totalDue, roi, el.monthsInput.value, el.emiInput.value);

  if (!res) {
    el.addPreview.hidden = true;
    el.emiInput.placeholder = "Auto-calculated";
    el.monthsInput.placeholder = `Default: ${DEFAULT_REMAINING_MONTHS}`;
    return;
  }

  el.addPreview.hidden = false;
  if (res.error) {
    el.addPreviewEmi.textContent = "—";
    el.addPreviewMonths.textContent = "—";
    el.addPreviewInterest.textContent =
      res.interest !== undefined ? formatCurrency(res.interest) : "—";
    el.addPreviewNote.textContent = res.error;
    el.addPreview.classList.add("is-error");
    return;
  }

  el.addPreview.classList.toggle("is-error", Boolean(res.emiWarning));
  el.emiInput.placeholder = `Auto: ${formatCurrency(computeEmi(totalDue, roi, res.months))}`;
  el.monthsInput.placeholder = el.emiInput.value.trim()
    ? `Auto: ${res.months} mo`
    : `Default: ${DEFAULT_REMAINING_MONTHS}`;
  el.addPreviewEmi.textContent = formatCurrency(res.emi);
  el.addPreviewMonths.textContent = formatTenure(res.months);
  el.addPreviewInterest.textContent = formatCurrency(res.interest);
  el.addPreviewNote.textContent = res.note;
}

function updateEditPreview() {
  const totalDue = parseIndianNumber(el.editTotal.value);
  const roi = parseFloat(el.editRoi.value);
  const previewBox = el.editPreviewEmi.closest(".edit-preview");

  if (Number.isFinite(totalDue) && totalDue === 0) {
    el.editPreviewEmi.textContent = formatCurrency(0);
    el.editPreviewMonths.textContent = "0 mo";
    el.editPreviewInterest.textContent = formatCurrency(0);
    el.editPreviewNote.textContent = "Paid-off loan: name, lender, ROI, and notes can still be edited.";
    if (previewBox) previewBox.classList.remove("is-error");
    return;
  }

  const res = resolvePreviewTerms(totalDue, roi, el.editMonths.value, el.editEmi.value);

  if (!res) {
    el.editPreviewEmi.textContent = "—";
    el.editPreviewMonths.textContent = "—";
    el.editPreviewInterest.textContent = "—";
    el.editPreviewNote.textContent = "";
    if (previewBox) previewBox.classList.remove("is-error");
    return;
  }

  if (res.error) {
    el.editPreviewEmi.textContent = "—";
    el.editPreviewMonths.textContent = "—";
    el.editPreviewInterest.textContent =
      res.interest !== undefined ? formatCurrency(res.interest) : "—";
    el.editPreviewNote.textContent = res.error;
    if (previewBox) previewBox.classList.add("is-error");
    return;
  }

  if (previewBox) previewBox.classList.toggle("is-error", Boolean(res.emiWarning));
  el.editEmi.placeholder = `Auto: ${formatCurrency(computeEmi(totalDue, roi, res.months))}`;
  el.editMonths.placeholder = el.editEmi.value.trim()
    ? `Auto: ${res.months} mo`
    : `Default: ${DEFAULT_REMAINING_MONTHS}`;
  el.editPreviewEmi.textContent = formatCurrency(res.emi);
  el.editPreviewMonths.textContent = formatTenure(res.months);
  el.editPreviewInterest.textContent = formatCurrency(res.interest);
  el.editPreviewNote.textContent = res.note;
}

function openEditModal(debtId) {
  const loan = state.debts.find((d) => d.id === debtId);
  if (!loan) return;
  editingDebtId = loan.id;
  el.editName.value = loan.name || "";
  el.editLender.value = loan.lender || "";
  el.editTotal.value = formatIndianInput(Number(loan.total_due).toFixed(2));
  el.editRoi.value = Number(loan.roi).toFixed(2);
  el.editMonths.value = String(loan.remaining_months);
  const autoEmi = computeEmi(loan.total_due, loan.roi, loan.remaining_months);
  const savedEmi = Number(loan.emi_amount || 0);
  const hasCustomEmi =
    Number(loan.total_due) > 0 && savedEmi > 0 && Math.abs(savedEmi - autoEmi) >= 0.01;
  el.editEmi.value = hasCustomEmi ? formatIndianInput(savedEmi.toFixed(2)) : "";
  el.editEmi.placeholder = `Auto: ${formatCurrency(autoEmi)}`;
  el.editNotes.value = loan.notes || "";
  updateEditPreview();
  el.editModal.showModal();
}

function closeEditModal() {
  editingDebtId = null;
  if (el.editModal.open) {
    el.editModal.close();
  }
}

async function handleSaveEdit(event) {
  event.preventDefault();
  if (!editingDebtId) return;

  const totalNum = parseIndianNumber(el.editTotal.value);
  const emiRaw = el.editEmi.value.trim();
  const emiNum = emiRaw ? parseIndianNumber(emiRaw) : NaN;
  if (!Number.isFinite(totalNum) || totalNum < 0) {
    showToast("Please enter a valid Amount Due (0 or greater).", true);
    el.editTotal.focus();
    return;
  }
  if (totalNum > 0 && emiRaw && (!Number.isFinite(emiNum) || emiNum <= 0)) {
    showToast("Please enter a valid EMI amount or leave it blank.", true);
    el.editEmi.focus();
    return;
  }

  const payload = {
    name: el.editName.value.trim(),
    lender: el.editLender.value.trim(),
    total_due: String(totalNum),
    roi: el.editRoi.value,
    remaining_months: totalNum === 0 ? "0" : el.editMonths.value,
    emi_amount: totalNum === 0 ? "" : emiRaw ? String(emiNum) : "",
    notes: el.editNotes.value.trim(),
  };

  const submitBtn = el.editForm.querySelector('button[type="submit"]');
  await withBusy(submitBtn, async () => {
    try {
      const res = await fetch(`/api/debts/update/${encodeURIComponent(editingDebtId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update loan.");
      closeEditModal();
      applyDebtData(data);
      showToast(
        `Updated "${data.debt.name}" (EMI: ${formatCurrency(data.debt.emi_amount)}).`
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function fetchDebts() {
  try {
    const res = await fetch("/api/debts");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load loans.");
    applyDebtData(data);
  } catch (err) {
    showToast(err.message, true);
  }
}

function openAddModal() {
  el.form.reset();
  updateAddPreview();
  el.addModal.showModal();
  el.nameInput.focus();
}

function closeAddModal() {
  if (el.addModal.open) {
    el.addModal.close();
  }
}

async function handleAddDebt(event) {
  event.preventDefault();
  const totalNum = parseIndianNumber(el.totalInput.value);
  const emiRaw = el.emiInput.value.trim();
  const emiNum = emiRaw ? parseIndianNumber(emiRaw) : NaN;
  if (!Number.isFinite(totalNum) || totalNum <= 0) {
    showToast("Please enter a valid Amount Due greater than zero.", true);
    el.totalInput.focus();
    return;
  }
  if (emiRaw && (!Number.isFinite(emiNum) || emiNum <= 0)) {
    showToast("Please enter a valid EMI amount or leave it blank.", true);
    el.emiInput.focus();
    return;
  }

  const payload = {
    name: el.nameInput.value.trim(),
    lender: el.lenderInput.value.trim(),
    total_due: String(totalNum),
    roi: el.roiInput.value,
    remaining_months: el.monthsInput.value,
    emi_amount: emiRaw ? String(emiNum) : "",
    notes: el.notesInput.value.trim(),
  };

  const submitBtn = el.form.querySelector('button[type="submit"]');
  await withBusy(submitBtn, async () => {
    try {
      const res = await fetch("/api/debts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add loan.");
      applyDebtData(data);
      el.form.reset();
      updateAddPreview();
      closeAddModal();
      showToast(
        `Added "${payload.name}" loan (EMI: ${formatCurrency(data.debt.emi_amount)}). Record payments with + to log expenses.`
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openDeleteModal(debtId) {
  const loan = state.debts.find((d) => d.id === debtId);
  if (!loan) return;
  pendingDeleteLoan = loan;
  el.deleteModalMessage.textContent = `Delete "${loan.name}" (${formatCurrency(loan.total_due)} due)?`;
  el.deleteModal.showModal();
}

function closeDeleteModal() {
  pendingDeleteLoan = null;
  if (el.deleteModal.open) {
    el.deleteModal.close();
  }
}

async function confirmDeleteLoan() {
  if (!pendingDeleteLoan) return;
  const { id, name } = pendingDeleteLoan;
  await withBusy(el.confirmDeleteBtn, async () => {
    closeDeleteModal();
    try {
      const res = await fetch(`/api/debts/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete loan.");
      applyDebtData(data);
      showToast(`Deleted "${name}".`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function updatePaymentPreview() {
  if (!payingLoan) return;
  const currentDue = Number(payingLoan.total_due);
  const amount = parseIndianNumber(el.paymentAmount.value);

  if (!Number.isFinite(amount) || amount <= 0) {
    el.paymentPreview.classList.remove("is-error");
    el.paymentPreviewDue.textContent = formatCurrency(currentDue);
    el.paymentPreviewInterest.textContent = formatCurrency(
      computeMonthlyInterest(currentDue, payingLoan.roi)
    );
    el.paymentPreviewNote.textContent = "Enter a payment amount to deduct from principal.";
    return;
  }

  if (amount > currentDue) {
    el.paymentPreview.classList.add("is-error");
    el.paymentPreviewDue.textContent = "—";
    el.paymentPreviewInterest.textContent = "—";
    el.paymentPreviewNote.textContent = `Cannot exceed remaining principal due (${formatCurrency(currentDue)}).`;
    return;
  }

  const newDue = roundMoney(currentDue - amount);
  const newInterest = computeMonthlyInterest(newDue, payingLoan.roi);
  el.paymentPreview.classList.remove("is-error");
  el.paymentPreviewDue.textContent = formatCurrency(newDue);
  el.paymentPreviewInterest.textContent = formatCurrency(newInterest);
  el.paymentPreviewNote.textContent =
    newDue === 0
      ? "This payment will pay off the loan in full!"
      : `Deducts ${formatCurrency(amount)} from principal.`;
}

function openPaymentModal(debtId) {
  const loan = state.debts.find((d) => d.id === debtId);
  if (!loan || Number(loan.total_due) <= 0) return;
  payingLoan = loan;
  el.paymentForm.reset();
  el.paymentDate.value = getLocalTodayIso();
  el.paymentSubtitle.textContent = `${loan.name} — Current principal due: ${formatCurrency(loan.total_due)}`;
  el.quickFillEmiBtn.disabled = Number(loan.emi_amount) <= 0 || Number(loan.emi_amount) > Number(loan.total_due);
  el.quickFillEmiBtn.textContent = `Use EMI (${formatCurrency(loan.emi_amount)})`;
  updatePaymentPreview();
  el.paymentModal.showModal();
  el.paymentAmount.focus();
}

function closePaymentModal() {
  payingLoan = null;
  if (el.paymentModal.open) {
    el.paymentModal.close();
  }
}

async function handleSavePayment(event) {
  event.preventDefault();
  if (!payingLoan) return;

  const amountNum = parseIndianNumber(el.paymentAmount.value);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    showToast("Please enter a valid payment amount.", true);
    el.paymentAmount.focus();
    return;
  }
  if (amountNum > Number(payingLoan.total_due)) {
    showToast(`Payment cannot exceed ${formatCurrency(payingLoan.total_due)}.`, true);
    el.paymentAmount.focus();
    return;
  }

  const loanId = payingLoan.id;
  const loanName = payingLoan.name;
  const payload = {
    date: el.paymentDate.value || getLocalTodayIso(),
    amount: String(amountNum),
    notes: el.paymentNotes.value.trim(),
  };

  const submitBtn = el.paymentForm.querySelector('button[type="submit"]');
  await withBusy(submitBtn, async () => {
    try {
      const res = await fetch(`/api/debts/payments/${encodeURIComponent(loanId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not record payment.");
      closePaymentModal();
      applyDebtData(data);
      showToast(
        `Recorded ${formatCurrency(amountNum)} payment on "${loanName}". Remaining due: ${formatCurrency(data.debt.total_due)}.`
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openDeletePaymentModal(paymentId) {
  let foundPayment = null;
  let foundLoan = null;
  for (const loan of state.debts) {
    const p = (loan.payments || []).find((row) => row.id === paymentId);
    if (p) {
      foundPayment = p;
      foundLoan = loan;
      break;
    }
  }
  if (!foundPayment || !foundLoan) return;
  pendingDeletePayment = { payment: foundPayment, loan: foundLoan };
  el.deletePaymentModalMessage.textContent = `Permanently delete ${formatCurrency(foundPayment.amount)} payment on ${foundPayment.date} from "${foundLoan.name}"?`;
  el.deletePaymentModal.showModal();
}

function closeDeletePaymentModal() {
  pendingDeletePayment = null;
  if (el.deletePaymentModal.open) {
    el.deletePaymentModal.close();
  }
}

async function confirmDeletePayment() {
  if (!pendingDeletePayment) return;
  const { payment } = pendingDeletePayment;
  await withBusy(el.confirmDeletePaymentBtn, async () => {
    closeDeletePaymentModal();
    try {
      const res = await fetch(`/api/debts/payments/${encodeURIComponent(payment.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not remove payment.");
      applyDebtData(data);
      const amt = data.removed_payment ? formatCurrency(data.removed_payment.amount) : "payment";
      const tenureNote = data.reset_tenure
        ? " Months Left reset to default 60 — edit loan to adjust."
        : "";
      showToast(`Permanently deleted ${amt} payment and restored loan principal.${tenureNote}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function handleListClick(event) {
  const payBtn = event.target.closest("[data-pay-debt]");
  if (payBtn) {
    openPaymentModal(payBtn.dataset.payDebt);
    return;
  }
  const delPaymentBtn = event.target.closest("[data-delete-payment]");
  if (delPaymentBtn) {
    openDeletePaymentModal(delPaymentBtn.dataset.deletePayment);
    return;
  }
  const editBtn = event.target.closest("[data-edit-debt]");
  if (editBtn) {
    openEditModal(editBtn.dataset.editDebt);
    return;
  }
  const deleteBtn = event.target.closest("[data-delete-debt]");
  if (deleteBtn) {
    openDeleteModal(deleteBtn.dataset.deleteDebt);
  }
}

function init() {
  attachIndianCommaFormatter(el.totalInput);
  attachIndianCommaFormatter(el.emiInput);
  attachIndianCommaFormatter(el.editTotal);
  attachIndianCommaFormatter(el.editEmi);
  attachIndianCommaFormatter(el.paymentAmount);

  el.form.addEventListener("submit", handleAddDebt);
  el.openAddModalBtn.addEventListener("click", openAddModal);
  el.closeAddModalBtn.addEventListener("click", closeAddModal);
  el.cancelAddBtn.addEventListener("click", closeAddModal);
  el.totalInput.addEventListener("input", updateAddPreview);
  el.roiInput.addEventListener("input", updateAddPreview);
  el.monthsInput.addEventListener("input", updateAddPreview);
  el.emiInput.addEventListener("input", updateAddPreview);
  el.list.addEventListener("click", handleListClick);

  el.editForm.addEventListener("submit", handleSaveEdit);
  el.closeEditModalBtn.addEventListener("click", closeEditModal);
  el.cancelEditBtn.addEventListener("click", closeEditModal);
  el.editModal.addEventListener("close", () => {
    editingDebtId = null;
  });
  el.editTotal.addEventListener("input", updateEditPreview);
  el.editRoi.addEventListener("input", updateEditPreview);
  el.editMonths.addEventListener("input", updateEditPreview);
  el.editEmi.addEventListener("input", updateEditPreview);

  el.paymentForm.addEventListener("submit", handleSavePayment);
  el.closePaymentModalBtn.addEventListener("click", closePaymentModal);
  el.cancelPaymentBtn.addEventListener("click", closePaymentModal);
  el.paymentModal.addEventListener("close", () => {
    payingLoan = null;
  });
  el.paymentAmount.addEventListener("input", updatePaymentPreview);
  el.quickFillEmiBtn.addEventListener("click", () => {
    if (!payingLoan) return;
    el.paymentAmount.value = formatIndianInput(Number(payingLoan.emi_amount).toFixed(2));
    updatePaymentPreview();
  });
  el.quickFillFullBtn.addEventListener("click", () => {
    if (!payingLoan) return;
    el.paymentAmount.value = formatIndianInput(Number(payingLoan.total_due).toFixed(2));
    updatePaymentPreview();
  });

  el.closeDeletePaymentModalBtn.addEventListener("click", closeDeletePaymentModal);
  el.cancelDeletePaymentBtn.addEventListener("click", closeDeletePaymentModal);
  el.deletePaymentModal.addEventListener("close", () => {
    pendingDeletePayment = null;
  });
  el.confirmDeletePaymentBtn.addEventListener("click", confirmDeletePayment);

  el.closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
  el.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  el.deleteModal.addEventListener("close", () => {
    pendingDeleteLoan = null;
  });
  el.confirmDeleteBtn.addEventListener("click", confirmDeleteLoan);

  fetchDebts();
}

init();
