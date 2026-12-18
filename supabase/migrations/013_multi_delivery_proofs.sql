-- Support up to 4 proof-of-delivery photos per shipping request.
create table if not exists public.delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.shipping_requests(id) on delete cascade,
  storage_path text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  uploader_name text not null,
  uploader_email text,
  created_at timestamptz not null default now()
);

create index if not exists delivery_proofs_request_created_idx
  on public.delivery_proofs (request_id, created_at asc);

alter table public.delivery_proofs enable row level security;

drop policy if exists "Admins can read delivery proofs" on public.delivery_proofs;
create policy "Admins can read delivery proofs"
on public.delivery_proofs for select
to authenticated
using (public.is_admin());

-- Keep a fast O(1) counter on shipping_requests for table badges.
alter table public.shipping_requests
  add column if not exists delivery_proof_count smallint not null default 0;

-- Backfill any existing single proof photos into delivery_proofs.
insert into public.delivery_proofs (request_id, storage_path, uploaded_by, uploader_name, uploader_email, created_at)
select
  r.id,
  r.delivery_proof_path,
  r.delivery_proof_uploaded_by,
  coalesce(r.delivery_proof_uploader_name, 'Conta'),
  r.delivery_proof_uploader_email,
  coalesce(r.delivery_proof_uploaded_at, now())
from public.shipping_requests as r
where r.delivery_proof_path is not null
  and not exists (
    select 1 from public.delivery_proofs dp where dp.storage_path = r.delivery_proof_path
  );

update public.shipping_requests as r
set delivery_proof_count = (
  select count(*)::smallint from public.delivery_proofs dp where dp.request_id = r.id
);
