import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";
const ROOT = "/v1/production-module";

async function apiCall(url: string, options: RequestInit = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...getLaravelAuthHeaders(), ...(options.headers || {}) },
  });
  const json = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  if (!res.ok) {
    // An array of errors is a per-row import report; the caller renders it itself.
    const validationMessages = json?.errors && typeof json.errors === "object" && !Array.isArray(json.errors)
      ? Object.entries(json.errors).flatMap(([field, value]) =>
          Array.isArray(value) ? value.map((v) => `${field}: ${v}`) : [`${field}: ${String(value)}`])
      : [];
    const err = new Error([json.message || `HTTP ${res.status}`, ...validationMessages].filter(Boolean).join("\n"));
    (err as Error & { errors?: unknown }).errors = json?.errors;
    throw err;
  }
  return json;
}

const qs = (params?: Record<string, unknown>) => {
  if (!params) return "";
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") sp.append(k, String(v));
  });
  const s = sp.toString();
  return s ? `?${s}` : "";
};

/* ── Types ─────────────────────────────────────────────────────────── */

export type MachineClass = "moulding" | "printing";
export type MachineType = "ebm" | "ibm" | "injection" | "printing";
export type StageType = "moulding" | "printing";
export type DocStatus = "draft" | "approved" | "cancelled";

export interface ProdSection {
  id: string; code: string; name: string; branch_id: string | null;
  is_active: boolean; notes: string | null;
}

export interface ProdShift {
  id: string; code: string; name: string;
  start_time: string | null; end_time: string | null; is_active: boolean;
}

export interface ProdMachine {
  id: string; code: string; name: string;
  machine_class: MachineClass; machine_type: MachineType;
  section_id: string | null; branch_id: string | null; status: string;
  section?: ProdSection | null;
}

export interface ProdMould {
  id: string; code: string; name: string;
  ownership: "own" | "customer"; customer_id: string | null;
  cavity_count: number; product_id: string | null; status: string;
  customer?: { id: string; name: string } | null;
  product?: { id: string; item_name: string; item_code: string } | null;
  machines?: ProdMachine[];
}

export interface ProdIncharge {
  id: string; section_id: string; shift_id: string; user_id: string;
  effective_from: string | null; effective_to: string | null; is_active: boolean;
  section?: ProdSection | null; shift?: ProdShift | null;
  user?: { id: string; name: string | null; username: string | null } | null;
}

export interface ProdCycleTime {
  id: string; machine_id: string | null; mould_id: string | null; product_id: string | null;
  cycle_seconds: number; cavity_override: number | null; is_active: boolean;
  pieces_per_minute?: number; pieces_per_hour?: number;
  machine?: ProdMachine | null; mould?: ProdMould | null;
  product?: { id: string; item_name: string } | null;
}

export interface ProdRouteStage {
  id?: string; route_id?: string; seq: number; stage_type: StageType;
  input_item_id: string | null; output_item_id: string | null;
  bom_id: string | null; is_final: boolean;
  input_item?: { item_name: string } | null;
  output_item?: { item_name: string } | null;
}

export interface ProdRoute {
  id: string; name: string; product_id: string | null; is_active: boolean;
  product?: { id: string; item_name: string; item_code: string } | null;
  stages?: ProdRouteStage[];
}

export interface ProdEntryLine {
  id?: string; entry_id?: string;
  machine_id: string | null; mould_id: string | null;
  route_id: string | null; route_stage_id: string | null;
  input_item_id: string | null; output_item_id: string | null;
  quantity_good: number; quantity_reject: number;
  running_minutes: number; downtime_minutes: number;
  cycle_seconds: number | null; cavity_count: number | null;
  target_qty: number | null; efficiency_pct: number | null;
  qty_handed_over: number; is_final_stage: boolean; remarks: string | null;
  machine?: ProdMachine | null; mould?: ProdMould | null;
  output_item?: { item_name: string; item_code: string } | null;
}

export interface ProdEntry {
  id: string; entry_no: string; entry_date: string;
  shift_id: string | null; section_id: string | null;
  stage_type: StageType; status: DocStatus;
  branch_id: string | null; created_by: string | null;
  approved_by: string | null; approved_at: string | null; notes: string | null;
  lines?: ProdEntryLine[];
  shift?: ProdShift | null; section?: ProdSection | null;
}

/** A shift-entry line still waiting to be handed over (printing or store). */
export interface PendingLine extends ProdEntryLine {
  id: string;
  pending_qty: number;
  entry?: {
    id: string; entry_no: string; entry_date: string; stage_type: StageType;
    shift?: ProdShift | null; section?: ProdSection | null;
  } | null;
}

export interface ProdReceiptLine {
  id?: string; receipt_id?: string; entry_line_id: string;
  product_id: string | null; qty_sent: number; qty_received: number;
  qty_shortage: number; material_cost: number | null; unit_cost: number | null;
  remarks: string | null;
  product?: { item_name: string; item_code: string } | null;
  entry_line?: ProdEntryLine | null;
}

export interface ProdReceipt {
  id: string; receipt_no: string; receipt_type: "printing" | "store";
  receipt_date: string; shift_id: string | null;
  from_section_id: string | null; to_section_id: string | null;
  warehouse_id: string | null; status: DocStatus;
  created_by: string | null; approved_by: string | null; approved_at: string | null;
  lines?: ProdReceiptLine[];
  from_section?: ProdSection | null; to_section?: ProdSection | null;
}

/** Index endpoints return either a plain array or a Laravel paginator in `data`. */
function unwrapList<T>(json: any): T[] {
  const d = json?.data;
  if (Array.isArray(d)) return d as T[];
  if (d && Array.isArray(d.data)) return d.data as T[];
  return [];
}

/* ── Generic CRUD factory ──────────────────────────────────────────── */

function crud<T>(path: string) {
  return {
    list: async (params?: Record<string, unknown>) => {
      const json = await apiCall(`${ROOT}/${path}${qs(params)}`);
      return unwrapList<T>(json);
    },
    get: async (id: string) => {
      const json = await apiCall(`${ROOT}/${path}/${id}`);
      return (json.data ?? json) as T;
    },
    create: async (payload: Partial<T> | Record<string, unknown>) => {
      const json = await apiCall(`${ROOT}/${path}`, { method: "POST", body: JSON.stringify(payload) });
      return (json.data ?? json) as T;
    },
    update: async (id: string, payload: Partial<T> | Record<string, unknown>) => {
      const json = await apiCall(`${ROOT}/${path}/${id}`, { method: "PUT", body: JSON.stringify(payload) });
      return (json.data ?? json) as T;
    },
    remove: async (id: string) => { await apiCall(`${ROOT}/${path}/${id}`, { method: "DELETE" }); },
  };
}

/* ── API ───────────────────────────────────────────────────────────── */

export type ImportKind = "machines" | "moulds" | "cycle-times";

export const productionApi = {
  sections: crud<ProdSection>("sections"),
  shifts: crud<ProdShift>("shifts"),
  machines: crud<ProdMachine>("machines"),
  moulds: crud<ProdMould>("moulds"),
  incharges: {
    ...crud<ProdIncharge>("incharges"),
    /** Minimal active-user list for the in-charge picker. */
    users: async () => {
      const json = await apiCall(`${ROOT}/incharges/users`);
      return unwrapList<{ id: string; name: string; username: string }>(json);
    },
    mine: async (shiftId?: string) => {
      const json = await apiCall(`${ROOT}/incharges/mine${qs({ shift_id: shiftId })}`);
      return unwrapList<ProdIncharge>(json);
    },
  },
  cycleTimes: {
    ...crud<ProdCycleTime>("cycle-times"),
    lookup: async (params: { machine_id?: string; mould_id?: string; product_id?: string }) => {
      const json = await apiCall(`${ROOT}/cycle-times/lookup${qs(params)}`);
      return (json.data ?? null) as { cycle_seconds: number; cavity: number; pieces_per_minute: number } | null;
    },
  },
  routes: {
    ...crud<ProdRoute>("routes"),
    resolve: async (params: { product_id?: string; machine_id?: string; stage_type?: StageType }) => {
      const json = await apiCall(`${ROOT}/routes/resolve${qs(params)}`);
      return (json.data ?? null) as { route: ProdRoute; stage: ProdRouteStage } | null;
    },
  },
  entries: {
    ...crud<ProdEntry>("entries"),
    approve: async (id: string) => {
      const json = await apiCall(`${ROOT}/entries/${id}/approve`, { method: "POST" });
      return (json.data ?? json) as ProdEntry;
    },
    cancel: async (id: string) => {
      const json = await apiCall(`${ROOT}/entries/${id}/cancel`, { method: "POST" });
      return (json.data ?? json) as ProdEntry;
    },
  },
  receipts: {
    ...crud<ProdReceipt>("receipts"),
    pending: async (type: "printing" | "store", params?: Record<string, unknown>) => {
      const json = await apiCall(`${ROOT}/receipts/pending${qs({ type, ...(params || {}) })}`);
      return unwrapList<PendingLine>(json);
    },
    approve: async (id: string) => {
      const json = await apiCall(`${ROOT}/receipts/${id}/approve`, { method: "POST" });
      return (json.data ?? json) as ProdReceipt;
    },
    cancel: async (id: string) => {
      const json = await apiCall(`${ROOT}/receipts/${id}/cancel`, { method: "POST" });
      return (json.data ?? json) as ProdReceipt;
    },
  },
  /** CSV import of master data (machines, moulds, cycle times). */
  imports: {
    template: async (kind: ImportKind) => {
      const json = await apiCall(`${ROOT}/import/${kind}/template`);
      return ((json.data?.headers ?? []) as string[]);
    },
    upload: async (kind: ImportKind, rows: Record<string, string>[]) => {
      const json = await apiCall(`${ROOT}/import/${kind}`, {
        method: "POST",
        body: JSON.stringify({ rows }),
      });
      return (json.data ?? json) as { imported: number };
    },
  },
  reports: {
    daily: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/daily${qs(p)}`).then((j) => j.data || []),
    byMachine: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/by-machine${qs(p)}`).then((j) => j.data || []),
    byMould: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/by-mould${qs(p)}`).then((j) => j.data || []),
    byShift: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/by-shift${qs(p)}`).then((j) => j.data || []),
    pendingBalance: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/pending-balance${qs(p)}`).then((j) => j.data || []),
    consumption: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/consumption${qs(p)}`).then((j) => j.data || []),
    storeReceipts: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/store-receipts${qs(p)}`).then((j) => j.data || []),
    rejection: (p?: Record<string, unknown>) => apiCall(`${ROOT}/reports/rejection${qs(p)}`).then((j) => j.data || []),
  },
};
