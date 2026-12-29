-- Expense Tracker Supabase Schema & RLS Policies

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  monthly_budget numeric(14,2) not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- 2. Assets (Bank Accounts & Investments)
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  section text not null check (section in ('bank', 'asset')),
  category text not null default 'Savings',
  name text not null,
  institution text not null default '',
  amount numeric(14,2) not null default 0,
  notes text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_assets_user on public.assets(user_id);
alter table public.assets enable row level security;

create policy "assets_select_own" on public.assets for select to authenticated using ((select auth.uid()) = user_id);
create policy "assets_insert_own" on public.assets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "assets_update_own" on public.assets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "assets_delete_own" on public.assets for delete to authenticated using ((select auth.uid()) = user_id);

-- 3. Transactions (with soft delete via deleted_at)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  type text not null check (type in ('income', 'expense', 'withdrawal')),
  category text not null default 'Other',
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  account_id text not null default '',
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date on public.transactions(user_id, date desc);
alter table public.transactions enable row level security;

create policy "transactions_select_own" on public.transactions for select to authenticated using ((select auth.uid()) = user_id);
create policy "transactions_insert_own" on public.transactions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "transactions_update_own" on public.transactions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "transactions_delete_own" on public.transactions for delete to authenticated using ((select auth.uid()) = user_id);

-- 4. Debts
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  lender text not null default '',
  total_due numeric(14,2) not null check (total_due >= 0),
  roi numeric(5,2) not null check (roi >= 0 and roi <= 100),
  remaining_months integer not null default 60 check (remaining_months >= 0),
  emi_amount numeric(14,2) not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_debts_user on public.debts(user_id);
alter table public.debts enable row level security;

create policy "debts_select_own" on public.debts for select to authenticated using ((select auth.uid()) = user_id);
create policy "debts_insert_own" on public.debts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "debts_update_own" on public.debts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "debts_delete_own" on public.debts for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Debt Payments
create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  date date not null,
  expense_tx_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_debt_payments_user on public.debt_payments(user_id, debt_id);
create index if not exists idx_debt_payments_debt_id on public.debt_payments(debt_id);
create index if not exists idx_debt_payments_expense_tx_id on public.debt_payments(expense_tx_id);
alter table public.debt_payments enable row level security;

create policy "debt_payments_select_own" on public.debt_payments for select to authenticated using ((select auth.uid()) = user_id);
create policy "debt_payments_insert_own" on public.debt_payments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "debt_payments_update_own" on public.debt_payments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "debt_payments_delete_own" on public.debt_payments for delete to authenticated using ((select auth.uid()) = user_id);

-- 6. Fixed Expenses
create table if not exists public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'Bills',
  amount numeric(14,2) not null check (amount > 0),
  due_day integer not null default 1 check (due_day between 1 and 31),
  account_id text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_fixed_expenses_user on public.fixed_expenses(user_id);
alter table public.fixed_expenses enable row level security;

create policy "fixed_expenses_select_own" on public.fixed_expenses for select to authenticated using ((select auth.uid()) = user_id);
create policy "fixed_expenses_insert_own" on public.fixed_expenses for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "fixed_expenses_update_own" on public.fixed_expenses for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "fixed_expenses_delete_own" on public.fixed_expenses for delete to authenticated using ((select auth.uid()) = user_id);

-- 7. Fixed Completions
create table if not exists public.fixed_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fixed_id uuid not null references public.fixed_expenses(id) on delete cascade,
  month text not null,
  expense_tx_id uuid references public.transactions(id) on delete set null,
  completed_at timestamptz not null default now(),
  unique (user_id, fixed_id, month)
);

create index if not exists idx_fixed_completions_user on public.fixed_completions(user_id, month);
create index if not exists idx_fixed_completions_fixed_id on public.fixed_completions(fixed_id);
create index if not exists idx_fixed_completions_expense_tx_id on public.fixed_completions(expense_tx_id);
alter table public.fixed_completions enable row level security;

create policy "fixed_completions_select_own" on public.fixed_completions for select to authenticated using ((select auth.uid()) = user_id);
create policy "fixed_completions_insert_own" on public.fixed_completions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "fixed_completions_update_own" on public.fixed_completions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "fixed_completions_delete_own" on public.fixed_completions for delete to authenticated using ((select auth.uid()) = user_id);

-- 8. Wishlist Items
create table if not exists public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'Shopping',
  estimated_amount numeric(14,2) not null check (estimated_amount > 0),
  notes text not null default '',
  purchased boolean not null default false,
  purchased_at date,
  expense_tx_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_wishlist_user on public.wishlist_items(user_id);
create index if not exists idx_wishlist_expense_tx_id on public.wishlist_items(expense_tx_id);
alter table public.wishlist_items enable row level security;

create policy "wishlist_select_own" on public.wishlist_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "wishlist_insert_own" on public.wishlist_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "wishlist_update_own" on public.wishlist_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "wishlist_delete_own" on public.wishlist_items for delete to authenticated using ((select auth.uid()) = user_id);
