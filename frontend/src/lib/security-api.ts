/**
 * Gate pass & security register API — the factory gate's paper register,
 * digitised: goods passes, the visitor book and the vehicle book.
 *
 * Reading lists goes through the generic table API (dataClient); only the
 * actions that must be stamped server-side live here.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export type GatePassType = "inward" | "outward_returnable" | "outward_non_returnable";

export interface GatePass {
  id: string;
  pass_no: string;
  pass_type: GatePassType;
  pass_date: string;
  party_type: string | null;
  party_name: string | null;
  reference_type: string | null;
  reference_no: string | null;
  vehicle_no: string | null;
  driver_name: string | null;
  driver_mobile: string | null;
  carried_by: string | null;
  purpose: string | null;
  expected_return_date: string | null;
  status: string;
  gate_out_at: string | null;
  gate_in_at: string | null;
  security_name: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface GatePassItem {
  id: string;
  gate_pass_id: string;
  item_id: string | null;
  description: string;
  uom: string | null;
  qty: string | number;
  returned_qty: string | number;
  remarks: string | null;
}

export interface GatePassDetail {
  pass: GatePass;
  items: GatePassItem[];
}

export interface VisitorLog {
  id: string;
  visit_no: string;
  visitor_name: string;
  mobile: string | null;
  company: string | null;
  purpose: string | null;
  whom_to_meet: string | null;
  department: string | null;
  person_count: number;
  id_card_type: string | null;
  id_card_no: string | null;
  vehicle_no: string | null;
  badge_no: string | null;
  in_at: string | null;
  out_at: string | null;
  status: string;
  security_name: string | null;
  remarks: string | null;
}

export interface VehicleLog {
  id: string;
  log_no: string;
  vehicle_no: string;
  vehicle_type: string | null;
  transporter: string | null;
  driver_name: string | null;
  driver_mobile: string | null;
  purpose: string | null;
  reference_type: string | null;
  reference_no: string | null;
  in_at: string | null;
  out_at: string | null;
  in_km: string | number | null;
  out_km: string | number | null;
  status: string;
  security_name: string | null;
  remarks: string | null;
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

export interface NewGatePass {
  pass_type: GatePassType;
  pass_date: string;
  party_type?: string | null;
  party_name?: string | null;
  reference_type?: string | null;
  reference_no?: string | null;
  vehicle_no?: string | null;
  driver_name?: string | null;
  driver_mobile?: string | null;
  carried_by?: string | null;
  purpose?: string | null;
  expected_return_date?: string | null;
  branch_id?: string | null;
  remarks?: string | null;
  items: { description: string; item_id?: string | null; uom?: string | null; qty: number; remarks?: string | null }[];
}

export async function createGatePass(body: NewGatePass): Promise<GatePassDetail> {
  const r = await apiCall(`/v1/gate-passes`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getGatePass(id: string): Promise<GatePassDetail> {
  const r = await apiCall(`/v1/gate-passes/${encodeURIComponent(id)}`);
  return r.data;
}

export async function gatePassOut(id: string, securityName?: string): Promise<GatePassDetail> {
  const r = await apiCall(`/v1/gate-passes/${encodeURIComponent(id)}/gate-out`, {
    method: "POST",
    body: JSON.stringify({ security_name: securityName || null }),
  });
  return r.data;
}

export async function gatePassIn(
  id: string,
  returns: { id: string; returned_qty: number }[] = [],
  securityName?: string,
): Promise<GatePassDetail> {
  const r = await apiCall(`/v1/gate-passes/${encodeURIComponent(id)}/gate-in`, {
    method: "POST",
    body: JSON.stringify({ returns, security_name: securityName || null }),
  });
  return r.data;
}

export async function checkInVisitor(body: Partial<VisitorLog>): Promise<VisitorLog> {
  const r = await apiCall(`/v1/visitor-logs/in`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function checkOutVisitor(id: string): Promise<VisitorLog> {
  const r = await apiCall(`/v1/visitor-logs/${encodeURIComponent(id)}/out`, { method: "POST" });
  return r.data;
}

export async function checkInVehicle(body: Partial<VehicleLog>): Promise<VehicleLog> {
  const r = await apiCall(`/v1/vehicle-logs/in`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function checkOutVehicle(id: string, outKm?: number | null): Promise<VehicleLog> {
  const r = await apiCall(`/v1/vehicle-logs/${encodeURIComponent(id)}/out`, {
    method: "POST",
    body: JSON.stringify({ out_km: outKm ?? null }),
  });
  return r.data;
}

export const GATE_PASS_TYPES: { value: GatePassType; label: string }[] = [
  { value: "inward", label: "Inward (goods coming in)" },
  { value: "outward_returnable", label: "Outward — returnable" },
  { value: "outward_non_returnable", label: "Outward — non-returnable" },
];
