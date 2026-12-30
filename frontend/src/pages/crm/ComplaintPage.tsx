/**
 * Customer complaints. Every call, email or visit is logged against the
 * customer and the challan it concerns, worked through with dated follow-ups,
 * then put up with a root cause and corrective action; sales closes it from the
 * Digital Approvals inbox.
 */
import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { MessageSquareWarning, Plus } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import {
  addComplaintFollowUp,
  createComplaint,
  getComplaint,
  getComplaintSummary,
  resolveComplaint,
  COMPLAINT_CATEGORIES,
  COMPLAINT_CHANNELS,
  COMPLAINT_SEVERITIES,
  type Complaint,
  type ComplaintDetail,
  type ComplaintSummary,
} from "@/lib/complaint-api";

const STATUS_COLORS: Record<string, string> = {
  open: "bg-red-100 text-red-800",
  investigating: "bg-amber-100 text-amber-800",
  resolved: "bg-blue-100 text-blue-800",
  closed: "bg-green-100 text-green-800",
  rejected: "bg-slate-100 text-slate-700",
};
const SEVERITY_COLORS: Record<string, string> = {
  low: "bg-slate-100 text-slate-700",
  medium: "bg-amber-100 text-amber-800",
  high: "bg-red-100 text-red-800",
};
const num = (v: unknown) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

const ComplaintPage = () => {
  const { toast } = useToast();
  const [summary, setSummary] = useState<ComplaintSummary | null>(null);
  const [search, setSearch] = useState("");
  const term = useDebounced(search);
  const [statusFilter, setStatusFilter] = useState("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    complaint_date: new Date().toISOString().slice(0, 10),
    customer_name: "",
    contact_person: "",
    contact_phone: "",
    channel: "phone",
    category: "quality",
    severity: "medium",
    item_description: "",
    challan_no: "",
    invoice_no: "",
    qty_affected: "",
    description: "",
    assigned_to_name: "",
  });

  const [detail, setDetail] = useState<ComplaintDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [followUp, setFollowUp] = useState({ action_taken: "", next_step: "", next_follow_up_date: "" });
  const [resolution, setResolution] = useState({
    root_cause: "",
    corrective_action: "",
    preventive_action: "",
    compensation_amount: "",
    replacement_qty: "",
    credit_note_no: "",
    satisfaction_rating: "",
  });

  // One page of complaints at a time. The status and the search go to the
  // database: a search with a digit in it is read as a complaint number, and
  // anything else as a customer name, so one query can answer either.
  const listFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [];
    if (statusFilter !== "all") list.push({ col: "status", op: "eq", val: statusFilter });
    const needle = term.trim();
    if (needle) {
      list.push({ col: /\d/.test(needle) ? "complaint_no" : "customer_name", op: "ilike", val: `%${needle}%` });
    }
    return list;
  }, [statusFilter, term]);

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: refreshList,
  } = useServerPagedRows<Complaint>({
    table: "customer_complaints",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  const loadSummary = async () => {
    try { setSummary(await getComplaintSummary()); } catch { setSummary(null); }
  };
  const load = async () => { await Promise.all([loadSummary(), refreshList()]); };

  useEffect(() => { loadSummary(); }, []);

  // Counted over every complaint by the server, not over the page on screen.
  const openCount = (summary?.by_status?.open ?? 0) + (summary?.by_status?.investigating ?? 0);

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleCreate = async () => {
    if (!form.description.trim()) {
      toast({ title: "A description of the complaint is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createComplaint({
        complaint_date: form.complaint_date,
        customer_name: form.customer_name || null,
        contact_person: form.contact_person || null,
        contact_phone: form.contact_phone || null,
        channel: form.channel,
        category: form.category,
        severity: form.severity,
        item_description: form.item_description || null,
        challan_no: form.challan_no || null,
        invoice_no: form.invoice_no || null,
        qty_affected: form.qty_affected ? Number(form.qty_affected) : 0,
        description: form.description.trim(),
        assigned_to_name: form.assigned_to_name || null,
      });
      toast({ title: "Complaint logged" });
      setCreateOpen(false);
      setForm((f) => ({ ...f, customer_name: "", contact_person: "", contact_phone: "", item_description: "", challan_no: "", invoice_no: "", qty_affected: "", description: "" }));
      await load();
    } catch (e: any) {
      toast({ title: "Could not log", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      setDetail(await getComplaint(id));
      setFollowUp({ action_taken: "", next_step: "", next_follow_up_date: "" });
      setResolution({ root_cause: "", corrective_action: "", preventive_action: "", compensation_amount: "", replacement_qty: "", credit_note_no: "", satisfaction_rating: "" });
      setDetailOpen(true);
    } catch (e: any) {
      toast({ title: "Could not open", description: e.message, variant: "destructive" });
    }
  };

  const handleFollowUp = async () => {
    if (!detail || !followUp.action_taken.trim()) {
      toast({ title: "Write what was done", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const updated = await addComplaintFollowUp(detail.complaint.id, {
        action_taken: followUp.action_taken.trim(),
        next_step: followUp.next_step || null,
        next_follow_up_date: followUp.next_follow_up_date || null,
      });
      setDetail(updated);
      setFollowUp({ action_taken: "", next_step: "", next_follow_up_date: "" });
      toast({ title: "Follow-up recorded" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not record", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleResolve = async () => {
    if (!detail || !resolution.root_cause.trim() || !resolution.corrective_action.trim()) {
      toast({ title: "Root cause and corrective action are required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const updated = await resolveComplaint(detail.complaint.id, {
        root_cause: resolution.root_cause.trim(),
        corrective_action: resolution.corrective_action.trim(),
        preventive_action: resolution.preventive_action || null,
        compensation_amount: resolution.compensation_amount ? Number(resolution.compensation_amount) : 0,
        replacement_qty: resolution.replacement_qty ? Number(resolution.replacement_qty) : 0,
        credit_note_no: resolution.credit_note_no || null,
        satisfaction_rating: resolution.satisfaction_rating ? Number(resolution.satisfaction_rating) : null,
      });
      setDetail(updated);
      toast({ title: "Resolution sent for sign-off", description: "Sales closes it from the approvals inbox." });
      await load();
    } catch (e: any) {
      toast({ title: "Could not send", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><MessageSquareWarning className="h-6 w-6" /> Customer Complaints</h1>
          <p className="text-sm text-muted-foreground">Log every complaint, follow it up on record and close it with a corrective action.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4 mr-1" /> Log Complaint</Button>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Open complaints</div><div className="text-2xl font-semibold">{openCount}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">High severity, still open</div><div className="text-2xl font-semibold">{summary?.open_high ?? 0}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Awaiting sign-off</div><div className="text-2xl font-semibold">{summary?.by_status?.resolved ?? 0}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Compensation paid</div><div className="text-2xl font-semibold">{num(summary?.compensation)}</div></CardContent></Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search complaint # or customer" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="investigating">Investigating</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Complaint No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Challan</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>
              ) : total === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No complaints logged.</TableCell></TableRow>
              ) : (
                visible.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                    <TableCell className="font-medium">{r.complaint_no}</TableCell>
                    <TableCell>{(r.complaint_date || "").slice(0, 10)}</TableCell>
                    <TableCell>{r.customer_name || "—"}</TableCell>
                    <TableCell>{r.category}</TableCell>
                    <TableCell><Badge className={SEVERITY_COLORS[r.severity] || ""}>{r.severity}</Badge></TableCell>
                    <TableCell>{r.challan_no || "—"}</TableCell>
                    <TableCell className="text-right">{num(r.qty_affected)}</TableCell>
                    <TableCell><Badge className={STATUS_COLORS[r.status] || ""}>{r.status}</Badge></TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Log a Complaint</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-3">
            <div><Label>Date</Label><Input type="date" value={form.complaint_date} onChange={(e) => setField("complaint_date", e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Customer</Label><Input value={form.customer_name} onChange={(e) => setField("customer_name", e.target.value)} /></div>
            <div><Label>Contact person</Label><Input value={form.contact_person} onChange={(e) => setField("contact_person", e.target.value)} /></div>
            <div><Label>Phone</Label><Input value={form.contact_phone} onChange={(e) => setField("contact_phone", e.target.value)} /></div>
            <div>
              <Label>Came in by</Label>
              <Select value={form.channel} onValueChange={(v) => setField("channel", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{COMPLAINT_CHANNELS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Category</Label>
              <Select value={form.category} onValueChange={(v) => setField("category", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{COMPLAINT_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Severity</Label>
              <Select value={form.severity} onValueChange={(v) => setField("severity", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{COMPLAINT_SEVERITIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Assigned to</Label><Input value={form.assigned_to_name} onChange={(e) => setField("assigned_to_name", e.target.value)} /></div>
            <div><Label>Product</Label><Input value={form.item_description} onChange={(e) => setField("item_description", e.target.value)} /></div>
            <div><Label>Challan no</Label><Input value={form.challan_no} onChange={(e) => setField("challan_no", e.target.value)} /></div>
            <div><Label>Invoice no</Label><Input value={form.invoice_no} onChange={(e) => setField("invoice_no", e.target.value)} /></div>
            <div><Label>Qty affected</Label><Input type="number" value={form.qty_affected} onChange={(e) => setField("qty_affected", e.target.value)} /></div>
          </div>
          <div><Label>What is the complaint?</Label><Textarea rows={4} value={form.description} onChange={(e) => setField("description", e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Log"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detail?.complaint.complaint_no}
              {detail && <Badge className={STATUS_COLORS[detail.complaint.status] || ""}>{detail.complaint.status}</Badge>}
              {detail && <Badge className={SEVERITY_COLORS[detail.complaint.severity] || ""}>{detail.complaint.severity}</Badge>}
            </DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="space-y-4">
              <div className="grid gap-2 md:grid-cols-3 text-sm">
                <div><span className="text-muted-foreground">Date: </span>{(detail.complaint.complaint_date || "").slice(0, 10)}</div>
                <div><span className="text-muted-foreground">Customer: </span>{detail.complaint.customer_name || "—"}</div>
                <div><span className="text-muted-foreground">Contact: </span>{detail.complaint.contact_person || "—"} {detail.complaint.contact_phone || ""}</div>
                <div><span className="text-muted-foreground">Category: </span>{detail.complaint.category}</div>
                <div><span className="text-muted-foreground">Came in by: </span>{detail.complaint.channel}</div>
                <div><span className="text-muted-foreground">Assigned to: </span>{detail.complaint.assigned_to_name || "—"}</div>
                <div><span className="text-muted-foreground">Product: </span>{detail.complaint.item_description || "—"}</div>
                <div><span className="text-muted-foreground">Challan: </span>{detail.complaint.challan_no || "—"}</div>
                <div><span className="text-muted-foreground">Qty affected: </span>{num(detail.complaint.qty_affected)}</div>
                <div className="md:col-span-3"><span className="text-muted-foreground">Complaint: </span>{detail.complaint.description || "—"}</div>
                {detail.complaint.decision_note && (
                  <div className="md:col-span-3 text-amber-800"><span className="text-muted-foreground">Sign-off note: </span>{detail.complaint.decision_note}</div>
                )}
              </div>

              <div>
                <Label className="text-sm">Follow-ups</Label>
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Date</TableHead><TableHead>By</TableHead><TableHead>Action taken</TableHead><TableHead>Next step</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.followups.length === 0 ? (
                      <TableRow><TableCell colSpan={4} className="text-center py-5 text-muted-foreground">No follow-ups yet.</TableCell></TableRow>
                    ) : (
                      detail.followups.map((f) => (
                        <TableRow key={f.id}>
                          <TableCell>{(f.action_date || "").slice(0, 10)}</TableCell>
                          <TableCell>{f.action_by_name || "—"}</TableCell>
                          <TableCell>{f.action_taken}</TableCell>
                          <TableCell>{f.next_step || "—"}{f.next_follow_up_date ? ` (${f.next_follow_up_date.slice(0, 10)})` : ""}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              {(detail.complaint.status === "open" || detail.complaint.status === "investigating") && (
                <>
                  <div className="rounded-md border p-3 space-y-2">
                    <Label className="text-sm font-medium">Add a follow-up</Label>
                    <Textarea rows={2} placeholder="What was done" value={followUp.action_taken} onChange={(e) => setFollowUp((f) => ({ ...f, action_taken: e.target.value }))} />
                    <div className="grid gap-2 md:grid-cols-3">
                      <Input placeholder="Next step" value={followUp.next_step} onChange={(e) => setFollowUp((f) => ({ ...f, next_step: e.target.value }))} />
                      <Input type="date" value={followUp.next_follow_up_date} onChange={(e) => setFollowUp((f) => ({ ...f, next_follow_up_date: e.target.value }))} />
                      <Button variant="outline" onClick={handleFollowUp} disabled={saving}>Record follow-up</Button>
                    </div>
                  </div>

                  <div className="rounded-md border p-3 space-y-2">
                    <Label className="text-sm font-medium">Resolution (goes for sign-off)</Label>
                    <Textarea rows={2} placeholder="Root cause" value={resolution.root_cause} onChange={(e) => setResolution((f) => ({ ...f, root_cause: e.target.value }))} />
                    <Textarea rows={2} placeholder="Corrective action" value={resolution.corrective_action} onChange={(e) => setResolution((f) => ({ ...f, corrective_action: e.target.value }))} />
                    <Textarea rows={2} placeholder="Preventive action" value={resolution.preventive_action} onChange={(e) => setResolution((f) => ({ ...f, preventive_action: e.target.value }))} />
                    <div className="grid gap-2 md:grid-cols-4">
                      <Input type="number" placeholder="Compensation" value={resolution.compensation_amount} onChange={(e) => setResolution((f) => ({ ...f, compensation_amount: e.target.value }))} />
                      <Input type="number" placeholder="Replacement qty" value={resolution.replacement_qty} onChange={(e) => setResolution((f) => ({ ...f, replacement_qty: e.target.value }))} />
                      <Input placeholder="Credit note no" value={resolution.credit_note_no} onChange={(e) => setResolution((f) => ({ ...f, credit_note_no: e.target.value }))} />
                      <Input type="number" min={1} max={5} placeholder="Satisfaction 1-5" value={resolution.satisfaction_rating} onChange={(e) => setResolution((f) => ({ ...f, satisfaction_rating: e.target.value }))} />
                    </div>
                    <Button onClick={handleResolve} disabled={saving}>{saving ? "Saving…" : "Send for sign-off"}</Button>
                  </div>
                </>
              )}

              {(detail.complaint.status === "resolved" || detail.complaint.status === "closed") && (
                <div className="grid gap-2 md:grid-cols-2 text-sm rounded-md border p-3">
                  <div className="md:col-span-2"><span className="text-muted-foreground">Root cause: </span>{detail.complaint.root_cause || "—"}</div>
                  <div className="md:col-span-2"><span className="text-muted-foreground">Corrective action: </span>{detail.complaint.corrective_action || "—"}</div>
                  <div className="md:col-span-2"><span className="text-muted-foreground">Preventive action: </span>{detail.complaint.preventive_action || "—"}</div>
                  <div><span className="text-muted-foreground">Compensation: </span>{num(detail.complaint.compensation_amount)}</div>
                  <div><span className="text-muted-foreground">Replacement qty: </span>{num(detail.complaint.replacement_qty)}</div>
                  <div><span className="text-muted-foreground">Credit note: </span>{detail.complaint.credit_note_no || "—"}</div>
                  <div><span className="text-muted-foreground">Satisfaction: </span>{detail.complaint.satisfaction_rating ?? "—"}</div>
                  {detail.complaint.status === "resolved" && (
                    <p className="md:col-span-2 text-xs text-muted-foreground">Sales closes this from the Digital Approvals inbox.</p>
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter><Button variant="outline" onClick={() => setDetailOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ComplaintPage;
