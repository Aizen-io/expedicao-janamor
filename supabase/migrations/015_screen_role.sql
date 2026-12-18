-- Add dedicated 'screen' role for Store TV / Kiosk displays (least-privilege RBAC).
alter type public.user_role add value if not exists 'screen';
