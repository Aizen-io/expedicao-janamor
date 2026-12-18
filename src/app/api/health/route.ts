import { getScreenSettingsCacheStats } from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      env: {
        supabasePublicConfigured: Boolean(
          process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        ),
        supabaseAdminConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
        screenPasscodeConfigured: Boolean(process.env.STORE_SCREEN_PASSCODE),
      },
      caches: {
        screenSettings: getScreenSettingsCacheStats(),
      },
    },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
