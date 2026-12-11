alter table public.receipts
  add column cancellation_reason text,
  add column cancelled_by uuid references auth.users(id);

create function public.cancel_finance_receipt(p_unit uuid, p_actor uuid, p_receipt uuid, p_reason text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  receipt public.receipts%rowtype;
  billing public.trip_billing_cases%rowtype;
  reason text := btrim(coalesce(p_reason, ''));
begin
  if not coalesce(public.finance_actor_allowed(p_actor, p_unit), false) then
    raise exception 'Keine Berechtigung.';
  end if;
  if char_length(reason) not between 3 and 1000 then
    raise exception 'Bitte einen Grund mit 3 bis 1000 Zeichen angeben.';
  end if;
  select * into billing from public.trip_billing_cases
    where receipt_id = p_receipt and business_unit_id = p_unit for update;
  select * into receipt from public.receipts
    where id = p_receipt and business_unit_id = p_unit for update;
  if not found then
    raise exception 'Quittung nicht gefunden.';
  end if;
  if receipt.cancelled_at is not null then
    if receipt.cancellation_reason = reason then
      return jsonb_build_object('ok', true);
    end if;
    raise exception 'Quittung ist bereits storniert.';
  end if;
  if receipt.invoice_id is not null or receipt.taxi_ride_id is not null
     or billing.invoice_id is not null or billing.own_share_invoice_id is not null then
    raise exception 'Die verknüpfte Rechnung oder Zahlung muss zuerst korrigiert werden.';
  end if;

  update public.receipts
    set cancelled_at = now(), cancellation_reason = reason, cancelled_by = p_actor
    where id = receipt.id and business_unit_id = p_unit;
  if billing.id is not null then
    update public.trip_billing_cases set receipt_id = null, own_share_paid = false, updated_at = now()
      where id = billing.id and business_unit_id = p_unit;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.cancel_finance_receipt(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_finance_receipt(uuid, uuid, uuid, text) to service_role;
