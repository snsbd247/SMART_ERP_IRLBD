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
import { Plus, DoorOpen, LogIn, LogOut, Printer, Trash2 } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { DocumentCode } from "@/components/common/DocumentCode";
import {
  GATE_PASS_TYPES,
  createGatePass,
  gatePassIn,
  gatePassOut,
  getGatePass,
  type GatePass,
  type GatePassDetail,
  type GatePassType,
} from "@/lib/security-api";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  rejected: "bg-red-100 text-red-800",
  out: "bg-purple-100 text-purple-800",
  returned: "bg-green-100 text-green-800",
  closed: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
};

const TYPE_LABELS: Record<string, string> = {
  inward: "Inward",
  outward_returnable: "Outward — returnable",
  outward_non_returnable: "Outward — non-returnable",
};

interface LineDraft {
  description: string;
  uom: string;
  qty: string;
  remarks: string;
}

const emptyLine = (): LineDraft => ({ description: "", uom: "", qty: "", remarks: "" });

const GatePassPage = () => {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    pass_type: "outward_non_returnable" as GatePassType,
    pass_date: new Date().toISOString().slice(0, 10),
    party_type: "",
    party_name: "",
    reference_type: "",
    reference_no: "",
    vehicle_no: "",
    driver_name: "",
    driver_mobile: "",
    carried_by: "",
    purpose: "",
    expected_return_date: "",
    remarks: "",
  });
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);

  const [detail, setDetail] = useState<GatePassDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [returns, setReturns] = useState<Record<string, string>>({});
  const [acting, setActing] = useState(false);

  // One page of passes at a time, with the status filter applied by the
  // database, so the list no longer stops at the two hundredth pass.
  const listFilters = useMemo<ServerFilter[]>(
    () => (statusFilter === "all" ? [] : [{ col: "status", op: "eq", val: statusFilter }]),
    [statusFilter],
  );

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: load,
  } = useServerPagedRows<GatePass>({
    table: "gate_passes",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  const setField = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const setLine = (i: number, key: keyof LineDraft, value: string) =>
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)));

  const openCreate = () => {
    setForm({
      pass_type: "outward_non_returnable",
      pass_date: new Date().toISOString().slice(0, 10),
      party_type: "",
      party_name: "",
      reference_type: "",
      reference_no: "",
      vehicle_no: "",
      driver_name: "",
      driver_mobile: "",
      carried_by: "",
      purpose: "",
      expected_return_date: "",
      remarks: "",
    });
    setLines([emptyLine()]);
    setCreateOpen(true);
  };

  const handleCreate = async () => {
    const items = lines
      .filter((l) => l.description.trim())
      .map((l) => ({
        description: l.description.trim(),
        uom: l.uom || null,
        qty: Number(l.qty || 0),
        remarks: l.remarks || null,
      }));
    if (items.length === 0) {
      toast({ title: "Add at least one item", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      await createGatePass({
        pass_type: form.pass_type,
        pass_date: form.pass_date,
        party_type: form.party_type || null,
        party_name: form.party_name || null,
        reference_type: form.reference_type || null,
        reference_no: form.reference_no || null,
        vehicle_no: form.vehicle_no || null,
        driver_name: form.driver_name || null,
        driver_mobile: form.driver_mobile || null,
        carried_by: form.carried_by || null,
        purpose: form.purpose || null,
        expected_return_date: form.expected_return_date || null,
        remarks: form.remarks || null,
        items,
      });
      toast({ title: "Gate pass created", description: "It is now waiting for approval." });
      setCreateOpen(false);
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const d = await getGatePass(id);
      setDetail(d);
      setReturns(Object.fromEntries(d.items.map((i) => [i.id, String(i.returned_qty ?? 0)])));
      setDetailOpen(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const doGateOut = async () => {
    if (!detail) return;
    setActing(true);
    try {
      const d = await gatePassOut(detail.pass.id);
      setDetail(d);
      toast({ title: "Gate out recorded" });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const doGateIn = async () => {
    if (!detail) return;
    setActing(true);
    try {
      const d = await gatePassIn(
        detail.pass.id,
        detail.items.map((i) => ({ id: i.id, returned_qty: Number(returns[i.id] || 0) })),
      );
      setDetail(d);
      toast({ title: "Gate in recorded" });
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
          <DoorOpen className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Gate Pass</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {["pending", "approved", "rejected", "out", "returned", "closed", "cancelled"].map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={openCreate}><Plus className="w-4 h-4 mr-1" />New Gate Pass</Button>
        </div>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Pass No</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Party</TableHead>
            <TableHead>Vehicle</TableHead>
            <TableHead>Status</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : total === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No gate passes yet</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                <TableCell className="font-mono text-xs">{r.pass_no}</TableCell>
                <TableCell>{r.pass_date}</TableCell>
                <TableCell className="text-xs">{TYPE_LABELS[r.pass_type] || r.pass_type}</TableCell>
                <TableCell>{r.party_name || "—"}</TableCell>
                <TableCell>{r.vehicle_no || "—"}</TableCell>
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
          <DialogHeader><DialogTitle>New Gate Pass</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label>Pass type *</Label>
              <Select value={form.pass_type} onValueChange={(v) => setField("pass_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {GATE_PASS_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Date *</Label>
              <Input type="date" value={form.pass_date} onChange={(e) => setField("pass_date", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Party name</Label>
              <Input value={form.party_name} onChange={(e) => setField("party_name", e.target.value)} placeholder="Supplier, customer or person" />
            </div>
            <div className="space-y-1">
              <Label>Party type</Label>
              <Input value={form.party_type} onChange={(e) => setField("party_type", e.target.value)} placeholder="supplier / customer / employee" />
            </div>
            <div className="space-y-1">
              <Label>Reference type</Label>
              <Input value={form.reference_type} onChange={(e) => setField("reference_type", e.target.value)} placeholder="GRN / DC / PO / Job" />
            </div>
            <div className="space-y-1">
              <Label>Reference no</Label>
              <Input value={form.reference_no} onChange={(e) => setField("reference_no", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Vehicle no</Label>
              <Input value={form.vehicle_no} onChange={(e) => setField("vehicle_no", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Driver name</Label>
              <Input value={form.driver_name} onChange={(e) => setField("driver_name", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Driver mobile</Label>
              <Input value={form.driver_mobile} onChange={(e) => setField("driver_mobile", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Carried by</Label>
              <Input value={form.carried_by} onChange={(e) => setField("carried_by", e.target.value)} />
            </div>
            {form.pass_type === "outward_returnable" && (
              <div className="space-y-1">
                <Label>Expected return date</Label>
                <Input type="date" value={form.expected_return_date} onChange={(e) => setField("expected_return_date", e.target.value)} />
              </div>
            )}
            <div className="space-y-1 md:col-span-2">
              <Label>Purpose</Label>
              <Input value={form.purpose} onChange={(e) => setField("purpose", e.target.value)} />
            </div>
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
                <Input className="col-span-5" placeholder="Description" value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} />
                <Input className="col-span-2" placeholder="Qty" type="number" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} />
                <Input className="col-span-2" placeholder="Unit" value={l.uom} onChange={(e) => setLine(i, "uom", e.target.value)} />
                <Input className="col-span-2" placeholder="Remarks" value={l.remarks} onChange={(e) => setLine(i, "remarks", e.target.value)} />
                <Button type="button" variant="ghost" size="icon" className="col-span-1 h-8 w-8 text-destructive"
                  onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls))}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <Label>Remarks</Label>
            <Textarea rows={2} value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} />
          </div>

          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Create & send for approval"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* detail */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto print:shadow-none">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Gate Pass {detail?.pass.pass_no}
              {detail && <Badge className={STATUS_COLORS[detail.pass.status] || "bg-muted"} variant="secondary">{detail.pass.status}</Badge>}
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="flex justify-end">
                <DocumentCode type="gate-pass" number={detail.pass.pass_no} size={84} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-muted-foreground">Type: </span>{TYPE_LABELS[detail.pass.pass_type] || detail.pass.pass_type}</div>
                <div><span className="text-muted-foreground">Date: </span>{detail.pass.pass_date}</div>
                <div><span className="text-muted-foreground">Party: </span>{detail.pass.party_name || "—"}</div>
                <div><span className="text-muted-foreground">Reference: </span>{[detail.pass.reference_type, detail.pass.reference_no].filter(Boolean).join(" ") || "—"}</div>
                <div><span className="text-muted-foreground">Vehicle: </span>{detail.pass.vehicle_no || "—"}</div>
                <div><span className="text-muted-foreground">Driver: </span>{detail.pass.driver_name || "—"}</div>
                <div><span className="text-muted-foreground">Carried by: </span>{detail.pass.carried_by || "—"}</div>
                <div><span className="text-muted-foreground">Purpose: </span>{detail.pass.purpose || "—"}</div>
                <div><span className="text-muted-foreground">Gate out: </span>{detail.pass.gate_out_at || "—"}</div>
                <div><span className="text-muted-foreground">Gate in: </span>{detail.pass.gate_in_at || "—"}</div>
              </div>

              <Table>
                <TableHeader><TableRow>
                  <TableHead>Description</TableHead>
                  <TableHead className="w-24">Qty</TableHead>
                  <TableHead className="w-20">Unit</TableHead>
                  <TableHead className="w-28">Returned</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {detail.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>{it.description}</TableCell>
                      <TableCell>{it.qty}</TableCell>
                      <TableCell>{it.uom || "—"}</TableCell>
                      <TableCell>
                        {detail.pass.status === "out" && detail.pass.pass_type === "outward_returnable" ? (
                          <Input className="h-8" type="number" value={returns[it.id] ?? ""} onChange={(e) => setReturns((r) => ({ ...r, [it.id]: e.target.value }))} />
                        ) : (
                          it.returned_qty
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <p className="text-xs text-muted-foreground">
                A gate pass is approved from the Digital Approvals inbox. The security desk then stamps gate out and, for a returnable pass, gate in.
              </p>
            </div>
          )}
          <DialogFooter className="gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="w-4 h-4 mr-1" />Print</Button>
            {detail?.pass.status === "approved" && (
              <Button size="sm" onClick={doGateOut} disabled={acting}><LogOut className="w-4 h-4 mr-1" />Gate out</Button>
            )}
            {detail?.pass.status === "out" && (
              <Button size="sm" onClick={doGateIn} disabled={acting}><LogIn className="w-4 h-4 mr-1" />Gate in</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default GatePassPage;
