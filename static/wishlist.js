const state = {
  items: [],
  filter: "all",
  justPurchasedId: null,
};

const el = {
  toast: document.getElementById("toast"),
  pendingTotal: document.getElementById("wish-pending-total"),
  pendingCount: document.getElementById("wish-pending-count"),
  purchasedTotal: document.getElementById("wish-purchased-total"),
  purchasedCount: document.getElementById("wish-purchased-count"),
  totalCount: document.getElementById("wish-total-count"),
  form: document.getElementById("wishlist-form"),
  nameInput: document.getElementById("wish-name"),
  categoryInput: document.getElementById("wish-category"),
  amountInput: document.getElementById("wish-amount"),
  notesInput: document.getElementById("wish-notes"),
  container: document.getElementById("wishlist-container"),
  celebrationLayer: document.getElementById("celebration-layer"),
  deleteModal: document.getElementById("delete-wish-modal"),
  closeDeleteModalBtn: document.getElementById("close-delete-wish-modal-btn"),
  cancelDeleteBtn: document.getElementById("cancel-delete-wish-btn"),
  confirmDeleteBtn: document.getElementById("confirm-delete-wish-btn"),
  deleteModalMessage: document.getElementById("delete-wish-modal-message"),
};

let pendingDeleteItem = null;

function formatShortDateTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function spawnConfettiWave(originX, originY, count, spreadRad, baseAngleRad, powerMin, powerMax, durationMs) {
  const colors = [
    "#059669",
    "#10b981",
    "#f59e0b",
    "#ec4899",
    "#3b82f6",
    "#8b5cf6",
    "#f43f5e",
    "#14b8a6",
  ];
  const glyphs = ["✦", "★", "♥", "◆", "●", "✨"];

  for (let i = 0; i < count; i += 1) {
    const isRibbon = i % 3 === 0;
    const particle = document.createElement("span");
    particle.className = isRibbon ? "confetti-ribbon" : "confetti-piece";

    const angle = baseAngleRad + (Math.random() - 0.5) * spreadRad;
    const distance = powerMin + Math.random() * (powerMax - powerMin);
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    const rot = (Math.random() - 0.5) * 900;
    const delay = Math.random() * 0.22;
    const color = colors[Math.floor(Math.random() * colors.length)];

    particle.style.left = `${originX}px`;
    particle.style.top = `${originY}px`;
    particle.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    particle.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    particle.style.setProperty("--rot", `${rot.toFixed(0)}deg`);
    particle.style.setProperty("--dur", `${(durationMs / 1000).toFixed(2)}s`);
    particle.style.animationDelay = `${delay.toFixed(2)}s`;

    if (isRibbon) {
      particle.style.background = color;
      particle.style.width = `${7 + Math.random() * 6}px`;
      particle.style.height = `${14 + Math.random() * 10}px`;
    } else {
      particle.textContent = glyphs[i % glyphs.length];
      particle.style.color = color;
      particle.style.fontSize = `${12 + Math.random() * 14}px`;
    }

    el.celebrationLayer.appendChild(particle);
    setTimeout(() => particle.remove(), durationMs + 400);
  }
}

function showCelebrationBanner(itemName, amount) {
  const existing = el.celebrationLayer.querySelector(".celebrate-banner-wrap");
  if (existing) existing.remove();

  const wrap = document.createElement("div");
  wrap.className = "celebrate-banner-wrap";
  wrap.innerHTML = `
    <div class="celebrate-backdrop"></div>
    <div class="celebrate-banner">
      <div class="celebrate-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <div class="celebrate-kicker">Wishlist Complete!</div>
      <div class="celebrate-title">Purchased!</div>
      <div class="celebrate-item">${escapeHtml(itemName)}</div>
      <div class="celebrate-amount">${formatCurrency(amount)} &rarr; Expenses</div>
    </div>
  `;

  el.celebrationLayer.appendChild(wrap);
  setTimeout(() => wrap.remove(), 2400);
}

function launchCelebration(originEl, itemName, amount) {
  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  const rect = originEl
    ? originEl.getBoundingClientRect()
    : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;

  // Expanding shockwave ring from button
  const ring = document.createElement("span");
  ring.className = "celebrate-ring";
  ring.style.left = `${originX}px`;
  ring.style.top = `${originY}px`;
  el.celebrationLayer.appendChild(ring);
  setTimeout(() => ring.remove(), 1000);

  // Wave 1: Big burst right from the clicked button
  spawnConfettiWave(originX, originY, 44, Math.PI * 2, 0, 90, 260, 1500);

  // Wave 2: Dual side confetti cannons from bottom-left and bottom-right
  const h = window.innerHeight;
  const w = window.innerWidth;
  setTimeout(() => {
    spawnConfettiWave(0, h * 0.85, 42, Math.PI * 0.48, -Math.PI * 0.28, 280, Math.max(w * 0.72, 520), 2100);
    spawnConfettiWave(w, h * 0.85, 42, Math.PI * 0.48, -Math.PI * 0.72, 280, Math.max(w * 0.72, 520), 2100);
  }, 120);

  // Wave 3: Follow-up center sparkle shower
  setTimeout(() => {
    spawnConfettiWave(w / 2, h * 0.36, 36, Math.PI * 1.5, -Math.PI / 2, 120, 340, 1800);
  }, 380);

  // Big celebratory banner in the center
  showCelebrationBanner(itemName, amount);
}

function applyWishlistData(data) {
  state.items = data.items || [];
  el.pendingTotal.textContent = formatCurrency(data.pending_total);
  el.purchasedTotal.textContent = formatCurrency(data.purchased_total);
  el.pendingCount.textContent = `${data.pending_count || 0} ${(data.pending_count || 0) === 1 ? "item" : "items"} planned`;
  el.purchasedCount.textContent = `${data.purchased_count || 0} ${(data.purchased_count || 0) === 1 ? "item" : "items"} bought`;
  el.totalCount.textContent = String(state.items.length);
  renderList();
}

function getFilteredItems() {
  if (state.filter === "pending") return state.items.filter((i) => !i.purchased);
  if (state.filter === "purchased") return state.items.filter((i) => i.purchased);
  return state.items;
}

function renderList() {
  const rows = getFilteredItems();
  if (rows.length === 0) {
    const emptyMsg =
      state.filter === "purchased"
        ? "No purchased wishlist items yet."
        : state.filter === "pending"
        ? "Your wishlist is all clear!"
        : "No wishlist items yet. Add something you're planning to buy above.";
    el.container.innerHTML = `<p class="empty-state">${escapeHtml(emptyMsg)}</p>`;
    return;
  }

  el.container.innerHTML = rows
    .map((item) => {
      const isJustPurchased = state.justPurchasedId === item.id;
      const purchasedClass = item.purchased ? "is-purchased" : "";
      const celebrateClass = isJustPurchased ? "is-celebrating" : "";
      const purchasedDate = item.purchased
        ? formatShortDateTime(item.purchased_at)
        : "";
      const metaText = item.purchased
        ? `Moved to Expenses${purchasedDate ? ` on ${purchasedDate}` : ""}`
        : item.notes;

      const checkStamp = item.purchased
        ? `
          <span class="wish-check-stamp ${isJustPurchased ? "pop-in" : ""}" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
          </span>
        `
        : `<span class="wish-bullet" aria-hidden="true"></span>`;

      const actionHtml = item.purchased
        ? `<span class="badge badge-purchased">Purchased!</span>`
        : `
          <button
            type="button"
            class="btn btn-purchase btn-sm"
            data-purchase-id="${escapeHtml(item.id)}"
          >
            Purchase &rarr; Expense
          </button>
        `;

      return `
        <article class="wish-item ${purchasedClass} ${celebrateClass}" data-item-id="${escapeHtml(item.id)}">
          <div class="wish-main">
            ${checkStamp}
            <div class="wish-info">
              <div class="wish-title-row">
                <span class="wish-name">${escapeHtml(item.name)}</span>
                <span class="badge badge-category">${escapeHtml(item.category)}</span>
              </div>
              ${metaText ? `<div class="wish-meta">${escapeHtml(metaText)}</div>` : ""}
            </div>
          </div>

          <div class="wish-right">
            <span class="wish-price">${formatCurrency(item.estimated_amount)}</span>
            <div class="wish-actions">
              ${actionHtml}
              <button
                type="button"
                class="delete-btn"
                data-delete-id="${escapeHtml(item.id)}"
                title="Remove from wishlist"
                aria-label="Remove ${escapeHtml(item.name)}"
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

async function fetchWishlist() {
  try {
    const res = await fetch("/api/wishlist");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load wishlist.");
    applyWishlistData(data);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAddItem(event) {
  event.preventDefault();
  const submitBtn = el.form.querySelector('button[type="submit"]');
  const payload = {
    name: el.nameInput.value.trim(),
    category: el.categoryInput.value.trim() || "Shopping",
    estimated_amount: el.amountInput.value,
    notes: el.notesInput.value.trim(),
  };

  await withBusy(submitBtn, async () => {
    try {
      const res = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add wishlist item.");
      applyWishlistData(data);
      el.nameInput.value = "";
      el.amountInput.value = "";
      el.notesInput.value = "";
      el.nameInput.focus();
      showToast(`Added "${payload.name}" to your wishlist.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function handlePurchase(itemId, buttonEl) {
  const today = getLocalTodayIso();
  await withBusy(buttonEl, async () => {
    try {
      const res = await fetch(`/api/wishlist/purchase/${encodeURIComponent(itemId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: today }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not mark item as purchased.");
      }

      const itemName = data.item ? data.item.name : "Item";
      const itemAmount = data.item ? data.item.estimated_amount : 0;
      launchCelebration(buttonEl, itemName, itemAmount);
      state.justPurchasedId = itemId;
      applyWishlistData(data);

      showToast(
        `Yay! "${itemName}" purchased and moved to Expenses.`,
        false,
        { href: "/", label: "View Expenses" }
      );

      setTimeout(() => {
        if (state.justPurchasedId === itemId) {
          state.justPurchasedId = null;
        }
      }, 1800);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openDeleteModal(itemId) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  pendingDeleteItem = item;
  el.deleteModalMessage.textContent = `Delete "${item.name}" (${formatCurrency(item.estimated_amount)}) from your wishlist?`;
  el.deleteModal.showModal();
}

function closeDeleteModal() {
  pendingDeleteItem = null;
  if (el.deleteModal.open) {
    el.deleteModal.close();
  }
}

async function confirmDeleteItem() {
  if (!pendingDeleteItem) return;
  const { id, name } = pendingDeleteItem;
  await withBusy(el.confirmDeleteBtn, async () => {
    closeDeleteModal();
    try {
      const res = await fetch(`/api/wishlist/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not remove wishlist item.");
      applyWishlistData(data);
      showToast(`Removed "${name}" from wishlist.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function handleContainerClick(event) {
  const purchaseBtn = event.target.closest("[data-purchase-id]");
  if (purchaseBtn) {
    handlePurchase(purchaseBtn.dataset.purchaseId, purchaseBtn);
    return;
  }
  const deleteBtn = event.target.closest("[data-delete-id]");
  if (deleteBtn) {
    openDeleteModal(deleteBtn.dataset.deleteId);
  }
}

function init() {
  el.form.addEventListener("submit", handleAddItem);
  el.container.addEventListener("click", handleContainerClick);
  el.closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
  el.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  el.deleteModal.addEventListener("close", () => {
    pendingDeleteItem = null;
  });
  el.confirmDeleteBtn.addEventListener("click", confirmDeleteItem);

  document.querySelectorAll(".tab[data-wish-filter]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab[data-wish-filter]").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      state.filter = tab.dataset.wishFilter;
      renderList();
    });
  });

  fetchWishlist();
}

init();
