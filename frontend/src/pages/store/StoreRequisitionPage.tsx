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
import { ClipboardList, Plus, PackageCheck, Printer, Trash2 } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import {
  createStoreRequisition,
  getStoreRequisition,
  issueStoreRequisition,
  type StoreRequisition,
  type StoreRequisitionDetail,
} from "@/lib/store-api";

interface ItemOption { id: string; item_code: string; item_name: string; }
interface WarehouseOption { id: string; name: string; }

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  rejected: "bg-red-100 text-red-800",
  partially_issued: "bg-purple-100 text-purple-800",
  issued: "bg-green-100 text-green-800",
  closed: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
};

interface LineDraft { item_id: string; uom: string; requested_qty: string; remarks: string; }
const emptyLine = (): LineDraft => ({ item_id: "", uom: "", requested_qty: "", remarks: "" });

const StoreRequisitionPage = () => {
  const { toast } = useToast();
  const [items, setItems] = useState<ItemOption[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    req_date: new Date().toISOString().slice(0, 10),
    department: "",
    warehouse_id: "",
    purpose: "",
    required_by: "",
    remarks: "",
  });
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);

  const [detail, setDetail] = useState<StoreRequisitionDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [issueQty, setIssueQty] = useState<Record<string, string>>({});
  const [issueWarehouse, setIssueWarehouse] = useState("");
  const [issuedTo, setIssuedTo] = useState("");
  const [acting, setActing] = useState(false);

  // One page of requisitions at a time, with the status filter applied by the
  // database, so the list no longer stops at the two hundredth requisition.
  const listFilters = useMemo<ServerFilter[]>(
    () => (statusFilter === "all" ? [] : [{ col: "status", op: "eq", val: statusFilter }]),
    [statusFilter],
  );

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh,
  } = useServerPagedRows<StoreRequisition>({
    table: "store_requisitions",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  const loadLookups = async () => {
    const [{ data: itemRows }, { data: whRows }] = await Promise.all([
      dataClient.from("item_master" as any).select("id,item_code,item_name").order("item_name").limit(1000),
      dataClient.from("warehouses" as any).select("id,name").order("name"),
    ]);
    setItems((itemRows || []) as any);
    setWarehouses((whRows || []) as any);
  };
  const load = async () => { await Promise.all([loadLookups(), refresh()]); };

  useEffect(() => { loadLookups(); }, []);
  const itemLabel = (id: string) => {
    const it = items.find((i) => i.id === id);
    return it ? `${it.item_code} — ${it.item_name}` : id;
  };

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, k: keyof LineDraft, v: string) =>
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));

  const handleCreate = async () => {
    const payloadItems = lines
      .filter((l) => l.item_id && Number(l.requested_qty) > 0)
      .map((l) => ({
        item_id: l.item_id,
        uom: l.uom || null,
        requested_qty: Number(l.requested_qty),
        remarks: l.remarks || null,
      }));
    if (payloadItems.length === 0) {
      toast({ title: "Add at least one item with a quantity", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      await createStoreRequisition({
        req_date: form.req_date,
        department: form.department || null,
        warehouse_id: form.warehouse_id || null,
        purpose: form.purpose || null,
        required_by: form.required_by || null,
        remarks: form.remarks || null,
        items: payloadItems,
      });
      toast({ title: "Requisition created", description: "It is now waiting for approval." });
      setCreateOpen(false);
      setLines([emptyLine()]);
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const d = await getStoreRequisition(id);
      setDetail(d);
      setIssueWarehouse(d.requisition.warehouse_id || warehouses[0]?.id || "");
      setIssuedTo(d.requisition.requested_by_name || "");
      setIssueQty(Object.fromEntries(d.items.map((i) => [
        i.id,
        String(Math.max(0, Number(i.approved_qty || 0) - Number(i.issued_qty || 0))),
      ])));
      setDetailOpen(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleIssue = async () => {
    if (!detail) return;
    if (!issueWarehouse) {
      toast({ title: "Choose the store warehouse", variant: "destructive" });
      return;
    }
    const issueLines = detail.items
      .map((i) => ({ requisition_item_id: i.id, qty: Number(issueQty[i.id] || 0) }))
      .filter((l) => l.qty > 0);
    if (issueLines.length === 0) {
      toast({ title: "Nothing to issue", variant: "destructive" });
      return;
    }

    setActing(true);
    try {
      const res = await issueStoreRequisition(detail.requisition.id, {
        issue_date: new Date().toISOString().slice(0, 10),
        warehouse_id: issueWarehouse,
        issued_to: issuedTo || null,
        lines: issueLines,
      });
      setDetail(res.requisition);
      setIssueQty(Object.fromEntries(res.requisition.items.map((i) => [
        i.id,
        String(Math.max(0, Number(i.approved_qty || 0) - Number(i.issued_qty || 0))),
      ])));
      toast({ title: "Material issued", description: `Issue slip ${res.issue.issue_no}` });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Store Requisition</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {["pending", "approved", "rejected", "partially_issued", "issued", "closed", "cancelled"].map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1" />New Requisition</Button>
        </div>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Req No</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Department</TableHead>
            <TableHead>Requested by</TableHead>
            <TableHead>Purpose</TableHead>
            <TableHead>Status</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : total === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No requisitions yet</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                <TableCell className="font-mono text-xs">{r.req_no}</TableCell>
                <TableCell>{r.req_date}</TableCell>
                <TableCell>{r.department || "—"}</TableCell>
                <TableCell>{r.requested_by_name || "—"}</TableCell>
                <TableCell className="text-xs">{r.purpose || "—"}</TableCell>
                <TableCell>
                  <Badge className={STATUS_COLORS[r.status] || "bg-muted"} variant="secondary">{r.status}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </CardContent></Card>

      {/* create */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Store Requisition</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1"><Label>Date *</Label><Input type="date" value={form.req_date} onChange={(e) => setField("req_date", e.target.value)} /></div>
            <div className="space-y-1"><Label>Department / Section</Label><Input value={form.department} onChange={(e) => setField("department", e.target.value)} placeholder="Injection Moulding" /></div>
            <div className="space-y-1">
              <Label>Store warehouse</Label>
              <Select value={form.warehouse_id} onValueChange={(v) => setField("warehouse_id", v)}>
                <SelectTrigger><SelectValue placeholder="Select store" /></SelectTrigger>
                <SelectContent>
                  {warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Required by</Label><Input type="date" value={form.required_by} onChange={(e) => setField("required_by", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Purpose</Label><Input value={form.purpose} onChange={(e) => setField("purpose", e.target.value)} placeholder="Shift A production" /></div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Items *</Label>
              <Button type="button" size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
                <Plus className="w-3.5 h-3.5 mr-1" />Add line
              </Button>
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <Select value={l.item_id} onValueChange={(v) => setLine(i, "item_id", v)}>
                    <SelectTrigger><SelectValue placeholder="Select item" /></SelectTrigger>
                    <SelectContent>
                      {items.map((it) => <SelectItem key={it.id} value={it.id}>{it.item_code} — {it.item_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <Input className="col-span-2" type="number" placeholder="Qty" value={l.requested_qty} onChange={(e) => setLine(i, "requested_qty", e.target.value)} />
                <Input className="col-span-2" placeholder="Unit" value={l.uom} onChange={(e) => setLine(i, "uom", e.target.value)} />
                <Input className="col-span-2" placeholder="Remarks" value={l.remarks} onChange={(e) => setLine(i, "remarks", e.target.value)} />
                <Button type="button" variant="ghost" size="icon" className="col-span-1 h-8 w-8 text-destructive"
                  onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls))}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-1"><Label>Remarks</Label><Textarea rows={2} value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>

          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Create & send for approval"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* detail + issue */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Requisition {detail?.requisition.req_no}
              {detail && <Badge className={STATUS_COLORS[detail.requisition.status] || "bg-muted"} variant="secondary">{detail.requisition.status}</Badge>}
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-muted-foreground">Date: </span>{detail.requisition.req_date}</div>
                <div><span className="text-muted-foreground">Department: </span>{detail.requisition.department || "—"}</div>
                <div><span className="text-muted-foreground">Requested by: </span>{detail.requisition.requested_by_name || "—"}</div>
                <div><span className="text-muted-foreground">Purpose: </span>{detail.requisition.purpose || "—"}</div>
              </div>

              <Table>
                <TableHeader><TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="w-24">Asked</TableHead>
                  <TableHead className="w-24">Approved</TableHead>
                  <TableHead className="w-24">Issued</TableHead>
                  <TableHead className="w-28">Issue now</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {detail.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>{itemLabel(it.item_id)}{it.uom ? ` (${it.uom})` : ""}</TableCell>
                      <TableCell>{it.requested_qty}</TableCell>
                      <TableCell>{it.approved_qty}</TableCell>
                      <TableCell>{it.issued_qty}</TableCell>
                      <TableCell>
                        {["approved", "partially_issued"].includes(detail.requisition.status) ? (
                          <Input className="h-8" type="number" value={issueQty[it.id] ?? ""} onChange={(e) => setIssueQty((q) => ({ ...q, [it.id]: e.target.value }))} />
                        ) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {["approved", "partially_issued"].includes(detail.requisition.status) && (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Issue from store *</Label>
                    <Select value={issueWarehouse} onValueChange={setIssueWarehouse}>
                      <SelectTrigger><SelectValue placeholder="Select store" /></SelectTrigger>
                      <SelectContent>
                        {warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1"><Label>Issued to</Label><Input value={issuedTo} onChange={(e) => setIssuedTo(e.target.value)} /></div>
                </div>
              )}

              {detail.issues.length > 0 && (
                <div className="space-y-1">
                  <Label>Issue slips</Label>
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    {detail.issues.map((i) => (
                      <li key={i.id}>{i.issue_no} · {i.issue_date} · issued to {i.issued_to || "—"}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                A requisition is approved in the Digital Approvals inbox. Issuing here takes the material out of the store and writes it to the stock ledger.
              </p>
            </div>
          )}
          <DialogFooter className="gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="w-4 h-4 mr-1" />Print</Button>
            {detail && ["approved", "partially_issued"].includes(detail.requisition.status) && (
              <Button size="sm" onClick={handleIssue} disabled={acting}>
                <PackageCheck className="w-4 h-4 mr-1" />{acting ? "Issuing…" : "Issue material"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StoreRequisitionPage;
