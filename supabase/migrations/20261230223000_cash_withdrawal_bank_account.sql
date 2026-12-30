-- Associate Cash Withdrawals (type = 'withdrawal') with a bank account and deduct
-- the withdrawn amount from that bank account balance.
-- Withdrawals remain excluded from income/expense monthly totals and rollover.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Deduct withdrawals just like expenses in adjust_bank_balance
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
  elsif p_tx_type in ('expense', 'withdrawal') then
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

-- 2. Resolve and validate account_id for withdrawals in create_transaction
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

    v_acct := btrim(coalesce(p_account_id, ''));
    if v_acct = '' then
      select a.id::text into v_acct
      from public.assets a
      where a.user_id = v_uid and a.section = 'bank' and a.is_default = true
      limit 1;
      v_acct := coalesce(v_acct, case when v_type = 'withdrawal' then '' else 'cash' end);
    elsif lower(v_acct) <> 'cash' then
      if not exists (
        select 1 from public.assets a
        where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
      ) then
        raise exception 'Selected bank account was not found';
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

-- 3. Resolve and validate account_id for withdrawals in update_transaction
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

    v_acct := btrim(coalesce(p_account_id, ''));
    if v_acct = '' then
      select a.id::text into v_acct
      from public.assets a
      where a.user_id = v_uid and a.section = 'bank' and a.is_default = true
      limit 1;
      v_acct := coalesce(v_acct, case when v_type = 'withdrawal' then '' else 'cash' end);
    elsif lower(v_acct) <> 'cash' then
      if not exists (
        select 1 from public.assets a
        where a.id::text = v_acct and a.user_id = v_uid and a.section = 'bank'
      ) then
        raise exception 'Selected bank account was not found';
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
