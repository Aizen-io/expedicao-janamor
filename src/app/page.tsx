import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { homeRouteForRole } from "@/lib/roles";

export const dynamic = "force-dynamic";

async function resolveAuthenticatedHome(): Promise<string | null> {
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

    const { data: profile } = await ssrClient
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .single();

    return homeRouteForRole(profile?.role);
  } catch {
    return null;
  }
}

export default async function Home() {
  const destination = await resolveAuthenticatedHome();
  redirect(destination ?? "/login");
}
