/**
 * Proof of delivery: who received the goods, how much arrived, the signature
 * or photo taken at the gate and where it happened. Sales confirms it from the
 * approvals inbox, so the signed paper challan no longer has to come back.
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
import { PackageCheck, Plus, MapPin, Printer } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import { DocumentCode } from "@/components/common/DocumentCode";
import {
  createDeliveryProof,
  getDeliveryProof,
  listPendingChallans,
  type DeliveryProof,
  type DeliveryProofDetail,
  type PendingChallan,
} from "@/lib/pod-api";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  confirmed: "bg-green-100 text-green-800",
  disputed: "bg-red-100 text-red-800",
};
const num = (v: unknown) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

interface Line { description: string; uom: string; challan_qty: string; received_qty: string; damaged_qty: string; remarks: string; }
const emptyLine = (): Line => ({ description: "", uom: "", challan_qty: "", received_qty: "", damaged_qty: "", remarks: "" });

const DeliveryProofPage = () => {
  const { toast } = useToast();
  const [challans, setChallans] = useState<PendingChallan[]>([]);
  const [totals, setTotals] = useState({ pending: 0, shortage: 0 });
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const term = useDebounced(search);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    delivery_date: new Date().toISOString().slice(0, 10),
    challan_no: "",
    customer_name: "",
    delivery_address: "",
    received_by_name: "",
    received_by_designation: "",
    received_by_phone: "",
    driver_name: "",
    vehicle_no: "",
    signature_path: "",
    photo_path: "",
    location_text: "",
    latitude: "",
    longitude: "",
    remarks: "",
  });
  const [lines, setLines] = useState<Line[]>([emptyLine()]);

  const [detail, setDetail] = useState<DeliveryProofDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // The status and the search are applied by the database, so the list no
  // longer stops at a fixed number of rows.
  const listFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [];
    if (statusFilter !== "all") list.push({ col: "status", op: "eq", val: statusFilter });
    if (term.trim()) list.push({ col: "pod_no", op: "ilike", val: `%${term.trim()}%` });
    return list;
  }, [statusFilter, term]);

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: refreshList,
  } = useServerPagedRows<DeliveryProof>({
    table: "delivery_proofs",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  // The cards cover every proof of delivery, not the page on screen, so they
  // are read separately with only the columns they add up.
  const loadStats = async () => {
    const { data } = await dataClient.from("delivery_proofs" as any).select("status,shortage_qty,damaged_qty");
    const all = ((data as any[]) || []);
    setTotals({
      pending: all.filter((r) => r.status === "pending").length,
      shortage: all.reduce((s, r) => s + Number(r.shortage_qty || 0) + Number(r.damaged_qty || 0), 0),
    });
  };

  const loadChallans = async () => {
    try { setChallans(await listPendingChallans()); } catch { setChallans([]); }
  };

  const load = async () => { await Promise.all([loadChallans(), loadStats(), refreshList()]); };

  useEffect(() => { loadChallans(); loadStats(); }, []);

  const stats = useMemo(() => ({
    pending: totals.pending,
    shortage: totals.shortage,
    waiting: challans.length,
  }), [totals, challans]);

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, k: keyof Line, v: string) =>
    setLines((p) => p.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));

  const captureLocation = () => {
    if (!navigator.geolocation) {
      toast({ title: "This device cannot give a location", variant: "destructive" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({ ...f, latitude: String(pos.coords.latitude.toFixed(6)), longitude: String(pos.coords.longitude.toFixed(6)) }));
        toast({ title: "Location captured" });
      },
      () => toast({ title: "Could not read the location", variant: "destructive" }),
    );
  };

  const handleCreate = async () => {
    const valid = lines.filter((l) => Number(l.challan_qty || 0) > 0);
    if (!form.received_by_name.trim() || valid.length === 0) {
      toast({ title: "Receiver name and at least one line are required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createDeliveryProof({
        delivery_date: form.delivery_date,
        challan_no: form.challan_no || null,
        customer_name: form.customer_name || null,
        delivery_address: form.delivery_address || null,
        received_by_name: form.received_by_name.trim(),
        received_by_designation: form.received_by_designation || null,
        received_by_phone: form.received_by_phone || null,
        driver_name: form.driver_name || null,
        vehicle_no: form.vehicle_no || null,
        signature_path: form.signature_path || null,
        photo_path: form.photo_path || null,
        location_text: form.location_text || null,
        latitude: form.latitude ? Number(form.latitude) : null,
        longitude: form.longitude ? Number(form.longitude) : null,
        remarks: form.remarks || null,
        items: valid.map((l) => ({
          description: l.description || null,
          uom: l.uom || null,
          challan_qty: Number(l.challan_qty),
          received_qty: Number(l.received_qty || 0),
          damaged_qty: l.damaged_qty ? Number(l.damaged_qty) : null,
          remarks: l.remarks || null,
        })),
      });
      toast({ title: "Delivery proof recorded", description: "Sales will confirm it from the approvals inbox." });
      setCreateOpen(false);
      setLines([emptyLine()]);
      setForm((f) => ({ ...f, challan_no: "", received_by_name: "", received_by_phone: "", remarks: "", signature_path: "", photo_path: "" }));
      await load();
    } catch (e: any) {
      toast({ title: "Could not record", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      setDetail(await getDeliveryProof(id));
      setDetailOpen(true);
    } catch (e: any) {
      toast({ title: "Could not open", description: e.message, variant: "destructive" });
    }
  };

  const pickChallan = (dc: string) => {
    const row = challans.find((c) => c.dc_number === dc);
    setForm((f) => ({ ...f, challan_no: dc }));
    if (row) setLines([{ ...emptyLine(), description: `Challan ${dc}`, challan_qty: String(row.qty || ""), received_qty: String(row.qty || "") }]);
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><PackageCheck className="h-6 w-6" /> Proof of Delivery</h1>
          <p className="text-sm text-muted-foreground">Record who received the goods, what arrived and the signature taken at the gate.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4 mr-1" /> Record Delivery</Button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Waiting for confirmation</div><div className="text-2xl font-semibold">{stats.pending}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Short or damaged qty</div><div className="text-2xl font-semibold">{num(stats.shortage)}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Challans without a proof</div><div className="text-2xl font-semibold">{stats.waiting}</div></CardContent></Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search POD #" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="disputed">Disputed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>POD No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Challan</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Received by</TableHead>
                <TableHead className="text-right">Delivered</TableHead>
                <TableHead className="text-right">Short/Damaged</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>
              ) : total === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No delivery proofs yet.</TableCell></TableRow>
              ) : (
                visible.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                    <TableCell className="font-medium">{r.pod_no}</TableCell>
                    <TableCell>{(r.delivery_date || "").slice(0, 10)}</TableCell>
                    <TableCell>{r.challan_no || "—"}</TableCell>
                    <TableCell>{r.customer_name || "—"}</TableCell>
                    <TableCell>{r.received_by_name}</TableCell>
                    <TableCell className="text-right">{num(r.delivered_qty)}</TableCell>
                    <TableCell className="text-right">{num(Number(r.shortage_qty || 0) + Number(r.damaged_qty || 0))}</TableCell>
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
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Record a Delivery</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-3">
            <div><Label>Delivery date</Label><Input type="date" value={form.delivery_date} onChange={(e) => setField("delivery_date", e.target.value)} /></div>
            <div>
              <Label>Challan</Label>
              {challans.length > 0 ? (
                <Select value={form.challan_no || "none"} onValueChange={(v) => (v === "none" ? setField("challan_no", "") : pickChallan(v))}>
                  <SelectTrigger><SelectValue placeholder="Pick a challan" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Type it below</SelectItem>
                    {challans.map((c) => <SelectItem key={c.dc_number} value={c.dc_number}>{c.dc_number} · {num(c.qty)}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={form.challan_no} onChange={(e) => setField("challan_no", e.target.value)} />
              )}
            </div>
            <div><Label>Challan no</Label><Input value={form.challan_no} onChange={(e) => setField("challan_no", e.target.value)} /></div>
            <div><Label>Customer</Label><Input value={form.customer_name} onChange={(e) => setField("customer_name", e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Delivery address</Label><Input value={form.delivery_address} onChange={(e) => setField("delivery_address", e.target.value)} /></div>
            <div><Label>Received by</Label><Input value={form.received_by_name} onChange={(e) => setField("received_by_name", e.target.value)} /></div>
            <div><Label>Designation</Label><Input value={form.received_by_designation} onChange={(e) => setField("received_by_designation", e.target.value)} /></div>
            <div><Label>Phone</Label><Input value={form.received_by_phone} onChange={(e) => setField("received_by_phone", e.target.value)} /></div>
            <div><Label>Driver</Label><Input value={form.driver_name} onChange={(e) => setField("driver_name", e.target.value)} /></div>
            <div><Label>Vehicle no</Label><Input value={form.vehicle_no} onChange={(e) => setField("vehicle_no", e.target.value)} /></div>
            <div><Label>Location note</Label><Input value={form.location_text} onChange={(e) => setField("location_text", e.target.value)} /></div>
            <div><Label>Signature file path</Label><Input value={form.signature_path} onChange={(e) => setField("signature_path", e.target.value)} placeholder="attachments/pod/sign.png" /></div>
            <div><Label>Photo file path</Label><Input value={form.photo_path} onChange={(e) => setField("photo_path", e.target.value)} /></div>
            <div className="flex items-end gap-2">
              <div className="flex-1"><Label>Latitude</Label><Input value={form.latitude} onChange={(e) => setField("latitude", e.target.value)} /></div>
              <div className="flex-1"><Label>Longitude</Label><Input value={form.longitude} onChange={(e) => setField("longitude", e.target.value)} /></div>
              <Button type="button" variant="outline" size="icon" onClick={captureLocation} title="Capture location"><MapPin className="h-4 w-4" /></Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Lines</Label>
              <Button size="sm" variant="outline" onClick={() => setLines((p) => [...p, emptyLine()])}>Add line</Button>
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-6">
                <Input placeholder="Description" value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} />
                <Input placeholder="UoM" value={l.uom} onChange={(e) => setLine(i, "uom", e.target.value)} />
                <Input type="number" placeholder="Challan qty" value={l.challan_qty} onChange={(e) => setLine(i, "challan_qty", e.target.value)} />
                <Input type="number" placeholder="Received qty" value={l.received_qty} onChange={(e) => setLine(i, "received_qty", e.target.value)} />
                <Input type="number" placeholder="Damaged" value={l.damaged_qty} onChange={(e) => setLine(i, "damaged_qty", e.target.value)} />
                <Input placeholder="Remarks" value={l.remarks} onChange={(e) => setLine(i, "remarks", e.target.value)} />
              </div>
            ))}
          </div>

          <div><Label>Remarks</Label><Textarea rows={2} value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Record"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detail?.proof.pod_no}
              {detail && <Badge className={STATUS_COLORS[detail.proof.status] || ""}>{detail.proof.status}</Badge>}
            </DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="space-y-4">
              {detail.proof.challan_no && (
                <div className="flex justify-end">
                  <DocumentCode type="delivery-challan" number={detail.proof.challan_no} size={84} />
                </div>
              )}

              <div className="grid gap-2 md:grid-cols-3 text-sm">
                <div><span className="text-muted-foreground">Date: </span>{(detail.proof.delivery_date || "").slice(0, 10)}</div>
                <div><span className="text-muted-foreground">Challan: </span>{detail.proof.challan_no || "—"}</div>
                <div><span className="text-muted-foreground">Customer: </span>{detail.proof.customer_name || "—"}</div>
                <div><span className="text-muted-foreground">Received by: </span>{detail.proof.received_by_name}</div>
                <div><span className="text-muted-foreground">Designation: </span>{detail.proof.received_by_designation || "—"}</div>
                <div><span className="text-muted-foreground">Phone: </span>{detail.proof.received_by_phone || "—"}</div>
                <div><span className="text-muted-foreground">Driver: </span>{detail.proof.driver_name || "—"}</div>
                <div><span className="text-muted-foreground">Vehicle: </span>{detail.proof.vehicle_no || "—"}</div>
                <div>
                  <span className="text-muted-foreground">Location: </span>
                  {detail.proof.latitude && detail.proof.longitude
                    ? `${detail.proof.latitude}, ${detail.proof.longitude}`
                    : detail.proof.location_text || "—"}
                </div>
                <div className="md:col-span-3"><span className="text-muted-foreground">Address: </span>{detail.proof.delivery_address || "—"}</div>
                {detail.proof.dispute_reason && (
                  <div className="md:col-span-3 text-red-700"><span className="text-muted-foreground">Dispute: </span>{detail.proof.dispute_reason}</div>
                )}
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Description</TableHead>
                    <TableHead>UoM</TableHead>
                    <TableHead className="text-right">Challan</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                    <TableHead className="text-right">Short</TableHead>
                    <TableHead className="text-right">Damaged</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>{it.description || "—"}</TableCell>
                      <TableCell>{it.uom || "—"}</TableCell>
                      <TableCell className="text-right">{num(it.challan_qty)}</TableCell>
                      <TableCell className="text-right">{num(it.received_qty)}</TableCell>
                      <TableCell className="text-right">{num(it.shortage_qty)}</TableCell>
                      <TableCell className="text-right">{num(it.damaged_qty)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {(detail.proof.signature_path || detail.proof.photo_path) && (
                <div className="text-sm text-muted-foreground">
                  {detail.proof.signature_path && <div>Signature: {detail.proof.signature_path}</div>}
                  {detail.proof.photo_path && <div>Photo: {detail.proof.photo_path}</div>}
                </div>
              )}

              {detail.proof.status === "pending" && (
                <p className="text-xs text-muted-foreground">Sales confirms or disputes this delivery from the Digital Approvals inbox.</p>
              )}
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

export default DeliveryProofPage;
