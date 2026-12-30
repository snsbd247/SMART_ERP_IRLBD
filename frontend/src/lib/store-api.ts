/**
 * Store requisition & issue slip API — a section asks the store for material,
 * the requisition is approved in the Digital Approvals inbox, and the store
 * issues against it. Issuing posts the stock out server-side.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface StoreRequisition {
  id: string;
  req_no: string;
  req_date: string;
  department: string | null;
  requested_by_name: string | null;
  warehouse_id: string | null;
  purpose: string | null;
  required_by: string | null;
  status: string;
  approved_at: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface StoreRequisitionItem {
  id: string;
  requisition_id: string;
  item_id: string;
  description: string | null;
  uom: string | null;
  requested_qty: string | number;
  approved_qty: string | number;
  issued_qty: string | number;
  remarks: string | null;
}

export interface StoreIssue {
  id: string;
  issue_no: string;
  issue_date: string;
  warehouse_id: string;
  issued_to: string | null;
  status: string;
  remarks: string | null;
}

export interface StoreRequisitionDetail {
  requisition: StoreRequisition;
  items: StoreRequisitionItem[];
  issues: StoreIssue[];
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

export interface NewStoreRequisition {
  req_date: string;
  department?: string | null;
  warehouse_id?: string | null;
  purpose?: string | null;
  required_by?: string | null;
  remarks?: string | null;
  items: { item_id: string; description?: string | null; uom?: string | null; requested_qty: number; remarks?: string | null }[];
}

export async function createStoreRequisition(body: NewStoreRequisition): Promise<StoreRequisitionDetail> {
  const r = await apiCall(`/v1/store-requisitions`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getStoreRequisition(id: string): Promise<StoreRequisitionDetail> {
  const r = await apiCall(`/v1/store-requisitions/${encodeURIComponent(id)}`);
  return r.data;
}

export async function issueStoreRequisition(
  id: string,
  body: {
    issue_date: string;
    warehouse_id: string;
    issued_to?: string | null;
    remarks?: string | null;
    lines: { requisition_item_id: string; qty: number; unit_cost?: number | null; remarks?: string | null }[];
  },
): Promise<{ issue: StoreIssue; requisition: StoreRequisitionDetail }> {
  const r = await apiCall(`/v1/store-requisitions/${encodeURIComponent(id)}/issue`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return r.data;
}
