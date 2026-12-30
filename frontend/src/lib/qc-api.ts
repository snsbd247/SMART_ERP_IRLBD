/**
 * Quality control API — the QC desk records an inspection with its measured
 * parameters, and the QC manager signs it off in the Digital Approvals inbox.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface QcParameter {
  id: string;
  item_id: string | null;
  parameter_name: string;
  inspection_type: string | null;
  value_type: string;
  uom: string | null;
  min_value: string | number | null;
  max_value: string | number | null;
  spec_text: string | null;
}

export interface QcInspection {
  id: string;
  inspection_no: string;
  inspection_date: string;
  inspection_type: string;
  reference_type: string | null;
  reference_no: string | null;
  item_id: string | null;
  batch_no: string | null;
  uom: string | null;
  inspected_qty: string | number;
  accepted_qty: string | number;
  rejected_qty: string | number;
  rework_qty: string | number;
  result: string;
  rejection_reason: string | null;
  corrective_action: string | null;
  inspector_name: string | null;
  status: string;
  approved_at: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface QcInspectionParam {
  id: string;
  parameter_name: string;
  spec_text: string | null;
  uom: string | null;
  min_value: string | number | null;
  max_value: string | number | null;
  observed_value: string | null;
  result: string;
  remarks: string | null;
}

export interface QcInspectionDetail {
  inspection: QcInspection;
  params: QcInspectionParam[];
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

export interface NewQcInspection {
  inspection_date: string;
  inspection_type: string;
  reference_type?: string | null;
  reference_no?: string | null;
  item_id?: string | null;
  batch_no?: string | null;
  warehouse_id?: string | null;
  uom?: string | null;
  inspected_qty: number;
  accepted_qty?: number;
  rejected_qty?: number;
  rework_qty?: number;
  result: "passed" | "failed" | "conditional";
  rejection_reason?: string | null;
  corrective_action?: string | null;
  inspector_name?: string | null;
  remarks?: string | null;
  params: {
    parameter_id?: string | null;
    parameter_name: string;
    spec_text?: string | null;
    uom?: string | null;
    min_value?: number | null;
    max_value?: number | null;
    observed_value?: string | null;
    result?: "pass" | "fail" | "na";
    remarks?: string | null;
  }[];
}

export const INSPECTION_TYPES = [
  { value: "incoming", label: "Incoming material" },
  { value: "in_process", label: "In-process" },
  { value: "final", label: "Final product" },
  { value: "pre_dispatch", label: "Pre-dispatch" },
];

export async function listQcParameters(itemId?: string | null, inspectionType?: string): Promise<QcParameter[]> {
  const q = new URLSearchParams();
  if (itemId) q.set("item_id", itemId);
  if (inspectionType) q.set("inspection_type", inspectionType);
  const r = await apiCall(`/v1/qc-parameters${q.toString() ? `?${q}` : ""}`);
  return r.data || [];
}

export async function createQcInspection(body: NewQcInspection): Promise<QcInspectionDetail> {
  const r = await apiCall(`/v1/qc-inspections`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getQcInspection(id: string): Promise<QcInspectionDetail> {
  const r = await apiCall(`/v1/qc-inspections/${encodeURIComponent(id)}`);
  return r.data;
}
