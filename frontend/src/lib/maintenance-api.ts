/**
 * Maintenance and breakdown log API. The log rows are read through the generic
 * table API; reporting, starting, finishing and signing a job off go through
 * the server so the downtime, parts cost and schedule stay consistent.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface MaintenanceLog {
  id: string;
  log_no: string;
  log_date: string;
  log_type: string;
  asset_id: string | null;
  machine_id: string | null;
  schedule_id: string | null;
  machine_name: string | null;
  department: string | null;
  reported_by_name: string | null;
  reported_at: string | null;
  problem: string | null;
  root_cause: string | null;
  action_taken: string | null;
  preventive_measure: string | null;
  started_at: string | null;
  completed_at: string | null;
  downtime_minutes: number | null;
  parts_cost: string | number;
  labour_cost: string | number;
  technician_name: string | null;
  status: string;
  remarks: string | null;
  created_at: string | null;
}

export interface MaintenancePart {
  id: string;
  item_id: string | null;
  description: string | null;
  uom: string | null;
  qty: string | number;
  unit_cost: string | number;
  requisition_no: string | null;
}

export interface MaintenanceLogDetail {
  log: MaintenanceLog;
  parts: MaintenancePart[];
}

export interface MaintenanceSchedule {
  id: string;
  asset_id: string | null;
  machine_id: string | null;
  title: string;
  task_description: string | null;
  frequency_type: string;
  frequency_value: number;
  last_done_date: string | null;
  next_due_date: string | null;
  responsible_name: string | null;
  is_active: boolean | number;
}

export interface NewMaintenanceLog {
  log_date: string;
  log_type: string;
  asset_id?: string | null;
  machine_id?: string | null;
  schedule_id?: string | null;
  machine_name?: string | null;
  department?: string | null;
  reported_by_name?: string | null;
  problem: string;
  technician_name?: string | null;
  remarks?: string | null;
}

export interface CompleteMaintenanceJob {
  completed_at?: string | null;
  root_cause?: string | null;
  action_taken: string;
  preventive_measure?: string | null;
  downtime_minutes?: number | null;
  labour_cost?: number | null;
  technician_name?: string | null;
  parts?: Array<{
    item_id?: string | null;
    description?: string | null;
    uom?: string | null;
    qty: number;
    unit_cost?: number | null;
    requisition_no?: string | null;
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

export const MAINTENANCE_TYPES = [
  { value: "breakdown", label: "Breakdown" },
  { value: "preventive", label: "Preventive" },
  { value: "repair", label: "Repair" },
  { value: "calibration", label: "Calibration" },
];

export async function createMaintenanceLog(body: NewMaintenanceLog): Promise<MaintenanceLogDetail> {
  const r = await apiCall(`/v1/maintenance-logs`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getMaintenanceLog(id: string): Promise<MaintenanceLogDetail> {
  const r = await apiCall(`/v1/maintenance-logs/${encodeURIComponent(id)}`);
  return r.data;
}

export async function startMaintenanceJob(
  id: string,
  body: { started_at?: string | null; technician_name?: string | null } = {},
): Promise<MaintenanceLogDetail> {
  const r = await apiCall(`/v1/maintenance-logs/${encodeURIComponent(id)}/start`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function completeMaintenanceJob(id: string, body: CompleteMaintenanceJob): Promise<MaintenanceLogDetail> {
  const r = await apiCall(`/v1/maintenance-logs/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function listDueSchedules(asOf?: string): Promise<MaintenanceSchedule[]> {
  const q = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
  const r = await apiCall(`/v1/maintenance-schedules/due${q}`);
  return r.data || [];
}
