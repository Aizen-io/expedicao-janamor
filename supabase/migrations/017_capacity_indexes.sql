-- Capacity indexes for concurrent multi-user traffic (driver daily archive & proof retention cleanup).

-- 1. Composite partial index for /api/delivery/my-recent daily driver archive
--    (filters by uploaded_by and created_at >= startOfTodayIso, ordered newest-first).
create index if not exists delivery_proofs_uploaded_by_created_idx
  on public.delivery_proofs (uploaded_by, created_at desc)
  where uploaded_by is not null;

-- 2. Partial index for /api/admin/proof-cleanup expired proof scan
--    (filters delivery_proof_path is not null and delivery_proof_uploaded_at < cutoffIso).
create index if not exists shipping_requests_proof_cleanup_idx
  on public.shipping_requests (delivery_proof_uploaded_at asc)
  where delivery_proof_path is not null;
