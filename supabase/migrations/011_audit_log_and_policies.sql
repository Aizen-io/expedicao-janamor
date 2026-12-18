-- 1. Append-only order audit log table (tracks who changed what and when).
create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.shipping_requests(id) on delete cascade,
  action text not null check (char_length(trim(action)) between 2 and 40),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  actor_email text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists order_events_request_created_idx
  on public.order_events (request_id, created_at desc);

alter table public.order_events enable row level security;

drop policy if exists "Admins can read all order events" on public.order_events;
create policy "Admins can read all order events"
on public.order_events for select
to authenticated
using (public.is_admin());

drop policy if exists "Authenticated users can insert their own order events" on public.order_events;
create policy "Authenticated users can insert their own order events"
on public.order_events for insert
to authenticated
with check (actor_id = auth.uid() or public.is_admin());

-- 2. Allow employees to self-correct their own requests ONLY while status = 'solicitado' (before admin confirmation).
drop policy if exists "Employees can edit own pending requests" on public.shipping_requests;
create policy "Employees can edit own pending requests"
on public.shipping_requests for update
to authenticated
using (requested_by = auth.uid() and status = 'solicitado')
with check (requested_by = auth.uid() and status = 'solicitado');

-- 3. Add delivery proof policy and photo retention settings to store_screen_settings.
alter table public.store_screen_settings
  add column if not exists require_proof_for_shipping boolean not null default false,
  add column if not exists proof_retention_days integer not null default 180
    check (proof_retention_days in (0, 30, 90, 180, 365));
