-- 1. Add 'delivery' role for delivery drivers (entregadores).
alter type public.user_role add value if not exists 'delivery';

-- 2. Add proof-of-delivery metadata columns to shipping_requests (never store binaries in Postgres).
alter table public.shipping_requests
  add column if not exists delivery_proof_path text,
  add column if not exists delivery_proof_uploaded_at timestamptz,
  add column if not exists delivery_proof_uploaded_by uuid references public.profiles(id) on delete set null;

-- 3. Create a private Supabase Storage bucket for WebP delivery proof photos (5 MB max per file).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'delivery-proofs',
  'delivery-proofs',
  false,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
