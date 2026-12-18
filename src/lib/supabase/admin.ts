import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function createAdminClient() {
  if (!url || !serviceRoleKey) throw new Error("Supabase administration is not configured.");
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function authorizeRoles(request: Request, allowedRoles: UserRole[]) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!token) return null;

  const client = createAdminClient();
  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) return null;

  const { data: profile } = await client
    .from("profiles")
    .select("id, full_name, email, role, created_at")
    .eq("id", userData.user.id)
    .single();

  if (!profile || !allowedRoles.includes(profile.role as UserRole)) return null;
  return { client, user: userData.user, profile };
}

export async function authorizeAdmin(request: Request) {
  return authorizeRoles(request, ["admin"]);
}
