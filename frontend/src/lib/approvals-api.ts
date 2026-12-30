/**
 * Digital approval API — one inbox for every document waiting for approval.
 *
 * Approving here calls the backend's generic endpoint, which forwards to the
 * module's own approve() so all existing side effects still run.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";
const ROOT = "/v1/approvals";

export interface ApprovalModule {
  key: string;
  label: string;
  can_approve: boolean;
}

export interface PendingDoc {
  entity_type: string;
  entity_label: string;
  id: string;
  doc_no: string | null;
  doc_date: string | null;
  amount: string | number | null;
  extra: string | null;
  status: string | null;
  party: string | null;
  requested_by: string | null;
}

export interface PendingResult {
  counts: Record<string, number>;
  total: number;
  items: PendingDoc[];
}

export interface ApprovalLogRow {
  id: string;
  entity_type: string;
  entity_label: string;
  entity_id: string;
  entity_no: string | null;
  actor_name: string | null;
  action: string;
  before_status: string | null;
  after_status: string | null;
  note: string | null;
  evidence: string | null;
  has_signature: boolean;
  ip: string | null;
  created_at: string | null;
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

export async function listApprovalModules(): Promise<ApprovalModule[]> {
  const r = await apiCall(`${ROOT}/modules`);
  return r.data || [];
}

export async function listPendingApprovals(module?: string): Promise<PendingResult> {
  const q = module ? `?module=${encodeURIComponent(module)}` : "";
  const r = await apiCall(`${ROOT}/pending${q}`);
  return r.data || { counts: {}, total: 0, items: [] };
}

export async function approvalCounts(): Promise<{ counts: Record<string, number>; total: number }> {
  const r = await apiCall(`${ROOT}/counts`);
  return r.data || { counts: {}, total: 0 };
}

export async function approvalHistory(params: { entity_type?: string; entity_id?: string; limit?: number } = {}): Promise<ApprovalLogRow[]> {
  const q = new URLSearchParams();
  if (params.entity_type) q.set("entity_type", params.entity_type);
  if (params.entity_id) q.set("entity_id", params.entity_id);
  if (params.limit) q.set("limit", String(params.limit));
  const r = await apiCall(`${ROOT}/history?${q.toString()}`);
  return r.data || [];
}

export async function decideApproval(
  entityType: string,
  id: string,
  action: "approve" | "reject",
  body: { note?: string; pin?: string } = {},
): Promise<{ status: string; evidence: string }> {
  const r = await apiCall(`${ROOT}/${encodeURIComponent(entityType)}/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return r.data;
}

export async function approvalSettings(): Promise<{ has_pin: boolean; has_signature: boolean }> {
  const r = await apiCall(`${ROOT}/me`);
  return r.data || { has_pin: false, has_signature: false };
}

export async function setApprovalPin(pin: string, password: string): Promise<void> {
  await apiCall(`${ROOT}/pin`, { method: "POST", body: JSON.stringify({ pin, password }) });
}

export async function clearApprovalPin(password: string): Promise<void> {
  await apiCall(`${ROOT}/pin/clear`, { method: "POST", body: JSON.stringify({ password }) });
}

export async function uploadSignature(file: File): Promise<void> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${API_BASE}${ROOT}/signature`, {
    method: "POST",
    headers: { ...getLaravelAuthHeaders() }, // no Content-Type: the browser sets the boundary
    body: fd,
  });
  const json = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
}

/** The signature image as a blob URL; the caller revokes it. */
export async function fetchSignatureUrl(userId?: string): Promise<string | null> {
  const res = await fetch(`${API_BASE}${ROOT}/signature${userId ? `/${userId}` : ""}`, {
    headers: { ...getLaravelAuthHeaders() },
  });
  if (!res.ok) return null;
  return URL.createObjectURL(await res.blob());
}
