/**
 * Notice board and office notes. The board itself is read through this client
 * (not the generic table API) because each row carries the signed-in person's
 * own read receipt.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

export interface Notice {
  id: string;
  notice_no: string;
  notice_date: string;
  title: string;
  body: string | null;
  category: string;
  priority: string;
  audience: string;
  department: string | null;
  publish_from: string | null;
  publish_until: string | null;
  is_pinned: boolean | number;
  ack_required: boolean | number;
  attachment_url: string | null;
  status: string;
  published_by_name: string | null;
  acknowledged?: boolean;
  created_at?: string;
}

export interface NoticeAck {
  id: string;
  notice_id: string;
  person_name: string | null;
  acknowledged_at: string | null;
  remarks: string | null;
}

export interface NoticeDetail {
  notice: Notice;
  acknowledgements: NoticeAck[];
}

export interface OfficeNote {
  id: string;
  note_no: string;
  note_date: string;
  subject: string;
  body: string | null;
  note_type: string;
  from_name: string | null;
  to_name: string | null;
  department: string | null;
  reference_no: string | null;
  status: string;
  decision_note: string | null;
  approved_at: string | null;
  created_at?: string;
}

export interface NewNotice {
  notice_date?: string;
  title: string;
  body?: string | null;
  category?: string;
  priority?: string;
  audience?: string;
  department?: string | null;
  publish_from?: string | null;
  publish_until?: string | null;
  is_pinned?: boolean;
  ack_required?: boolean;
  attachment_url?: string | null;
  status?: string;
}

export interface NewOfficeNote {
  note_date?: string;
  subject: string;
  body?: string | null;
  note_type?: string;
  from_name?: string | null;
  to_name?: string | null;
  department?: string | null;
  reference_no?: string | null;
  attachment_url?: string | null;
}

export const NOTICE_CATEGORIES = ["general", "hr", "safety", "holiday", "policy", "urgent"];
export const NOTICE_PRIORITIES = ["normal", "high", "urgent"];
export const NOTE_TYPES = ["note", "memo", "instruction", "explanation"];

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

export const getNoticeBoard = async (): Promise<{ items: Notice[]; pending_ack: number }> => {
  const res = await apiCall("/v1/notices/board");
  return { items: res.data?.items || [], pending_ack: res.data?.pending_ack || 0 };
};

export const createNotice = async (payload: NewNotice): Promise<NoticeDetail> => {
  const res = await apiCall("/v1/notices", { method: "POST", body: JSON.stringify(payload) });
  return res.data;
};

export const getNotice = async (id: string): Promise<NoticeDetail> => {
  const res = await apiCall(`/v1/notices/${id}`);
  return res.data;
};

export const setNoticeStatus = async (id: string, status: string): Promise<NoticeDetail> => {
  const res = await apiCall(`/v1/notices/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
  return res.data;
};

export const acknowledgeNotice = async (id: string, remarks?: string): Promise<NoticeDetail> => {
  const res = await apiCall(`/v1/notices/${id}/acknowledge`, {
    method: "POST",
    body: JSON.stringify({ remarks: remarks || null }),
  });
  return res.data;
};

export const createOfficeNote = async (payload: NewOfficeNote): Promise<OfficeNote> => {
  const res = await apiCall("/v1/office-notes", { method: "POST", body: JSON.stringify(payload) });
  return res.data;
};
