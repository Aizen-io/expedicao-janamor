-- Keep request and alert history when an employee account is removed.
alter table public.shipping_requests
  drop constraint if exists shipping_requests_requested_by_fkey,
  drop constraint if exists shipping_requests_confirmed_by_fkey,
  drop constraint if exists shipping_requests_delivered_by_fkey,
  alter column requested_by drop not null;

alter table public.shipping_requests
  add constraint shipping_requests_requested_by_fkey
    foreign key (requested_by) references public.profiles(id) on delete set null,
  add constraint shipping_requests_confirmed_by_fkey
    foreign key (confirmed_by) references public.profiles(id) on delete set null,
  add constraint shipping_requests_delivered_by_fkey
    foreign key (delivered_by) references public.profiles(id) on delete set null;

alter table public.broadcast_alerts
  drop constraint if exists broadcast_alerts_created_by_fkey,
  alter column created_by drop not null;

alter table public.broadcast_alerts
  add constraint broadcast_alerts_created_by_fkey
    foreign key (created_by) references public.profiles(id) on delete set null;
