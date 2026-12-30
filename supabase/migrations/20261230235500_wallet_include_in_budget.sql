-- Propagate include_in_budget checkbox to Wallet flows: Debt payments,
-- Fixed Bills, and Wishlist purchases.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

-- 1. Columns on fixed_expenses and wishlist_items (default true)
alter table public.fixed_expenses
  add column if not exists include_in_budget boolean not null default true;

alter table public.wishlist_items
  add column if not exists include_in_budget boolean not null default true;

-- 2. Replace record_debt_payment with optional p_include_in_budget (default true)
drop function if exists public.record_debt_payment(uuid, numeric, date, text);
drop function if exists public.record_debt_payment(uuid, numeric, date, text, boolean);

create or replace function public.record_debt_payment(
  p_debt_id uuid,
  p_amount numeric,
  p_date date,
  p_account_id text default '',
  p_include_in_budget boolean default true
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
  v_acct text := btrim(coalesce(p_account_id, ''));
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
    v_acct,
    null,
    '',
    coalesce(p_include_in_budget, true)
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

revoke all on function public.record_debt_payment(uuid, numeric, date, text, boolean) from public;
grant execute on function public.record_debt_payment(uuid, numeric, date, text, boolean) to authenticated;

-- 3. Forward fixed_expenses.include_in_budget when completing a fixed bill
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

  insert into public.fixed_completions (user_id, fixed_id, month)
  values (v_uid, p_fixed_id, p_month)
  returning * into v_comp;

  v_tx := public.create_transaction(
    p_date,
    'expense',
    coalesce(nullif(btrim(v_item.category), ''), 'Bills'),
    v_item.name,
    v_item.amount,
    v_item.account_id,
    null,
    '',
    coalesce(v_item.include_in_budget, true)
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

-- 4. Forward wishlist_items.include_in_budget when purchasing a wishlist item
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
    '',
    null,
    '',
    coalesce(v_item.include_in_budget, true)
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
