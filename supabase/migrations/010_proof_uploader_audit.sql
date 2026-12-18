-- Snapshot uploader name and account email on proof-of-delivery uploads
-- so admins always know which account sent the photo (even if the account is later removed).
alter table public.shipping_requests
  add column if not exists delivery_proof_uploader_name text,
  add column if not exists delivery_proof_uploader_email text;

-- Backfill any existing uploaded proofs from public.profiles.
update public.shipping_requests as r
set
  delivery_proof_uploader_name = p.full_name,
  delivery_proof_uploader_email = p.email
from public.profiles as p
where r.delivery_proof_uploaded_by = p.id
  and (r.delivery_proof_uploader_name is null or r.delivery_proof_uploader_email is null);
