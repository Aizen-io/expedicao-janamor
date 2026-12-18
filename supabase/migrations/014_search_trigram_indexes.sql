-- 1. Enable pg_trgm for fast GIN trigram substring search (ILIKE '%term%') across all historical orders.
create extension if not exists pg_trgm;

create index if not exists shipping_requests_reference_trgm_idx
  on public.shipping_requests using gin (reference_number gin_trgm_ops);

create index if not exists shipping_requests_customer_trgm_idx
  on public.shipping_requests using gin (customer_name gin_trgm_ops);

create index if not exists shipping_requests_requester_trgm_idx
  on public.shipping_requests using gin (requester_name gin_trgm_ops);

-- 2. Covering indexes for foreign keys (prevents seq scans on joins and ON DELETE SET NULL).
create index if not exists delivery_proofs_uploaded_by_idx
  on public.delivery_proofs (uploaded_by)
  where uploaded_by is not null;

create index if not exists order_events_actor_id_idx
  on public.order_events (actor_id)
  where actor_id is not null;

create index if not exists shipping_requests_confirmed_by_idx
  on public.shipping_requests (confirmed_by)
  where confirmed_by is not null;

create index if not exists shipping_requests_delivered_by_idx
  on public.shipping_requests (delivered_by)
  where delivered_by is not null;

create index if not exists shipping_requests_proof_uploaded_by_idx
  on public.shipping_requests (delivery_proof_uploaded_by)
  where delivery_proof_uploaded_by is not null;

create index if not exists broadcast_alerts_created_by_idx
  on public.broadcast_alerts (created_by)
  where created_by is not null;
