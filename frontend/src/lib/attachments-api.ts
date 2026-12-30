/**
 * Attachments API — scanned documents linked to any record.
 *
 * Files live on the backend's private disk, so a download has to go through the
 * authenticated route and cannot be a plain <a href>. openAttachment() fetches
 * the bytes with the auth header and hands the browser a blob URL instead.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";
const ROOT = "/v1/attachments";

export interface AttachmentRow {
  id: string;
  entity_type: string;
  entity_id: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  is_image: boolean;
  note: string | null;
  uploaded_by: string | null;
  uploaded_by_name: string | null;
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

export async function listAttachments(entityType: string, entityId: string): Promise<AttachmentRow[]> {
  const q = new URLSearchParams({ entity_type: entityType, entity_id: entityId });
  const json = await apiCall(`${ROOT}?${q.toString()}`);
  return (json?.data ?? []) as AttachmentRow[];
}

/** How many files each record has, for list screens: { [entityId]: count }. */
export async function attachmentCounts(entityType: string, ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  const q = new URLSearchParams({ entity_type: entityType, ids: ids.slice(0, 500).join(",") });
  const json = await apiCall(`${ROOT}/counts?${q.toString()}`);
  return (json?.data ?? {}) as Record<string, number>;
}

export async function uploadAttachment(
  entityType: string,
  entityId: string,
  file: File,
  note?: string,
): Promise<AttachmentRow> {
  const form = new FormData();
  form.append("entity_type", entityType);
  form.append("entity_id", entityId);
  form.append("file", file);
  if (note) form.append("note", note);

  // No Content-Type here: the browser has to set the multipart boundary itself.
  const res = await fetch(`${API_BASE}${ROOT}`, {
    method: "POST",
    headers: { ...getLaravelAuthHeaders() },
    body: form,
  });
  const json = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  if (!res.ok) {
    const messages =
      json?.errors && typeof json.errors === "object"
        ? Object.values(json.errors).flatMap((v) => (Array.isArray(v) ? v : [String(v)]))
        : [];
    throw new Error([json.message || `HTTP ${res.status}`, ...messages].filter(Boolean).join("\n"));
  }
  return json.data as AttachmentRow;
}

export async function deleteAttachment(id: string): Promise<void> {
  await apiCall(`${ROOT}/${id}`, { method: "DELETE" });
}

/** Fetch the file with the auth header and open or save it. */
export async function openAttachment(row: AttachmentRow, download = false): Promise<void> {
  const q = download ? "" : "?inline=1";
  const res = await fetch(`${API_BASE}${ROOT}/${row.id}/download${q}`, {
    headers: { ...getLaravelAuthHeaders() },
  });
  if (!res.ok) throw new Error(`ফাইল খোলা যায়নি (HTTP ${res.status})`);

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = url;
    a.download = row.original_name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(url, "_blank", "noopener");
  }
  // Give the browser time to take the blob before it is revoked.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
