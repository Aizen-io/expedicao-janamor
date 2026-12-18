export type Language = "pt" | "en";
export type UserRole = "employee" | "admin" | "delivery" | "screen";
export type DeliveryType =
  | "pedido_onibus"
  | "pedido_transportadora"
  | "pedido_loja"
  | "pendencia";
export type TransportPhase = "OTHER" | "SAME" | "CARRIER";
export type PaymentMethod = "dinheiro" | "boleto" | "pix";
export type RequestStatus =
  | "solicitado"
  | "confirmado"
  | "em_separacao"
  | "pronto"
  | "entregue"
  | "cancelado";

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  created_at: string;
}

export type AlertAudience = "employees" | "screen" | "all";
export type AlertSeverity = "info" | "warning" | "critical";

export interface BroadcastAlert {
  id: string;
  message: string;
  audience: AlertAudience;
  severity: AlertSeverity;
  active: boolean;
  created_by: string | null;
  creator_name: string;
  created_at: string;
  expires_at: string | null;
}

export interface OrderEvent {
  id: string;
  request_id: string;
  action: string;
  actor_id: string | null;
  actor_name: string;
  actor_email: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface DeliveryProofItem {
  id: string;
  request_id: string;
  storage_path: string;
  uploaded_by: string | null;
  uploader_name: string;
  uploader_email: string | null;
  created_at: string;
  signedUrl?: string;
}

export interface ShippingRequest {
  id: string;
  reference_number: string;
  customer_name: string;
  payment_method: PaymentMethod;
  delivery_type: DeliveryType;
  transport_phase: TransportPhase;
  status: RequestStatus;
  requested_by: string | null;
  requester_name: string;
  requested_at: string;
  delivery_at: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  delivered_at: string | null;
  delivered_by: string | null;
  delivery_proof_path: string | null;
  delivery_proof_count?: number;
  delivery_proof_uploaded_at: string | null;
  delivery_proof_uploaded_by: string | null;
  delivery_proof_uploader_name: string | null;
  delivery_proof_uploader_email: string | null;
  notes: string | null;
  updated_at: string;
}

export interface RequestInput {
  reference_number: string;
  customer_name: string;
  payment_method: PaymentMethod;
  delivery_type: DeliveryType;
  transport_phase: TransportPhase;
  delivery_at: string;
  notes?: string;
}

export const deliveryTypes: DeliveryType[] = [
  "pedido_onibus",
  "pedido_transportadora",
  "pedido_loja",
  "pendencia",
];

export const transportPhases: TransportPhase[] = ["OTHER", "SAME", "CARRIER"];
export const paymentMethods: PaymentMethod[] = ["dinheiro", "boleto", "pix"];
export const requestStatuses: RequestStatus[] = [
  "solicitado",
  "confirmado",
  "em_separacao",
  "pronto",
  "entregue",
  "cancelado",
];
