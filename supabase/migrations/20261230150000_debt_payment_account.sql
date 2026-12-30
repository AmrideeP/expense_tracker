-- Allow choosing which bank account (or Cash) a debt payment is deducted from
-- instead of always falling back to the default bank account.
-- Idempotent migration: safe to re-run in SQL editor or via Supabase CLI.

drop function if exists public.record_debt_payment(uuid, numeric, date);
drop function if exists public.record_debt_payment(uuid, numeric, date, text);

create or replace function public.record_debt_payment(
  p_debt_id uuid,
  p_amount numeric,
  p_date date,
  p_account_id text default ''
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

revoke all on function public.record_debt_payment(uuid, numeric, date, text) from public;
grant execute on function public.record_debt_payment(uuid, numeric, date, text) to authenticated;
