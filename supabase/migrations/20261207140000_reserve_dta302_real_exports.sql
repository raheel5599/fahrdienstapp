alter table public.dta302_exports
 drop constraint dta302_exports_mode_check,
 add constraint dta302_exports_mode_check check(mode in ('test','real'));

create table public.dta302_real_dispatch (
 business_unit_id uuid primary key references public.business_units(id),
 enabled boolean not null default false
);

alter table public.dta302_real_dispatch enable row level security;
revoke all on public.dta302_real_dispatch from public, anon, authenticated;
grant select on public.dta302_real_dispatch to service_role;

create or replace function public.reserve_dta302_export(p_unit uuid,p_actor uuid,p_insurer uuid,p_request uuid,p_cases uuid[],p_expected jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare saved public.dta302_exports%rowtype; context jsonb; sender text; recipient text; n bigint; amount integer;
begin
 if not public.finance_actor_allowed(p_actor,p_unit) then raise exception 'Keine Berechtigung.';end if;
 if p_request is null or p_cases is null or cardinality(p_cases) not between 1 and 100 or (select count(distinct x) from unnest(p_cases) x)<>cardinality(p_cases) then raise exception '1 bis 100 verschiedene Fälle erforderlich.';end if;
 -- Serialize export/settings/metadata changes in this unit, including concurrent retries.
 perform pg_advisory_xact_lock(hashtextextended('dta302:'||p_unit::text,0));
 select * into saved from public.dta302_exports where business_unit_id=p_unit and request_id=p_request;
 if found then
  if saved.created_by<>p_actor or saved.insurer_id<>p_insurer or saved.context_snapshot is distinct from p_expected then raise exception 'Anfragekennung bereits für andere Daten verwendet.';end if;
  return to_jsonb(saved);
 end if;
 if p_expected->>'packaging'='real-single-v1' then
  if not exists(select 1 from public.dta302_real_dispatch where business_unit_id=p_unit and enabled) then
   raise exception 'Echtlieferungen sind für diesen Geschäftsbereich deaktiviert.';
  end if;
  if cardinality(p_cases)<>1 then raise exception 'Genau eine ausgestellte Originalrechnung für die Echtlieferung auswählen.';end if;
  if exists (
   select 1 from public.dta302_exports existing
   cross join lateral jsonb_array_elements(existing.context_snapshot->'records') entry
   join public.trip_billing_cases c on c.invoice_id::text=entry->'invoice'->>'id'
   where existing.business_unit_id=p_unit and existing.mode='real'
     and c.business_unit_id=p_unit and c.id=any(p_cases)
  ) then raise exception 'Für diese Rechnung besteht bereits eine Echtlieferung. Bitte im Verlauf prüfen.';end if;
 end if;
 -- Prevent all source rows from changing between comparison and reservation.
 perform 1 from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases) order by id for share;
 perform 1 from public.invoices where id in(select invoice_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 perform 1 from public.invoice_items where invoice_id in(select invoice_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 perform 1 from public.trips where id in(select trip_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 perform 1 from public.customers where id in(select customer_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 perform 1 from public.customer_insurances where id in(select insurance_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 perform 1 from public.health_insurers where id=p_insurer for share;
 perform 1 from public.payer_contracts where id in(select contract_id from public.trip_billing_cases where business_unit_id=p_unit and id=any(p_cases)) order by id for share;
 context=public.dta302_context(p_unit,p_actor,p_insurer,p_cases);
 if p_expected->>'packaging' in ('grouped-test-v1','real-single-v1') then
  context=context||jsonb_build_object('packaging',p_expected->>'packaging');
 end if;
 if context is distinct from p_expected or jsonb_array_length(context->'records')<>cardinality(p_cases) then raise exception 'Abrechnungsdaten geändert. Neu laden und prüfen.';end if;
 if exists(select 1 from jsonb_array_elements(context->'records') r where r->'invoice'->>'status' is distinct from 'open' or r->'invoice'->>'document_type' is distinct from 'invoice' or r->'billing'->>'billing_status' is distinct from 'invoiced' or (r->>'zadActive')::boolean) then raise exception 'Nur offene Originalrechnungen ohne ZAD-Zuordnung exportieren.';end if;
 if (select count(distinct r->'invoice'->'issuer_snapshot'->>'ik_number') from jsonb_array_elements(context->'records') r)<>1 then raise exception 'Ein Absender-IK erforderlich.';end if;
 sender=context->'records'->0->'invoice'->'issuer_snapshot'->>'ik_number';recipient=context->'route'->>'recipientIk';amount=case when context->>'packaging'='grouped-test-v1' then 1 else cardinality(p_cases) end;
 insert into public.dta302_counters(business_unit_id,sender_ik,recipient_ik,value) values(p_unit,sender,recipient,amount)
 on conflict(sender_ik,recipient_ik) do update set value=public.dta302_counters.value+amount returning value into n;
 insert into public.dta302_exports(business_unit_id,insurer_id,request_id,created_by,first_reference,mode,context_snapshot)
 values(p_unit,p_insurer,p_request,p_actor,((n-amount)%99999+1)::integer,case when context->>'packaging'='real-single-v1' then 'real' else 'test' end,context) returning * into saved;
 return to_jsonb(saved);
end;$$;
