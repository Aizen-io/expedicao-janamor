import { authorizeRoles } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { saoPauloInputToIso, toSaoPauloDateKey } from "@/lib/timezone";
import type { DeliveryType, PaymentMethod, RequestStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface JoinedRequest {
  id: string;
  reference_number: string;
  customer_name: string;
  delivery_type: DeliveryType;
  payment_method: PaymentMethod;
  status: RequestStatus;
  delivery_at: string;
  delivered_at: string | null;
  delivery_proof_count: number | null;
}

interface ProofWithRequestRow {
  id: string;
  request_id: string;
  created_at: string;
  shipping_requests: JoinedRequest | JoinedRequest[] | null;
}

export interface DeliveryArchiveItem {
  requestId: string;
  referenceNumber: string;
  customerName: string;
  deliveryType: DeliveryType;
  paymentMethod: PaymentMethod;
  status: RequestStatus;
  deliveryAt: string;
  deliveredAt: string | null;
  photoCount: number;
  lastUploadedAt: string;
}

export async function GET(request: Request) {
  const auth = await authorizeRoles(request, ["delivery", "admin"]);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const todayKey = toSaoPauloDateKey(Date.now());
  const startOfTodayIso = saoPauloInputToIso(`${todayKey}T00:00`);

  // Single relational query: fetches all proofs uploaded today (São Paulo time) by this driver
  // joined with their order summary. At 00:00 São Paulo time, the whole list resets cleanly together.
  const { data, error } = await auth.client
    .from("delivery_proofs")
    .select(
      "id, request_id, created_at, shipping_requests!inner(id, reference_number, customer_name, delivery_type, payment_method, status, delivery_at, delivered_at, delivery_proof_count)",
    )
    .eq("uploaded_by", auth.user.id)
    .gte("created_at", startOfTodayIso)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    logger.error("api/delivery/my-recent", "Failed to load driver daily archive", error, {
      userId: auth.user.id,
    });
    return Response.json({ error: "ARCHIVE_LOAD_FAILED" }, { status: 500 });
  }

  const byRequest = new Map<string, DeliveryArchiveItem>();

  for (const row of (data as unknown as ProofWithRequestRow[] | null) ?? []) {
    const joined = Array.isArray(row.shipping_requests)
      ? row.shipping_requests[0]
      : row.shipping_requests;
    if (!joined) continue;

    if (!byRequest.has(joined.id)) {
      byRequest.set(joined.id, {
        requestId: joined.id,
        referenceNumber: joined.reference_number,
        customerName: joined.customer_name,
        deliveryType: joined.delivery_type,
        paymentMethod: joined.payment_method,
        status: joined.status,
        deliveryAt: joined.delivery_at,
        deliveredAt: joined.delivered_at,
        photoCount: Math.max(1, joined.delivery_proof_count ?? 1),
        lastUploadedAt: row.created_at,
      });
    }
  }

  return Response.json(
    {
      dayKey: todayKey,
      items: Array.from(byRequest.values()),
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
      },
    },
  );
}
