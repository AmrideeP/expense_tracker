# Expense Tracker

A zero-dependency personal finance and expense tracker backed by local CSV files. Built with Python's standard library (`http.server`) and vanilla HTML, CSS, and JavaScript, with Indian Rupee (`₹` / `en-IN`) formatting.

## Features

- **Transactions (`/`)**
  - Log **Income**, **Expense**, and memo-only **Cash Withdrawal** entries.
  - Month and year selector with automatic **monthly balance rollover** sorted chronologically from latest to oldest.
  - **Unified View** and **Split View** (Incomes / Expenses / Cash Withdrawals), plus search and category filters.
  - **Undo Delete** stack and a **Deleted** tab with 90-day auto-expiry, restore, and confirmed **Delete All** per month.
  - Select a **Bank Account** (synced with Assets) or **Cash** for each entry, and export your ledger via **Download CSV**.
- **Assets (`/assets.html`)**
  - Manage **Bank Accounts** and **Investments & Other Assets** (Fixed Deposit, Gold, Mutual Funds, Stocks, PPF/EPF, Real Estate, etc.).
  - Set a **default bank account** so new transactions, loan payments, wishlist purchases, and fixed expenses automatically update its balance.
  - Live **Net Worth** calculation (`Total Assets − Total Debt`).
- **Debt (`/debt.html`)**
  - Track loans with Amount Due, ROI, Months Left (default `60`), EMI, and monthly interest breakdown.
  - Automatic EMI or Months Left calculation with Indian comma formatting (thousands, lakhs, crores).
  - Record principal payments (`+`) that deduct from loan balance and log directly into **Transactions**.
- **Fixed Expenses (`/fixed.html`)**
  - Track recurring monthly bills (rent, maintenance, broadband, phone, utilities, insurance) with due days and assigned accounts.
  - **Edit Confirmation** diff view before saving template changes.
  - Mark items **Completed** per month to log them into **Transactions** (or **Undo** to revert).
- **Wishlist (`/wishlist.html`)**
  - Keep a list of planned purchases and convert any item directly into an **Expense** with one click.
- **Statistics (`/stats.html`)**
  - Interactive pie charts breaking down **Transactions by Type**, **Expenses by Category**, and **Income by Category** (by amount or count) for any selected period.

## Quick Start

Requires **Python 3** (no external packages needed).

```bash
python3 app.py
```

Then open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

### CLI Options

```bash
python3 app.py --csv /path/to/transactions.csv --host 127.0.0.1 --port 8000
```

- `--csv` — Path to the primary CSV file (default: `./transactions.csv`).
- `--host` — Host interface to bind to (default: `127.0.0.1`).
- `--port` — Port to listen on (default: `8000`).

> Press `Ctrl+C` in the terminal to stop the server.

## Data Storage

On first run, `app.py` automatically creates `transactions.csv` (or the `--csv` path you provide) and companion CSV files alongside it:

- `transactions.csv` — Active income, expense, and cash withdrawal records
- `transactions_deleted.csv` — Soft-deleted entries (auto-purged after 90 days)
- `transactions_assets.csv` — Bank accounts and investments
- `transactions_debts.csv` & `transactions_debt_payments.csv` — Loans and principal payments
- `transactions_fixed.csv` & `transactions_fixed_completions.csv` — Fixed expense templates and monthly completions
- `transactions_wishlist.csv` — Wishlist items

All `*.csv` files are ignored by `.gitignore` so personal financial data is never committed to Git.

## Project Structure

```text
.
├── app.py                  # Python stdlib HTTP server & atomic CSV store
├── .gitignore              # Excludes *.csv, __pycache__/, and OS files
├── LICENSE
├── README.md
└── static/
    ├── common.js           # Shared formatting, escaping, toast, and helper utilities
    ├── styles.css          # Responsive styles across all pages
    ├── index.html / app.js # Transactions page
    ├── assets.html / assets.js
    ├── debt.html / debt.js
    ├── fixed.html / fixed.js
    ├── wishlist.html / wishlist.js
    └── stats.html / stats.js
```
