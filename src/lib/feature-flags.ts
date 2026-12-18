/**
 * Centralized feature flags for safe incremental rollouts and developer toggles.
 * Read from NEXT_PUBLIC_* env vars with safe production defaults.
 */
export const featureFlags = {
  /** Use Stale-While-Revalidate client cache for instant route switching. */
  enableClientSwrCache: process.env.NEXT_PUBLIC_DISABLE_SWR_CACHE !== "true",

  /** Forward uncaught client errors to POST /api/logs for server-side visibility. */
  enableRemoteErrorLogging: process.env.NEXT_PUBLIC_DISABLE_REMOTE_LOGS !== "true",

  /** Ready-to-enable flag for upcoming WebP order photo attachments via Supabase Storage. */
  enableOrderPhotoUploads: process.env.NEXT_PUBLIC_ENABLE_ORDER_PHOTOS === "true",
} as const;

export type FeatureFlagName = keyof typeof featureFlags;
