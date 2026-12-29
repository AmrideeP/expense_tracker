-- Joint Account (Single Shared Savings Account with Monthly Rollover)
-- Idempotent migration: safe to run whether applied via GitHub integration or SQL editor.

-- 1. Households
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Joint Account',
  monthly_budget numeric(14,2) not null default 0 check (monthly_budget >= 0),
  created_at timestamptz not null default now()
);

alter table public.households enable row level security;

-- 2. Household Members
create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index if not exists idx_household_members_user_id on public.household_members(user_id);
alter table public.household_members enable row level security;

-- 3. Joint Transactions (Income & Expense only, soft delete via deleted_at)
create table if not exists public.joint_transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  added_by_name text not null default '',
  date date not null,
  type text not null check (type in ('income', 'expense')),
  category text not null default 'Other',
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_joint_tx_household_date on public.joint_transactions(household_id, date desc);
create index if not exists idx_joint_tx_user_id on public.joint_transactions(user_id);
alter table public.joint_transactions enable row level security;

-- 4. RLS Policies (recursion-free, strictly scoped to household members)

-- household_members: each user can only view their own membership row(s)
drop policy if exists "household_members_select_own" on public.household_members;
create policy "household_members_select_own" on public.household_members
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- households: members can read and update their household (name / monthly_budget)
drop policy if exists "households_select_member" on public.households;
create policy "households_select_member" on public.households
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = households.id
        and hm.user_id = (select auth.uid())
    )
  );

drop policy if exists "households_update_member" on public.households;
create policy "households_update_member" on public.households
  for update to authenticated
  using (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = households.id
        and hm.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = households.id
        and hm.user_id = (select auth.uid())
    )
  );

-- joint_transactions: members can read, insert, update, delete rows in their household
drop policy if exists "joint_tx_select_member" on public.joint_transactions;
create policy "joint_tx_select_member" on public.joint_transactions
  for select to authenticated
  using (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = joint_transactions.household_id
        and hm.user_id = (select auth.uid())
    )
  );

drop policy if exists "joint_tx_insert_member" on public.joint_transactions;
create policy "joint_tx_insert_member" on public.joint_transactions
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.household_members hm
      where hm.household_id = joint_transactions.household_id
        and hm.user_id = (select auth.uid())
    )
  );

drop policy if exists "joint_tx_update_member" on public.joint_transactions;
create policy "joint_tx_update_member" on public.joint_transactions
  for update to authenticated
  using (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = joint_transactions.household_id
        and hm.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = joint_transactions.household_id
        and hm.user_id = (select auth.uid())
    )
  );

drop policy if exists "joint_tx_delete_member" on public.joint_transactions;
create policy "joint_tx_delete_member" on public.joint_transactions
  for delete to authenticated
  using (
    exists (
      select 1 from public.household_members hm
      where hm.household_id = joint_transactions.household_id
        and hm.user_id = (select auth.uid())
    )
  );
