-- Expedição / Janamor — initial database
create extension if not exists pgcrypto;

create type public.user_role as enum ('employee', 'admin');
create type public.delivery_type as enum ('pedido_onibus', 'pedido_transportadora', 'pedido_loja', 'pendencia');
create type public.transport_phase as enum ('OTHER', 'SAME', 'CARRIER');
create type public.payment_method as enum ('dinheiro', 'boleto', 'pix');
create type public.request_status as enum ('solicitado', 'em_separacao', 'pronto', 'entregue', 'cancelado');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 80),
  role public.user_role not null default 'employee',
  created_at timestamptz not null default now()
);

create table public.shipping_requests (
  id uuid primary key default gen_random_uuid(),
  reference_number varchar(15) not null unique check (reference_number ~ '^[0-9]{15}$'),
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 120),
  quantity smallint not null default 1 check (quantity between 1 and 3),
  payment_method public.payment_method not null,
  delivery_type public.delivery_type not null,
  transport_phase public.transport_phase not null,
  status public.request_status not null default 'solicitado',
  requested_by uuid not null references public.profiles(id),
  requester_name text not null,
  requested_at timestamptz not null default now(),
  delivery_at timestamptz not null,
  notes text check (notes is null or char_length(notes) <= 500),
  updated_at timestamptz not null default now()
);

create index shipping_requests_status_idx on public.shipping_requests(status);
create index shipping_requests_delivery_at_idx on public.shipping_requests(delivery_at);
create index shipping_requests_requested_by_idx on public.shipping_requests(requested_by);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_shipping_request_updated_at
  before update on public.shipping_requests
  for each row execute procedure public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

alter table public.profiles enable row level security;
alter table public.shipping_requests enable row level security;

create policy "Users can read their profile"
on public.profiles for select
to authenticated
using (id = auth.uid() or public.is_admin());

create policy "Admins can update profiles"
on public.profiles for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "Employees can create their requests"
on public.shipping_requests for insert
to authenticated
with check (
  requested_by = auth.uid()
  and requester_name = (select full_name from public.profiles where id = auth.uid())
);

create policy "Authenticated users can read relevant requests"
on public.shipping_requests for select
to authenticated
using (
  public.is_admin()
  or requested_by = auth.uid()
  or status in ('solicitado', 'em_separacao', 'pronto')
);

create policy "Store screen can read active requests"
on public.shipping_requests for select
to anon
using (status in ('solicitado', 'em_separacao', 'pronto'));

create policy "Admins can update requests"
on public.shipping_requests for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "Admins can delete requests"
on public.shipping_requests for delete
to authenticated
using (public.is_admin());

alter publication supabase_realtime add table public.shipping_requests;

-- After creating the first user in Authentication > Users, promote it with:
-- update public.profiles set role = 'admin', full_name = 'Administrator' where id = '<USER_UUID>';
