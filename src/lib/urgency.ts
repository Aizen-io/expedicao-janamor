import type { RequestStatus } from "@/lib/types";

export type Urgency = "normal" | "soon" | "overdue" | "ready" | "completed";

export function getUrgency(
  deliveryAt: string,
  status: RequestStatus,
  now = Date.now(),
  warningMinutes = 30,
): Urgency {
  if (status === "entregue" || status === "cancelado") return "completed";
  if (status === "pronto") return "ready";
  const difference = new Date(deliveryAt).getTime() - now;
  if (difference <= 0) return "overdue";
  if (difference <= warningMinutes * 60 * 1000) return "soon";
  return "normal";
}

export function timeRemaining(deliveryAt: string, now = Date.now()) {
  const difference = new Date(deliveryAt).getTime() - now;
  const absoluteMinutes = Math.max(0, Math.ceil(Math.abs(difference) / 60000));
  const hours = Math.floor(absoluteMinutes / 60);
  const minutes = absoluteMinutes % 60;
  return { difference, hours, minutes };
}
