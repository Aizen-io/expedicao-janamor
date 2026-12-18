import { readScreenSettingsRow } from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { settings } = await readScreenSettingsRow();
  return Response.json(settings, {
    headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
  });
}
