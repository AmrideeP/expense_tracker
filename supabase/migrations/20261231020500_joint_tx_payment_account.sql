-- Allow choosing a specific personal bank account, the household linked bank account,
-- or Cash ('cash') on every Joint Account income or expense entry.
-- Cash entries stay in the Joint Account ledger without altering any bank balance.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Explicitly skip 'cash' inside private.apply_joint_bank_delta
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
  if v_acct = '' or lower(v_acct) = 'cash' or p_owner_id is null or p_amount is null or p_amount <= 0 then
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

-- 2. BEFORE INSERT trigger: respect explicit 'cash' or RPC-validated account_id;
--    default to household linked account when blank (direct/legacy client inserts).
create or replace function private.snapshot_joint_tx_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household public.households;
  v_acct text := btrim(coalesce(new.account_id, ''));
begin
  if lower(v_acct) = 'cash' then
    new.account_id := 'cash';
    new.account_owner_id := null;
    return new;
  end if;

  if v_acct <> '' and new.account_owner_id is not null then
    new.account_id := v_acct;
    return new;
  end if;

  select * into v_household
  from public.households h
  where h.id = new.household_id;

  if found and btrim(coalesce(v_household.linked_account_id, '')) <> '' then
    new.account_id := btrim(v_household.linked_account_id);
    new.account_owner_id := v_household.linked_account_owner_id;
  else
    new.account_id := '';
    new.account_owner_id := null;
  end if;

  return new;
end;
$$;

revoke all on function private.snapshot_joint_tx_account() from public, anon, authenticated;

-- 3. Replace create_joint_transaction with optional p_account_id
drop function if exists public.create_joint_transaction(uuid, date, text, text, text, numeric, text);
drop function if exists public.create_joint_transaction(uuid, date, text, text, text, numeric, text, text);

create or replace function public.create_joint_transaction(
  p_household_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_added_by_name text default '',
  p_account_id text default ''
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
  v_req text := btrim(coalesce(p_account_id, ''));
  v_acct text := '';
  v_owner uuid := null;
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

  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = p_household_id and hm.user_id = v_uid
  ) then
    raise exception 'Not a member of this household';
  end if;

  select * into v_household
  from public.households h
  where h.id = p_household_id;

  if not found then
    raise exception 'Household not found';
  end if;

  if v_req = '' or v_req = '__household__' then
    if btrim(coalesce(v_household.linked_account_id, '')) <> '' then
      v_acct := btrim(v_household.linked_account_id);
      v_owner := v_household.linked_account_owner_id;
    end if;
  elsif lower(v_req) = 'cash' then
    v_acct := 'cash';
    v_owner := null;
  elsif exists (
    select 1 from public.assets a
    where a.id::text = v_req and a.user_id = v_uid and a.section = 'bank'
  ) then
    v_acct := v_req;
    v_owner := v_uid;
  elsif v_req = btrim(coalesce(v_household.linked_account_id, '')) then
    v_acct := v_req;
    v_owner := v_household.linked_account_owner_id;
  else
    raise exception 'Selected bank account was not found';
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
    v_acct, v_owner
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_joint_transaction(uuid, date, text, text, text, numeric, text, text) from public, anon;
grant execute on function public.create_joint_transaction(uuid, date, text, text, text, numeric, text, text) to authenticated;

-- 4. Replace update_joint_transaction with optional p_account_id
drop function if exists public.update_joint_transaction(uuid, date, text, text, text, numeric);
drop function if exists public.update_joint_transaction(uuid, date, text, text, text, numeric, text);

create or replace function public.update_joint_transaction(
  p_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default null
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
  v_household public.households;
  v_req text;
  v_acct text;
  v_owner uuid;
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

  v_acct := v_old.account_id;
  v_owner := v_old.account_owner_id;

  if p_account_id is not null then
    v_req := btrim(p_account_id);
    if v_req = '__keep__' then
      -- keep existing account_id and account_owner_id
      v_acct := v_old.account_id;
      v_owner := v_old.account_owner_id;
    elsif lower(v_req) = 'cash' then
      v_acct := 'cash';
      v_owner := null;
    elsif v_req = '' then
      v_acct := '';
      v_owner := null;
    else
      select * into v_household
      from public.households h
      where h.id = v_old.household_id;

      if v_req = '__household__' then
        if btrim(coalesce(v_household.linked_account_id, '')) <> '' then
          v_acct := btrim(v_household.linked_account_id);
          v_owner := v_household.linked_account_owner_id;
        else
          v_acct := '';
          v_owner := null;
        end if;
      elsif exists (
        select 1 from public.assets a
        where a.id::text = v_req and a.user_id = v_uid and a.section = 'bank'
      ) then
        v_acct := v_req;
        v_owner := v_uid;
      elsif v_req = btrim(coalesce(v_household.linked_account_id, '')) then
        v_acct := v_req;
        v_owner := v_household.linked_account_owner_id;
      elsif v_req = btrim(coalesce(v_old.account_id, '')) then
        v_acct := v_old.account_id;
        v_owner := v_old.account_owner_id;
      else
        raise exception 'Selected bank account was not found';
      end if;
    end if;
  end if;

  update public.joint_transactions
  set
    date = p_date,
    type = v_type,
    category = v_cat,
    description = v_desc,
    amount = v_amt,
    account_id = v_acct,
    account_owner_id = v_owner
  where id = p_id
  returning * into v_new;

  return v_new;
end;
$$;

revoke all on function public.update_joint_transaction(uuid, date, text, text, text, numeric, text) from public, anon;
grant execute on function public.update_joint_transaction(uuid, date, text, text, text, numeric, text) to authenticated;
