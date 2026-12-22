import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import {
  checkLoginRateLimitPersistent,
  clearLoginFailuresPersistent,
  getClientIp,
  recordLoginFailurePersistent,
} from "@/lib/login-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey || !url.startsWith("https://") || url.includes("your-project")) {
    return Response.json({ error: "CONFIG_MISSING" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
    password?: unknown;
  } | null;

  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || !password) {
    return Response.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const clientIp = getClientIp(request);
  const preCheck = await checkLoginRateLimitPersistent(clientIp, email);

  if (!preCheck.allowed) {
    logger.warn("api/auth/login", "Login request blocked by rate limit", {
      clientIp,
      scope: preCheck.scope,
      retryAfterSeconds: preCheck.retryAfterSeconds,
    });
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: preCheck.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(preCheck.retryAfterSeconds) } },
    );
  }

  const cookieStore = await cookies();
  const ssrClient = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      },
    },
  });

  const { data, error: signInError } = await ssrClient.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError || !data.user || !data.session) {
    if (signInError?.status === 429) {
      const retryAfterSeconds = 60;
      logger.warn("api/auth/login", "Supabase Auth rate limit hit", { clientIp });
      return Response.json(
        { error: "RATE_LIMITED", retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }

    const failure = await recordLoginFailurePersistent(clientIp, email);
    if (failure.locked) {
      logger.warn("api/auth/login", "Login rate limit triggered after failed attempts", {
        clientIp,
        scope: failure.scope,
        retryAfterSeconds: failure.retryAfterSeconds,
      });
      return Response.json(
        { error: "RATE_LIMITED", retryAfterSeconds: failure.retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(failure.retryAfterSeconds) } },
      );
    }

    return Response.json(
      { error: "INVALID_CREDENTIALS", attemptsRemaining: failure.attemptsRemaining },
      { status: 401 },
    );
  }

  await clearLoginFailuresPersistent(clientIp, email);

  const { data: userProfile } = await ssrClient
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .single();

  return Response.json({
    role: userProfile?.role ?? null,
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    },
  });
}
