/**
 * Maintenance and breakdown log: every stoppage with its downtime, root cause,
 * the spares used and the engineering sign-off, plus the preventive jobs that
 * are due. A paper breakdown register is no longer needed.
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
import { Wrench, Plus, Play, CheckCircle2, Printer } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import {
  createMaintenanceLog,
  getMaintenanceLog,
  startMaintenanceJob,
  completeMaintenanceJob,
  listDueSchedules,
  MAINTENANCE_TYPES,
  type MaintenanceLog,
  type MaintenanceLogDetail,
  type MaintenanceSchedule,
} from "@/lib/maintenance-api";

interface AssetRow { id: string; asset_code: string; asset_name: string; }

const STATUS_COLORS: Record<string, string> = {
  open: "bg-red-100 text-red-800",
  in_progress: "bg-amber-100 text-amber-800",
  completed: "bg-blue-100 text-blue-800",
  closed: "bg-green-100 text-green-800",
  cancelled: "bg-muted text-muted-foreground",
};
const num = (v: unknown) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const typeLabel = (v: string) => MAINTENANCE_TYPES.find((t) => t.value === v)?.label || v;

interface PartLine { description: string; uom: string; qty: string; unit_cost: string; requisition_no: string; }
const emptyPart = (): PartLine => ({ description: "", uom: "", qty: "", unit_cost: "", requisition_no: "" });

const MaintenanceLogPage = () => {
  const { toast } = useToast();
  const [maintStats, setMaintStats] = useState({ open: 0, downtime: 0, cost: 0 });
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [due, setDue] = useState<MaintenanceSchedule[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const term = useDebounced(search);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    log_date: new Date().toISOString().slice(0, 10),
    log_type: "breakdown",
    asset_id: "",
    machine_name: "",
    department: "",
    problem: "",
    technician_name: "",
    remarks: "",
  });

  const [detail, setDetail] = useState<MaintenanceLogDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [acting, setActing] = useState(false);
  const [finishForm, setFinishForm] = useState({
    completed_at: "",
    root_cause: "",
    action_taken: "",
    preventive_measure: "",
    downtime_minutes: "",
    labour_cost: "",
  });
  const [parts, setParts] = useState<PartLine[]>([emptyPart()]);

  const loadLookups = async () => {
    const [{ data: assetRows }] = await Promise.all([
      dataClient.from("fixed_assets" as any).select("id,asset_code,asset_name").order("asset_code").limit(1000),
    ]);
    setAssets((assetRows || []) as any);
    try {
      setDue(await listDueSchedules());
    } catch {
      setDue([]);
    }
  };

  // The cards cover every log, not the page on screen, so they are read
  // separately with only the columns they add up.
  const loadStats = async () => {
    const { data } = await dataClient.from("maintenance_logs" as any).select("status,downtime_minutes,parts_cost,labour_cost");
    const all = ((data as any[]) || []);
    setMaintStats({
      open: all.filter((r) => r.status === "open" || r.status === "in_progress").length,
      downtime: all.reduce((s, r) => s + Number(r.downtime_minutes || 0), 0),
      cost: all.reduce((s, r) => s + Number(r.parts_cost || 0) + Number(r.labour_cost || 0), 0),
    });
  };

  useEffect(() => { loadLookups(); loadStats(); }, []);

  // The status and the search are applied by the database, so the list no
  // longer stops at a fixed number of rows.
  const listFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [];
    if (statusFilter !== "all") list.push({ col: "status", op: "eq", val: statusFilter });
    if (term.trim()) list.push({ col: "log_no", op: "ilike", val: `%${term.trim()}%` });
    return list;
  }, [statusFilter, term]);

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: refreshList,
  } = useServerPagedRows<MaintenanceLog>({
    table: "maintenance_logs",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  const load = async () => { await Promise.all([loadLookups(), loadStats(), refreshList()]); };

  const stats = maintStats;

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleCreate = async () => {
    if (!form.problem.trim()) {
      toast({ title: "Describe the problem first", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createMaintenanceLog({
        log_date: form.log_date,
        log_type: form.log_type,
        asset_id: form.asset_id || null,
        machine_name: form.machine_name || null,
        department: form.department || null,
        problem: form.problem.trim(),
        technician_name: form.technician_name || null,
        remarks: form.remarks || null,
      });
      toast({ title: "Breakdown reported" });
      setCreateOpen(false);
      setForm((f) => ({ ...f, machine_name: "", problem: "", remarks: "" }));
      await load();
    } catch (e: any) {
      toast({ title: "Could not report", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const d = await getMaintenanceLog(id);
      setDetail(d);
      setFinishForm({
        completed_at: "",
        root_cause: d.log.root_cause || "",
        action_taken: d.log.action_taken || "",
        preventive_measure: d.log.preventive_measure || "",
        downtime_minutes: d.log.downtime_minutes != null ? String(d.log.downtime_minutes) : "",
        labour_cost: d.log.labour_cost ? String(d.log.labour_cost) : "",
      });
      setParts(
        d.parts.length
          ? d.parts.map((p) => ({
              description: p.description || "",
              uom: p.uom || "",
              qty: String(p.qty || ""),
              unit_cost: String(p.unit_cost || ""),
              requisition_no: p.requisition_no || "",
            }))
          : [emptyPart()],
      );
      setDetailOpen(true);
    } catch (e: any) {
      toast({ title: "Could not open the log", description: e.message, variant: "destructive" });
    }
  };

  const handleStart = async () => {
    if (!detail) return;
    setActing(true);
    try {
      const d = await startMaintenanceJob(detail.log.id, {});
      setDetail(d);
      toast({ title: "Job started" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not start", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleComplete = async () => {
    if (!detail) return;
    if (!finishForm.action_taken.trim()) {
      toast({ title: "Write down the action taken", variant: "destructive" });
      return;
    }
    setActing(true);
    try {
      const d = await completeMaintenanceJob(detail.log.id, {
        completed_at: finishForm.completed_at || null,
        root_cause: finishForm.root_cause || null,
        action_taken: finishForm.action_taken.trim(),
        preventive_measure: finishForm.preventive_measure || null,
        downtime_minutes: finishForm.downtime_minutes ? Number(finishForm.downtime_minutes) : null,
        labour_cost: finishForm.labour_cost ? Number(finishForm.labour_cost) : null,
        parts: parts
          .filter((p) => (p.description.trim() || p.qty) && Number(p.qty || 0) > 0)
          .map((p) => ({
            description: p.description.trim() || null,
            uom: p.uom || null,
            qty: Number(p.qty),
            unit_cost: p.unit_cost ? Number(p.unit_cost) : null,
            requisition_no: p.requisition_no || null,
          })),
      });
      setDetail(d);
      toast({ title: "Job completed", description: "Waiting for sign-off in the approvals inbox." });
      await load();
    } catch (e: any) {
      toast({ title: "Could not complete", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const setPart = (i: number, k: keyof PartLine, v: string) =>
    setParts((p) => p.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));

  const canWork = detail && (detail.log.status === "open" || detail.log.status === "in_progress");

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Wrench className="h-6 w-6" /> Maintenance &amp; Breakdown Log</h1>
          <p className="text-sm text-muted-foreground">Report a stoppage, record the repair with its downtime and spares, and get it signed off.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4 mr-1" /> Report Breakdown</Button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Open jobs</div><div className="text-2xl font-semibold">{stats.open}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Total downtime (minutes)</div><div className="text-2xl font-semibold">{num(stats.downtime)}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Repair cost</div><div className="text-2xl font-semibold">{num(stats.cost)}</div></CardContent></Card>
      </div>

      {due.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="text-sm font-medium mb-2">Preventive jobs due</div>
            <div className="flex flex-wrap gap-2">
              {due.map((s) => (
                <Badge key={s.id} variant="outline" className="font-normal">
                  {s.title} · due {s.next_due_date}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search log #" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="in_progress">In progress</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Log No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Machine</TableHead>
                <TableHead>Problem</TableHead>
                <TableHead className="text-right">Downtime (min)</TableHead>
                <TableHead className="text-right">Cost</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>
              ) : total === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No maintenance logs yet.</TableCell></TableRow>
              ) : (
                visible.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                    <TableCell className="font-medium">{r.log_no}</TableCell>
                    <TableCell>{(r.log_date || "").slice(0, 10)}</TableCell>
                    <TableCell>{typeLabel(r.log_type)}</TableCell>
                    <TableCell>{r.machine_name || "—"}</TableCell>
                    <TableCell className="max-w-[20rem] truncate">{r.problem}</TableCell>
                    <TableCell className="text-right">{r.downtime_minutes != null ? num(r.downtime_minutes) : "—"}</TableCell>
                    <TableCell className="text-right">{num(Number(r.parts_cost || 0) + Number(r.labour_cost || 0))}</TableCell>
                    <TableCell><Badge className={STATUS_COLORS[r.status] || ""}>{r.status.replace("_", " ")}</Badge></TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Report a Breakdown</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div><Label>Date</Label><Input type="date" value={form.log_date} onChange={(e) => setField("log_date", e.target.value)} /></div>
            <div>
              <Label>Type</Label>
              <Select value={form.log_type} onValueChange={(v) => setField("log_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MAINTENANCE_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Asset (optional)</Label>
              <Select value={form.asset_id || "none"} onValueChange={(v) => setField("asset_id", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Pick an asset" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not linked</SelectItem>
                  {assets.map((a) => <SelectItem key={a.id} value={a.id}>{a.asset_code} — {a.asset_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Machine name</Label><Input value={form.machine_name} onChange={(e) => setField("machine_name", e.target.value)} placeholder="IBM-02" /></div>
            <div><Label>Department</Label><Input value={form.department} onChange={(e) => setField("department", e.target.value)} /></div>
            <div><Label>Technician</Label><Input value={form.technician_name} onChange={(e) => setField("technician_name", e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Problem</Label><Textarea rows={3} value={form.problem} onChange={(e) => setField("problem", e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Remarks</Label><Input value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Report"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detail?.log.log_no}
              {detail && <Badge className={STATUS_COLORS[detail.log.status] || ""}>{detail.log.status.replace("_", " ")}</Badge>}
            </DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="space-y-4">
              <div className="grid gap-2 md:grid-cols-3 text-sm">
                <div><span className="text-muted-foreground">Date: </span>{(detail.log.log_date || "").slice(0, 10)}</div>
                <div><span className="text-muted-foreground">Type: </span>{typeLabel(detail.log.log_type)}</div>
                <div><span className="text-muted-foreground">Machine: </span>{detail.log.machine_name || "—"}</div>
                <div><span className="text-muted-foreground">Department: </span>{detail.log.department || "—"}</div>
                <div><span className="text-muted-foreground">Reported by: </span>{detail.log.reported_by_name || "—"}</div>
                <div><span className="text-muted-foreground">Technician: </span>{detail.log.technician_name || "—"}</div>
                <div className="md:col-span-3"><span className="text-muted-foreground">Problem: </span>{detail.log.problem}</div>
              </div>

              {canWork ? (
                <div className="border rounded-md p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-medium">Repair</div>
                    {detail.log.status === "open" && (
                      <Button size="sm" variant="outline" onClick={handleStart} disabled={acting}><Play className="h-4 w-4 mr-1" /> Start job</Button>
                    )}
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div><Label>Completed at</Label><Input type="datetime-local" value={finishForm.completed_at} onChange={(e) => setFinishForm((f) => ({ ...f, completed_at: e.target.value }))} /></div>
                    <div><Label>Downtime (minutes)</Label><Input type="number" value={finishForm.downtime_minutes} onChange={(e) => setFinishForm((f) => ({ ...f, downtime_minutes: e.target.value }))} /></div>
                    <div><Label>Labour cost</Label><Input type="number" value={finishForm.labour_cost} onChange={(e) => setFinishForm((f) => ({ ...f, labour_cost: e.target.value }))} /></div>
                    <div className="md:col-span-3"><Label>Root cause</Label><Input value={finishForm.root_cause} onChange={(e) => setFinishForm((f) => ({ ...f, root_cause: e.target.value }))} /></div>
                    <div className="md:col-span-3"><Label>Action taken</Label><Textarea rows={2} value={finishForm.action_taken} onChange={(e) => setFinishForm((f) => ({ ...f, action_taken: e.target.value }))} /></div>
                    <div className="md:col-span-3"><Label>Preventive measure</Label><Input value={finishForm.preventive_measure} onChange={(e) => setFinishForm((f) => ({ ...f, preventive_measure: e.target.value }))} /></div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Spares used</Label>
                      <Button size="sm" variant="outline" onClick={() => setParts((p) => [...p, emptyPart()])}>Add line</Button>
                    </div>
                    {parts.map((p, i) => (
                      <div key={i} className="grid gap-2 md:grid-cols-5">
                        <Input placeholder="Description" value={p.description} onChange={(e) => setPart(i, "description", e.target.value)} />
                        <Input placeholder="UoM" value={p.uom} onChange={(e) => setPart(i, "uom", e.target.value)} />
                        <Input type="number" placeholder="Qty" value={p.qty} onChange={(e) => setPart(i, "qty", e.target.value)} />
                        <Input type="number" placeholder="Unit cost" value={p.unit_cost} onChange={(e) => setPart(i, "unit_cost", e.target.value)} />
                        <Input placeholder="Requisition no" value={p.requisition_no} onChange={(e) => setPart(i, "requisition_no", e.target.value)} />
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end">
                    <Button onClick={handleComplete} disabled={acting}><CheckCircle2 className="h-4 w-4 mr-1" /> Complete job</Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-2 md:grid-cols-3 text-sm border rounded-md p-3">
                  <div><span className="text-muted-foreground">Started: </span>{detail.log.started_at || "—"}</div>
                  <div><span className="text-muted-foreground">Completed: </span>{detail.log.completed_at || "—"}</div>
                  <div><span className="text-muted-foreground">Downtime: </span>{detail.log.downtime_minutes != null ? `${num(detail.log.downtime_minutes)} min` : "—"}</div>
                  <div className="md:col-span-3"><span className="text-muted-foreground">Root cause: </span>{detail.log.root_cause || "—"}</div>
                  <div className="md:col-span-3"><span className="text-muted-foreground">Action taken: </span>{detail.log.action_taken || "—"}</div>
                  <div className="md:col-span-3"><span className="text-muted-foreground">Preventive measure: </span>{detail.log.preventive_measure || "—"}</div>
                </div>
              )}

              {detail.parts.length > 0 && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Spare</TableHead>
                      <TableHead>UoM</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit cost</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.parts.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>{p.description || "—"}</TableCell>
                        <TableCell>{p.uom || "—"}</TableCell>
                        <TableCell className="text-right">{num(p.qty)}</TableCell>
                        <TableCell className="text-right">{num(p.unit_cost)}</TableCell>
                        <TableCell className="text-right">{num(Number(p.qty || 0) * Number(p.unit_cost || 0))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              <p className="text-xs text-muted-foreground">
                A completed job is signed off by the engineering head from the Digital Approvals inbox.
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" /> Print</Button>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MaintenanceLogPage;
