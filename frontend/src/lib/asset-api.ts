/**
 * Fixed asset register API. Assets themselves are kept through the generic
 * table API; moving, disposing and depreciating go through the server so the
 * register and the accumulated depreciation stay consistent.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface FixedAsset {
  id: string;
  asset_code: string;
  asset_name: string;
  category_id: string | null;
  asset_type: string | null;
  serial_no: string | null;
  model_no: string | null;
  manufacturer: string | null;
  purchase_date: string | null;
  supplier_name: string | null;
  purchase_cost: string | number;
  salvage_value: string | number;
  accumulated_depreciation: string | number;
  depreciation_rate: string | number | null;
  location: string | null;
  department: string | null;
  custodian_name: string | null;
  condition: string;
  status: string;
  disposal_date: string | null;
  disposal_value: string | number | null;
  disposal_reason: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface AssetMovement {
  id: string;
  movement_type: string;
  movement_date: string;
  from_location: string | null;
  to_location: string | null;
  from_custodian: string | null;
  to_custodian: string | null;
  amount: string | number | null;
  reason: string | null;
}

export interface AssetDepreciationEntry {
  id: string;
  run_no: string | null;
  period_start: string;
  period_end: string;
  opening_value: string | number;
  depreciation_amount: string | number;
  closing_value: string | number;
}

export interface FixedAssetDetail {
  asset: FixedAsset;
  movements: AssetMovement[];
  depreciation: AssetDepreciationEntry[];
}

export interface AssetSummaryRow {
  category: string;
  asset_count: number;
  cost: string | number;
  depreciation: string | number;
  written_down_value: string | number;
}

export interface DepreciationRunResult {
  run_no: string;
  period_start: string;
  period_end: string;
  months: number;
  assets_charged: number;
  assets_skipped: number;
  total_depreciation: number;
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

export const ASSET_CONDITIONS = ["good", "needs_repair", "under_repair", "scrap"];

export async function getFixedAsset(id: string): Promise<FixedAssetDetail> {
  const r = await apiCall(`/v1/fixed-assets/${encodeURIComponent(id)}`);
  return r.data;
}

export async function transferAsset(
  id: string,
  body: { movement_date: string; to_location?: string | null; to_custodian?: string | null; department?: string | null; reference_no?: string | null; reason?: string | null },
): Promise<FixedAssetDetail> {
  const r = await apiCall(`/v1/fixed-assets/${encodeURIComponent(id)}/transfer`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function disposeAsset(
  id: string,
  body: { disposal_date: string; disposal_value?: number | null; disposal_reason?: string | null; status: "disposed" | "written_off" },
): Promise<FixedAssetDetail> {
  const r = await apiCall(`/v1/fixed-assets/${encodeURIComponent(id)}/dispose`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function runDepreciation(body: { period_start: string; period_end: string; branch_id?: string | null }): Promise<DepreciationRunResult> {
  const r = await apiCall(`/v1/asset-depreciation/run`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getAssetSummary(): Promise<AssetSummaryRow[]> {
  const r = await apiCall(`/v1/fixed-assets/summary`);
  return r.data || [];
}
