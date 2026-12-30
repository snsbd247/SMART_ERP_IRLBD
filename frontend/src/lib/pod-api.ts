/**
 * Proof of delivery API. The rows are read through the generic table API;
 * recording a delivery and confirming it go through the server so the
 * quantities are checked against the challan.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface DeliveryProof {
  id: string;
  pod_no: string;
  delivery_date: string;
  challan_no: string | null;
  customer_id: string | null;
  customer_name: string | null;
  delivery_address: string | null;
  received_by_name: string;
  received_by_designation: string | null;
  received_by_phone: string | null;
  received_at: string | null;
  delivered_qty: string | number;
  shortage_qty: string | number;
  damaged_qty: string | number;
  driver_name: string | null;
  vehicle_no: string | null;
  signature_path: string | null;
  photo_path: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  location_text: string | null;
  status: string;
  dispute_reason: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface DeliveryProofItem {
  id: string;
  item_id: string | null;
  description: string | null;
  uom: string | null;
  challan_qty: string | number;
  received_qty: string | number;
  shortage_qty: string | number;
  damaged_qty: string | number;
  remarks: string | null;
}

export interface DeliveryProofDetail {
  proof: DeliveryProof;
  items: DeliveryProofItem[];
}

export interface PendingChallan {
  dc_number: string;
  dc_date: string | null;
  qty: string | number;
  customer_id: string | null;
}

export interface NewDeliveryProof {
  delivery_date: string;
  challan_no?: string | null;
  challan_id?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  delivery_address?: string | null;
  received_by_name: string;
  received_by_designation?: string | null;
  received_by_phone?: string | null;
  received_at?: string | null;
  driver_name?: string | null;
  vehicle_no?: string | null;
  signature_path?: string | null;
  photo_path?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  location_text?: string | null;
  remarks?: string | null;
  items: Array<{
    item_id?: string | null;
    description?: string | null;
    uom?: string | null;
    challan_qty: number;
    received_qty: number;
    damaged_qty?: number | null;
    remarks?: string | null;
  }>;
}

async function apiCall(url: string, options: RequestInit = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...getLaravelAuthHeaders(), ...(options.headers || {}) },
  });
  const json = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  if (!res.ok) {
    const validationMessages =
      json?.errors && typeof json.errors === "object" && !Array.isArray(json.errors)
        ? Object.entries(json.errors).flatMap(([field, value]) =>
            Array.isArray(value) ? value.map((v) => `${field}: ${v}`) : [`${field}: ${String(value)}`])
        : [];
    throw new Error([json.message || `HTTP ${res.status}`, ...validationMessages].filter(Boolean).join("\n"));
  }
  return json;
}

export async function createDeliveryProof(body: NewDeliveryProof): Promise<DeliveryProofDetail> {
  const r = await apiCall(`/v1/delivery-proofs`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getDeliveryProof(id: string): Promise<DeliveryProofDetail> {
  const r = await apiCall(`/v1/delivery-proofs/${encodeURIComponent(id)}`);
  return r.data;
}

export async function listPendingChallans(): Promise<PendingChallan[]> {
  const r = await apiCall(`/v1/delivery-proofs/pending-challans`);
  return r.data || [];
}
