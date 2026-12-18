alter table public.shipping_requests
  drop column quantity,
  add column confirmed_at timestamptz,
  add column confirmed_by uuid references public.profiles(id),
  add column delivered_at timestamptz,
  add column delivered_by uuid references public.profiles(id);

create or replace function public.set_request_status_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'confirmado' then
      new.confirmed_at = coalesce(new.confirmed_at, now());
      new.confirmed_by = coalesce(new.confirmed_by, auth.uid());
    end if;

    if new.status = 'entregue' then
      new.delivered_at = coalesce(new.delivered_at, now());
      new.delivered_by = coalesce(new.delivered_by, auth.uid());
    end if;
  end if;

  return new;
end;
$$;

create trigger set_shipping_request_status_audit
  before update on public.shipping_requests
  for each row execute procedure public.set_request_status_audit();

drop policy "Authenticated users can read relevant requests" on public.shipping_requests;
drop policy "Store screen can read active requests" on public.shipping_requests;

create policy "Authenticated users can read relevant requests"
on public.shipping_requests for select
to authenticated
using (
  public.is_admin()
  or requested_by = auth.uid()
  or status in ('solicitado', 'confirmado', 'em_separacao', 'pronto')
);

create policy "Store screen can read active requests"
on public.shipping_requests for select
to anon
using (status in ('solicitado', 'confirmado', 'em_separacao', 'pronto'));
