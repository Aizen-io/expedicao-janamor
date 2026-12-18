alter table public.profiles add column email text;

update public.profiles as p
set email = u.email
from auth.users as u
where p.id = u.id;

create unique index profiles_email_unique_idx
on public.profiles (lower(email))
where email is not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    new.email
  );
  return new;
end;
$$;

create type public.alert_audience as enum ('employees', 'screen', 'all');
create type public.alert_severity as enum ('info', 'warning', 'critical');

create table public.broadcast_alerts (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(trim(message)) between 3 and 300),
  audience public.alert_audience not null,
  severity public.alert_severity not null default 'warning',
  active boolean not null default true,
  created_by uuid not null references public.profiles(id),
  creator_name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint expires_after_creation check (expires_at is null or expires_at > created_at)
);

create index broadcast_alerts_active_idx on public.broadcast_alerts(active, created_at desc);

alter table public.broadcast_alerts enable row level security;

create policy "Employees can read employee alerts"
on public.broadcast_alerts for select
to authenticated
using (
  public.is_admin()
  or (
    active
    and audience in ('employees', 'all')
    and (expires_at is null or expires_at > now())
  )
);

create policy "Store screen can read screen alerts"
on public.broadcast_alerts for select
to anon
using (
  active
  and audience in ('screen', 'all')
  and (expires_at is null or expires_at > now())
);

create policy "Admins can create alerts"
on public.broadcast_alerts for insert
to authenticated
with check (public.is_admin() and created_by = auth.uid());

create policy "Admins can update alerts"
on public.broadcast_alerts for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "Admins can delete alerts"
on public.broadcast_alerts for delete
to authenticated
using (public.is_admin());

alter publication supabase_realtime add table public.broadcast_alerts;
