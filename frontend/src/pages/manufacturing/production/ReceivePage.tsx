import { useCallback, useEffect, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import {
  productionApi,
  type ProdReceipt, type ProdSection, type ProdShift, type PendingLine,
} from "@/lib/production-api";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput } from "@/components/ui/date-input";
import { toast } from "sonner";
import { CheckCircle, XCircle, Trash2, PackageCheck, Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AttachmentPanel from "@/components/AttachmentPanel";

type ReceiptType = "printing" | "store";

const today = () => new Date().toISOString().split("T")[0];
const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "The action could not be completed");
const num = (v: unknown) => Number(v || 0);

interface Picked { qty: string }

const ReceivePage = ({ mode }: { mode: ReceiptType }) => {
  const isStore = mode === "store";

  const [pending, setPending] = useState<PendingLine[]>([]);
  const [picked, setPicked] = useState<Record<string, Picked>>({});
  const [receipts, setReceipts] = useState<ProdReceipt[]>([]);
  const [filesFor, setFilesFor] = useState<ProdReceipt | null>(null);
  const [sections, setSections] = useState<ProdSection[]>([]);
  /** Sections this user is in-charge of; empty means unrestricted (admin, manager). */
  const [mySections, setMySections] = useState<ProdSection[]>([]);
  const [shifts, setShifts] = useState<ProdShift[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [head, setHead] = useState({
    receipt_date: today(), shift_id: "", from_section_id: "", to_section_id: "", warehouse_id: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pend, recs] = await Promise.all([
        productionApi.receipts.pending(mode),
        productionApi.receipts.list({ receipt_type: mode }),
      ]);
      setPending(pend); setReceipts(recs); setPicked({});
    } catch (e) { err(e); }
    setLoading(false);
  }, [mode]);

  useEffect(() => {
    (async () => {
      try {
        const [sec, shf, mine] = await Promise.all([
          productionApi.sections.list(), productionApi.shifts.list(),
          productionApi.incharges.mine().catch(() => []),
        ]);
        setSections(sec); setShifts(shf);
        const ids = new Set((mine as any[]).map((m) => m.section_id));
        setMySections(ids.size ? sec.filter((x) => ids.has(x.id)) : sec);
        const wh = await dataClient.from("warehouses").select("id, name").order("name");
        setWarehouses(((wh.data || []) as any[]).map((w) => ({ id: w.id, name: w.name })));
      } catch (e) { err(e); }
    })();
  }, []);

  useEffect(() => { load(); }, [load]);

  const pick = (line: PendingLine, qty: string) =>
    setPicked((p) => ({ ...p, [line.id]: { qty } }));

  const pickAll = () =>
    setPicked(Object.fromEntries(pending.map((l) => [l.id, { qty: String(num(l.pending_qty)) }])));

  const save = async () => {
    const lines = pending
      .map((l) => ({ line: l, q: num(picked[l.id]?.qty) }))
      .filter(({ q }) => q > 0)
      .map(({ line, q }) => ({ entry_line_id: line.id, qty_sent: q, qty_received: q }));

    if (!lines.length) { toast.error("Enter a quantity on at least one line"); return; }
    if (isStore && !head.warehouse_id) { toast.error("Select a store / warehouse"); return; }

    setSaving(true);
    try {
      await productionApi.receipts.create({
        receipt_type: mode,
        receipt_date: head.receipt_date,
        shift_id: head.shift_id || null,
        from_section_id: head.from_section_id || null,
        to_section_id: isStore ? null : head.to_section_id || null,
        warehouse_id: isStore ? head.warehouse_id : null,
        lines,
      });
      toast.success("Receipt saved as draft — it takes effect once approved");
      load();
    } catch (e) { err(e); }
    setSaving(false);
  };

  const act = async (fn: (id: string) => Promise<unknown>, id: string, msg: string, confirmMsg?: string) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    try { await fn(id); toast.success(msg); load(); } catch (e) { err(e); }
  };

  const statusBadge = (s: string) =>
    s === "approved" ? <Badge>Approved</Badge>
      : s === "cancelled" ? <Badge variant="destructive">Cancelled</Badge>
        : <Badge variant="outline">Draft</Badge>;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <PackageCheck className="h-5 w-5" />
        <h1 className="text-xl font-semibold">{isStore ? "Store — Finished Goods Receive" : "Printing — Receive from Floor"}</h1>
      </div>

      {isStore && (
        <p className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          Approving this receipt consumes raw materials per the stage BOM of every step in the route and adds the finished goods to stock.
        </p>
      )}

      <Tabs defaultValue="new">
        <TabsList>
          <TabsTrigger value="new">New Receipt</TabsTrigger>
          <TabsTrigger value="list">Receipt List</TabsTrigger>
        </TabsList>

        <TabsContent value="new">
          <Card><CardContent className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div><Label>Date</Label><DateInput value={head.receipt_date} onChange={(v: string) => setHead({ ...head, receipt_date: v })} /></div>
              <div>
                <Label>Shift</Label>
                <Select value={head.shift_id} onValueChange={(v) => setHead({ ...head, shift_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Shift" /></SelectTrigger>
                  <SelectContent>{shifts.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>From Section</Label>
                <Select value={head.from_section_id} onValueChange={(v) => setHead({ ...head, from_section_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Section" /></SelectTrigger>
                  <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {isStore ? (
                <div>
                  <Label>Store / Warehouse</Label>
                  <Select value={head.warehouse_id} onValueChange={(v) => setHead({ ...head, warehouse_id: v })}>
                    <SelectTrigger><SelectValue placeholder="Warehouse" /></SelectTrigger>
                    <SelectContent>{warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ) : (
                <div>
                  <Label>To Section</Label>
                  <Select value={head.to_section_id} onValueChange={(v) => setHead({ ...head, to_section_id: v })}>
                    <SelectTrigger><SelectValue placeholder="Printing section" /></SelectTrigger>
                    <SelectContent>{mySections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between">
              <Label>{isStore ? "Ready to send to store (final stage)" : "Pending for printing"}</Label>
              <Button size="sm" variant="outline" onClick={pickAll} disabled={!pending.length}>Take All</Button>
            </div>

            <Table>
              <TableHeader><TableRow>
                <TableHead>Entry No</TableHead><TableHead>Date</TableHead><TableHead>Section</TableHead>
                <TableHead>Machine</TableHead><TableHead>Product</TableHead>
                <TableHead className="text-right">Produced</TableHead><TableHead className="text-right">Pending</TableHead>
                <TableHead className="w-32">Receive Qty</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {pending.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-mono">{l.entry?.entry_no || "—"}</TableCell>
                    <TableCell>{l.entry?.entry_date?.slice(0, 10) || "—"}</TableCell>
                    <TableCell>{l.entry?.section?.name || "—"}</TableCell>
                    <TableCell>{l.machine?.code || "—"}</TableCell>
                    <TableCell>{l.output_item?.item_name || "—"}</TableCell>
                    <TableCell className="text-right">{num(l.quantity_good).toLocaleString()}</TableCell>
                    <TableCell className="text-right font-medium">{num(l.pending_qty).toLocaleString()}</TableCell>
                    <TableCell>
                      <Input type="number" min={0} max={num(l.pending_qty)}
                        value={picked[l.id]?.qty ?? ""} onChange={(e) => pick(l, e.target.value)} />
                    </TableCell>
                  </TableRow>
                ))}
                {!pending.length && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">{loading ? "Loading…" : "Nothing pending"}</TableCell></TableRow>}
              </TableBody>
            </Table>

            <div className="flex justify-end">
              <Button onClick={save} disabled={saving || !pending.length}>{saving ? "Saving…" : "Save Receipt"}</Button>
            </div>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="list">
          <Card><CardContent className="pt-4">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Receipt No</TableHead><TableHead>Date</TableHead><TableHead>From</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                {isStore && <TableHead className="text-right">Material Cost</TableHead>}
                <TableHead>Status</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {receipts.map((r) => {
                  const qty = (r.lines || []).reduce((s, l) => s + num(l.qty_received), 0);
                  const cost = (r.lines || []).reduce((s, l) => s + num(l.material_cost), 0);
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono">{r.receipt_no}</TableCell>
                      <TableCell>{r.receipt_date?.slice(0, 10)}</TableCell>
                      <TableCell>{r.from_section?.name || "—"}</TableCell>
                      <TableCell className="text-right">{qty.toLocaleString()}</TableCell>
                      {isStore && <TableCell className="text-right">{cost ? cost.toLocaleString(undefined, { minimumFractionDigits: 2 }) : "—"}</TableCell>}
                      <TableCell>{statusBadge(r.status)}</TableCell>
                      <TableCell className="space-x-1 text-right">
                        <Button size="icon" variant="ghost" title="Attachments" onClick={() => setFilesFor(r)}>
                          <Paperclip className="h-4 w-4" />
                        </Button>
                        {r.status === "draft" && (
                          <>
                            <Button size="sm" onClick={() => act(productionApi.receipts.approve, r.id, "Approved")}>
                              <CheckCircle className="mr-1 h-3 w-3" /> Approve
                            </Button>
                            <Button size="icon" variant="ghost" onClick={() => act(productionApi.receipts.remove, r.id, "Deleted", "Delete this receipt?")}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                        {r.status === "approved" && (
                          <Button size="sm" variant="outline" disabled title="An approved receipt cannot be cancelled">
                            <XCircle className="mr-1 h-3 w-3" /> Cancel
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!receipts.length && <TableRow><TableCell colSpan={isStore ? 7 : 6} className="text-center text-muted-foreground">No receipts</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!filesFor} onOpenChange={() => setFilesFor(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Attachments — {filesFor?.receipt_no}</DialogTitle>
          </DialogHeader>
          <AttachmentPanel entityType="prod_receipt" entityId={filesFor?.id} />
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ReceivePage;
