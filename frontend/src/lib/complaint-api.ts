/**
 * Customer complaints: logging a call, carrying it forward with follow-ups and
 * putting the corrective action up for sign-off.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

export interface Complaint {
  id: string;
  complaint_no: string;
  complaint_date: string;
  customer_id: string | null;
  customer_name: string | null;
  contact_person: string | null;
  contact_phone: string | null;
  channel: string;
  category: string;
  severity: string;
  item_description: string | null;
  challan_no: string | null;
  invoice_no: string | null;
  qty_affected: number | string;
  description: string | null;
  assigned_to_name: string | null;
  root_cause: string | null;
  corrective_action: string | null;
  preventive_action: string | null;
  compensation_amount: number | string;
  replacement_qty: number | string;
  credit_note_no: string | null;
  resolved_date: string | null;
  satisfaction_rating: number | null;
  status: string;
  decision_note: string | null;
  closed_at: string | null;
  created_at?: string;
}

export interface ComplaintFollowUp {
  id: string;
  complaint_id: string;
  action_date: string;
  action_by_name: string | null;
  action_taken: string;
  next_step: string | null;
  next_follow_up_date: string | null;
}

export interface ComplaintDetail {
  complaint: Complaint;
  followups: ComplaintFollowUp[];
}

export interface NewComplaint {
  complaint_date?: string;
  customer_id?: string | null;
  customer_name?: string | null;
  contact_person?: string | null;
  contact_phone?: string | null;
  channel?: string;
  category?: string;
  severity?: string;
  item_id?: string | null;
  item_description?: string | null;
  challan_no?: string | null;
  invoice_no?: string | null;
  qty_affected?: number | null;
  description: string;
  assigned_to_name?: string | null;
}

export interface NewFollowUp {
  action_date?: string;
  action_taken: string;
  next_step?: string | null;
  next_follow_up_date?: string | null;
}

export interface ResolveComplaint {
  root_cause: string;
  corrective_action: string;
  preventive_action?: string | null;
  compensation_amount?: number | null;
  replacement_qty?: number | null;
  credit_note_no?: string | null;
  resolved_date?: string | null;
  satisfaction_rating?: number | null;
}

export interface ComplaintSummary {
  by_status: Record<string, number>;
  by_category: Record<string, number>;
  open_high: number;
  compensation: number;
}

export const COMPLAINT_CHANNELS = ["phone", "email", "visit", "whatsapp", "other"];
export const COMPLAINT_CATEGORIES = ["quality", "delivery", "billing", "service", "packaging", "other"];
export const COMPLAINT_SEVERITIES = ["low", "medium", "high"];

const apiCall = async (path: string, options: RequestInit = {}) => {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...getLaravelAuthHeaders(),
      ...(options.headers || {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errors = payload?.errors ? Object.values(payload.errors).flat().join(" ") : "";
    throw new Error(errors || payload?.message || `Request failed (${response.status})`);
  }

  return payload;
};

export const createComplaint = async (payload: NewComplaint): Promise<ComplaintDetail> => {
  const res = await apiCall("/v1/complaints", { method: "POST", body: JSON.stringify(payload) });
  return res.data;
};

export const getComplaint = async (id: string): Promise<ComplaintDetail> => {
  const res = await apiCall(`/v1/complaints/${id}`);
  return res.data;
};

export const addComplaintFollowUp = async (id: string, payload: NewFollowUp): Promise<ComplaintDetail> => {
  const res = await apiCall(`/v1/complaints/${id}/followups`, { method: "POST", body: JSON.stringify(payload) });
  return res.data;
};

export const resolveComplaint = async (id: string, payload: ResolveComplaint): Promise<ComplaintDetail> => {
  const res = await apiCall(`/v1/complaints/${id}/resolve`, { method: "POST", body: JSON.stringify(payload) });
  return res.data;
};

export const getComplaintSummary = async (): Promise<ComplaintSummary> => {
  const res = await apiCall("/v1/complaints/summary");
  return res.data;
};
