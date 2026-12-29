-- Atomic RPCs, Data-Integrity Constraints, Linked-Delete Protection,
-- Co-Member Household Visibility, and 90-Day Trash Purge.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- ---------------------------------------------------------------------------
-- 1. Schema hardening & constraints
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_monthly_budget_nonneg'
  ) then
    alter table public.profiles
      add constraint profiles_monthly_budget_nonneg check (monthly_budget >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'fixed_completions_month_format'
  ) then
    alter table public.fixed_completions
      add constraint fixed_completions_month_format check (month ~ '^\d{4}-(0[1-9]|1[0-2])$');
  end if;
end $$;

-- Ensure at most one default bank account per user.
-- First normalize any pre-existing duplicates by keeping the most recently created one.
with ranked as (
  select
    id,
    row_number() over (partition by user_id order by created_at desc, id desc) as rn
  from public.assets
  where section = 'bank' and is_default = true
)
update public.assets a
set is_default = false
from ranked r
where a.id = r.id and r.rn > 1;

create unique index if not exists idx_assets_one_default_bank_per_user
  on public.assets (user_id)
  where section = 'bank' and is_default = true;

create index if not exists idx_transactions_user_deleted_at
  on public.transactions (user_id, deleted_at)
  where deleted_at is not null;

create index if not exists idx_joint_tx_household_deleted_at
  on public.joint_transactions (household_id, deleted_at)
  where deleted_at is not null;

-- ---------------------------------------------------------------------------
-- 2. Recursion-free co-member read access for Joint Accounts
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.user_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select hm.household_id
  from public.household_members hm
  where hm.user_id = (select auth.uid());
$$;

revoke all on function private.user_household_ids() from public;
grant execute on function private.user_household_ids() to authenticated;

drop policy if exists "household_members_select_own" on public.household_members;
drop policy if exists "household_members_select_household" on public.household_members;
create policy "household_members_select_household" on public.household_members
  for select to authenticated
  using (household_id in (select private.user_household_ids()));

-- Allow a member to update only their own display_name within their household.
drop policy if exists "household_members_update_own" on public.household_members;
create policy "household_members_update_own" on public.household_members
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke update on public.household_members from authenticated;
grant update (display_name) on public.household_members to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Internal helper (invoker) for atomic bank balance adjustment
-- ---------------------------------------------------------------------------

create or replace function public.adjust_bank_balance(
  p_account_id text,
  p_tx_type text,
  p_amount numeric,
  p_multiplier integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_delta numeric(14,2);
begin
  if p_account_id is null or btrim(p_account_id) = '' or lower(btrim(p_account_id)) = 'cash' then
    return;
  end if;

  if p_tx_type = 'income' then
    v_delta := round(p_amount * p_multiplier, 2);
  elsif p_tx_type = 'expense' then
    v_delta := round(-p_amount * p_multiplier, 2);
  else
    return;
  end if;

  update public.assets
  set amount = round(amount + v_delta, 2)
  where id::text = btrim(p_account_id)
    and section = 'bank'
    and user_id = (select auth.uid());
end;
$$;

revoke all on function public.adjust_bank_balance(text, text, numeric, integer) from public;
grant execute on function public.adjust_bank_balance(text, text, numeric, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Atomic Transaction RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_transaction(
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default ''
)
returns public.transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_acct text := '';
  v_row public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense', 'withdrawal') then
    raise exception 'Invalid transaction type: %', p_type;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if btrim(coalesce(p_description, '')) = '' then
    raise exception 'Description is required';
  end if;

  if v_type <> 'withdrawal' then
    v_acct := btrim(coalesce(p_account_id, ''));
    if v_acct = '' then
      select a.id::text into v_acct
      from public.assets a
      where a.user_id = v_uid and a.section = 'bank' and a.is_default = true
      limit 1;
      v_acct := coalesce(v_acct, 'cash');
    elsif lower(v_acct) <> 'cash' then
      if not exists (
        select 1 from public.assets a
        where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
      ) then
        raise exception 'Selected bank account was not found';
      end if;
    end if;
  end if;

  insert into public.transactions (user_id, date, type, category, description, amount, account_id)
  values (
    v_uid,
    p_date,
    v_type,
    coalesce(nullif(btrim(p_category), ''), 'Other'),
    btrim(p_description),
    round(p_amount, 2),
    v_acct
  )
  returning * into v_row;

  perform public.adjust_bank_balance(v_acct, v_type, v_row.amount, 1);
  return v_row;
end;
$$;

revoke all on function public.create_transaction(date, text, text, text, numeric, text) from public;
grant execute on function public.create_transaction(date, text, text, text, numeric, text) to authenticated;

create or replace function public.update_transaction(
  p_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default ''
)
returns public.transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_old public.transactions;
  v_new public.transactions;
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_acct text := '';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense', 'withdrawal') then
    raise exception 'Invalid transaction type: %', p_type;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if btrim(coalesce(p_description, '')) = '' then
    raise exception 'Description is required';
  end if;

  select * into v_old
  from public.transactions
  where id = p_id and user_id = v_uid and deleted_at is null
  for update;

  if not found then
    raise exception 'Transaction not found';
  end if;

  if exists (select 1 from public.debt_payments where expense_tx_id = p_id) then
    raise exception 'Linked loan payment transactions must be managed from Wallet → Debt';
  end if;
  if exists (select 1 from public.fixed_completions where expense_tx_id = p_id) then
    raise exception 'Linked fixed bill transactions must be managed from Wallet → Fixed';
  end if;

  if v_type <> 'withdrawal' then
    v_acct := btrim(coalesce(p_account_id, ''));
    if v_acct = '' then
      select a.id::text into v_acct
      from public.assets a
      where a.user_id = v_uid and a.section = 'bank' and a.is_default = true
      limit 1;
      v_acct := coalesce(v_acct, 'cash');
    elsif lower(v_acct) <> 'cash' then
      if not exists (
        select 1 from public.assets a
        where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
      ) then
        raise exception 'Selected bank account was not found';
      end if;
    end if;
  end if;

  -- Reverse old balance effect, then apply new balance effect
  perform public.adjust_bank_balance(v_old.account_id, v_old.type, v_old.amount, -1);

  update public.transactions
  set
    date = p_date,
    type = v_type,
    category = coalesce(nullif(btrim(p_category), ''), 'Other'),
    description = btrim(p_description),
    amount = round(p_amount, 2),
    account_id = v_acct
  where id = p_id and user_id = v_uid
  returning * into v_new;

  perform public.adjust_bank_balance(v_new.account_id, v_new.type, v_new.amount, 1);
  return v_new;
end;
$$;

revoke all on function public.update_transaction(uuid, date, text, text, text, numeric, text) from public;
grant execute on function public.update_transaction(uuid, date, text, text, text, numeric, text) to authenticated;

create or replace function public.soft_delete_transaction(p_id uuid)
returns public.transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_row
  from public.transactions
  where id = p_id and user_id = v_uid and deleted_at is null
  for update;

  if not found then
    raise exception 'Transaction not found';
  end if;

  if exists (select 1 from public.debt_payments where expense_tx_id = p_id) then
    raise exception 'This expense is linked to a loan payment. Delete it in Wallet → Debt so loan principal stays in sync.';
  end if;
  if exists (select 1 from public.fixed_completions where expense_tx_id = p_id) then
    raise exception 'This expense is linked to a fixed bill. Unmark it in Wallet → Fixed so records stay in sync.';
  end if;

  update public.transactions
  set deleted_at = now()
  where id = p_id and user_id = v_uid
  returning * into v_row;

  perform public.adjust_bank_balance(v_row.account_id, v_row.type, v_row.amount, -1);
  return v_row;
end;
$$;

revoke all on function public.soft_delete_transaction(uuid) from public;
grant execute on function public.soft_delete_transaction(uuid) to authenticated;

create or replace function public.restore_transaction(p_id uuid)
returns public.transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.transactions
  set deleted_at = null
  where id = p_id and user_id = v_uid and deleted_at is not null
  returning * into v_row;

  if not found then
    raise exception 'Deleted transaction not found';
  end if;

  perform public.adjust_bank_balance(v_row.account_id, v_row.type, v_row.amount, 1);
  return v_row;
end;
$$;

revoke all on function public.restore_transaction(uuid) from public;
grant execute on function public.restore_transaction(uuid) to authenticated;

create or replace function public.delete_month_transactions(p_month text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_start date;
  v_end date;
  v_rec public.transactions;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Month must be in YYYY-MM format';
  end if;

  v_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month')::date;

  for v_rec in
    select t.*
    from public.transactions t
    where t.user_id = v_uid
      and t.deleted_at is null
      and t.date >= v_start
      and t.date < v_end
      and not exists (select 1 from public.debt_payments dp where dp.expense_tx_id = t.id)
      and not exists (select 1 from public.fixed_completions fc where fc.expense_tx_id = t.id)
    for update
  loop
    update public.transactions
    set deleted_at = now()
    where id = v_rec.id and user_id = v_uid;

    perform public.adjust_bank_balance(v_rec.account_id, v_rec.type, v_rec.amount, -1);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.delete_month_transactions(text) from public;
grant execute on function public.delete_month_transactions(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Debt Payment, Fixed Bill, and Wishlist Atomic RPCs
-- ---------------------------------------------------------------------------

create or replace function public.record_debt_payment(
  p_debt_id uuid,
  p_amount numeric,
  p_date date
)
returns public.debt_payments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_debt public.debts;
  v_tx public.transactions;
  v_payment public.debt_payments;
  v_next_due numeric(14,2);
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero';
  end if;

  select * into v_debt
  from public.debts
  where id = p_debt_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Loan not found';
  end if;
  if v_debt.total_due <= 0 then
    raise exception 'This loan is already paid off';
  end if;
  if p_amount > v_debt.total_due then
    raise exception 'Payment cannot exceed remaining principal due (%)', v_debt.total_due;
  end if;

  v_tx := public.create_transaction(
    p_date,
    'expense',
    'Loan Payment',
    v_debt.name || ' Payment',
    round(p_amount, 2),
    ''
  );

  insert into public.debt_payments (user_id, debt_id, amount, date, expense_tx_id)
  values (v_uid, p_debt_id, round(p_amount, 2), p_date, v_tx.id)
  returning * into v_payment;

  v_next_due := round(greatest(0, v_debt.total_due - round(p_amount, 2)), 2);

  update public.debts
  set
    total_due = v_next_due,
    emi_amount = case when v_next_due = 0 then 0 else emi_amount end,
    remaining_months = case when v_next_due = 0 then 0 else remaining_months end
  where id = p_debt_id and user_id = v_uid;

  return v_payment;
end;
$$;

revoke all on function public.record_debt_payment(uuid, numeric, date) from public;
grant execute on function public.record_debt_payment(uuid, numeric, date) to authenticated;

create or replace function public.delete_debt_payment(p_payment_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pay public.debt_payments;
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_pay
  from public.debt_payments
  where id = p_payment_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Payment not found';
  end if;

  update public.debts
  set
    total_due = round(total_due + v_pay.amount, 2),
    remaining_months = case when remaining_months = 0 then 60 else remaining_months end
  where id = v_pay.debt_id and user_id = v_uid;

  delete from public.debt_payments
  where id = p_payment_id and user_id = v_uid;

  if v_pay.expense_tx_id is not null then
    select * into v_tx
    from public.transactions
    where id = v_pay.expense_tx_id and user_id = v_uid
    for update;

    if found then
      if v_tx.deleted_at is null then
        perform public.adjust_bank_balance(v_tx.account_id, v_tx.type, v_tx.amount, -1);
      end if;
      delete from public.transactions where id = v_tx.id and user_id = v_uid;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.delete_debt_payment(uuid) from public;
grant execute on function public.delete_debt_payment(uuid) to authenticated;

create or replace function public.complete_fixed_expense(
  p_fixed_id uuid,
  p_month text,
  p_date date
)
returns public.fixed_completions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_item public.fixed_expenses;
  v_comp public.fixed_completions;
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Month must be in YYYY-MM format';
  end if;

  select * into v_item
  from public.fixed_expenses
  where id = p_fixed_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Fixed bill not found';
  end if;

  -- Insert completion first to fail fast on unique (user_id, fixed_id, month)
  insert into public.fixed_completions (user_id, fixed_id, month)
  values (v_uid, p_fixed_id, p_month)
  returning * into v_comp;

  v_tx := public.create_transaction(
    p_date,
    'expense',
    coalesce(nullif(btrim(v_item.category), ''), 'Bills'),
    v_item.name,
    v_item.amount,
    v_item.account_id
  );

  update public.fixed_completions
  set expense_tx_id = v_tx.id
  where id = v_comp.id and user_id = v_uid
  returning * into v_comp;

  return v_comp;
end;
$$;

revoke all on function public.complete_fixed_expense(uuid, text, date) from public;
grant execute on function public.complete_fixed_expense(uuid, text, date) to authenticated;

create or replace function public.uncomplete_fixed_expense(
  p_fixed_id uuid,
  p_month text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_comp public.fixed_completions;
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_comp
  from public.fixed_completions
  where fixed_id = p_fixed_id and month = p_month and user_id = v_uid
  for update;

  if not found then
    return false;
  end if;

  delete from public.fixed_completions
  where id = v_comp.id and user_id = v_uid;

  if v_comp.expense_tx_id is not null then
    select * into v_tx
    from public.transactions
    where id = v_comp.expense_tx_id and user_id = v_uid
    for update;

    if found then
      if v_tx.deleted_at is null then
        perform public.adjust_bank_balance(v_tx.account_id, v_tx.type, v_tx.amount, -1);
      end if;
      delete from public.transactions where id = v_tx.id and user_id = v_uid;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.uncomplete_fixed_expense(uuid, text) from public;
grant execute on function public.uncomplete_fixed_expense(uuid, text) to authenticated;

create or replace function public.purchase_wishlist_item(
  p_item_id uuid,
  p_date date
)
returns public.wishlist_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_item public.wishlist_items;
  v_tx public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_item
  from public.wishlist_items
  where id = p_item_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Wishlist item not found';
  end if;
  if v_item.purchased then
    raise exception 'This item is already marked as purchased';
  end if;

  v_tx := public.create_transaction(
    p_date,
    'expense',
    coalesce(nullif(btrim(v_item.category), ''), 'Shopping'),
    v_item.name,
    v_item.estimated_amount,
    ''
  );

  update public.wishlist_items
  set
    purchased = true,
    purchased_at = p_date,
    expense_tx_id = v_tx.id
  where id = p_item_id and user_id = v_uid
  returning * into v_item;

  return v_item;
end;
$$;

revoke all on function public.purchase_wishlist_item(uuid, date) from public;
grant execute on function public.purchase_wishlist_item(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. 90-Day Trash Purge Helper (caller-scoped, safe to call on load)
-- ---------------------------------------------------------------------------

create or replace function public.purge_expired_trash(p_days integer default 90)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cutoff timestamptz := now() - make_interval(days => greatest(1, p_days));
  v_tx_deleted integer := 0;
  v_joint_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  delete from public.transactions
  where user_id = v_uid and deleted_at is not null and deleted_at < v_cutoff;
  get diagnostics v_tx_deleted = row_count;

  delete from public.joint_transactions
  where household_id in (select private.user_household_ids())
    and deleted_at is not null
    and deleted_at < v_cutoff;
  get diagnostics v_joint_deleted = row_count;

  return v_tx_deleted + v_joint_deleted;
end;
$$;

revoke all on function public.purge_expired_trash(integer) from public;
grant execute on function public.purge_expired_trash(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Atomic Default Bank Switcher
-- ---------------------------------------------------------------------------

create or replace function public.set_default_bank(p_asset_id uuid)
returns public.assets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.assets;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from public.assets
    where id = p_asset_id and user_id = v_uid and section = 'bank'
  ) then
    raise exception 'Bank account not found';
  end if;

  update public.assets
  set is_default = false
  where user_id = v_uid and section = 'bank' and is_default = true and id <> p_asset_id;

  update public.assets
  set is_default = true
  where id = p_asset_id and user_id = v_uid and section = 'bank'
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.set_default_bank(uuid) from public;
grant execute on function public.set_default_bank(uuid) to authenticated;
