-- Paycheck-anchored Budget Cycle (cycle_month) support for personal transactions.
-- Keeps true bank `date` intact while allowing any transaction to count toward a
-- specific YYYY-MM budget month (e.g. Dec 30 salary -> '2027-01').
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Columns & constraints
alter table public.profiles
  add column if not exists active_cycle_month text;

alter table public.transactions
  add column if not exists cycle_month text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_cycle_month_format'
  ) then
    alter table public.profiles
      add constraint profiles_active_cycle_month_format
      check (active_cycle_month is null or active_cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$');
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'transactions_cycle_month_format'
  ) then
    alter table public.transactions
      add constraint transactions_cycle_month_format
      check (cycle_month is null or cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$');
  end if;
end $$;

create index if not exists idx_transactions_user_cycle_month
  on public.transactions (user_id, cycle_month)
  where deleted_at is null and cycle_month is not null;

-- 2. Update atomic transaction RPCs with optional p_cycle_month (defaults to NULL)
drop function if exists public.create_transaction(date, text, text, text, numeric, text);
drop function if exists public.create_transaction(date, text, text, text, numeric, text, text);

create or replace function public.create_transaction(
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default '',
  p_cycle_month text default null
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
  v_cycle text := nullif(btrim(coalesce(p_cycle_month, '')), '');
  v_date_month text := to_char(p_date, 'YYYY-MM');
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

  insert into public.transactions (user_id, date, type, category, description, amount, account_id, cycle_month)
  values (
    v_uid,
    p_date,
    v_type,
    coalesce(nullif(btrim(p_category), ''), 'Other'),
    btrim(p_description),
    round(p_amount, 2),
    v_acct,
    v_cycle
  )
  returning * into v_row;

  perform public.adjust_bank_balance(v_acct, v_type, v_row.amount, 1);
  return v_row;
end;
$$;

revoke all on function public.create_transaction(date, text, text, text, numeric, text, text) from public;
grant execute on function public.create_transaction(date, text, text, text, numeric, text, text) to authenticated;

drop function if exists public.update_transaction(uuid, date, text, text, text, numeric, text);
drop function if exists public.update_transaction(uuid, date, text, text, text, numeric, text, text);

create or replace function public.update_transaction(
  p_id uuid,
  p_date date,
  p_type text,
  p_category text,
  p_description text,
  p_amount numeric,
  p_account_id text default '',
  p_cycle_month text default null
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
  v_cycle text := nullif(btrim(coalesce(p_cycle_month, '')), '');
  v_date_month text := to_char(p_date, 'YYYY-MM');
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
  if v_cycle is not null and v_cycle !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Budget cycle month must be in YYYY-MM format';
  end if;
  if v_cycle = v_date_month then
    v_cycle := null;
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

  perform public.adjust_bank_balance(v_old.account_id, v_old.type, v_old.amount, -1);

  update public.transactions
  set
    date = p_date,
    type = v_type,
    category = coalesce(nullif(btrim(p_category), ''), 'Other'),
    description = btrim(p_description),
    amount = round(p_amount, 2),
    account_id = v_acct,
    cycle_month = v_cycle
  where id = p_id and user_id = v_uid
  returning * into v_new;

  perform public.adjust_bank_balance(v_new.account_id, v_new.type, v_new.amount, 1);
  return v_new;
end;
$$;

revoke all on function public.update_transaction(uuid, date, text, text, text, numeric, text, text) from public;
grant execute on function public.update_transaction(uuid, date, text, text, text, numeric, text, text) to authenticated;

-- 3. Update delete_month_transactions to match effective budget cycle month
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

    perform public.adjust_bank_balance(v_rec.account_id, v_rec.type, v_rec.amount, -1);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.delete_month_transactions(text) from public;
grant execute on function public.delete_month_transactions(text) to authenticated;
