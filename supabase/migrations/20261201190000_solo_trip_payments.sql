create table public.solo_trip_payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id),
  retry_of uuid unique references public.solo_trip_payments(id),
  amount_cents integer not null check (amount_cents > 0),
  reader_id text not null,
  status text not null default 'STARTING'
    check (status in ('STARTING','PENDING','FAILED','CANCELLED','SUCCESSFUL','REFUNDED')),
  client_transaction_id text unique,
  provider_id text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'SUCCESSFUL' or (provider_id is not null and paid_at is not null))
);
create unique index solo_trip_one_active_or_paid on public.solo_trip_payments(trip_id)
  where status in ('STARTING','PENDING','SUCCESSFUL','REFUNDED');
create index solo_trip_payment_history on public.solo_trip_payments(trip_id, created_at desc);
alter table public.solo_trip_payments enable row level security;
revoke all on public.solo_trip_payments from anon, authenticated;
grant select, insert, update on public.solo_trip_payments to service_role;
