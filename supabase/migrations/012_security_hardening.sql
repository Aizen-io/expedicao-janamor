-- Security & RLS performance hardening based on Supabase Advisor findings.

-- 1. Revoke direct RPC execution on SECURITY DEFINER trigger functions from anon/authenticated.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_request_status_audit() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 2. Optimize RLS policies with (select auth.uid()) initplan and consolidate UPDATE policies on shipping_requests.
drop policy if exists "Users can read their profile" on public.profiles;
create policy "Users can read their profile"
on public.profiles for select
to authenticated
using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "Employees can create their requests" on public.shipping_requests;
create policy "Employees can create their requests"
on public.shipping_requests for insert
to authenticated
with check (
  requested_by = (select auth.uid())
  and requester_name = (select full_name from public.profiles where id = (select auth.uid()))
);

drop policy if exists "Authenticated users can read relevant requests" on public.shipping_requests;
create policy "Authenticated users can read relevant requests"
on public.shipping_requests for select
to authenticated
using (
  public.is_admin()
  or requested_by = (select auth.uid())
  or status in ('solicitado', 'confirmado', 'em_separacao', 'pronto')
);

drop policy if exists "Admins can update requests" on public.shipping_requests;
drop policy if exists "Employees can edit own pending requests" on public.shipping_requests;
create policy "Admins or owners of pending requests can update"
on public.shipping_requests for update
to authenticated
using (
  public.is_admin()
  or (requested_by = (select auth.uid()) and status = 'solicitado')
)
with check (
  public.is_admin()
  or (requested_by = (select auth.uid()) and status = 'solicitado')
);

drop policy if exists "Admins can create alerts" on public.broadcast_alerts;
create policy "Admins can create alerts"
on public.broadcast_alerts for insert
to authenticated
with check (public.is_admin() and created_by = (select auth.uid()));

drop policy if exists "Authenticated users can insert their own order events" on public.order_events;
create policy "Authenticated users can insert their own order events"
on public.order_events for insert
to authenticated
with check (actor_id = (select auth.uid()) or public.is_admin());
