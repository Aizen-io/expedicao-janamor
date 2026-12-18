drop policy "Employees can read employee alerts" on public.broadcast_alerts;

create policy "Authenticated users can read active alerts"
on public.broadcast_alerts for select
to authenticated
using (
  public.is_admin()
  or (
    active
    and (expires_at is null or expires_at > now())
  )
);
