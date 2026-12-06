-- DAK-Gesundheit, nicht umsetzbare Rollstuhlfahrer, LEGS 4694402.
do $migration$
declare
  target record;
  tariffs jsonb;
begin
  select c.business_unit_id, c.insurer_id into strict target
  from public.payer_contracts c
  join public.business_units b on b.id = c.business_unit_id and b.code = 'fahrdienst' and b.active
  join public.health_insurers h on h.id = c.insurer_id and h.ik_number = '105830016'
  where c.contract_number = '4694402' and c.service_type = 'standard'
    and c.contract_scope = 'individual' and c.contract_group = 'dak' and c.active;

  with periods(start_date, end_date, base_price) as (
    values (date '2026-01-01', date '2026-03-31', 27.80),
           (date '2026-04-01', null::date, 29.80)
  ), positions(code, label, kind, journey) as (
    values
      ('751200', 'Rollstuhl · Einsatzpauschale inkl. 8 Besetzt-km', 'base', 'single'),
      ('751230', 'Rollstuhl · Einsatzpauschale inkl. 8 Besetzt-km · Serie', 'base', 'series'),
      ('753000', 'Rollstuhl · Streckentarif ab dem 9. Besetzt-km', 'km', 'single'),
      ('753030', 'Rollstuhl · Streckentarif ab dem 9. Besetzt-km · Serie', 'km', 'series')
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', 'dak-rollstuhl-' || code || '-' || start_date,
    'position_code', code, 'label', label, 'kind', kind,
    'unit', case when kind = 'km' then 'km' else 'ride' end,
    'price', case when kind = 'km' then 1.80 else base_price end,
    'included_km', case when kind = 'km' then 8 end,
    'vehicle_class', 'all', 'journey_kind', journey, 'area', 'all',
    'valid_from', start_date, 'valid_until', end_date, 'active', true
  )) order by start_date, code) into tariffs
  from periods cross join positions;

  insert into public.payer_contracts (
    business_unit_id, insurer_id, contract_number, contract_name, valid_from,
    billing_method, contract_scope, contract_group, applies_to_group, service_type, tariff_lines, notes
  )
  select target.business_unit_id, target.insurer_id, '4694402',
    'DAK-Gesundheit · Rollstuhl · Nicht umsetzbar', date '2026-01-01',
    'mixed', 'individual', 'dak', 'dak', 'wheelchair', tariffs,
    'Bruttopreise für nicht umsetzbare Rollstuhlfahrer. Ab 01.04.2026 laut Preisliste ohne angegebenes Enddatum.'
  where not exists (
    select 1 from public.payer_contracts c where c.business_unit_id = target.business_unit_id
      and c.insurer_id = target.insurer_id and c.contract_number = '4694402' and c.service_type = 'wheelchair'
  );
end
$migration$;
