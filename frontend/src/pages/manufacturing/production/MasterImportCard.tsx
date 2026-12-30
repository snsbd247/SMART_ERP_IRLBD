import { useEffect, useState } from "react";
import { productionApi, type ImportKind } from "@/lib/production-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Upload, Download } from "lucide-react";

const KINDS: { value: ImportKind; label: string }[] = [
  { value: "machines", label: "Machines" },
  { value: "moulds", label: "Moulds" },
  { value: "cycle-times", label: "Cycle Times" },
];

/** Split one CSV line, honouring double-quoted fields. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  if (lines.length < 2) return [];
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((l) => {
    const cells = splitCsvLine(l);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
  });
}

type RowError = { row: number; message: string };

/** Bulk-load the factory's machine, mould and cycle-time list from a CSV file. */
export default function MasterImportCard({ onImported }: { onImported?: () => void }) {
  const [kind, setKind] = useState<ImportKind>("machines");
  const [headers, setHeaders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<RowError[]>([]);

  useEffect(() => {
    productionApi.imports.template(kind).then(setHeaders).catch(() => setHeaders([]));
    setErrors([]);
  }, [kind]);

  const downloadTemplate = () => {
    const blob = new Blob([headers.join(",") + "\n"], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${kind}-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const pick = async (file: File) => {
    setBusy(true);
    setErrors([]);
    try {
      const rows = parseCsv(await file.text());
      if (!rows.length) { toast.error("No rows found in the file"); return; }
      const res = await productionApi.imports.upload(kind, rows);
      toast.success(`${res.imported} rows imported`);
      onImported?.();
    } catch (e: any) {
      const rowErrors = e?.errors;
      if (Array.isArray(rowErrors)) setErrors(rowErrors as RowError[]);
      toast.error(e?.message || "Import failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card><CardContent className="space-y-4 pt-4">
      <p className="text-sm text-muted-foreground">
        Bulk-load master data from a CSV file. Rows are matched on <code>code</code>, so
        re-uploading the same file updates them instead of creating duplicates. If any single
        row is invalid, nothing is saved.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label>What to import</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as ImportKind)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end">
          <Button variant="outline" onClick={downloadTemplate} disabled={!headers.length}>
            <Download className="mr-1 h-4 w-4" /> Download template
          </Button>
        </div>
        <div className="flex items-end">
          <Button asChild disabled={busy}>
            <label className="cursor-pointer">
              <Upload className="mr-1 h-4 w-4" /> {busy ? "Uploading…" : "Upload CSV"}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pick(f); }}
              />
            </label>
          </Button>
        </div>
      </div>

      {headers.length > 0 && (
        <div className="text-xs text-muted-foreground">
          Columns: <code>{headers.join(", ")}</code>
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <div className="mb-1 font-medium">The file has errors — nothing was imported:</div>
          <ul className="list-inside list-disc space-y-0.5">
            {errors.slice(0, 20).map((er, i) => (
              <li key={i}>Row {er.row}: {er.message}</li>
            ))}
          </ul>
          {errors.length > 20 && <div className="mt-1">…and {errors.length - 20} more</div>}
        </div>
      )}
    </CardContent></Card>
  );
}
