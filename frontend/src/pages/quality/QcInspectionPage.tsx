/**
 * Quality control register: every inspection the QC desk records, with the
 * measured value of each parameter. Sign-off happens in Digital Approvals.
 */
import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { FlaskConical, Plus, Printer, Trash2 } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import {
  createQcInspection,
  getQcInspection,
  listQcParameters,
  INSPECTION_TYPES,
  type QcInspection,
  type QcInspectionDetail,
} from "@/lib/qc-api";

interface Item { id: string; item_code: string; item_name: string; }

const RESULT_COLORS: Record<string, string> = {
  passed: "bg-green-100 text-green-800",
  conditional: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800",
  pending: "bg-muted text-muted-foreground",
};
const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
};
const TYPE_LABELS: Record<string, string> = Object.fromEntries(INSPECTION_TYPES.map((t) => [t.value, t.label]));

interface ParamDraft {
  parameter_id?: string | null;
  parameter_name: string;
  uom: string;
  min_value: string;
  max_value: string;
  observed_value: string;
  result: "pass" | "fail" | "na";
}
const emptyParam = (): ParamDraft => ({
  parameter_name: "", uom: "", min_value: "", max_value: "", observed_value: "", result: "pass",
});

const QcInspectionPage = () => {
  const { toast } = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [resultFilter, setResultFilter] = useState("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    inspection_date: new Date().toISOString().slice(0, 10),
    inspection_type: "incoming",
    reference_type: "grn",
    reference_no: "",
    item_id: "",
    batch_no: "",
    uom: "",
    inspected_qty: "",
    accepted_qty: "",
    rejected_qty: "",
    rework_qty: "",
    result: "passed" as "passed" | "failed" | "conditional",
    rejection_reason: "",
    corrective_action: "",
    remarks: "",
  });
  const [params, setParams] = useState<ParamDraft[]>([emptyParam()]);

  const [detail, setDetail] = useState<QcInspectionDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // One page of inspections at a time, with the result filter applied by the
  // database, so the list no longer stops at the two hundredth inspection.
  const listFilters = useMemo<ServerFilter[]>(
    () => (resultFilter === "all" ? [] : [{ col: "result", op: "eq", val: resultFilter }]),
    [resultFilter],
  );

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh,
  } = useServerPagedRows<QcInspection>({
    table: "qc_inspections",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  const loadItems = async () => {
    const { data } = await dataClient.from("item_master" as any)
      .select("id,item_code,item_name").order("item_name").limit(1000);
    setItems((data || []) as any);
  };
  const load = async () => { await Promise.all([loadItems(), refresh()]); };

  useEffect(() => { loadItems(); }, []);
  const itemLabel = (id: string | null) => {
    if (!id) return "—";
    const it = items.find((i) => i.id === id);
    return it ? `${it.item_code} — ${it.item_name}` : id;
  };

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setParam = (i: number, k: keyof ParamDraft, v: string) =>
    setParams((ps) => ps.map((p, idx) => (idx === i ? { ...p, [k]: v } : p)));

  /** Pull the parameter master for the chosen item and inspection type. */
  const loadParameterMaster = async () => {
    try {
      const master = await listQcParameters(form.item_id || null, form.inspection_type);
      if (master.length === 0) {
        toast({ title: "No parameters defined for this item yet" });
        return;
      }
      setParams(master.map((m) => ({
        parameter_id: m.id,
        parameter_name: m.parameter_name,
        uom: m.uom || "",
        min_value: m.min_value === null ? "" : String(m.min_value),
        max_value: m.max_value === null ? "" : String(m.max_value),
        observed_value: "",
        result: "pass",
      })));
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleCreate = async () => {
    const payloadParams = params
      .filter((p) => p.parameter_name.trim())
      .map((p) => ({
        parameter_id: p.parameter_id || null,
        parameter_name: p.parameter_name.trim(),
        uom: p.uom || null,
        min_value: p.min_value === "" ? null : Number(p.min_value),
        max_value: p.max_value === "" ? null : Number(p.max_value),
        observed_value: p.observed_value || null,
        result: p.result,
      }));

    if (!form.inspected_qty || Number(form.inspected_qty) <= 0) {
      toast({ title: "Enter the inspected quantity", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      await createQcInspection({
        inspection_date: form.inspection_date,
        inspection_type: form.inspection_type,
        reference_type: form.reference_type || null,
        reference_no: form.reference_no || null,
        item_id: form.item_id || null,
        batch_no: form.batch_no || null,
        uom: form.uom || null,
        inspected_qty: Number(form.inspected_qty),
        accepted_qty: Number(form.accepted_qty || 0),
        rejected_qty: Number(form.rejected_qty || 0),
        rework_qty: Number(form.rework_qty || 0),
        result: form.result,
        rejection_reason: form.rejection_reason || null,
        corrective_action: form.corrective_action || null,
        remarks: form.remarks || null,
        params: payloadParams,
      });
      toast({ title: "Inspection recorded", description: "It is now waiting for QC sign-off." });
      setCreateOpen(false);
      setParams([emptyParam()]);
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      setDetail(await getQcInspection(id));
      setDetailOpen(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Quality Control</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={resultFilter} onValueChange={setResultFilter}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All results</SelectItem>
              <SelectItem value="passed">Passed</SelectItem>
              <SelectItem value="conditional">Conditional</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1" />New Inspection</Button>
        </div>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Inspection No</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Item / Batch</TableHead>
            <TableHead className="text-right">Inspected</TableHead>
            <TableHead className="text-right">Rejected</TableHead>
            <TableHead>Result</TableHead>
            <TableHead>Sign-off</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : total === 0 ? (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">No inspections yet</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                <TableCell className="font-mono text-xs">{r.inspection_no}</TableCell>
                <TableCell>{r.inspection_date}</TableCell>
                <TableCell>{TYPE_LABELS[r.inspection_type] || r.inspection_type}</TableCell>
                <TableCell className="text-xs">
                  {itemLabel(r.item_id)}{r.batch_no ? ` · ${r.batch_no}` : ""}
                </TableCell>
                <TableCell className="text-right">{r.inspected_qty}</TableCell>
                <TableCell className="text-right">{r.rejected_qty}</TableCell>
                <TableCell><Badge className={RESULT_COLORS[r.result] || "bg-muted"} variant="secondary">{r.result}</Badge></TableCell>
                <TableCell><Badge className={STATUS_COLORS[r.status] || "bg-muted"} variant="secondary">{r.status}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </CardContent></Card>

      {/* create */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New QC Inspection</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1"><Label>Date *</Label><Input type="date" value={form.inspection_date} onChange={(e) => setField("inspection_date", e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Inspection type *</Label>
              <Select value={form.inspection_type} onValueChange={(v) => setField("inspection_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INSPECTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Item</Label>
              <Select value={form.item_id} onValueChange={(v) => setField("item_id", v)}>
                <SelectTrigger><SelectValue placeholder="Select item" /></SelectTrigger>
                <SelectContent>
                  {items.map((it) => <SelectItem key={it.id} value={it.id}>{it.item_code} — {it.item_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Batch / Lot</Label><Input value={form.batch_no} onChange={(e) => setField("batch_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Reference (GRN / receipt no)</Label><Input value={form.reference_no} onChange={(e) => setField("reference_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Unit</Label><Input value={form.uom} onChange={(e) => setField("uom", e.target.value)} placeholder="kg / pcs" /></div>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1"><Label>Inspected *</Label><Input type="number" value={form.inspected_qty} onChange={(e) => setField("inspected_qty", e.target.value)} /></div>
            <div className="space-y-1"><Label>Accepted</Label><Input type="number" value={form.accepted_qty} onChange={(e) => setField("accepted_qty", e.target.value)} /></div>
            <div className="space-y-1"><Label>Rejected</Label><Input type="number" value={form.rejected_qty} onChange={(e) => setField("rejected_qty", e.target.value)} /></div>
            <div className="space-y-1"><Label>Rework</Label><Input type="number" value={form.rework_qty} onChange={(e) => setField("rework_qty", e.target.value)} /></div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Parameters</Label>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={loadParameterMaster}>Load standard</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setParams((ps) => [...ps, emptyParam()])}>
                  <Plus className="w-3.5 h-3.5 mr-1" />Add
                </Button>
              </div>
            </div>
            {params.map((p, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <Input className="col-span-3" placeholder="Parameter" value={p.parameter_name} onChange={(e) => setParam(i, "parameter_name", e.target.value)} />
                <Input className="col-span-1" placeholder="Unit" value={p.uom} onChange={(e) => setParam(i, "uom", e.target.value)} />
                <Input className="col-span-2" type="number" placeholder="Min" value={p.min_value} onChange={(e) => setParam(i, "min_value", e.target.value)} />
                <Input className="col-span-2" type="number" placeholder="Max" value={p.max_value} onChange={(e) => setParam(i, "max_value", e.target.value)} />
                <Input className="col-span-2" placeholder="Observed" value={p.observed_value} onChange={(e) => setParam(i, "observed_value", e.target.value)} />
                <div className="col-span-1">
                  <Select value={p.result} onValueChange={(v) => setParam(i, "result", v)}>
                    <SelectTrigger className="h-9 px-2"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pass">Pass</SelectItem>
                      <SelectItem value="fail">Fail</SelectItem>
                      <SelectItem value="na">N/A</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="ghost" size="icon" className="col-span-1 h-8 w-8 text-destructive"
                  onClick={() => setParams((ps) => (ps.length > 1 ? ps.filter((_, idx) => idx !== i) : ps))}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label>Overall result *</Label>
              <Select value={form.result} onValueChange={(v) => setField("result", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="passed">Passed</SelectItem>
                  <SelectItem value="conditional">Conditional / deviation</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Rejection reason</Label><Input value={form.rejection_reason} onChange={(e) => setField("rejection_reason", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Corrective action</Label><Textarea rows={2} value={form.corrective_action} onChange={(e) => setField("corrective_action", e.target.value)} /></div>
          </div>

          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Record & send for sign-off"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* detail */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Inspection {detail?.inspection.inspection_no}
              {detail && <Badge className={RESULT_COLORS[detail.inspection.result] || "bg-muted"} variant="secondary">{detail.inspection.result}</Badge>}
              {detail && <Badge className={STATUS_COLORS[detail.inspection.status] || "bg-muted"} variant="secondary">{detail.inspection.status}</Badge>}
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-muted-foreground">Date: </span>{detail.inspection.inspection_date}</div>
                <div><span className="text-muted-foreground">Type: </span>{TYPE_LABELS[detail.inspection.inspection_type] || detail.inspection.inspection_type}</div>
                <div><span className="text-muted-foreground">Item: </span>{itemLabel(detail.inspection.item_id)}</div>
                <div><span className="text-muted-foreground">Batch: </span>{detail.inspection.batch_no || "—"}</div>
                <div><span className="text-muted-foreground">Reference: </span>{detail.inspection.reference_no || "—"}</div>
                <div><span className="text-muted-foreground">Inspector: </span>{detail.inspection.inspector_name || "—"}</div>
                <div><span className="text-muted-foreground">Inspected: </span>{detail.inspection.inspected_qty} {detail.inspection.uom}</div>
                <div><span className="text-muted-foreground">Accepted / Rejected / Rework: </span>
                  {detail.inspection.accepted_qty} / {detail.inspection.rejected_qty} / {detail.inspection.rework_qty}</div>
              </div>

              {detail.params.length > 0 && (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Parameter</TableHead>
                    <TableHead className="w-28">Spec</TableHead>
                    <TableHead className="w-24">Observed</TableHead>
                    <TableHead className="w-20">Result</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {detail.params.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>{p.parameter_name}{p.uom ? ` (${p.uom})` : ""}</TableCell>
                        <TableCell className="text-xs">
                          {p.spec_text || [p.min_value, p.max_value].filter((v) => v !== null && v !== "").join(" – ") || "—"}
                        </TableCell>
                        <TableCell>{p.observed_value || "—"}</TableCell>
                        <TableCell>
                          <Badge variant="secondary" className={p.result === "fail" ? "bg-red-100 text-red-800" : p.result === "na" ? "bg-muted" : "bg-green-100 text-green-800"}>
                            {p.result}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              {detail.inspection.rejection_reason && (
                <div><span className="text-muted-foreground">Rejection reason: </span>{detail.inspection.rejection_reason}</div>
              )}
              {detail.inspection.corrective_action && (
                <div><span className="text-muted-foreground">Corrective action: </span>{detail.inspection.corrective_action}</div>
              )}
              <p className="text-xs text-muted-foreground">QC sign-off happens in the Digital Approvals inbox.</p>
            </div>
          )}
          <DialogFooter className="print:hidden">
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="w-4 h-4 mr-1" />Print</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default QcInspectionPage;
