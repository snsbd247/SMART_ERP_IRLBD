import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Truck, Plus, LogOut } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { checkInVehicle, checkOutVehicle, type VehicleLog } from "@/lib/security-api";

const VehicleLogPage = () => {
  const { toast } = useToast();
  const [onlyInside, setOnlyInside] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outDialog, setOutDialog] = useState<VehicleLog | null>(null);
  const [outKm, setOutKm] = useState("");
  const [form, setForm] = useState({
    vehicle_no: "",
    vehicle_type: "",
    transporter: "",
    driver_name: "",
    driver_mobile: "",
    purpose: "",
    reference_type: "",
    reference_no: "",
    in_km: "",
    remarks: "",
  });

  // One page at a time, and "inside now" is asked of the database, so the log
  // no longer stops at the two hundredth entry.
  const listFilters = useMemo<ServerFilter[]>(
    () => (onlyInside ? [{ col: "status", op: "eq", val: "in" }] : []),
    [onlyInside],
  );

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: load,
  } = useServerPagedRows<VehicleLog>({
    table: "vehicle_logs",
    orderBy: [{ col: "in_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });
  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleCheckIn = async () => {
    if (!form.vehicle_no.trim()) {
      toast({ title: "Vehicle number is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await checkInVehicle({
        vehicle_no: form.vehicle_no.trim(),
        vehicle_type: form.vehicle_type || null,
        transporter: form.transporter || null,
        driver_name: form.driver_name || null,
        driver_mobile: form.driver_mobile || null,
        purpose: form.purpose || null,
        reference_type: form.reference_type || null,
        reference_no: form.reference_no || null,
        in_km: form.in_km ? Number(form.in_km) : null,
        remarks: form.remarks || null,
      } as any);
      toast({ title: "Vehicle checked in" });
      setOpen(false);
      setForm({
        vehicle_no: "", vehicle_type: "", transporter: "", driver_name: "", driver_mobile: "",
        purpose: "", reference_type: "", reference_no: "", in_km: "", remarks: "",
      });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleCheckOut = async () => {
    if (!outDialog) return;
    try {
      await checkOutVehicle(outDialog.id, outKm ? Number(outKm) : null);
      toast({ title: "Vehicle checked out" });
      setOutDialog(null);
      setOutKm("");
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Vehicle Register</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant={onlyInside ? "default" : "outline"} onClick={() => setOnlyInside(true)}>Inside now</Button>
          <Button size="sm" variant={onlyInside ? "outline" : "default"} onClick={() => setOnlyInside(false)}>All</Button>
          <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-4 h-4 mr-1" />Check in</Button>
        </div>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Log No</TableHead>
            <TableHead>Vehicle</TableHead>
            <TableHead>Driver</TableHead>
            <TableHead>Purpose</TableHead>
            <TableHead>In</TableHead>
            <TableHead>Out</TableHead>
            <TableHead className="w-24">Action</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : total === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No vehicles recorded</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs">{r.log_no}</TableCell>
                <TableCell>
                  <div className="font-medium">{r.vehicle_no}</div>
                  <div className="text-xs text-muted-foreground">{[r.vehicle_type, r.transporter].filter(Boolean).join(" · ")}</div>
                </TableCell>
                <TableCell>{r.driver_name || "—"}</TableCell>
                <TableCell className="text-xs">{[r.purpose, r.reference_no].filter(Boolean).join(" · ") || "—"}</TableCell>
                <TableCell className="text-xs">{r.in_at || "—"}</TableCell>
                <TableCell className="text-xs">{r.out_at || <Badge variant="secondary" className="bg-amber-100 text-amber-800">inside</Badge>}</TableCell>
                <TableCell>
                  {r.status === "in" && (
                    <Button size="sm" variant="outline" onClick={() => { setOutDialog(r); setOutKm(""); }}>
                      <LogOut className="w-3.5 h-3.5 mr-1" />Out
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </CardContent></Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Vehicle check in</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1"><Label>Vehicle no *</Label><Input value={form.vehicle_no} onChange={(e) => setField("vehicle_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Vehicle type</Label><Input value={form.vehicle_type} onChange={(e) => setField("vehicle_type", e.target.value)} placeholder="Truck / Covered van / Car" /></div>
            <div className="space-y-1"><Label>Transporter</Label><Input value={form.transporter} onChange={(e) => setField("transporter", e.target.value)} /></div>
            <div className="space-y-1"><Label>Driver name</Label><Input value={form.driver_name} onChange={(e) => setField("driver_name", e.target.value)} /></div>
            <div className="space-y-1"><Label>Driver mobile</Label><Input value={form.driver_mobile} onChange={(e) => setField("driver_mobile", e.target.value)} /></div>
            <div className="space-y-1"><Label>Odometer in (km)</Label><Input type="number" value={form.in_km} onChange={(e) => setField("in_km", e.target.value)} /></div>
            <div className="space-y-1"><Label>Reference type</Label><Input value={form.reference_type} onChange={(e) => setField("reference_type", e.target.value)} placeholder="GRN / DC / Gate pass" /></div>
            <div className="space-y-1"><Label>Reference no</Label><Input value={form.reference_no} onChange={(e) => setField("reference_no", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Purpose</Label><Input value={form.purpose} onChange={(e) => setField("purpose", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Remarks</Label><Input value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>
          </div>
          <DialogFooter><Button onClick={handleCheckIn} disabled={saving}>{saving ? "Saving…" : "Check in"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!outDialog} onOpenChange={(o) => !o && setOutDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Vehicle check out — {outDialog?.vehicle_no}</DialogTitle></DialogHeader>
          <div className="space-y-1">
            <Label>Odometer out (km)</Label>
            <Input type="number" value={outKm} onChange={(e) => setOutKm(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={handleCheckOut}>Check out</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default VehicleLogPage;
