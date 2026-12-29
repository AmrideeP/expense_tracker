# Expense Tracker

A mobile-first personal and household finance tracker deployed on **Vercel** with **Supabase** (Postgres, RLS, Google Sign-In) and Indian Rupee (`₹` / `en-IN`) formatting.

> A legacy zero-dependency local CSV server (`app.py`) is still present in the repo for reference, though active development targets the Supabase + Vercel SPA below.

## Features

- **Personal Space**
  - **Home (`#home`):** Monthly balance hero card, optional monthly spending budget bar, quick actions, spending donut chart, and tappable recent transactions.
  - **Activity (`#activity`):** Search and filter transactions by type (Expense, Income, Cash Withdrawal, Trash), **edit** or soft-delete entries with persistent **Undo**, 90-day Trash auto-purge (via migration RPC), CSV export with formula-injection protection, and protected month deletion.
  - **Stats (`#stats`):** Interactive breakdowns by category/type (by amount or count), smart spending insights, **6-month Income vs. Expense trend** with savings rate, and rolling 7-day bar chart.
  - **Wallet (`#assets`, `#debt`, `#fixed`, `#wishlist`):**
    - **Assets:** Bank accounts (with atomic default-account switching) and investments with live **Net Worth**.
    - **Debt:** Loans with EMI/months-left auto-calculation, monthly interest warning, payment recording (with overpayment protection), **expandable payment history**, and payment reversal.
    - **Fixed Bills:** Recurring monthly bills with ordinal due days, edit support, notes, and month-accurate completion/undo.
    - **Wishlist:** Planned purchases convertible directly into expenses.
- **Shared Joint Account Space (`#joint`, `#joint-stats`)**
  - Single shared household savings ledger with automatic **monthly balance rollover**.
  - Add/edit/soft-delete entries, search, per-member contribution breakdown, display-name editor, shared monthly spending limit, and CSV export.
- **UI & Security**
  - Light/dark theme, bottom-sheet modals (`Escape` to close with focus restoration), Indian comma input formatting, and HTTP security headers in `vercel.json`.

## Project Structure

```text
.
├── static/
│   ├── index.html           # SPA shell
│   ├── styles.css           # Light/dark mobile-first styles
│   ├── common.js            # Shared formatting, math, escaping, UI helpers & AppStore
│   ├── supabase-client.js   # Supabase Auth & API layer (uses atomic RPCs with fallbacks)
│   ├── app.js               # Router, theme, add/edit transaction sheet & profile settings
│   └── views/
│       ├── home.js
│       ├── activity.js
│       ├── stats.js
│       ├── wallet.js
│       └── joint.js
├── supabase/
│   └── migrations/
│       ├── 20261229000000_init_expense_tracker.sql
│       ├── 20261229120000_add_joint_account.sql
│       └── 20261229180000_atomic_rpcs_and_hardening.sql
├── tests/
│   └── helpers.test.js      # Zero-dependency Node unit tests
├── package.json
├── turbo.json
├── vercel.json
└── app.py                   # Legacy local CSV server
```

## Database Setup (Supabase)

Apply the migrations in order via the Supabase CLI or SQL Editor:

1. `supabase/migrations/20261229000000_init_expense_tracker.sql`
2. `supabase/migrations/20261229120000_add_joint_account.sql`
3. `supabase/migrations/20261229180000_atomic_rpcs_and_hardening.sql` (adds atomic RPCs, linked-delete protection, unique default-bank index, CHECK constraints, recursion-free co-member read RLS, and 90-day trash purge)

For the **Joint Account**, create a row in `public.households` and link invited users in `public.household_members`.

## Verification & CI

```bash
npm run check   # JS syntax check + vercel.json validation
npm test        # Static asset check + unit tests (node --test)
```

With Turborepo:

```bash
npx turbo run check test
```
