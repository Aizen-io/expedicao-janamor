import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

export async function recordOrderEvent(params: {
  requestId: string;
  action: string;
  profile: Profile | null;
  details?: Record<string, unknown>;
}) {
  if (!supabase || !params.profile) return;
  try {
    const { error } = await supabase.from("order_events").insert({
      request_id: params.requestId,
      action: params.action,
      actor_id: params.profile.id,
      actor_name: params.profile.full_name,
      actor_email: params.profile.email,
      details: params.details ?? {},
    });
    if (error) {
      logger.warn("orderEvents", "Could not record order event", {
        action: params.action,
        message: error.message,
      });
    }
  } catch {
    // Audit logging should never block user workflow.
  }
}
