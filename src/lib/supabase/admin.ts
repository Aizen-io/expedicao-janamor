import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import type { UserRole } from "@/lib/types";

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) throw new Error("Supabase administration is not configured.");
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function resolveUserFromCookies() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;

  try {
    const cookieStore = await cookies();
    const ssrClient = createServerClient(url, anonKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => {},
      },
    });
    const { data, error } = await ssrClient.auth.getUser();
    if (error || !data.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

export async function authorizeRoles(request: Request, allowedRoles: UserRole[]) {
  const client = createAdminClient();
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : null;

  let user = null;

  if (token) {
    const { data: userData, error: userError } = await client.auth.getUser(token);
    if (!userError && userData.user) {
      user = userData.user;
    } else {
      logger.warn("authorizeRoles", "Bearer token validation failed; trying SSR cookies", {
        reason: userError?.message ?? "no_user",
      });
    }
  }

  if (!user) {
    user = await resolveUserFromCookies();
  }

  if (!user) {
    logger.warn("authorizeRoles", "Unauthorized request: no valid bearer token or session cookie", {
      path: new URL(request.url).pathname,
    });
    return null;
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("id, full_name, email, role, created_at")
    .eq("id", user.id)
    .single();

  if (profileError || !profile || !allowedRoles.includes(profile.role as UserRole)) {
    logger.warn("authorizeRoles", "Forbidden or missing profile for user", {
      userId: user.id,
      role: profile?.role ?? "missing",
      allowedRoles,
      error: profileError?.message,
    });
    return null;
  }

  return { client, user, profile };
}

export async function authorizeAdmin(request: Request) {
  return authorizeRoles(request, ["admin"]);
}
