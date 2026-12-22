import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import type { Profile, UserRole } from "@/lib/types";

const PROFILE_CACHE_TTL_MS = 10_000;
const MAX_PROFILE_CACHE_ENTRIES = 200;
const profileCache = new Map<string, { profile: Profile; expiresAt: number }>();

export function invalidateProfileCache(userId?: string) {
  if (userId) {
    profileCache.delete(userId);
    return;
  }
  profileCache.clear();
}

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
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : null;
  const cookieHeader = request.headers.get("cookie") ?? "";
  const hasSbCookie = /(?:^|;\s*)sb-/.test(cookieHeader);

  if (!token && !hasSbCookie) {
    return null;
  }

  const client = createAdminClient();
  let user = null;

  if (token) {
    const { data: userData, error: userError } = await client.auth.getUser(token);
    if (!userError && userData.user) {
      user = userData.user;
    } else {
      logger.warn("authorizeRoles", "Bearer token validation failed", {
        reason: userError?.message ?? "no_user",
        hasSbCookie,
      });
    }
  }

  if (!user && hasSbCookie) {
    user = await resolveUserFromCookies();
  }

  if (!user) {
    logger.warn("authorizeRoles", "Unauthorized request: no valid bearer token or session cookie", {
      path: new URL(request.url).pathname,
    });
    return null;
  }

  const now = Date.now();
  const cached = profileCache.get(user.id);
  let profile: Profile | null = null;

  if (cached && now < cached.expiresAt) {
    profile = cached.profile;
  } else {
    if (cached) profileCache.delete(user.id);

    const { data: fetchedProfile, error: profileError } = await client
      .from("profiles")
      .select("id, full_name, email, role, created_at")
      .eq("id", user.id)
      .single();

    if (profileError || !fetchedProfile) {
      logger.warn("authorizeRoles", "Forbidden or missing profile for user", {
        userId: user.id,
        role: "missing",
        allowedRoles,
        error: profileError?.message,
      });
      return null;
    }

    profile = fetchedProfile as Profile;

    if (profileCache.size >= MAX_PROFILE_CACHE_ENTRIES) {
      for (const [k, entry] of profileCache.entries()) {
        if (now >= entry.expiresAt) profileCache.delete(k);
      }
      while (profileCache.size >= MAX_PROFILE_CACHE_ENTRIES) {
        const oldestKey = profileCache.keys().next().value;
        if (oldestKey === undefined) break;
        profileCache.delete(oldestKey);
      }
    }

    profileCache.set(user.id, { profile, expiresAt: now + PROFILE_CACHE_TTL_MS });
  }

  if (!allowedRoles.includes(profile.role as UserRole)) {
    logger.warn("authorizeRoles", "Forbidden role for user", {
      userId: user.id,
      role: profile.role,
      allowedRoles,
    });
    return null;
  }

  return { client, user, profile };
}

export async function authorizeAdmin(request: Request) {
  return authorizeRoles(request, ["admin"]);
}
