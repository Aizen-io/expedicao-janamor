-- Performance indexes for O(log N) active queue, daily history, and employee lookups.

-- 1. Partial index for the live Store Screen (/painel) & active Admin queue.
--    Only indexes active rows (typically 5-50 rows), staying tiny in Postgres shared_buffers.
create index if not exists shipping_requests_active_delivery_idx
  on public.shipping_requests (delivery_at asc)
  where status in ('solicitado', 'confirmado', 'em_separacao', 'pronto');

-- 2. Partial index for Completed History (/administracao/historico) sorted by completion date.
create index if not exists shipping_requests_completed_history_idx
  on public.shipping_requests (delivered_at desc nulls last, updated_at desc)
  where status = 'entregue';

-- 3. Composite index for Employee Portal (/funcionario) "My requests" ordered newest-first.
create index if not exists shipping_requests_requester_recent_idx
  on public.shipping_requests (requested_by, requested_at desc)
  where requested_by is not null;

-- 4. Partial index for active broadcast alerts with expiration check.
create index if not exists broadcast_alerts_active_audience_idx
  on public.broadcast_alerts (audience, created_at desc)
  where active = true;
