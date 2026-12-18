-- Store screen (/painel) display preferences and exit passcode hash.
create table if not exists public.store_screen_settings (
  id smallint primary key default 1 check (id = 1),
  warning_minutes integer not null default 30 check (warning_minutes in (15, 30, 45, 60)),
  show_notes boolean not null default false,
  screen_title text not null default '' check (char_length(screen_title) <= 60),
  passcode_hash text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

insert into public.store_screen_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.store_screen_settings enable row level security;

-- Lock table from direct client access; managed through server API routes.
create policy "Admins can read store screen settings"
on public.store_screen_settings for select
to authenticated
using (public.is_admin());
