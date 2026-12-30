-- Link a personal bank account to a Joint Account (household-level).
-- Any member's new/edited/deleted/restored joint entries adjust the linked bank balance
-- WITHOUT creating entries in public.transactions (Personal Activity/Home/Stats stay separate).
-- Existing historical joint_transactions keep account_id = '' so their balances are untouched.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Columns
alter table public.households
  add column if not exists linked_account_id text not null default '',
  add column if not exists linked_account_owner_id uuid references auth.users(id) on delete set null,
  add column if not exists linked_account_name text not null default '';

alter table public.joint_transactions
  add column if not exists account_id text not null default '',
  add column if not exists account_owner_id uuid references auth.users(id) on delete set null;

-- Prevent clients from spoofing linked_account_* or joint_transactions.account_* directly
revoke update on public.households from authenticated;
grant update (name, monthly_budget) on public.households to authenticated;

revoke insert on public.joint_transactions from authenticated;
grant insert (household_id, user_id, added_by_name, date, type, category, description, amount)
  on public.joint_transactions to authenticated;

revoke update on public.joint_transactions from authenticated;
grant update (date, type, category, description, amount, deleted_at)
  on public.joint_transactions to authenticated;

-- 2. RPC: Link or unlink a caller-owned personal bank account on their household
drop function if exists public.set_joint_linked_account(uuid, text);

create or replace function public.set_joint_linked_account(
  p_household_id uuid,
  p_account_id text default ''
)
returns public.households
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acct text := btrim(coalesce(p_account_id, ''));
  v_asset public.assets;
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = p_household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  if v_acct = '' or lower(v_acct) = 'none' then
    update public.households
    set
      linked_account_id = '',
      linked_account_owner_id = null,
      linked_account_name = ''
    where id = p_household_id
    returning * into v_household;
    return v_household;
  end if;

  select * into v_asset
  from public.assets a
  where a.id::text = v_acct
    and a.user_id = v_uid
    and a.section = 'bank'
  limit 1;

  if not found then
    raise exception 'Selected personal bank account was not found';
  end if;

  update public.households
  set
    linked_account_id = v_asset.id::text,
    linked_account_owner_id = v_uid,
    linked_account_name = v_asset.name
  where id = p_household_id
  returning * into v_household;

  return v_household;
end;
$$;

revoke all on function public.set_joint_linked_account(uuid, text) from public, anon;
grant execute on function public.set_joint_linked_account(uuid, text) to authenticated;

-- 3. Private internal balance helper (not exposed via Data API, not callable by clients)
create or replace function private.apply_joint_bank_delta(
  p_account_id text,
  p_owner_id uuid,
  p_tx_type text,
  p_amount numeric,
  p_multiplier integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acct text := btrim(coalesce(p_account_id, ''));
  v_delta numeric(14,2);
begin
  if v_acct = '' or p_owner_id is null or p_amount is null or p_amount <= 0 then
    return;
  end if;

  v_delta := case
    when p_tx_type = 'income' then round(p_amount, 2) * p_multiplier
    when p_tx_type = 'expense' then -round(p_amount, 2) * p_multiplier
    else 0
  end;

  if v_delta = 0 then
    return;
  end if;

  update public.assets
  set amount = round(amount + v_delta, 2)
  where id::text = v_acct
    and user_id = p_owner_id
    and section = 'bank';
end;
$$;

revoke all on function private.apply_joint_bank_delta(text, uuid, text, numeric, integer) from public, anon, authenticated;

-- 4. RPC: Create joint transaction & adjust linked bank balance
drop function if exists public.create_joint_transaction(uuid, date, text, text, text, numeric, text);

create or replace function public.create_joint_transaction(
  p_household_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_added_by_name text default ''
)
returns public.joint_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_desc text := btrim(coalesce(p_description, ''));
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'Other');
  v_added text := btrim(coalesce(p_added_by_name, ''));
  v_amt numeric(14,2) := round(p_amount, 2);
  v_household public.households;
  v_row public.joint_transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense') then
    raise exception 'Joint account entries must be ''income'' or ''expense''';
  end if;
  if p_amount is null or v_amt <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if v_desc = '' then
    raise exception 'Description is required';
  end if;

  select * into v_household
  from public.households h
  where h.id = p_household_id
  for share;

  if not found then
    raise exception 'Household not found';
  end if;

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = p_household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  if v_added = '' then
    select coalesce(hm.display_name, '') into v_added
    from public.household_members hm
    where hm.household_id = p_household_id and hm.user_id = v_uid;
  end if;

  insert into public.joint_transactions (
    household_id, user_id, added_by_name, date, type, category, description, amount,
    account_id, account_owner_id
  )
  values (
    p_household_id, v_uid, v_added, p_date, v_type, v_cat, v_desc, v_amt,
    coalesce(v_household.linked_account_id, ''),
    v_household.linked_account_owner_id
  )
  returning * into v_row;

  perform private.apply_joint_bank_delta(
    v_row.account_id, v_row.account_owner_id, v_row.type, v_row.amount, 1
  );

  return v_row;
end;
$$;

revoke all on function public.create_joint_transaction(uuid, date, text, text, text, numeric, text) from public, anon;
grant execute on function public.create_joint_transaction(uuid, date, text, text, text, numeric, text) to authenticated;

-- 5. RPC: Update joint transaction & reconcile linked bank balance delta
drop function if exists public.update_joint_transaction(uuid, date, text, text, text, numeric);

create or replace function public.update_joint_transaction(
  p_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric
)
returns public.joint_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_desc text := btrim(coalesce(p_description, ''));
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'Other');
  v_amt numeric(14,2) := round(p_amount, 2);
  v_old public.joint_transactions;
  v_new public.joint_transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense') then
    raise exception 'Joint account entries must be ''income'' or ''expense''';
  end if;
  if p_amount is null or v_amt <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  if v_desc = '' then
    raise exception 'Description is required';
  end if;

  select * into v_old
  from public.joint_transactions jt
  where jt.id = p_id and jt.deleted_at is null
  for update;

  if not found then
    raise exception 'Joint transaction not found';
  end if;

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = v_old.household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  perform private.apply_joint_bank_delta(
    v_old.account_id, v_old.account_owner_id, v_old.type, v_old.amount, -1
  );

  update public.joint_transactions
  set
    date = p_date,
    type = v_type,
    category = v_cat,
    description = v_desc,
    amount = v_amt
  where id = p_id
  returning * into v_new;

  perform private.apply_joint_bank_delta(
    v_new.account_id, v_new.account_owner_id, v_new.type, v_new.amount, 1
  );

  return v_new;
end;
$$;

revoke all on function public.update_joint_transaction(uuid, date, text, text, text, numeric) from public, anon;
grant execute on function public.update_joint_transaction(uuid, date, text, text, text, numeric) to authenticated;

-- 6. RPC: Soft-delete joint transaction & reverse linked bank balance (idempotent)
drop function if exists public.soft_delete_joint_transaction(uuid);

create or replace function public.soft_delete_joint_transaction(p_id uuid)
returns public.joint_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.joint_transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_row
  from public.joint_transactions jt
  where jt.id = p_id
  for update;

  if not found then
    raise exception 'Joint transaction not found';
  end if;

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = v_row.household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  if v_row.deleted_at is null then
    perform private.apply_joint_bank_delta(
      v_row.account_id, v_row.account_owner_id, v_row.type, v_row.amount, -1
    );
    update public.joint_transactions
    set deleted_at = now()
    where id = p_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.soft_delete_joint_transaction(uuid) from public, anon;
grant execute on function public.soft_delete_joint_transaction(uuid) to authenticated;

-- 7. RPC: Restore joint transaction & re-apply linked bank balance (idempotent)
drop function if exists public.restore_joint_transaction(uuid);

create or replace function public.restore_joint_transaction(p_id uuid)
returns public.joint_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.joint_transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_row
  from public.joint_transactions jt
  where jt.id = p_id
  for update;

  if not found then
    raise exception 'Joint transaction not found';
  end if;

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = v_row.household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  if v_row.deleted_at is not null then
    update public.joint_transactions
    set deleted_at = null
    where id = p_id
    returning * into v_row;

    perform private.apply_joint_bank_delta(
      v_row.account_id, v_row.account_owner_id, v_row.type, v_row.amount, 1
    );
  end if;

  return v_row;
end;
$$;

revoke all on function public.restore_joint_transaction(uuid) from public, anon;
grant execute on function public.restore_joint_transaction(uuid) to authenticated;
