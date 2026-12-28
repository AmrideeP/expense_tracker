/* Shared utilities for Expense Tracker pages */
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseIndianNumber(value) {
  const cleaned = String(value ?? "").replace(/[,₹\s]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "." || cleaned === "-.") {
    return NaN;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function formatIndianInput(rawValue) {
  const raw = String(rawValue ?? "");
  const isNegative = raw.trimStart().startsWith("-");
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return isNegative ? "-" : "";

  const dotIdx = cleaned.indexOf(".");
  let intPart = dotIdx >= 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const decPart =
    dotIdx >= 0 ? cleaned.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2) : null;

  intPart = intPart.replace(/^0+(?=\d)/, "");
  const formattedInt = intPart
    ? new Intl.NumberFormat("en-IN").format(BigInt(intPart))
    : dotIdx >= 0
    ? "0"
    : "";

  const body = decPart !== null ? `${formattedInt}.${decPart}` : formattedInt;
  return isNegative ? `-${body}` : body;
}

function attachIndianCommaFormatter(inputEl) {
  inputEl.addEventListener("input", () => {
    const original = inputEl.value;
    const caret = inputEl.selectionStart ?? original.length;
    const rawBeforeCaret = original.slice(0, caret).replace(/[^0-9.\-]/g, "").length;
    const formatted = formatIndianInput(original);
    if (formatted === original) return;

    inputEl.value = formatted;
    let nextCaret = 0;
    let seen = 0;
    while (nextCaret < formatted.length && seen < rawBeforeCaret) {
      if (/[0-9.\-]/.test(formatted[nextCaret])) {
        seen += 1;
      }
      nextCaret += 1;
    }
    inputEl.setSelectionRange(nextCaret, nextCaret);
  });
}

let sharedToastTimer = null;

function hideToast(toastEl) {
  if (!toastEl) return;
  if (typeof toastEl.hidePopover === "function" && toastEl.hasAttribute("popover")) {
    try {
      toastEl.hidePopover();
    } catch (_err) {
      // Ignore if not currently open as a popover.
    }
  }
  toastEl.hidden = true;
}

function showToast(message, isError = false, action = null) {
  const toastEl = document.getElementById("toast");
  if (!toastEl) return;

  if (!toastEl.hasAttribute("popover") && typeof toastEl.showPopover === "function") {
    toastEl.setAttribute("popover", "manual");
  }

  toastEl.innerHTML = "";
  const textSpan = document.createElement("span");
  textSpan.textContent = message;
  toastEl.appendChild(textSpan);

  if (action && action.label) {
    if (typeof action.onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-undo-btn";
      btn.textContent = action.label;
      btn.addEventListener("click", () => {
        hideToast(toastEl);
        action.onClick();
      });
      toastEl.appendChild(btn);
    } else if (action.href) {
      const link = document.createElement("a");
      link.href = action.href;
      link.className = "toast-undo-btn";
      link.style.textDecoration = "none";
      link.textContent = action.label;
      toastEl.appendChild(link);
    }
  }

  toastEl.classList.toggle("error", isError);
  toastEl.hidden = false;

  if (typeof toastEl.showPopover === "function" && toastEl.hasAttribute("popover")) {
    try {
      toastEl.hidePopover();
    } catch (_err) {
      // Not open yet.
    }
    try {
      toastEl.showPopover();
    } catch (_err) {
      // Fallback to fixed CSS positioning.
    }
  }

  clearTimeout(sharedToastTimer);
  sharedToastTimer = setTimeout(() => {
    hideToast(toastEl);
  }, action ? 6000 : 3500);
}

async function withBusy(control, fn) {
  if (control && control.disabled) return;
  if (control) control.disabled = true;
  try {
    return await fn();
  } finally {
    if (control) control.disabled = false;
  }
}

function getMonthKey(dateStr) {
  const match = /^(\d{4})-(\d{2})/.exec(String(dateStr || ""));
  return match ? `${match[1]}-${match[2]}` : "unknown";
}

function formatMonthYearLabel(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey === "unknown" ? "Invalid / Unknown Date" : monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_NAMES[monthIdx] || match[2]} ${year}`;
}

function getAdjacentMonthKey(monthKey, delta) {
  const [yearStr, monthStr] = monthKey.split("-");
  const date = new Date(Number(yearStr), Number(monthStr) - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function initProfileWidget() {
  const profileBtn = document.getElementById("profile-btn");
  if (!profileBtn) return;

  let currentName = "";
  const modal = document.createElement("dialog");
  modal.id = "profile-modal";
  modal.className = "modal";
  modal.setAttribute("aria-labelledby", "profile-modal-title");
  modal.innerHTML = `
    <div class="modal-header">
      <h2 id="profile-modal-title">User Profile</h2>
      <button type="button" class="icon-btn" id="close-profile-modal-btn" aria-label="Close">&times;</button>
    </div>
    <div class="modal-body">
      <div class="profile-display">
        <div class="profile-avatar" id="profile-avatar" aria-hidden="true">?</div>
        <div class="profile-info">
          <span class="profile-label">Signed in as</span>
          <strong class="profile-name-text" id="profile-name-text">Loading…</strong>
        </div>
      </div>
      <form id="profile-form" class="profile-form">
        <div class="field">
          <label for="profile-name-input">User Name</label>
          <input
            type="text"
            id="profile-name-input"
            maxlength="80"
            placeholder="Enter your name"
            required
          />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" id="cancel-profile-btn">Close</button>
          <button type="submit" class="btn btn-primary" id="save-profile-btn">Save Name</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  const closeBtn = modal.querySelector("#close-profile-modal-btn");
  const cancelBtn = modal.querySelector("#cancel-profile-btn");
  const avatarEl = modal.querySelector("#profile-avatar");
  const nameTextEl = modal.querySelector("#profile-name-text");
  const formEl = modal.querySelector("#profile-form");
  const nameInputEl = modal.querySelector("#profile-name-input");
  const saveBtnEl = modal.querySelector("#save-profile-btn");

  const renderProfile = (name) => {
    currentName = String(name || "").trim();
    if (currentName) {
      nameTextEl.textContent = currentName;
      avatarEl.textContent = currentName[0].toUpperCase();
      profileBtn.title = `Profile (${currentName})`;
      profileBtn.setAttribute("aria-label", `Profile (${currentName})`);
    } else {
      nameTextEl.textContent = "Not set yet";
      avatarEl.textContent = "?";
      profileBtn.title = "Profile";
      profileBtn.setAttribute("aria-label", "Profile");
    }
  };

  const loadProfile = async () => {
    try {
      const res = await fetch("/api/profile");
      if (!res.ok) return;
      const data = await res.json();
      renderProfile(data.name || "");
    } catch (_err) {
      // Non-blocking on initial load.
    }
  };

  profileBtn.addEventListener("click", async () => {
    await loadProfile();
    nameInputEl.value = currentName;
    modal.showModal();
    if (!currentName) {
      nameInputEl.focus();
    }
  });

  const closeModal = () => {
    if (modal.open) modal.close();
  };

  closeBtn.addEventListener("click", closeModal);
  cancelBtn.addEventListener("click", closeModal);

  formEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nextName = nameInputEl.value.trim();
    if (!nextName) {
      showToast("Please enter your name.", true);
      nameInputEl.focus();
      return;
    }
    await withBusy(saveBtnEl, async () => {
      try {
        const res = await fetch("/api/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: nextName }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not save profile.");
        renderProfile(data.name);
        closeModal();
        showToast(`Saved profile name "${data.name}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  loadProfile();
}

function initPageNavDropdown() {
  const nav = document.querySelector(".page-nav");
  if (!nav) return;

  const links = [...nav.querySelectorAll(".page-nav-link")];
  if (links.length === 0) return;

  const activeLink = links.find((a) => a.classList.contains("active")) || links[0];
  const activeSvg = activeLink.querySelector("svg");
  const activeIconHtml = activeSvg ? activeSvg.outerHTML : "";
  const activeLabel = activeLink.textContent.trim();

  nav.classList.add("page-nav-dropdown");
  nav.innerHTML = `
    <button
      type="button"
      class="page-nav-trigger"
      aria-haspopup="true"
      aria-expanded="false"
    >
      <span class="page-nav-trigger-content">
        ${activeIconHtml}
        <span>${escapeHtml(activeLabel)}</span>
      </span>
      <svg class="page-nav-chevron" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div class="page-nav-menu" role="menu" hidden>
      ${links
        .map((a) => {
          const isActive = a === activeLink;
          const svg = a.querySelector("svg");
          const iconHtml = svg ? svg.outerHTML : "";
          const label = a.textContent.trim();
          const href = a.getAttribute("href") || "/";
          return `
            <a
              class="page-nav-item ${isActive ? "active" : ""}"
              href="${escapeHtml(href)}"
              role="menuitem"
              ${isActive ? 'aria-current="page"' : ""}
            >
              <span class="page-nav-item-main">
                ${iconHtml}
                <span>${escapeHtml(label)}</span>
              </span>
              ${
                isActive
                  ? '<svg class="page-nav-check" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'
                  : ""
              }
            </a>
          `;
        })
        .join("")}
    </div>
  `;

  const trigger = nav.querySelector(".page-nav-trigger");
  const menu = nav.querySelector(".page-nav-menu");

  const setOpen = (open) => {
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  };

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(menu.hidden);
  });

  document.addEventListener("click", (e) => {
    if (!nav.contains(e.target)) {
      setOpen(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) {
      setOpen(false);
      trigger.focus();
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    initPageNavDropdown();
    initProfileWidget();
  });
} else {
  initPageNavDropdown();
  initProfileWidget();
}
