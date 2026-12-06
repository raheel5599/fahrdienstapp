-- Signed DAK Anlage 1, page 3: Mietwagen APN 613000 and 613030, 2026.
do $migration$
declare
  affected integer;
begin
  update public.payer_contracts c
  set tariff_lines = (
    select jsonb_agg(
      case when line->>'position_code' in ('613000','613030')
        and line->>'valid_from' = '2026-04-01' and line->>'valid_until' = '2026-12-31'
      then jsonb_set(line, '{price}', '2.45'::jsonb)
      else line end order by ordinal
    )
    from jsonb_array_elements(c.tariff_lines::jsonb) with ordinality as rates(line, ordinal)
  ), updated_at = now()
  from public.business_units b, public.health_insurers h
  where c.business_unit_id = b.id and b.code = 'fahrdienst' and b.active
    and h.id = c.insurer_id and h.organization_id = b.organization_id
    and h.ik_number = '105830016' and c.contract_number = '4694402'
    and c.valid_from = date '2026-04-01'
    and (select count(distinct line->>'position_code') from jsonb_array_elements(c.tariff_lines::jsonb) line
      where line->>'position_code' in ('613000','613030') and line->>'valid_from' = '2026-04-01'
        and line->>'valid_until' = '2026-12-31' and line->>'vehicle_class' = 'mietwagen'
        and line->>'kind' = 'km' and line->>'price' in ('2.35','2.45')) = 2;
  get diagnostics affected = row_count;
  if affected <> 1 then
    raise exception 'Erwarteter DAK-Vertrag mit beiden Mietwagenpositionen fehlt oder ist nicht eindeutig.';
  end if;
end
$migration$;
