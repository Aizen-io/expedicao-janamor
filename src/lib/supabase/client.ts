import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  url && anonKey && url.startsWith("https://") && !url.includes("your-project"),
);

export const supabase = isSupabaseConfigured
  ? createBrowserClient(url as string, anonKey as string)
  : null;
