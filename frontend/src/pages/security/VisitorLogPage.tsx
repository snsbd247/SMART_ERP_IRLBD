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
import { UserCheck, Plus, LogOut } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { checkInVisitor, checkOutVisitor, type VisitorLog } from "@/lib/security-api";

const VisitorLogPage = () => {
  const { toast } = useToast();
  const [onlyInside, setOnlyInside] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    visitor_name: "",
    mobile: "",
    company: "",
    purpose: "",
    whom_to_meet: "",
    department: "",
    person_count: "1",
    id_card_type: "",
    id_card_no: "",
    vehicle_no: "",
    badge_no: "",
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
  } = useServerPagedRows<VisitorLog>({
    table: "visitor_logs",
    orderBy: [{ col: "in_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });
  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleCheckIn = async () => {
    if (!form.visitor_name.trim()) {
      toast({ title: "Visitor name is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await checkInVisitor({
        visitor_name: form.visitor_name.trim(),
        mobile: form.mobile || null,
        company: form.company || null,
        purpose: form.purpose || null,
        whom_to_meet: form.whom_to_meet || null,
        department: form.department || null,
        person_count: Number(form.person_count || 1),
        id_card_type: form.id_card_type || null,
        id_card_no: form.id_card_no || null,
        vehicle_no: form.vehicle_no || null,
        badge_no: form.badge_no || null,
        remarks: form.remarks || null,
      } as any);
      toast({ title: "Visitor checked in" });
      setOpen(false);
      setForm({
        visitor_name: "", mobile: "", company: "", purpose: "", whom_to_meet: "", department: "",
        person_count: "1", id_card_type: "", id_card_no: "", vehicle_no: "", badge_no: "", remarks: "",
      });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleCheckOut = async (id: string) => {
    try {
      await checkOutVisitor(id);
      toast({ title: "Visitor checked out" });
      load();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserCheck className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Visitor Register</h1>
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
            <TableHead>Visit No</TableHead>
            <TableHead>Visitor</TableHead>
            <TableHead>Company</TableHead>
            <TableHead>To meet</TableHead>
            <TableHead>In</TableHead>
            <TableHead>Out</TableHead>
            <TableHead className="w-24">Action</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            ) : total === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No visitors recorded</TableCell></TableRow>
            ) : visible.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs">{r.visit_no}</TableCell>
                <TableCell>
                  <div className="font-medium">{r.visitor_name}</div>
                  <div className="text-xs text-muted-foreground">{r.mobile || ""}{r.person_count > 1 ? ` · ${r.person_count} people` : ""}</div>
                </TableCell>
                <TableCell>{r.company || "—"}</TableCell>
                <TableCell>{r.whom_to_meet || "—"}</TableCell>
                <TableCell className="text-xs">{r.in_at || "—"}</TableCell>
                <TableCell className="text-xs">{r.out_at || <Badge variant="secondary" className="bg-amber-100 text-amber-800">inside</Badge>}</TableCell>
                <TableCell>
                  {r.status === "in" && (
                    <Button size="sm" variant="outline" onClick={() => handleCheckOut(r.id)}>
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
          <DialogHeader><DialogTitle>Visitor check in</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1"><Label>Visitor name *</Label><Input value={form.visitor_name} onChange={(e) => setField("visitor_name", e.target.value)} /></div>
            <div className="space-y-1"><Label>Mobile</Label><Input value={form.mobile} onChange={(e) => setField("mobile", e.target.value)} /></div>
            <div className="space-y-1"><Label>Company</Label><Input value={form.company} onChange={(e) => setField("company", e.target.value)} /></div>
            <div className="space-y-1"><Label>Whom to meet</Label><Input value={form.whom_to_meet} onChange={(e) => setField("whom_to_meet", e.target.value)} /></div>
            <div className="space-y-1"><Label>Department</Label><Input value={form.department} onChange={(e) => setField("department", e.target.value)} /></div>
            <div className="space-y-1"><Label>Number of people</Label><Input type="number" min={1} value={form.person_count} onChange={(e) => setField("person_count", e.target.value)} /></div>
            <div className="space-y-1"><Label>ID card type</Label><Input value={form.id_card_type} onChange={(e) => setField("id_card_type", e.target.value)} placeholder="NID / Passport / Office ID" /></div>
            <div className="space-y-1"><Label>ID card no</Label><Input value={form.id_card_no} onChange={(e) => setField("id_card_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Vehicle no</Label><Input value={form.vehicle_no} onChange={(e) => setField("vehicle_no", e.target.value)} /></div>
            <div className="space-y-1"><Label>Badge no</Label><Input value={form.badge_no} onChange={(e) => setField("badge_no", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Purpose</Label><Input value={form.purpose} onChange={(e) => setField("purpose", e.target.value)} /></div>
            <div className="space-y-1 md:col-span-2"><Label>Remarks</Label><Input value={form.remarks} onChange={(e) => setField("remarks", e.target.value)} /></div>
          </div>
          <DialogFooter><Button onClick={handleCheckIn} disabled={saving}>{saving ? "Saving…" : "Check in"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default VisitorLogPage;
