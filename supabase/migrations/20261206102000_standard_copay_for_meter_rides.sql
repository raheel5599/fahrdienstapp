-- Update the four document validators while retaining their current permissions,
-- signatures and all unrelated validation logic.
do $migration$
declare
  validator regprocedure;
  definition text;
  previous_rule constant text := $rule$case when billing.position_code like '5148%' or exists(select 1 from jsonb_array_elements(billing.tariff_breakdown) l where l->>'position_code' like '5148%') then 5 else greatest(5,least(10,round(billing.gross_amount*0.1,2))) end$rule$;
begin
  foreach validator in array array[
    'public.issue_case_finance_invoice(uuid,uuid,uuid,timestamptz,jsonb,jsonb)'::regprocedure,
    'public.issue_case_own_share_invoice(uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure,
    'public.issue_case_own_share_receipt(uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure,
    'public.issue_monthly_own_share_invoice(uuid,uuid,uuid,date,jsonb,jsonb)'::regprocedure
  ] loop
    definition := pg_get_functiondef(validator);
    if strpos(definition, previous_rule) = 0 then
      raise exception 'Unexpected copay rule in %', validator;
    end if;
    execute replace(definition, previous_rule, 'greatest(5,least(10,round(billing.gross_amount*0.1,2)))');
  end loop;
end
$migration$;
