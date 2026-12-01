create function public.issue_case_invoice_with_copay(
  p_case uuid, p_unit uuid, p_actor uuid, p_expected_updated_at timestamptz,
  p_header jsonb, p_items jsonb, p_payment_method text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  billing public.trip_billing_cases%rowtype;
  invoice_result jsonb;
  copay_result jsonb;
begin
  if not public.finance_actor_allowed(p_actor,p_unit) then
    raise exception 'Keine Berechtigung.';
  end if;
  select * into billing from public.trip_billing_cases
  where id=p_case and business_unit_id=p_unit and payer_type='insurer' for update;
  if not found then raise exception 'Kassenabrechnungsfall fehlt.'; end if;
  if p_payment_method is not null and
     (p_payment_method not in ('cash','card') or billing.own_share_amount<=0
      or billing.own_share_invoice_id is not null or billing.receipt_id is not null
      or billing.own_share_paid) then
    raise exception 'Zahlungsstatus hat sich geändert. Abrechnung neu laden.';
  end if;
  invoice_result := public.issue_case_finance_invoice(
    p_case,p_unit,p_actor,p_expected_updated_at,p_header,p_items
  );
  if billing.own_share_amount<=0 or billing.own_share_invoice_id is not null
     or billing.receipt_id is not null or billing.own_share_paid then
    return invoice_result;
  end if;
  select updated_at into billing.updated_at from public.trip_billing_cases where id=p_case;
  if p_payment_method is null then
    copay_result := public.issue_case_own_share_invoice(
      p_case,p_unit,p_actor,billing.updated_at,p_header
    );
  else
    copay_result := public.issue_case_own_share_receipt(
      p_case,p_unit,p_actor,billing.updated_at,p_header ||
        jsonb_build_object('receivedFrom',p_header->>'customerName','paymentMethod',p_payment_method)
    );
  end if;
  return invoice_result || jsonb_build_object('copay',copay_result);
end;
$$;

revoke all on function public.issue_case_invoice_with_copay(uuid,uuid,uuid,timestamptz,jsonb,jsonb,text)
  from public, anon, authenticated;
grant execute on function public.issue_case_invoice_with_copay(uuid,uuid,uuid,timestamptz,jsonb,jsonb,text)
  to service_role;
