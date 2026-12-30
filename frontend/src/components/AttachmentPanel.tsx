/**
 * AttachmentPanel — attach scanned documents to any record.
 *
 * Drop it into a detail page or dialog with the record's whitelisted entity
 * type and its id; everything else (listing, upload, delete) is self-contained.
 * Labels are English so the panel matches the rest of the UI.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Paperclip, Upload, Trash2, Eye, Download, Loader2, FileText, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  AttachmentRow,
  listAttachments,
  uploadAttachment,
  deleteAttachment,
  openAttachment,
  formatFileSize,
} from "@/lib/attachments-api";

interface AttachmentPanelProps {
  entityType: string;
  entityId?: string | null;
  /** Hide the upload box for a read-only view. */
  readOnly?: boolean;
  className?: string;
}

export default function AttachmentPanel({ entityType, entityId, readOnly, className }: AttachmentPanelProps) {
  const { toast } = useToast();
  const [rows, setRows] = useState<AttachmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!entityId) return;
    setLoading(true);
    try {
      setRows(await listAttachments(entityType, entityId));
    } catch (e) {
      toast({ title: "Could not load attachments", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length || !entityId) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        await uploadAttachment(entityType, entityId, file, note || undefined);
      }
      setNote("");
      if (fileRef.current) fileRef.current.value = "";
      toast({ title: files.length > 1 ? `${files.length} files uploaded` : "File uploaded" });
      await load();
    } catch (e) {
      toast({ title: "Upload failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (row: AttachmentRow) => {
    if (!window.confirm(`Delete "${row.original_name}"?`)) return;
    try {
      await deleteAttachment(row.id);
      toast({ title: "File deleted" });
      await load();
    } catch (e) {
      toast({ title: "Delete failed", description: (e as Error).message, variant: "destructive" });
    }
  };

  const handleOpen = async (row: AttachmentRow, download: boolean) => {
    try {
      await openAttachment(row, download);
    } catch (e) {
      toast({ title: "Could not open the file", description: (e as Error).message, variant: "destructive" });
    }
  };

  if (!entityId) {
    return (
      <div className={className}>
        <p className="text-sm text-muted-foreground">Save the record first, then attach files to it.</p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className ?? ""}`}>
      <div className="flex items-center gap-2 text-sm font-medium">
        <Paperclip className="h-4 w-4" />
        Attachments
        {rows.length > 0 && <span className="text-muted-foreground">({rows.length})</span>}
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {!readOnly && (
        <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 sm:flex-row sm:items-center">
          <Input
            ref={fileRef}
            type="file"
            multiple
            disabled={uploading}
            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.tif,.tiff,.txt,.csv,.doc,.docx,.xls,.xlsx"
            onChange={(e) => void handleFiles(e.target.files)}
            className="sm:max-w-xs"
          />
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            disabled={uploading}
            className="sm:max-w-xs"
          />
          <Button type="button" variant="secondary" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}
            {uploading ? "Uploading…" : "Choose file"}
          </Button>
        </div>
      )}

      {rows.length === 0 && !loading ? (
        <p className="text-sm text-muted-foreground">No file attached yet.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {row.is_image ? (
                <ImageIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{row.original_name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {formatFileSize(row.size_bytes)}
                  {row.uploaded_by_name ? ` · ${row.uploaded_by_name}` : ""}
                  {row.created_at ? ` · ${new Date(row.created_at).toLocaleDateString("en-GB")}` : ""}
                  {row.note ? ` · ${row.note}` : ""}
                </div>
              </div>
              <Button type="button" variant="ghost" size="icon" title="View" onClick={() => void handleOpen(row, false)}>
                <Eye className="h-4 w-4" />
              </Button>
              <Button type="button" variant="ghost" size="icon" title="Download" onClick={() => void handleOpen(row, true)}>
                <Download className="h-4 w-4" />
              </Button>
              {!readOnly && (
                <Button type="button" variant="ghost" size="icon" title="Delete" onClick={() => void handleDelete(row)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
