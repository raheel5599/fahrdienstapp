-- GKV-Datenaustausch, TP5 EK05Q426.KE3, valid from 2026-12-01.
-- Main payer IK to VKG 03 decryption recipient, delivery 07, transport group
-- 40 (KKH uses 00), nationwide scope. Contract 4606799 supplies tariff 06799.
with contract as (
  select c.id, c.business_unit_id, b.organization_id
  from public.payer_contracts c
  join public.business_units b on b.id = c.business_unit_id
  where c.contract_number = '4606799' and c.active and b.active
    and c.contract_scope = 'group'
    and c.applies_to_group = 'ersatzkassen'
    and c.contract_name = 'Ersatzkassen Hessen · Sitzend · Taxi und Mietwagen'
), official(name, short_name, payer_ik, recipient_ik) as (
  values
    ('BARMER', 'BARMER', '104940005', '104940005'),
    ('Techniker Krankenkasse', 'TK', '101575519', '661430035'),
    ('Handelskrankenkasse', 'hkk', '103170002', '107436557'),
    ('Hanseatische Krankenkasse', 'HEK', '101570104', '661430035'),
    ('Kaufmännische Krankenkasse', 'KKH', '102171012', '104593971')
), inserted as (
  insert into public.health_insurers (organization_id, name, short_name, ik_number, contract_group, active)
  select distinct c.organization_id, o.name, o.short_name, o.payer_ik, 'ersatzkassen', true
  from contract c cross join official o
  where not exists (
    select 1 from public.health_insurers h
    where h.organization_id = c.organization_id and h.ik_number = o.payer_ik
  )
  on conflict (organization_id, name) do nothing
  returning id, organization_id, ik_number, active, contract_group
), insurers as (
  select id, organization_id, ik_number, active, contract_group from inserted
  union all
  select id, organization_id, ik_number, active, contract_group from public.health_insurers
)
insert into public.dta302_routes (business_unit_id, insurer_id, config)
select c.business_unit_id, h.id, jsonb_build_object(
  'payerIk', o.payer_ik, 'recipientIk', o.recipient_ik,
  'tariff', '06799', 'contractId', c.id,
  'source', 'GKV-Datenaustausch TP5 EK05Q426.KE3, gültig ab 01.12.2026; Vertrag 4606799',
  'verifiedOn', '2026-12-06')
from contract c
join insurers h on h.organization_id = c.organization_id
join official o on o.payer_ik = h.ik_number
where h.active and h.contract_group = 'ersatzkassen'
on conflict (business_unit_id, insurer_id) do nothing;
