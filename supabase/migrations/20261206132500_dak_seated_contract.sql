-- DAK-Gesundheit, Anlage 1, LEGS 4694402, Vertragsbeginn 01.04.2026.
do $migration$
declare
  target record;
  contract_id uuid;
  tariffs jsonb;
begin
  select b.id as unit_id, h.id as insurer_id
    into strict target
  from public.business_units b
  join public.health_insurers h on h.organization_id = b.organization_id
  where b.code = 'fahrdienst' and b.active
    and h.name = 'DAK Gesundheit' and h.contract_group = 'dak' and h.active
    and exists (select 1 from public.payer_contracts c
      where c.business_unit_id = b.id and c.contract_number = '4606799');

  update public.health_insurers set ik_number = '105830016', updated_at = now()
  where id = target.insurer_id and ik_number is null;

  with periods(start_date, end_date, km_price) as (
    values (date '2026-04-01', date '2026-12-31', 2.35),
           (date '2027-01-01', date '2027-12-31', 2.45)
  ), positions(code, label, kind, vehicle, journey, area) as (
    values
      ('514800', 'Taxi · Taxameter im Pflichtfahrgebiet', 'meter', 'taxi', 'single', 'inside'),
      ('514830', 'Taxi · Taxameter im Pflichtfahrgebiet · Serie', 'meter', 'taxi', 'series', 'inside'),
      ('511200', 'Taxi · Einsatzpauschale inkl. 5 Besetzt-km', 'base', 'taxi', 'single', 'outside'),
      ('511230', 'Taxi · Einsatzpauschale inkl. 5 Besetzt-km · Serie', 'base', 'taxi', 'series', 'outside'),
      ('513000', 'Taxi · Streckentarif ab dem 6. Besetzt-km', 'km', 'taxi', 'single', 'outside'),
      ('513030', 'Taxi · Streckentarif ab dem 6. Besetzt-km · Serie', 'km', 'taxi', 'series', 'outside'),
      ('611200', 'Mietwagen · Einsatzpauschale inkl. 5 Besetzt-km', 'base', 'mietwagen', 'single', 'all'),
      ('611230', 'Mietwagen · Einsatzpauschale inkl. 5 Besetzt-km · Serie', 'base', 'mietwagen', 'series', 'all'),
      ('613000', 'Mietwagen · Streckentarif ab dem 6. Besetzt-km', 'km', 'mietwagen', 'single', 'all'),
      ('613030', 'Mietwagen · Streckentarif ab dem 6. Besetzt-km · Serie', 'km', 'mietwagen', 'series', 'all')
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', 'dak-' || code || '-' || start_date,
    'position_code', code, 'label', label, 'kind', kind,
    'unit', case when kind = 'km' then 'km' else 'ride' end,
    'price', case kind when 'km' then km_price when 'base' then 13.53 else 0 end,
    'included_km', case when kind = 'km' then 5 end,
    'vehicle_class', vehicle, 'journey_kind', journey, 'area', area,
    'valid_from', start_date, 'valid_until', end_date, 'active', true
  )) order by start_date, code) into tariffs
  from periods cross join positions;

  select c.id into contract_id from public.payer_contracts c
  where c.business_unit_id = target.unit_id and c.insurer_id = target.insurer_id
    and c.contract_number = '4694402';
  if not found then
    insert into public.payer_contracts (
      business_unit_id, insurer_id, contract_number, contract_name, valid_from,
      billing_method, contract_scope, contract_group, applies_to_group, service_type, tariff_lines, notes
    ) values (
      target.unit_id, target.insurer_id, '4694402', 'DAK-Gesundheit · Sitzend · Taxi und Mietwagen', date '2026-04-01',
      'mixed', 'individual', 'dak', 'dak', 'standard', tariffs,
      'Anlage 1 ab 01.04.2026. Tarifstufen bis 31.12.2027 erfasst. Mehrfachtransporte gesondert prüfen: zweite APN-Stelle 2 und 20 % Rabatt je versicherter Person. Begleitpersonen unentgeltlich. Zuzahlung gemäß § 5 Abs. 2 des Hauptvertrags.'
    ) returning id into contract_id;
  end if;

  insert into public.dta302_routes (business_unit_id, insurer_id, config)
  values (target.unit_id, target.insurer_id, jsonb_build_object(
    'payerIk', '105830016', 'recipientIk', '107436557', 'tariff', '94402',
    'contractId', contract_id, 'source', 'GKV TP5 EK05Q426.KE3 und DAK Fahrkosten; Anlage 1, LEGS 4694402',
    'verifiedOn', '2026-12-06'
  ))
  on conflict (business_unit_id, insurer_id) do nothing;
end
$migration$;
