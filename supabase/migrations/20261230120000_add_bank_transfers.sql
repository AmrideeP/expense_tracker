-- Bank-to-Bank Fund Transfer support (type = 'transfer').
-- Transfers move balances between two bank accounts WITHOUT counting as income or expense.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Columns & constraints
alter table public.transactions
  add column if not exists to_account_id text not null default '';

alter table public.transactions
  drop constraint if exists transactions_type_check;

alter table public.transactions
  add constraint transactions_type_check
  check (type in ('income', 'expense', 'withdrawal', 'transfer'));

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'transactions_transfer_accounts_check'
  ) then
    alter table public.transactions
      add constraint transactions_transfer_accounts_check
      check (
        type <> 'transfer'
        or (
          btrim(account_id) <> ''
          and btrim(to_account_id) <> ''
          and lower(btrim(account_id)) <> 'cash'
          and lower(btrim(to_account_id)) <> 'cash'
          and btrim(account_id) <> btrim(to_account_id)
        )
      );
  end if;
end $$;

-- 2. Unified balance helper covering income, expense, and bank-to-bank transfers
create or replace function public.apply_tx_bank_balance(
  p_tx_type text,
  p_account_id text,
  p_to_account_id text,
  p_amount numeric,
  p_multiplier integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_from text := btrim(coalesce(p_account_id, ''));
  v_to text := btrim(coalesce(p_to_account_id, ''));
  v_amt numeric(14,2) := round(coalesce(p_amount, 0) * p_multiplier, 2);
begin
  if p_tx_type = 'transfer' then
    if v_amt = 0 or v_from = '' or v_to = '' or lower(v_from) = 'cash' or lower(v_to) = 'cash' or v_from = v_to then
      return;
    end if;

    update public.assets
    set amount = round(amount - v_amt, 2)
    where id::text = v_from
      and section = 'bank'
      and user_id = v_uid;

    update public.assets
    set amount = round(amount + v_amt, 2)
    where id::text = v_to
      and section = 'bank'
      and user_id = v_uid;
  else
    perform public.adjust_bank_balance(v_from, p_tx_type, p_amount, p_multiplier);
  end if;
end;
$$;

revoke all on function public.apply_tx_bank_balance(text, text, text, numeric, integer) from public;
grant execute on function public.apply_tx_bank_balance(text, text, text, numeric, integer) to authenticated;

-- 3. Update create_transaction with optional p_to_account_id
drop function if exists public.create_transaction(date, text, text, text, numeric, text, text);
drop function if exists public.create_transaction(date, text, text, text, numeric, text, text, text);

create or replace function public.create_transaction(
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default '',
  p_cycle_month text default null,
  p_to_account_id text default ''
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
  v_to_acct text := '';
  v_desc text := btrim(coalesce(p_description, ''));
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'Other');
  v_cycle text := nullif(btrim(coalesce(p_cycle_month, '')), '');
  v_date_month text := to_char(p_date, 'YYYY-MM');
  v_row public.transactions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense', 'withdrawal', 'transfer') then
    raise exception 'Invalid transaction type: %', p_type;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;

  if v_type = 'transfer' then
    if v_desc = '' then
      v_desc := 'Fund Transfer';
    end if;
    v_cat := 'Transfer';
    v_cycle := null;
    v_acct := btrim(coalesce(p_account_id, ''));
    v_to_acct := btrim(coalesce(p_to_account_id, ''));

    if v_acct = '' or v_to_acct = '' or lower(v_acct) = 'cash' or lower(v_to_acct) = 'cash' then
      raise exception 'Please select both source and destination bank accounts';
    end if;
    if v_acct = v_to_acct then
      raise exception 'Source and destination bank accounts must be different';
    end if;
    if not exists (
      select 1 from public.assets a
      where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
    ) then
      raise exception 'Source bank account was not found';
    end if;
    if not exists (
      select 1 from public.assets a
      where a.id::text = v_to_acct and a.user_id = v_uid and a.section = 'bank'
    ) then
      raise exception 'Destination bank account was not found';
    end if;
  else
    if v_desc = '' then
      raise exception 'Description is required';
    end if;
    if v_cycle is not null and v_cycle !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'Budget cycle month must be in YYYY-MM format';
    end if;
    if v_cycle = v_date_month then
      v_cycle := null;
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
  end if;

  insert into public.transactions (
    user_id, date, type, category, description, amount, account_id, to_account_id, cycle_month
  )
  values (
    v_uid,
    p_date,
    v_type,
    v_cat,
    v_desc,
    round(p_amount, 2),
    v_acct,
    v_to_acct,
    v_cycle
  )
  returning * into v_row;

  perform public.apply_tx_bank_balance(v_type, v_acct, v_to_acct, v_row.amount, 1);
  return v_row;
end;
$$;

revoke all on function public.create_transaction(date, text, text, text, numeric, text, text, text) from public;
grant execute on function public.create_transaction(date, text, text, text, numeric, text, text, text) to authenticated;

-- 4. Update update_transaction with optional p_to_account_id
drop function if exists public.update_transaction(uuid, date, text, text, text, numeric, text, text);
drop function if exists public.update_transaction(uuid, date, text, text, text, numeric, text, text, text);

create or replace function public.update_transaction(
  p_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default '',
  p_cycle_month text default null,
  p_to_account_id text default ''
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
  v_to_acct text := '';
  v_desc text := btrim(coalesce(p_description, ''));
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'Other');
  v_cycle text := nullif(btrim(coalesce(p_cycle_month, '')), '');
  v_date_month text := to_char(p_date, 'YYYY-MM');
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_type not in ('income', 'expense', 'withdrawal', 'transfer') then
    raise exception 'Invalid transaction type: %', p_type;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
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

  if v_type = 'transfer' then
    if v_desc = '' then
      v_desc := 'Fund Transfer';
    end if;
    v_cat := 'Transfer';
    v_cycle := null;
    v_acct := btrim(coalesce(p_account_id, ''));
    v_to_acct := btrim(coalesce(p_to_account_id, ''));

    if v_acct = '' or v_to_acct = '' or lower(v_acct) = 'cash' or lower(v_to_acct) = 'cash' then
      raise exception 'Please select both source and destination bank accounts';
    end if;
    if v_acct = v_to_acct then
      raise exception 'Source and destination bank accounts must be different';
    end if;
    if not exists (
      select 1 from public.assets a
      where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
    ) then
      raise exception 'Source bank account was not found';
    end if;
    if not exists (
      select 1 from public.assets a
      where a.id::text = v_to_acct and a.user_id = v_uid and a.section = 'bank'
    ) then
      raise exception 'Destination bank account was not found';
    end if;
  else
    if v_desc = '' then
      raise exception 'Description is required';
    end if;
    if v_cycle is not null and v_cycle !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'Budget cycle month must be in YYYY-MM format';
    end if;
    if v_cycle = v_date_month then
      v_cycle := null;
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
  end if;

  perform public.apply_tx_bank_balance(v_old.type, v_old.account_id, v_old.to_account_id, v_old.amount, -1);

  update public.transactions
  set
    date = p_date,
    type = v_type,
    category = v_cat,
    description = v_desc,
    amount = round(p_amount, 2),
    account_id = v_acct,
    to_account_id = v_to_acct,
    cycle_month = v_cycle
  where id = p_id and user_id = v_uid
  returning * into v_new;

  perform public.apply_tx_bank_balance(v_new.type, v_new.account_id, v_new.to_account_id, v_new.amount, 1);
  return v_new;
end;
$$;

revoke all on function public.update_transaction(uuid, date, text, text, text, numeric, text, text, text) from public;
grant execute on function public.update_transaction(uuid, date, text, text, text, numeric, text, text, text) to authenticated;

-- 5. Update soft delete, restore, and delete_month_transactions to reverse/apply transfers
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

  perform public.apply_tx_bank_balance(v_row.type, v_row.account_id, v_row.to_account_id, v_row.amount, -1);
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

  perform public.apply_tx_bank_balance(v_row.type, v_row.account_id, v_row.to_account_id, v_row.amount, 1);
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
  v_rec public.transactions;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Month must be in YYYY-MM format';
  end if;

  for v_rec in
    select t.*
    from public.transactions t
    where t.user_id = v_uid
      and t.deleted_at is null
      and coalesce(t.cycle_month, to_char(t.date, 'YYYY-MM')) = p_month
      and not exists (select 1 from public.debt_payments dp where dp.expense_tx_id = t.id)
      and not exists (select 1 from public.fixed_completions fc where fc.expense_tx_id = t.id)
    for update
  loop
    update public.transactions
    set deleted_at = now()
    where id = v_rec.id and user_id = v_uid;

    perform public.apply_tx_bank_balance(v_rec.type, v_rec.account_id, v_rec.to_account_id, v_rec.amount, -1);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.delete_month_transactions(text) from public;
grant execute on function public.delete_month_transactions(text) to authenticated;
