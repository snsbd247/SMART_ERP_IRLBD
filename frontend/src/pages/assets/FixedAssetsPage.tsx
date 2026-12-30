/**
 * Fixed asset register: what the company owns, where it is, who holds it and
 * how much of it has been written off. Transfers, disposals and the
 * depreciation run all go through the server.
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
import { Building2, Plus, ArrowRightLeft, Trash2, Calculator } from "lucide-react";
import {
  getFixedAsset,
  transferAsset,
  disposeAsset,
  runDepreciation,
  getAssetSummary,
  ASSET_CONDITIONS,
  type FixedAsset,
  type FixedAssetDetail,
  type AssetSummaryRow,
} from "@/lib/asset-api";

interface Category { id: string; name: string; depreciation_rate: string | number; }

const STATUS_COLORS: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  transferred: "bg-blue-100 text-blue-800",
  disposed: "bg-muted text-muted-foreground",
  written_off: "bg-red-100 text-red-800",
};
const num = (v: unknown) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

const FixedAssetsPage = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<FixedAsset[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [summary, setSummary] = useState<AssetSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("active");
  const [search, setSearch] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    asset_code: "",
    asset_name: "",
    category_id: "",
    asset_type: "machine",
    serial_no: "",
    model_no: "",
    manufacturer: "",
    purchase_date: new Date().toISOString().slice(0, 10),
    supplier_name: "",
    invoice_no: "",
    purchase_cost: "",
    salvage_value: "",
    depreciation_rate: "",
    location: "",
    department: "",
    custodian_name: "",
    condition: "good",
    remarks: "",
  });

  const [detail, setDetail] = useState<FixedAssetDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [acting, setActing] = useState(false);
  const [transferForm, setTransferForm] = useState({ movement_date: new Date().toISOString().slice(0, 10), to_location: "", to_custodian: "", reason: "" });
  const [disposeForm, setDisposeForm] = useState({ disposal_date: new Date().toISOString().slice(0, 10), disposal_value: "", disposal_reason: "", status: "disposed" as "disposed" | "written_off" });

  const [depOpen, setDepOpen] = useState(false);
  const [depForm, setDepForm] = useState({ period_start: "", period_end: "" });

  const load = async () => {
    setLoading(true);
    const [{ data: assets }, { data: cats }] = await Promise.all([
      dataClient.from("fixed_assets" as any).select("*").order("asset_code").limit(1000),
      dataClient.from("asset_categories" as any).select("id,name,depreciation_rate").order("name"),
    ]);
    setRows((assets || []) as any);
    setCategories((cats || []) as any);
    try {
      setSummary(await getAssetSummary());
    } catch {
      setSummary([]);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return `${r.asset_code} ${r.asset_name} ${r.location || ""} ${r.custodian_name || ""}`.toLowerCase().includes(q);
    });
  }, [rows, statusFilter, search]);

  const totals = useMemo(() => ({
    cost: summary.reduce((s, r) => s + Number(r.cost || 0), 0),
    depreciation: summary.reduce((s, r) => s + Number(r.depreciation || 0), 0),
    wdv: summary.reduce((s, r) => s + Number(r.written_down_value || 0), 0),
  }), [summary]);

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name || "—";

  const handleCreate = async () => {
    if (!form.asset_code.trim() || !form.asset_name.trim()) {
      toast({ title: "Asset code and name are required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const { error } = await dataClient.from("fixed_assets" as any).insert({
        asset_code: form.asset_code.trim(),
        asset_name: form.asset_name.trim(),
        category_id: form.category_id || null,
        asset_type: form.asset_type || null,
        serial_no: form.serial_no || null,
        model_no: form.model_no || null,
        manufacturer: form.manufacturer || null,
        purchase_date: form.purchase_date || null,
        supplier_name: form.supplier_name || null,
        invoice_no: form.invoice_no || null,
        purchase_cost: Number(form.purchase_cost || 0),
        salvage_value: Number(form.salvage_value || 0),
        depreciation_rate: form.depreciation_rate === "" ? null : Number(form.depreciation_rate),
        location: form.location || null,
        department: form.department || null,
        custodian_name: form.custodian_name || null,
        condition: form.condition,
        status: "active",
        remarks: form.remarks || null,
      } as any);
      if (error) throw new Error(error.message);
      toast({ title: "Asset added to the register" });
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
      const d = await getFixedAsset(id);
      setDetail(d);
      setTransferForm({ movement_date: new Date().toISOString().slice(0, 10), to_location: "", to_custodian: "", reason: "" });
      setDetailOpen(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleTransfer = async () => {
    if (!detail) return;
    if (!transferForm.to_location && !transferForm.to_custodian) {
      toast({ title: "Give a new location or custodian", variant: "destructive" });
      return;
    }
    setActing(true);
    try {
      setDetail(await transferAsset(detail.asset.id, {
        movement_date: transferForm.movement_date,
        to_location: transferForm.to_location || null,
        to_custodian: transferForm.to_custodian || null,
        reason: transferForm.reason || null,
      }));
      toast({ title: "Asset transferred" });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleDispose = async () => {
    if (!detail) return;
    setActing(true);
    try {
      setDetail(await disposeAsset(detail.asset.id, {
        disposal_date: disposeForm.disposal_date,
        disposal_value: disposeForm.disposal_value === "" ? null : Number(disposeForm.disposal_value),
        disposal_reason: disposeForm.disposal_reason || null,
        status: disposeForm.status,
      }));
      toast({ title: "Asset removed from service" });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleDepreciation = async () => {
    if (!depForm.period_start || !depForm.period_end) {
      toast({ title: "Choose the period", variant: "destructive" });
      return;
    }
    setActing(true);
    try {
      const res = await runDepreciation(depForm);
      toast({
        title: `Depreciation run ${res.run_no}`,
        description: `${res.assets_charged} asset(s) charged ${num(res.total_depreciation)}, ${res.assets_skipped} skipped.`,
      });
      setDepOpen(false);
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
          <Building2 className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Fixed Asset Register</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setDepOpen(true)}>
            <Calculator className="w-4 h-4 mr-1" />Run depreciation
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4 mr-1" />New Asset</Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">Total cost</p>
          <p className="text-lg font-semibold">{num(totals.cost)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">Accumulated depreciation</p>
          <p className="text-lg font-semibold">{num(totals.depreciation)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">Written-down value</p>
          <p className="text-lg font-semibold">{num(totals.wdv)}</p>
        </CardContent></Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search code, name, location…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="disposed">Disposed</SelectItem>
            <SelectItem value="written_off">Written off</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Asset</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Custodian</TableHead>
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">WDV</TableHead>
            <TableHead>Status</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : visible.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">No assets</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                <TableCell className="font-mono text-xs">{r.asset_code}</TableCell>
                <TableCell>{r.asset_name}</TableCell>
                <TableCell className="text-xs">{categoryName(r.category_id)}</TableCell>
                <TableCell className="text-xs">{r.location || "—"}</TableCell>
                <TableCell className="text-xs">{r.custodian_name || "—"}</TableCell>
                <TableCell className="text-right">{num(r.purchase_cost)}</TableCell>
                <TableCell className="text-right">{num(Number(r.purchase_cost || 0) - Number(r.accumulated_depreciation || 0))}</TableCell>
                <TableCell><Badge className={STATUS_COLORS[r.status] || "bg-muted"} variant="secondary">{r.status}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>

      {/* create */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Asset</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1"><Label>Asset code *</Label><Input value={form.asset_code} onChange={(e) => setField("asset_code", e.target.value)} placeholder="FA-0001" /></div>
            <div className="space-y-1"><Label>Asset name *</Label><Input value={form.asset_name} onChange={(e) => setField("asset_name", e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={form.category_id} onValueChange={(v) => setField("category_id", v)}>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({c.depreciation_rate}%)</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Asset type</Label>
              <Select value={form.asset_type} onValueChange={(v) => setField("asset_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["machine", "vehicle", "building", "furniture", "it", "other"].map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Serial no</Label><Input value={form.serial_no} onChange={(e) => setField("serial_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Model</Label><Input value={form.model_no} onChange={(e) => setField("model_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Manufacturer</Label><Input value={form.manufacturer} onChange={(e) => setField("manufacturer", e.target.value)} /></div>
            <div className="space-y-1"><Label>Purchase date</Label><Input type="date" value={form.purchase_date} onChange={(e) => setField("purchase_date", e.target.value)} /></div>
            <div className="space-y-1"><Label>Supplier</Label><Input value={form.supplier_name} onChange={(e) => setField("supplier_name", e.target.value)} /></div>
            <div className="space-y-1"><Label>Invoice no</Label><Input value={form.invoice_no} onChange={(e) => setField("invoice_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Purchase cost</Label><Input type="number" value={form.purchase_cost} onChange={(e) => setField("purchase_cost", e.target.value)} /></div>
            <div className="space-y-1"><Label>Salvage value</Label><Input type="number" value={form.salvage_value} onChange={(e) => setField("salvage_value", e.target.value)} /></div>
            <div className="space-y-1"><Label>Depreciation rate % (overrides category)</Label><Input type="number" value={form.depreciation_rate} onChange={(e) => setField("depreciation_rate", e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Condition</Label>
              <Select value={form.condition} onValueChange={(v) => setField("condition", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ASSET_CONDITIONS.map((c) => <SelectItem key={c} value={c}>{c.replace(/_/g, " ")}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Location</Label><Input value={form.location} onChange={(e) => setField("location", e.target.value)} /></div>
            <div className="space-y-1"><Label>Department</Label><Input value={form.department} onChange={(e) => setField("department", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Custodian</Label><Input value={form.custodian_name} onChange={(e) => setField("custodian_name", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Remarks</Label><Textarea rows={2} value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Add to register"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* detail */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detail?.asset.asset_code} · {detail?.asset.asset_name}
              {detail && <Badge className={STATUS_COLORS[detail.asset.status] || "bg-muted"} variant="secondary">{detail.asset.status}</Badge>}
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-muted-foreground">Category: </span>{categoryName(detail.asset.category_id)}</div>
                <div><span className="text-muted-foreground">Serial: </span>{detail.asset.serial_no || "—"}</div>
                <div><span className="text-muted-foreground">Location: </span>{detail.asset.location || "—"}</div>
                <div><span className="text-muted-foreground">Custodian: </span>{detail.asset.custodian_name || "—"}</div>
                <div><span className="text-muted-foreground">Cost: </span>{num(detail.asset.purchase_cost)}</div>
                <div><span className="text-muted-foreground">Accumulated depreciation: </span>{num(detail.asset.accumulated_depreciation)}</div>
                <div><span className="text-muted-foreground">Written-down value: </span>
                  {num(Number(detail.asset.purchase_cost || 0) - Number(detail.asset.accumulated_depreciation || 0))}</div>
                <div><span className="text-muted-foreground">Condition: </span>{detail.asset.condition}</div>
              </div>

              {detail.asset.status === "active" && (
                <div className="space-y-2 border-t pt-3">
                  <Label className="flex items-center gap-1"><ArrowRightLeft className="w-3.5 h-3.5" />Transfer</Label>
                  <div className="grid gap-2 md:grid-cols-4">
                    <Input type="date" value={transferForm.movement_date} onChange={(e) => setTransferForm((f) => ({ ...f, movement_date: e.target.value }))} />
                    <Input placeholder="New location" value={transferForm.to_location} onChange={(e) => setTransferForm((f) => ({ ...f, to_location: e.target.value }))} />
                    <Input placeholder="New custodian" value={transferForm.to_custodian} onChange={(e) => setTransferForm((f) => ({ ...f, to_custodian: e.target.value }))} />
                    <Button size="sm" onClick={handleTransfer} disabled={acting}>Transfer</Button>
                  </div>

                  <Label className="flex items-center gap-1 pt-2"><Trash2 className="w-3.5 h-3.5" />Dispose / write off</Label>
                  <div className="grid gap-2 md:grid-cols-4">
                    <Input type="date" value={disposeForm.disposal_date} onChange={(e) => setDisposeForm((f) => ({ ...f, disposal_date: e.target.value }))} />
                    <Input type="number" placeholder="Sale value" value={disposeForm.disposal_value} onChange={(e) => setDisposeForm((f) => ({ ...f, disposal_value: e.target.value }))} />
                    <Select value={disposeForm.status} onValueChange={(v) => setDisposeForm((f) => ({ ...f, status: v as any }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="disposed">Disposed / sold</SelectItem>
                        <SelectItem value="written_off">Written off</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button size="sm" variant="destructive" onClick={handleDispose} disabled={acting}>Confirm</Button>
                  </div>
                  <Input placeholder="Reason" value={disposeForm.disposal_reason} onChange={(e) => setDisposeForm((f) => ({ ...f, disposal_reason: e.target.value }))} />
                </div>
              )}

              {detail.movements.length > 0 && (
                <div className="space-y-1">
                  <Label>History</Label>
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    {detail.movements.map((m) => (
                      <li key={m.id}>
                        {m.movement_date} · {m.movement_type}
                        {m.to_location ? ` → ${m.to_location}` : ""}
                        {m.to_custodian ? ` · ${m.to_custodian}` : ""}
                        {m.amount ? ` · ${num(m.amount)}` : ""}
                        {m.reason ? ` · ${m.reason}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detail.depreciation.length > 0 && (
                <div className="space-y-1">
                  <Label>Depreciation charged</Label>
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Period</TableHead>
                      <TableHead className="text-right">Opening</TableHead>
                      <TableHead className="text-right">Charge</TableHead>
                      <TableHead className="text-right">Closing</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {detail.depreciation.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell className="text-xs">{d.period_start} – {d.period_end}</TableCell>
                          <TableCell className="text-right">{num(d.opening_value)}</TableCell>
                          <TableCell className="text-right">{num(d.depreciation_amount)}</TableCell>
                          <TableCell className="text-right">{num(d.closing_value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* depreciation run */}
      <Dialog open={depOpen} onOpenChange={setDepOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Run depreciation</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1"><Label>Period start *</Label><Input type="date" value={depForm.period_start} onChange={(e) => setDepForm((f) => ({ ...f, period_start: e.target.value }))} /></div>
            <div className="space-y-1"><Label>Period end *</Label><Input type="date" value={depForm.period_end} onChange={(e) => setDepForm((f) => ({ ...f, period_end: e.target.value }))} /></div>
            <p className="text-xs text-muted-foreground">
              Every active asset with a rate is charged for this period. A period already charged for an asset is skipped, so running it twice changes nothing.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={handleDepreciation} disabled={acting}>{acting ? "Running…" : "Run"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default FixedAssetsPage;
